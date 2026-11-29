import { callEach } from './listeners.ts';
import type { TurnRecords } from './turn-records.ts';

export type Cuts = {
  add(sessionId: string, cutAt: number): void;
  clear(sessionId: string): void;
  at(sessionId: string): number | null;
  all(): Record<string, number>;
  subscribe(listener: (cuts: Record<string, number>) => void): () => void;
};

export function createCuts(records: Pick<TurnRecords, 'cut'>): Cuts {
  const cuts = new Map<string, number>();
  const listeners = new Set<(cuts: Record<string, number>) => void>();
  const all = (): Record<string, number> => Object.fromEntries(cuts);
  const changed = (): void => callEach(listeners, [all()]);
  return {
    add(sessionId, cutAt) {
      records.cut(sessionId);
      cuts.set(sessionId, cutAt);
      changed();
    },
    clear(sessionId) {
      if (cuts.delete(sessionId)) changed();
    },
    at: (sessionId) => cuts.get(sessionId) ?? null,
    all,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
