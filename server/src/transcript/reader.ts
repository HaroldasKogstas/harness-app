import type { Stats } from 'node:fs';
import type { ReadOptions, SessionModel } from '@harness/extension-api';
import { createReading, fileReadOf, readBuffer, type FileRead, type Reading } from './lines.ts';
import { folderNames, openRead, readText, statRead, type ReadHandle } from './memory-files.ts';
import { agentFilesOf, mainOf, metaOf, sessionOf, subagentFolders, withSubagents, type MainPart } from './model.ts';
import { wholeLines } from './watcher.ts';

type FileState = { readPoint: number; head: Buffer; sent: ReadonlySet<string> | undefined; reading: Reading; read?: { point: number; value: FileRead } };

type Meta = { stamp: string; meta: Record<string, unknown> };

type Waiter = { resolve(model: SessionModel): void; reject(error: unknown): void; onMain: ReadOptions['onMain'] };

type Entry = {
  file: string;
  options: ReadOptions;
  stamp: string;
  model: SessionModel | undefined;
  early: SessionModel | undefined;
  main: { reads: FileRead[]; part: MainPart } | undefined;
  files: Map<string, FileState>;
  metas: Map<string, Meta>;
  bytes: number;
  waiters: Waiter[];
  busy: boolean;
  timer: NodeJS.Timeout | undefined;
};

export type SessionCacheLimits = { bytes: number; idleMs: number; loads: number; mainFirst?: number };

const headBytes = 256;

const mainFirstBytes = 32 * 1024 * 1024;

const stampOf = (stat: Pick<Stats, 'size' | 'mtimeMs'>): string => `${stat.size}:${stat.mtimeMs}`;

function readOf(state: FileState): FileRead {
  if (state.read?.point !== state.readPoint) state.read = { point: state.readPoint, value: fileReadOf(state.reading) };
  return state.read.value;
}

const nextTick = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

function parses(buffer: Buffer): boolean {
  try {
    JSON.parse(buffer.toString('utf8'));
    return true;
  } catch {
    return false;
  }
}

async function bytesAt(handle: ReadHandle, from: number, length: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await handle.read(buffer, 0, length, from);
  return buffer.subarray(0, bytesRead);
}

function sameSent(state: FileState, sent: ReadonlySet<string> | undefined): boolean {
  const touched = (uuid: string): boolean => state.reading.seen.has(uuid) || state.reading.sources.has(uuid);
  const before = state.sent ?? new Set<string>();
  const after = sent ?? new Set<string>();
  for (const uuid of before) if (!after.has(uuid) && touched(uuid)) return false;
  for (const uuid of after) if (!before.has(uuid) && touched(uuid)) return false;
  return true;
}

export function createSessionCache(limits: SessionCacheLimits = { bytes: 256 * 1024 * 1024, idleMs: 2 * 60_000, loads: 2 }): { read(file: string, options?: ReadOptions): Promise<SessionModel> } {
  const entries = new Map<string, Entry>();
  const queued: Array<() => void> = [];
  let loading = 0;

  async function limited<T>(job: () => Promise<T>): Promise<T> {
    if (loading < limits.loads) loading++;
    else await new Promise<void>((resolve) => queued.push(resolve));
    try {
      return await job();
    } finally {
      const next = queued.shift();
      if (next === undefined) loading--;
      else next();
    }
  }

  async function readNew(handle: ReadHandle, file: string, state: FileState, size: number, sent: ReadonlySet<string> | undefined): Promise<void> {
    while (state.readPoint < size) {
      let buffer = await wholeLines(handle, state.readPoint, size);
      if (buffer.length === 0) {
        buffer = await bytesAt(handle, state.readPoint, size - state.readPoint);
        if (!parses(buffer)) return;
      }
      readBuffer(buffer, state.reading, sent, { file, from: state.readPoint });
      state.readPoint += buffer.length;
      await nextTick();
    }
  }

  function load(kept: FileState | undefined, file: string, size: number, sent: ReadonlySet<string> | undefined): Promise<FileState> {
    if (kept !== undefined && kept.readPoint === size && sameSent(kept, sent)) {
      kept.sent = sent === undefined ? undefined : new Set(sent);
      return Promise.resolve(kept);
    }
    return limited(async () => {
      const handle = await openRead(file);
      try {
        const same = kept !== undefined && size >= kept.readPoint && sameSent(kept, sent) && (await bytesAt(handle, 0, kept.head.length)).equals(kept.head);
        const state = same ? kept : { readPoint: 0, head: await bytesAt(handle, 0, Math.min(size, headBytes)), sent, reading: createReading() };
        state.sent = sent === undefined ? undefined : new Set(sent);
        await readNew(handle, file, state, size, sent);
        return state;
      } finally {
        await handle.close();
      }
    });
  }

  async function refresh(entry: Entry, onMain: (session: SessionModel) => void): Promise<SessionModel> {
    const { file, options } = entry;
    const folders = subagentFolders(file, options);
    const agents = agentFilesOf(await Promise.all(folders.map(async (folder) => ({ folder, names: await folderNames(folder).catch(() => []) }))));
    const mains = [file, ...(options.olderFiles ?? [])];
    const paths = [...new Set([...mains, ...agents.map((agent) => agent.file)])];
    const stats = await Promise.all(paths.map((item) => statRead(item).catch((error: unknown) => (item !== file && missingFile(error) ? null : Promise.reject(error)))));
    const there = paths.filter((_item, index) => stats[index] !== null);
    const metaStamps = await Promise.all(agents.map((agent) => statRead(agent.metaFile).then(stampOf, () => '')));
    const stamp = JSON.stringify([paths, stats.map((stat) => (stat === null ? '' : stampOf(stat))), metaStamps, [...(options.sentPrompts ?? [])]]);
    if (entry.model !== undefined && entry.stamp === stamp) return entry.model;
    const files = new Map<string, FileState>();
    const loadAll = (main: boolean): Promise<unknown> =>
      Promise.all(
        paths.map(async (item, index) => {
          const stat = stats[index];
          if (stat != null && mains.includes(item) === main) files.set(item, await load(entry.files.get(item), item, stat.size, main ? options.sentPrompts : undefined));
        }),
      );
    await loadAll(true);
    const read = (item: string): FileRead => readOf(files.get(item) as FileState);
    const reads = [file, ...(options.olderFiles ?? []).filter((item) => there.includes(item))].map(read);
    const same = entry.main !== undefined && entry.main.reads.length === reads.length && reads.every((item, index) => item === entry.main?.reads[index]);
    const main = same && entry.main !== undefined ? entry.main : { reads, part: mainOf(file, reads[0] as FileRead, reads.slice(1), options.rewindPoint) };
    const rest = paths.reduce((sum, item, index) => sum + (mains.includes(item) ? 0 : (stats[index]?.size ?? 0)), 0);
    if (entry.model === undefined && rest > (limits.mainFirst ?? mainFirstBytes)) onMain(withSubagents(main.part, reads[0] as FileRead, []));
    await loadAll(false);
    const metas = new Map<string, Meta>();
    for (const [index, agent] of agents.entries()) {
      const metaStamp = metaStamps[index] ?? '';
      const kept = entry.metas.get(agent.metaFile);
      metas.set(agent.metaFile, kept?.stamp === metaStamp ? kept : { stamp: metaStamp, meta: metaOf(await readText(agent.metaFile).catch(() => '')) });
    }
    const model = withSubagents(
      main.part,
      reads[0] as FileRead,
      agents.filter((agent) => there.includes(agent.file)).map((agent) => ({ agentId: agent.agentId, file: agent.file, meta: metas.get(agent.metaFile)?.meta ?? {}, read: read(agent.file) })),
    );
    Object.assign(entry, { stamp, model, main, files, metas, bytes: [...files.values()].reduce((sum, state) => sum + state.readPoint, 0) });
    return model;
  }

  function drop(key: string, entry: Entry): void {
    clearTimeout(entry.timer);
    if (entries.get(key) === entry) entries.delete(key);
  }

  function evict(): void {
    let total = [...entries.values()].reduce((sum, entry) => sum + entry.bytes, 0);
    for (const [key, entry] of entries) {
      if (total <= limits.bytes || entries.size === 1) return;
      drop(key, entry);
      total -= entry.bytes;
    }
  }

  async function pump(entry: Entry): Promise<void> {
    entry.busy = true;
    while (entry.waiters.length > 0) {
      const waiters = entry.waiters.splice(0);
      try {
        const model = await refresh(entry, (early) => {
          entry.early = early;
          for (const waiter of [...waiters, ...entry.waiters]) waiter.onMain?.(early);
        });
        evict();
        for (const waiter of waiters) waiter.resolve(model);
      } catch (error) {
        for (const waiter of waiters) waiter.reject(error);
      } finally {
        entry.early = undefined;
      }
    }
    entry.busy = false;
  }

  return {
    read(file, options = {}) {
      const key = JSON.stringify([file, options.olderFiles ?? [], options.rewindPoint ?? null, options.subagentFolders ?? []]);
      const entry: Entry = entries.get(key) ?? { file, options, stamp: '', model: undefined, early: undefined, main: undefined, files: new Map(), metas: new Map(), bytes: 0, waiters: [], busy: false, timer: undefined };
      entries.delete(key);
      entries.set(key, entry);
      entry.options = options;
      clearTimeout(entry.timer);
      entry.timer = setTimeout(() => drop(key, entry), limits.idleMs);
      entry.timer.unref();
      return new Promise<SessionModel>((resolve, reject) => {
        if (entry.early !== undefined) options.onMain?.(entry.early);
        entry.waiters.push({ resolve, reject, onMain: options.onMain });
        if (!entry.busy) void pump(entry);
      });
    },
  };
}

export const missingFile = (error: unknown): boolean => ['ENOENT', 'ENOTDIR'].includes(String((error as NodeJS.ErrnoException | undefined)?.code));

export const emptySession = (file: string): SessionModel => sessionOf(file, fileReadOf(createReading()), [], [], undefined);

const shared = createSessionCache();

export const readSession = (file: string, options: ReadOptions = {}): Promise<SessionModel> => shared.read(file, options);
