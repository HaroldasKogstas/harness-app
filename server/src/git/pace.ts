import type { RepoChange } from '@harness/extension-api';

export type RepoFlags = Omit<RepoChange, 'forced'>;

export type Pace = { event(flags: Partial<RepoFlags>): void; now(): Promise<void>; show(visible: boolean): void; stop(): void };

export const paceMs = { quiet: 300, first: 2000, gap: 2000, most: 60_000 };

const sameBeforeDoubling = 3;

const noFlags = (): RepoFlags => ({ tree: false, index: false, head: false, refs: false, state: false });

const allFlags: RepoFlags = { tree: true, index: true, head: true, refs: true, state: true };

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
    pending = null;
    running = true;
    const began = Date.now();
    void refresh({ ...flags, forced })
      .catch(() => ({ changed: false }))
      .then((result) => {
        running = false;
        lastEnd = Date.now();
        lastDuration = lastEnd - began;
        same = forced || result.changed ? 0 : same + 1;
        for (const done of told) done();
        schedule();
      });
  };

  return {
    event(flags) {
      if (stopped || !Object.values(flags).some(Boolean)) return;
      const at = Date.now();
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
