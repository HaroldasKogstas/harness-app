import fs from 'node:fs';
import path from 'node:path';
import { callEach } from './listeners.ts';

const lowBytes = 1024 ** 3;
const enoughBytes = 1.5 * 1024 ** 3;

export const diskTickMs = 60_000;

export type DiskWatch = { notice(): string | null; subscribe(listener: () => void): () => void; check(): Promise<void> };

const freeOn = async (drive: string): Promise<number | null> => {
  const disk = await fs.promises.statfs(drive).catch(() => null);
  return disk === null ? null : disk.bavail * disk.bsize;
};

export function createDiskWatch(folders: readonly string[], onLow: (text: string) => void, free = freeOn): DiskWatch {
  const drives = [...new Set(folders.map((folder) => path.parse(path.resolve(folder)).root.toUpperCase()))];
  const low = new Set<string>();
  const listeners = new Set<() => void>();
  let text: string | null = null;
  return {
    notice: () => text,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async check() {
      for (const drive of drives) {
        const left = await free(drive);
        if (left === null) continue;
        if (left < (low.has(drive) ? enoughBytes : lowBytes)) low.add(drive);
        else low.delete(drive);
      }
      const names = [...low].map((drive) => drive.replace(/\\$/, '')).join(' and ');
      const next = names === '' ? null : `${names} has less than 1 GB free. Free some space now: on a full drive, Claude Code cannot save your Sessions, and the Harness cannot save your Drafts.`;
      if (next === text) return;
      const starts = text === null;
      text = next;
      callEach(listeners, []);
      if (starts && next !== null) onLow(next);
    },
  };
}
