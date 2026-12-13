import type { DatabaseSync } from 'node:sqlite';
import { CompactWindow, compactWindowOf, type CompactView } from '@harness/protocol/compact';
import type { Context } from './context.ts';
import { callEach } from './listeners.ts';

type Options = {
  db: DatabaseSync;
  context: Pick<Context, 'reported' | 'forget' | 'subscribe'>;
  global(): CompactWindow;
  engine(sessionId: string): { compactStart(): CompactWindow | null } | undefined;
  running(): readonly string[];
  held(sessionId: string): boolean;
  retire(sessionId: string): void;
  unretire(sessionId: string): void;
};

export const compactFlag = (value: CompactWindow): { autoCompactWindow: number } => ({ autoCompactWindow: value }) as unknown as { autoCompactWindow: number };

export function startedCompact(command: readonly string[]): CompactWindow {
  for (const [index, part] of command.entries()) {
    const text = part === '--settings' ? command[index + 1] : part.startsWith('--settings=') ? part.slice('--settings='.length) : undefined;
    if (text === undefined) continue;
    try {
      const parsed = CompactWindow.safeParse((JSON.parse(text) as { autoCompactWindow?: unknown }).autoCompactWindow);
      if (parsed.success) return parsed.data;
    } catch {}
  }
  return 'auto';
}

export type CompactWindows = {
  own(sessionId: string): CompactWindow | null;
  of(sessionId: string): CompactWindow;
  view(sessionId: string): CompactView;
  set(sessionId: string, value: CompactWindow | null): void;
  settle(sessionId: string): void;
  globalChanged(): void;
  subscribe(listener: (sessionId: string, view: CompactView) => void): () => void;
};

export function openCompactWindows({ db, context, global, engine, running, held, retire, unretire }: Options): CompactWindows {
  const select = db.prepare('SELECT value FROM compact_windows WHERE session_id = ?');
  const upsert = db.prepare('INSERT INTO compact_windows (session_id, value) VALUES (?, ?) ON CONFLICT (session_id) DO UPDATE SET value = excluded.value');
  const remove = db.prepare('DELETE FROM compact_windows WHERE session_id = ?');
  const owners = db.prepare('SELECT session_id FROM compact_windows');
  const listeners = new Set<(sessionId: string, view: CompactView) => void>();
  const sent = new Map<string, string>();
  const pending = new Set<string>();
  let lastGlobal = JSON.stringify(global());

  function own(sessionId: string): CompactWindow | null {
    const row = select.get(sessionId) as { value: string } | undefined;
    if (row === undefined) return null;
    const parsed = CompactWindow.safeParse(row.value === 'auto' ? 'auto' : Number(row.value));
    return parsed.success ? parsed.data : null;
  }

  const of = (sessionId: string): CompactWindow => compactWindowOf(own(sessionId), global());
  const startOf = (sessionId: string): CompactWindow | null => engine(sessionId)?.compactStart() ?? null;

  function view(sessionId: string): CompactView {
    const reported = context.reported(sessionId);
    const start = startOf(sessionId);
    return { own: own(sessionId), point: reported?.point ?? null, window: reported?.window ?? null, engine: start, held: start !== null && start !== of(sessionId) && held(sessionId) };
  }

  function emit(sessionId: string): void {
    const next = view(sessionId);
    const text = JSON.stringify(next);
    if (sent.get(sessionId) === text) return;
    sent.set(sessionId, text);
    callEach(listeners, [sessionId, next]);
  }

  function settle(sessionId: string): void {
    const start = startOf(sessionId);
    const differs = start !== null && start !== of(sessionId);
    if (differs && !held(sessionId)) retire(sessionId);
    else unretire(sessionId);
    if (differs) pending.add(sessionId);
    else if (pending.delete(sessionId) && start === null) context.forget((id) => id === sessionId);
    emit(sessionId);
  }

  context.subscribe(emit);

  return {
    own,
    of,
    view,
    set(sessionId, value) {
      if (value === null) remove.run(sessionId);
      else upsert.run(sessionId, String(value));
      if (startOf(sessionId) === null) context.forget((id) => id === sessionId);
      settle(sessionId);
    },
    settle,
    globalChanged() {
      const now = JSON.stringify(global());
      if (now === lastGlobal) return;
      lastGlobal = now;
      const owned = new Set((owners.all() as Array<{ session_id: string }>).map((row) => row.session_id));
      const live = new Set(running());
      context.forget((id) => !owned.has(id) && !live.has(id));
      for (const sessionId of live) if (!owned.has(sessionId)) settle(sessionId);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
