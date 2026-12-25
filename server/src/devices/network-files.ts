import fs from 'node:fs';
import { ownPathOf, sharedPathOf, type PcNetwork } from '@harness/protocol/network-paths';

export type NetworkPeer = { device: string; name: string; network: PcNetwork; origin: string | null; online: boolean };

export type LaneOptions = { limitMs?: number; waitMs?: number; restMs?: readonly number[]; slowMs?: number; now?: () => number };

export type Lane = <T>(host: string, work: (signal: AbortSignal) => Promise<T>, limitMs?: number) => Promise<T | null>;

const minute = 60_000;

const fileFaults: ReadonlySet<string> = new Set(['ENOENT', 'ENOTDIR', 'EISDIR', 'EACCES', 'EPERM', 'EBUSY', 'ELOOP', 'ENAMETOOLONG', 'EINVAL']);

export function createLane(options: LaneOptions = {}): Lane {
  const now = options.now ?? Date.now;
  const rests = options.restMs ?? [minute, 5 * minute, 15 * minute];
  const failures = new Map<string, { count: number; until: number }>();
  const queue: Array<{ host: string; start(): void; stop(): void }> = [];
  let busy = false;
  const resting = (host: string): boolean => (failures.get(host)?.until ?? 0) > now();
  const failed = (host: string): void => {
    const count = (failures.get(host)?.count ?? 0) + 1;
    failures.set(host, { count, until: now() + (rests[Math.min(count, rests.length) - 1] ?? minute) });
  };
  const next = (): void => {
    while (!busy) {
      const job = queue.shift();
      if (job === undefined) return;
      if (resting(job.host)) job.stop();
      else {
        busy = true;
        job.start();
      }
    }
  };
  return (host, work, limitMs = options.limitMs ?? 3_000) =>
    new Promise((resolve) => {
      if (resting(host)) return resolve(null);
      const job = {
        host,
        stop: () => {
          clearTimeout(waiting);
          resolve(null);
        },
        start() {
          clearTimeout(waiting);
          const abort = new AbortController();
          const from = now();
          let late = false;
          const timer = setTimeout(() => {
            late = true;
            failed(host);
            abort.abort();
            resolve(null);
          }, limitMs);
          void work(abort.signal)
            .then(
              (value) => {
                if (!late) failures.delete(host);
                resolve(value);
              },
              (error: unknown) => {
                const code = (error as NodeJS.ErrnoException).code ?? '';
                if (!late && (!fileFaults.has(code) || now() - from > (options.slowMs ?? 1_000))) failed(host);
                resolve(null);
              },
            )
            .finally(() => {
              clearTimeout(timer);
              busy = false;
              next();
            });
        },
      };
      const waiting = setTimeout(() => {
        const at = queue.indexOf(job);
        if (at >= 0) queue.splice(at, 1);
        resolve(null);
      }, options.waitMs ?? 5_000);
      queue.push(job);
      next();
    });
}

export type FileFacts = { size: number; mtimeMs: number; file: boolean; folder: boolean };

export type FileReads = { stat(file: string): Promise<FileFacts>; read(file: string, signal: AbortSignal): Promise<Buffer>; real(file: string): Promise<string> };

export const diskReads: FileReads = {
  stat: async (file) => {
    const found = await fs.promises.stat(file);
    return { size: found.size, mtimeMs: found.mtimeMs, file: found.isFile(), folder: found.isDirectory() };
  },
  read: (file, signal) => fs.promises.readFile(file, { signal }),
  real: (file) => fs.promises.realpath(file),
};

export const provenName = (computer: string, origin: string | null): boolean => origin !== null && new URL(origin).hostname.split('.')[0]?.toLowerCase() === computer;

export type NetworkFiles = {
  names(): string;
  home(text: string): string | null;
  peer(text: string): NetworkPeer | null;
  there(device: string, file: string): string | null;
  stat(text: string): Promise<FileFacts | null>;
  read(text: string): Promise<Buffer | null>;
  real(text: string): Promise<string | null>;
};

const readMs = 20_000;

export function createNetworkFiles(options: { own(): PcNetwork | null; peers(): readonly NetworkPeer[]; proven?: typeof provenName; lane?: Lane; reads?: FileReads }): NetworkFiles {
  const lane = options.lane ?? createLane();
  const proven = options.proven ?? provenName;
  const reads = options.reads ?? diskReads;
  const peer = (text: string): NetworkPeer | null => {
    const own = options.own()?.computer;
    const named = options.peers().filter(({ network, origin }) => network.computer !== own && proven(network.computer, origin) && ownPathOf(text, network) !== null);
    return named.length === 1 ? (named[0] ?? null) : null;
  };
  const run = <T>(text: string, work: (signal: AbortSignal) => Promise<T>, limitMs?: number): Promise<T | null> => {
    const found = peer(text);
    return found?.online === true ? lane(found.network.computer, work, limitMs) : Promise.resolve(null);
  };
  return {
    names: () => [options.own(), ...options.peers().map(({ network }) => network)].map((network) => network?.computer).join('|'),
    home: (text) => ownPathOf(text, options.own()),
    peer,
    there: (device, file) => sharedPathOf(file, options.peers().find((item) => item.device === device)?.network ?? null),
    stat: (text) => run(text, () => reads.stat(text)),
    read: (text) => run(text, (signal) => reads.read(text, signal), readMs),
    real: (text) => run(text, () => reads.real(text)),
  };
}

export function testReads(networks: () => readonly PcNetwork[]): FileReads {
  const real = (file: string): string => {
    const found = networks().map((network) => ownPathOf(file, network)).find((item) => item !== null);
    if (found == null) throw Object.assign(new Error('A test instance opens no network path.'), { code: 'UNKNOWN' });
    return found;
  };
  return { stat: async (file) => diskReads.stat(real(file)), read: async (file, signal) => diskReads.read(real(file), signal), real: async (file) => (await diskReads.stat(real(file)), file) };
}
