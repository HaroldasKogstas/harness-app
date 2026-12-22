import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { z } from 'zod';
import { replaceFile } from '@harness/protocol/files';
import type { Log } from '@harness/protocol/log';
import { isRunning, nameOf, PhoneName, type PhoneTransfer, type PickedEntry } from '@harness/protocol/phone-files';
import { cutText, PhoneError, stoppedText, type Give, type PhoneJobs, type Receive } from './jobs.ts';
import { claimFile, claimFolder, partFile, removeParts } from './names.ts';

export type Transfers = {
  list(): PhoneTransfer[];
  copy(device: string, entries: readonly PickedEntry[], folder: string): void;
  send(device: string, folder: string, files: readonly string[]): void;
  end(id: string): void;
  subscribe(listener: () => void): () => void;
  close(): void;
};

type Item = { name: string; from: string; folder: boolean; size: number; modified: number | null; inside: Item[] };

const Unfinished = z.array(z.object({ id: z.string().regex(/^[0-9a-f]{32}$/), device: z.string(), way: z.enum(['to-pc', 'to-phone']), label: z.string(), place: z.string(), startedAt: z.number() }));

type Transfer = { view: PhoneTransfer; abort: AbortController; samples: Array<{ at: number; done: number }>; faults: number };

const itemLimit = 50_000;

const depthLimit = 100;

const walkers = 4;

const window = 3;

const tries = 2;

const speedMs = 5_000;

const emitMs = 400;

const finishedKept = 20;

const failedKept = 20;

const renameTries = 40;

const renameWaitMs = 50;

export const unfinishedFile = 'phone-transfers.json';

export const restartText = 'The Harness stopped during this transfer. The files that it finished stay. Start it again for the rest.';

const codeOf = (error: unknown): string => (error as NodeJS.ErrnoException).code ?? '';

const fatal = (error: unknown): boolean => (error instanceof PhoneError && error.fault !== 'failed') || codeOf(error) === 'ENOSPC';

const lost = (error: unknown): boolean => error instanceof PhoneError && error.lost;

const localFault = (error: unknown): boolean => ['EACCES', 'EPERM', 'ENOENT', 'EIO', 'EFBIG', 'EROFS', 'EBUSY'].includes(codeOf(error));

const textOf = (error: unknown): string => {
  const code = codeOf(error);
  if (code === 'ENOSPC') return 'The drive is full.';
  if (code === 'EACCES' || code === 'EPERM') return 'Windows refused the access.';
  if (code === 'ENOENT') return 'The file or the folder is gone.';
  return error instanceof Error ? error.message.slice(0, 300) : 'An unknown fault.';
};

async function rename(part: string, target: string): Promise<void> {
  for (let count = 1; ; count++) {
    try {
      return await fs.promises.rename(part, target);
    } catch (error) {
      if (count >= renameTries || !['EPERM', 'EACCES', 'EBUSY'].includes(codeOf(error))) throw error;
      await new Promise((resolve) => setTimeout(resolve, renameWaitMs));
    }
  }
}

async function each<T>(items: readonly T[], count: number, run: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(count, items.length) }, async () => {
      while (next < items.length) await run(items[next++] as T);
    }),
  );
}

export function receiveInto(options: { root: string; transfer: string; folder: string; name: string; modified: number | null }): Receive {
  return async (body, size, progress) => {
    const part = partFile(options.root, options.transfer);
    let got = 0;
    try {
      await pipeline(
        body,
        async function* (source: AsyncIterable<Buffer>) {
          for await (const chunk of source) {
            got += chunk.length;
            if (got > size) throw new Error('The phone sent more than the size of the file.');
            progress(chunk.length);
            yield chunk;
          }
        },
        fs.createWriteStream(part, { flags: 'wx' }),
      );
      if (got !== size) throw new Error(cutText);
      if (options.modified !== null && options.modified > 0) await fs.promises.utimes(part, options.modified / 1000, options.modified / 1000).catch(() => {});
      const target = await claimFile(options.folder, options.name);
      try {
        await rename(part, target);
      } catch (error) {
        await fs.promises.rm(target, { force: true });
        throw error;
      }
    } catch (error) {
      await fs.promises.rm(part, { force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {});
      throw error;
    }
  };
}

const giveFrom = (item: Item): Give => async () => {
  const file = await fs.promises.open(item.from, 'r');
  const { size } = await file.stat();
  if (size !== item.size) {
    await file.close();
    throw new Error('The file changed during the transfer.');
  }
  if (size > 0) return { size, body: file.createReadStream({ start: 0, end: size - 1, highWaterMark: 256 * 1024 }) };
  await file.close();
  return { size, body: Readable.from([]) };
};

function readUnfinished(file: string): z.infer<typeof Unfinished> {
  try {
    const parsed = Unfinished.safeParse(JSON.parse(fs.readFileSync(file, 'utf8')));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

export function createTransfers(options: { jobs: PhoneJobs; dataDir: string; log?: Log; now?: () => number }): Transfers {
  const now = options.now ?? Date.now;
  const { jobs } = options;
  const file = path.join(options.dataDir, unfinishedFile);
  const all: Transfer[] = [];
  const listeners = new Set<() => void>();
  let timer: NodeJS.Timeout | null = null;
  let closed = false;
  const emit = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    for (const listener of [...listeners]) listener();
  };
  const later = (): void => {
    timer ??= setTimeout(emit, emitMs);
  };

  function add(view: Omit<PhoneTransfer, 'files' | 'filesDone' | 'size' | 'sizeDone' | 'speed' | 'failed'>): Transfer {
    const transfer: Transfer = { view: { ...view, files: 0, filesDone: 0, size: 0, sizeDone: 0, speed: 0, failed: [] }, abort: new AbortController(), samples: [], faults: 0 };
    all.unshift(transfer);
    all.filter((item) => !isRunning(item.view)).slice(finishedKept).forEach((item) => all.splice(all.indexOf(item), 1));
    return transfer;
  }

  const keepUnfinished = (): void => {
    const rows = all.filter((transfer) => isRunning(transfer.view)).map(({ view: { id, device, way, label, place, startedAt } }) => ({ id, device, way, label, place, startedAt }));
    try {
      if (rows.length === 0) return fs.rmSync(file, { force: true });
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(rows));
      replaceFile(`${file}.tmp`, file);
    } catch (error) {
      options.log?.('phone-transfers-not-kept', { error: String(error) });
    }
  };

  for (const row of readUnfinished(file)) {
    if (row.way === 'to-pc') void removeParts(row.place, row.id).catch(() => {});
    add({ ...row, state: 'failed', error: restartText });
  }
  keepUnfinished();

  const progress = (transfer: Transfer, bytes: number): void => {
    transfer.view.sizeDone += bytes;
    const at = now();
    const last = transfer.samples.at(-1);
    if (last === undefined || at - last.at >= 250) transfer.samples.push({ at, done: transfer.view.sizeDone });
    while (transfer.samples.length > 2 && at - (transfer.samples[0]?.at ?? at) > speedMs) transfer.samples.shift();
    const first = transfer.samples[0];
    transfer.view.speed = first === undefined || at - first.at < 250 ? 0 : Math.round(((transfer.view.sizeDone - first.done) * 1000) / (at - first.at));
    later();
  };

  const failed = (transfer: Transfer, name: string, error: unknown): void => {
    transfer.faults++;
    transfer.view.error = transfer.faults === 1 ? '1 item was not copied.' : `${transfer.faults} items were not copied.`;
    if (transfer.view.failed.length < failedKept) transfer.view.failed.push(`${name}: ${textOf(error)}`);
    later();
  };

  const tally = (items: readonly Item[]): { files: number; size: number } =>
    items.reduce(
      (sum, item) => {
        const inner = tally(item.inside);
        return { files: sum.files + inner.files + (item.folder ? 0 : 1), size: sum.size + inner.size + item.size };
      },
      { files: 0, size: 0 },
    );

  async function walk(transfer: Transfer, roots: Item[], open: (item: Item) => Promise<Item[]>): Promise<void> {
    let level = roots.filter((item) => item.folder);
    let count = roots.length;
    for (let depth = 0; level.length > 0; depth++) {
      if (depth >= depthLimit) throw new Error('The folders are too deep.');
      const next: Item[] = [];
      await each(level, walkers, async (item) => {
        try {
          item.inside = await open(item);
        } catch (error) {
          if (fatal(error) || transfer.abort.signal.aborted) throw error;
          failed(transfer, item.name, error);
        }
        count += item.inside.length;
        if (count > itemLimit) throw new Error(`The folders hold more than ${itemLimit.toLocaleString('en-US')} files. Pick fewer folders at a time.`);
        next.push(...item.inside.filter((inner) => inner.folder));
      });
      level = next;
      Object.assign(transfer.view, tally(roots));
      later();
    }
    Object.assign(transfer.view, tally(roots));
  }

  async function run(transfer: Transfer, items: readonly Item[], into: string, makeFolder: (into: string, name: string) => Promise<string>, one: (item: Item, into: string, progress: (bytes: number) => void) => Promise<void>): Promise<void> {
    const files: Array<{ item: Item; into: string }> = [];
    const folders = async (inside: readonly Item[], place: string): Promise<void> => {
      for (const item of inside) {
        if (transfer.abort.signal.aborted) throw new Error(stoppedText);
        if (!item.folder) {
          files.push({ item, into: place });
          continue;
        }
        try {
          await folders(item.inside, await makeFolder(place, item.name));
        } catch (error) {
          if (fatal(error) || transfer.abort.signal.aborted) throw error;
          failed(transfer, item.name, error);
        }
      }
    };
    await folders(items, into);
    await each(files, window, async ({ item, into: place }) => {
      for (let count = 1; ; count++) {
        if (transfer.abort.signal.aborted) throw new Error(stoppedText);
        let moved = 0;
        try {
          await one(item, place, (bytes) => {
            moved += bytes;
            progress(transfer, bytes);
          });
          transfer.view.filesDone++;
          later();
          return;
        } catch (error) {
          if (transfer.abort.signal.aborted) throw error;
          transfer.view.sizeDone -= moved;
          transfer.samples = [];
          if ((moved > 0 || lost(error)) && count < tries && !localFault(error) && codeOf(error) !== 'ENOSPC') continue;
          if (fatal(error)) throw error;
          return failed(transfer, item.name, error);
        }
      }
    });
  }

  function start(device: string, way: PhoneTransfer['way'], names: readonly string[], place: string, work: (transfer: Transfer) => Promise<void>): void {
    const id = randomBytes(16).toString('hex');
    const transfer = add({ id, device, way, label: names.length === 1 ? (names[0] ?? '') : `${names.length} items`, place, state: 'counting', error: null, startedAt: now() });
    const { view } = transfer;
    keepUnfinished();
    emit();
    void work(transfer)
      .then(
        () => {
          view.state = view.failed.length === 0 ? 'done' : 'failed';
        },
        async (error: unknown) => {
          const stopped = transfer.abort.signal.aborted;
          transfer.abort.abort();
          if (way === 'to-pc' && !closed) await removeParts(place, id).catch(() => {});
          view.state = stopped ? 'stopped' : 'failed';
          view.error = stopped ? null : textOf(error);
        },
      )
      .finally(() => {
        view.speed = 0;
        if (closed) return;
        keepUnfinished();
        options.log?.('phone-transfer-end', { way, state: view.state, files: view.filesDone, of: view.files, bytes: view.sizeDone, ms: now() - view.startedAt });
        emit();
      });
  }

  const signalOf = (transfer: Transfer) => ({ signal: transfer.abort.signal });

  return {
    list: () => all.map((transfer) => ({ ...transfer.view, failed: [...transfer.view.failed] })),
    copy(device, entries, folder) {
      const items: Item[] = entries.map((entry) => ({ name: nameOf(entry.path), from: entry.path, folder: entry.folder, size: entry.folder ? 0 : entry.size, modified: entry.modified, inside: [] }));
      start(device, 'to-pc', items.map((item) => item.name), folder, async (transfer) => {
        await walk(transfer, items, async (item) => {
          const answer = await jobs.run<'list'>(device, { op: 'list', path: item.from }, signalOf(transfer));
          if (answer.more) failed(transfer, item.name, new Error('The folder has too many files. Only a part of them was copied.'));
          return answer.entries.flatMap((entry) => {
            if (PhoneName.safeParse(entry.n).success) return [{ name: entry.n, from: `${item.from}/${entry.n}`, folder: entry.d, size: entry.d ? 0 : entry.s, modified: entry.m, inside: [] }];
            failed(transfer, item.name, new Error('It holds a file with a name that this PC cannot use.'));
            return [];
          });
        });
        const disk = await fs.promises.statfs(folder).catch(() => null);
        if (disk !== null && disk.bavail * disk.bsize < transfer.view.size) throw new Error(`The drive of ${folder} has not enough free space.`);
        transfer.view.state = 'running';
        emit();
        await run(transfer, items, folder, claimFolder, (item, into, progress) =>
          jobs
            .run<'read'>(device, { op: 'read', path: item.from }, {
              ...signalOf(transfer),
              progress,
              receive: (body, size, count) => {
                transfer.view.size += size - item.size;
                item.size = size;
                return receiveInto({ root: folder, transfer: transfer.view.id, folder: into, name: item.name, modified: item.modified })(body, size, count);
              },
            })
            .then(() => undefined),
        );
      });
    },
    send(device, folder, files) {
      start(device, 'to-phone', files.map((file) => path.basename(file)), folder, async (transfer) => {
        const itemsOf = async (list: readonly string[]): Promise<Item[]> => {
          const found: Item[] = [];
          for (const file of list) {
            if (transfer.abort.signal.aborted) throw new Error(stoppedText);
            try {
              const stat = await fs.promises.lstat(file);
              if (!stat.isFile() && !stat.isDirectory()) throw new Error('It is a link, so it was not copied.');
              found.push({ name: path.basename(file), from: file, folder: stat.isDirectory(), size: stat.isFile() ? stat.size : 0, modified: Math.round(stat.mtimeMs), inside: [] });
            } catch (error) {
              failed(transfer, path.basename(file), error);
            }
          }
          return found;
        };
        const items = await itemsOf(files);
        await walk(transfer, items, async (item) => itemsOf((await fs.promises.readdir(item.from)).map((name) => path.join(item.from, name))));
        const { storages } = await jobs.run<'roots'>(device, { op: 'roots' }, signalOf(transfer));
        const storage = storages.find((item) => folder === item.path || folder.startsWith(`${item.path}/`));
        if (storage !== undefined && storage.free < transfer.view.size) throw new Error('The phone has not enough free space.');
        transfer.view.state = 'running';
        emit();
        await run(
          transfer,
          items,
          folder,
          async (into, name) => `${into}/${(await jobs.run<'mkdir'>(device, { op: 'mkdir', folder: into, name, free: true }, signalOf(transfer))).name}`,
          (item, into, progress) => jobs.run<'write'>(device, { op: 'write', folder: into, name: item.name, size: item.size, modified: item.modified }, { ...signalOf(transfer), progress, give: giveFrom(item) }).then(() => undefined),
        );
      });
    },
    end(id) {
      const transfer = all.find((item) => item.view.id === id);
      if (transfer === undefined) return;
      if (isRunning(transfer.view)) return transfer.abort.abort();
      all.splice(all.indexOf(transfer), 1);
      emit();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    close() {
      closed = true;
      if (timer !== null) clearTimeout(timer);
      listeners.clear();
      for (const transfer of all) if (isRunning(transfer.view)) transfer.abort.abort();
    },
  };
}
