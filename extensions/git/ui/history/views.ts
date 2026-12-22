import { useEffect, useState, useSyncExternalStore } from 'react';
import type { GitUi } from '../Page.tsx';

export type FileViewState =
  | { id: number; repo: string; kind: 'blame'; path: string; rev: string }
  | { id: number; repo: string; kind: 'history'; path: string; from: string | null; lines: readonly [number, number] | null; folder: boolean };

type Opened = Omit<Extract<FileViewState, { kind: 'blame' }>, 'id'> | Omit<Extract<FileViewState, { kind: 'history' }>, 'id'>;

let stack: readonly FileViewState[] = [];
let serial = 0;
const listeners = new Set<() => void>();

const tell = (): void => {
  for (const listener of listeners) listener();
};

export function openFileView(view: Opened): void {
  stack = [...stack, { ...view, id: ++serial } as FileViewState];
  tell();
}

export function closeFileView(): void {
  if (stack.length === 0) return;
  stack = stack.slice(0, -1);
  tell();
}

export function closeFileViews(): void {
  if (stack.length === 0) return;
  stack = [];
  tell();
}

export function fileViewOpen(): boolean {
  return stack.length > 0;
}

export function useFileViews(): readonly FileViewState[] {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => stack,
  );
}

export function useJob(api: GitUi, start: () => Promise<{ job: string }>, key: string): { job: string | null; error: string | null; again(): void } {
  const [state, setState] = useState<{ key: string; job: string | null; error: string | null }>({ key: '', job: null, error: null });
  const [round, setRound] = useState(0);
  const full = `${key}|${round}`;
  useEffect(() => {
    let live = true;
    let job: string | null = null;
    setState({ key: full, job: null, error: null });
    start().then(
      (started) => {
        job = started.job;
        if (live) setState({ key: full, job: started.job, error: null });
        else void api.call('cancelJob', { job: started.job });
      },
      (error: unknown) => live && setState({ key: full, job: null, error: error instanceof Error ? error.message : String(error) }),
    );
    return () => {
      live = false;
      if (job !== null) void api.call('cancelJob', { job });
    };
  }, [full]);
  const shown = state.key === full ? state : { job: null, error: null };
  return { job: shown.job, error: shown.error, again: () => setRound((count) => count + 1) };
}

export const baseOf = (file: string): string => file.split('/').at(-1) || file || 'the Repo';

export function ageOf(time: number, range: { oldest: number; newest: number }): number {
  const span = range.newest - range.oldest;
  return span <= 0 ? 1 : Math.max(0, Math.min(1, (time - range.oldest) / span));
}

export function timeRange(times: Iterable<number>): { oldest: number; newest: number } {
  let oldest = Infinity;
  let newest = -Infinity;
  for (const time of times) {
    if (time <= 0) continue;
    oldest = Math.min(oldest, time);
    newest = Math.max(newest, time);
  }
  return oldest === Infinity ? { oldest: 0, newest: 0 } : { oldest, newest };
}
