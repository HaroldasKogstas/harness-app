import fs from 'node:fs';
import path from 'node:path';
import type { ServerMessage } from '@harness/protocol';
import type { Log } from '@harness/protocol/log';
import { nameOf, PhoneName, type PhoneFilesAction, type PhoneFilesAnswer, type PhoneFilesClientMessage, type PhoneSharing } from '@harness/protocol/phone-files';
import type { Devices } from '../devices.ts';
import { createPhoneJobs, PhoneError, type JobLimits } from './jobs.ts';
import { addFileRoutes } from './routes.ts';
import { createTransfers } from './transfers.ts';

export type PhoneWaits = {
  told(deviceId: string, files: string | null): boolean;
  waiting(deviceId: string): boolean;
  onWaiting(listener: (deviceId: string) => void): () => void;
  sharing(deviceId: string): PhoneSharing | null;
  subscribe(listener: () => void): () => void;
};

export type PhoneFiles = {
  waits: PhoneWaits;
  handle(message: PhoneFilesClientMessage, send: (message: ServerMessage) => void): void;
  attach(send: (message: ServerMessage) => void): () => void;
  close(): void;
};

export type PhoneFilesOptions = {
  devices: Pick<Devices, 'routes' | 'trust' | 'identity' | 'link'>;
  dataDir: string;
  log: Log;
  now?: () => number;
  limits?: Partial<JobLimits>;
};

const deleteCount = 200;

const deleteBytes = 200_000;

const sharings: Readonly<Record<string, PhoneSharing>> = { '0': 'off', '1': 'on', '2': 'no-permission' };

const failure = (error: unknown): PhoneFilesAnswer => (error instanceof PhoneError ? { ok: false, fault: error.fault, error: error.message } : { ok: false, fault: 'failed', error: error instanceof Error ? error.message.slice(0, 300) : 'An unknown fault.' });

function chunks(paths: readonly string[]): string[][] {
  const out: string[][] = [[]];
  let bytes = 0;
  for (const item of paths) {
    const size = Buffer.byteLength(item);
    if ((out.at(-1)?.length ?? 0) >= deleteCount || bytes + size > deleteBytes) {
      out.push([]);
      bytes = 0;
    }
    out.at(-1)?.push(item);
    bytes += size;
  }
  return out.filter((part) => part.length > 0);
}

export function openPhoneFiles(options: PhoneFilesOptions): PhoneFiles {
  const now = options.now ?? Date.now;
  const { trust } = options.devices;
  const jobs = createPhoneJobs(options.limits);
  const transfers = createTransfers({ jobs, dataDir: options.dataDir, log: options.log, now });
  const phones = new Map<string, PhoneSharing>();
  const listeners = new Set<() => void>();
  const removeRoutes = addFileRoutes({ routes: options.devices.routes, jobs, sign: (text) => options.devices.identity().sign(text), log: options.log });
  const unsubscribe = trust.subscribe(() => {
    for (const deviceId of [...phones.keys()]) {
      if (trust.trusted(deviceId) !== null) continue;
      phones.delete(deviceId);
      jobs.endAll(deviceId);
    }
  });

  async function act(device: string, action: PhoneFilesAction): Promise<PhoneFilesAnswer> {
    if (options.devices.link().state !== 'on') return { ok: false, fault: 'failed', error: 'Turn on the Device link of this PC first.' };
    if (trust.trusted(device)?.kind !== 'phone') return { ok: false, fault: 'failed', error: 'This phone is not paired with this PC.' };
    const files = phones.get(device);
    if (files !== undefined && files !== 'on') throw new PhoneError(files);
    switch (action.kind) {
      case 'storages':
        return { ok: true, storages: (await jobs.run<'roots'>(device, { op: 'roots' })).storages };
      case 'list': {
        const answer = await jobs.run<'list'>(device, { op: 'list', path: action.path });
        const usable = answer.entries.filter((entry) => PhoneName.safeParse(entry.n).success);
        return { ok: true, path: action.path, more: answer.more, unusable: answer.entries.length - usable.length, free: answer.free, entries: usable.map((entry) => ({ name: entry.n, folder: entry.d, size: entry.s, modified: entry.m })) };
      }
      case 'make-folder':
        await jobs.run<'mkdir'>(device, { op: 'mkdir', folder: action.folder, name: action.name, free: false });
        return { ok: true, text: null };
      case 'rename':
        await jobs.run<'rename'>(device, { op: 'rename', path: action.path, name: action.name });
        return { ok: true, text: null };
      case 'delete': {
        const failed: string[] = [];
        let kept = 0;
        for (const paths of chunks(action.paths)) {
          const answer = await jobs.run<'delete'>(device, { op: 'delete', paths });
          failed.push(...answer.failed.map((item) => `${nameOf(item.path)}: ${item.error}`));
          kept += Math.max(answer.failed.length, paths.length - answer.deleted);
        }
        if (kept === 0) return { ok: true, text: null };
        return { ok: true, text: `${kept} not deleted. ${failed.slice(0, 3).join(' ')}`.slice(0, 600) };
      }
      case 'copy': {
        const stat = path.isAbsolute(action.folder) ? await fs.promises.stat(action.folder).catch(() => null) : null;
        if (stat?.isDirectory() !== true) return { ok: false, fault: 'failed', error: 'The folder on this PC does not exist.' };
        transfers.copy(device, action.entries, path.resolve(action.folder));
        return { ok: true, text: null };
      }
      case 'send':
        if (!action.files.every((file) => path.isAbsolute(file))) return { ok: false, fault: 'failed', error: 'A file has no full path on this PC.' };
        transfers.send(device, action.folder, action.files.map((file) => path.resolve(file)));
        return { ok: true, text: null };
    }
  }

  return {
    waits: {
      told(deviceId, files) {
        const next = files === null ? 'old-app' : (sharings[files] ?? 'off');
        const before = phones.get(deviceId);
        if (before === next) return false;
        phones.set(deviceId, next);
        for (const listener of [...listeners]) listener();
        return before !== undefined;
      },
      waiting: jobs.waiting,
      onWaiting: jobs.onWaiting,
      sharing: (deviceId) => phones.get(deviceId) ?? null,
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    handle(message, send) {
      if (message.type === 'phone-transfer-end') return transfers.end(message.transfer);
      void act(message.device, message.action)
        .catch(failure)
        .then((answer) => {
          if (!answer.ok) options.log('phone-files-refused', { action: message.action.kind, fault: answer.fault });
          send({ type: 'phone-files', id: message.id, answer });
        });
    },
    attach(send) {
      const tell = (): void => send({ type: 'phone-transfers', transfers: transfers.list() });
      if (transfers.list().length > 0) tell();
      return transfers.subscribe(tell);
    },
    close() {
      removeRoutes();
      unsubscribe();
      transfers.close();
      jobs.endAll();
      phones.clear();
      listeners.clear();
    },
  };
}
