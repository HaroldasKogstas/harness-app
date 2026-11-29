import type { DatabaseSync } from 'node:sqlite';
import type { PaneState } from '@harness/protocol';
import { callEach } from './listeners.ts';

export type Panes = {
  all(): Record<string, PaneState>;
  change(sessionId: string, change: Partial<PaneState>): void;
  moved(moves: ReadonlyArray<{ from: string; to: string }>): void;
  subscribe(listener: (sessionId: string, state: PaneState) => void): () => void;
};

type Row = { session_id: string; pane: string | null; width: number | null; fill: number; states: string };

const empty: PaneState = { pane: null, width: null, fill: false, states: {} };

function statesOf(text: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function openPanes(db: DatabaseSync): Panes {
  const rows = db.prepare('SELECT session_id, pane, width, fill, states FROM session_panes').all() as Row[];
  const panes = new Map(rows.map((row) => [row.session_id, { pane: row.pane, width: row.width, fill: row.fill === 1, states: statesOf(row.states) }]));
  const listeners = new Set<(sessionId: string, state: PaneState) => void>();
  const upsert = db.prepare(
    'INSERT INTO session_panes (session_id, pane, width, fill, states) VALUES (?, ?, ?, ?, ?) ON CONFLICT (session_id) DO UPDATE SET pane = excluded.pane, width = excluded.width, fill = excluded.fill, states = excluded.states',
  );
  return {
    all: () => Object.fromEntries(panes),
    change(sessionId, change) {
      const state = { ...empty, ...panes.get(sessionId), ...change };
      panes.set(sessionId, state);
      upsert.run(sessionId, state.pane, state.width, state.fill ? 1 : 0, JSON.stringify(state.states));
      callEach(listeners, [sessionId, state]);
    },
    moved(moves) {
      for (const { from, to } of moves) {
        const state = panes.get(from);
        if (state === undefined) continue;
        panes.delete(from);
        panes.set(to, state);
        callEach(listeners, [from, empty]);
        callEach(listeners, [to, state]);
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
