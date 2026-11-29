import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { replaceFile } from '@harness/protocol/files';
import type { Log } from '@harness/protocol/log';
import { parseProcesses } from '@harness/protocol/processes';
type Entry = { pid: number; at: number };

const isEntry = (value: unknown): value is Entry => typeof value === 'object' && value !== null && Number.isInteger((value as Entry).pid) && typeof (value as Entry).at === 'number';

export type ChildList = { add(pid: number): void; remove(pid: number): void; endLeftovers(starts: ReadonlyMap<number, number>, kill: (pid: number) => void): number[] };

const sameStartMs = 10_000;

export const startMs = (filetime: string): number => Number(BigInt(filetime) / 10_000n - 11_644_473_600_000n);

export function processStarts(helper: string): Map<number, number> {
  try {
    const output = execFileSync(helper, { encoding: 'utf8', windowsHide: true });
    return new Map(parseProcesses(output).flatMap((fact) => (fact.start === null ? [] : [[fact.pid, startMs(fact.start)] as [number, number]])));
  } catch {
    return new Map();
  }
}

export function openChildList(file: string, now: () => number = Date.now, log: Log = () => {}): ChildList {
  const read = (): Entry[] => {
    try {
      const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
      return Array.isArray(parsed) ? parsed.filter(isEntry) : [];
    } catch {
      return [];
    }
  };
  const write = (entries: Entry[]): void => {
    const next = `${file}.${process.pid}.tmp`;
    try {
      fs.writeFileSync(next, JSON.stringify(entries));
      replaceFile(next, file);
    } catch (error) {
      log('child-list-failed', { error: (error as Error).message });
    }
  };
  return {
    add: (pid) => write([...read().filter((entry) => entry.pid !== pid), { pid, at: now() }]),
    remove: (pid) => write(read().filter((entry) => entry.pid !== pid)),
    endLeftovers(starts, kill) {
      const ended = read().flatMap((entry) => {
        const start = starts.get(entry.pid);
        if (start === undefined || Math.abs(start - entry.at) > sameStartMs) return [];
        kill(entry.pid);
        return [entry.pid];
      });
      write([]);
      return ended;
    },
  };
}
