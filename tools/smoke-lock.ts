import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const smokeLockFile = path.join(os.tmpdir(), 'harness-smoke.lock');

const staleMs = 30 * 60_000;
const unwrittenMs = 2000;

type Holder = { pid: number; start: number };

function holderOf(file: string): Holder | null {
  try {
    const value = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<Holder>;
    return typeof value.pid === 'number' && typeof value.start === 'number' ? { pid: value.pid, start: value.start } : null;
  } catch {
    return null;
  }
}

function ageOf(file: string): number {
  try {
    return Date.now() - fs.statSync(file).mtimeMs;
  } catch {
    return Infinity;
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export async function acquireSmokeLock({ file = smokeLockFile, pollMs = 1000, log }: { file?: string; pollMs?: number; log(line: string): void }): Promise<() => void> {
  let told = false;
  for (;;) {
    const mine: Holder = { pid: process.pid, start: Date.now() };
    try {
      fs.writeFileSync(file, JSON.stringify(mine), { flag: 'wx' });
      return () => {
        const holder = holderOf(file);
        if (holder?.pid === mine.pid && holder.start === mine.start) fs.rmSync(file, { force: true });
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
    const holder = holderOf(file);
    if (holder === null ? ageOf(file) > unwrittenMs : !alive(holder.pid) || Date.now() - holder.start > staleMs) {
      fs.rmSync(file, { force: true });
      continue;
    }
    if (!told) log(holder === null ? 'Waiting for another smoke run on this PC.' : `Waiting for another smoke run on this PC (PID ${holder.pid}).`);
    told = true;
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
}
