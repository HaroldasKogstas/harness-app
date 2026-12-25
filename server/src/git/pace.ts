import path from 'node:path';
import type { RepoChange } from '@harness/extension-api';

export type RepoFlags = Omit<RepoChange, 'forced'>;

export type Pace = { event(flags: Partial<RepoFlags>, file?: string): void; now(): Promise<void>; show(visible: boolean): void; stop(): void };

export const paceMs = { quiet: 300, first: 2000, gap: 2000, most: 60_000 };

const sameBeforeDoubling = 3;

const noisyFolder = 5;

const mostHeard = 1000;

const mostFolders = 2000;

const noFlags = (): RepoFlags => ({ tree: false, index: false, head: false, refs: false, state: false });

const allFlags: RepoFlags = { tree: true, index: true, head: true, refs: true, state: true };

function createNoise() {
  const folders = new Map<string, Set<string>>();
  return {
    has(file: string): boolean {
      const folder = path.dirname(file);
      const files = folders.get(folder);
      return files !== undefined && (files.has(file) || (folder !== '.' && files.size >= noisyFolder));
    },
    learn(heard: ReadonlySet<string>, changed: boolean): void {
      if (folders.size > mostFolders) folders.clear();
      for (const file of heard) {
        const folder = path.dirname(file);
        const files = folders.get(folder);
        if (changed) files?.delete(file);
        else if (files === undefined) folders.set(folder, new Set([file]));
        else if (files.size < (folder === '.' ? mostHeard : noisyFolder)) files.add(file);
      }
    },
  };
}

export function createPace(refresh: (change: RepoChange) => Promise<{ changed: boolean }>): Pace {
  let pending: RepoFlags | null = null;
  let firstAt = 0;
  let lastEventAt = 0;
  let lastEnd = -Infinity;
  let lastDuration = 0;
  let same = 0;
  let visible = true;
  let stopped = false;
  let running = false;
  let timer: NodeJS.Timeout | undefined;
  let waiters: Array<() => void> = [];
  let heard = new Set<string>();
  const noise = createNoise();

  const gap = (): number => Math.min(paceMs.most, Math.max(paceMs.gap, 4 * lastDuration) * 2 ** Math.max(0, same - sameBeforeDoubling + 1));

  const schedule = (): void => {
    clearTimeout(timer);
    timer = undefined;
    if (stopped || running) return;
    if (waiters.length > 0) return void start();
    if (!visible || pending === null) return;
    const due = Math.max(Math.min(lastEventAt + paceMs.quiet, firstAt + paceMs.first), lastEnd + gap());
    timer = setTimeout(start, Math.max(0, due - Date.now()));
  };

  const start = (): void => {
    timer = undefined;
    const forced = waiters.length > 0;
    const told = waiters;
    waiters = [];
    const flags = forced ? allFlags : (pending ?? noFlags());
    const files = heard;
    pending = null;
    heard = new Set();
    running = true;
    const began = Date.now();
    void refresh({ ...flags, forced })
      .catch(() => null)
      .then((result) => {
        running = false;
        if (result !== null) noise.learn(files, result.changed);
        lastEnd = Date.now();
        lastDuration = lastEnd - began;
        same = forced || result?.changed === true ? 0 : same + 1;
        for (const done of told) done();
        schedule();
      });
  };

  return {
    event(flags, file = '') {
      if (stopped || !Object.values(flags).some(Boolean)) return;
      const at = Date.now();
      if (!noise.has(file)) same = 0;
      if (heard.size < mostHeard) heard.add(file);
      if (pending === null) {
        pending = noFlags();
        firstAt = at;
      }
      for (const name of Object.keys(allFlags) as Array<keyof RepoFlags>) pending[name] ||= flags[name] === true;
      lastEventAt = at;
      schedule();
    },
    now() {
      if (stopped) return Promise.resolve();
      const done = new Promise<void>((resolve) => waiters.push(resolve));
      schedule();
      return done;
    },
    show(shown) {
      visible = shown;
      schedule();
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      for (const done of waiters) done();
      waiters = [];
    },
  };
}
