import type { DatabaseSync } from 'node:sqlite';
import type { RemoteControlView } from '@harness/protocol/remote-control';
import { callEach } from './listeners.ts';
import type { Session } from './session.ts';

type Linker = Pick<Session, 'remoteControl'>;

export type RemoteControlOptions = { db: DatabaseSync; notice(sessionId: string, text: string): void; now?: () => number };

export type RemoteControl = {
  views(): Record<string, RemoteControlView>;
  ids(): string[];
  on(sessionId: string, session: Linker, name: string | null): void;
  off(sessionId: string, session: Linker | undefined): void;
  reattach(sessionId: string, session: Linker): void;
  forget(kept: ReadonlySet<string>): void;
  message(sessionId: string, message: unknown): void;
  ended(sessionId: string): void;
  subscribe(listener: (views: Record<string, RemoteControlView>) => void): () => void;
};

const record = (value: unknown): Record<string, unknown> => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const clause = (value: string): string => value.replace(/[.\s]+$/, '');

export function reasonOf(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return clause(message.split('\n').find((line) => line.trim() !== '')?.trim() ?? '') || 'Claude Code gave no reason';
}

export function onText(name: string | null, url: string | null): string {
  const find = name === null ? 'find the Session in the Code tab of the Claude app' : `find "${name}" in the Code tab of the Claude app`;
  return url === null ? `Remote Control is on. On your phone, ${find}.` : `Remote Control is on. On your phone, ${find}, or open ${url}`;
}

export function openRemoteControl({ db, notice, now = Date.now }: RemoteControlOptions): RemoteControl {
  const stored = db.prepare('SELECT session_id, name FROM remote_control');
  const save = db.prepare('INSERT INTO remote_control (session_id, name, url, set_at) VALUES (?, ?, ?, ?) ON CONFLICT(session_id) DO UPDATE SET name = excluded.name, url = excluded.url, set_at = excluded.set_at');
  const remove = db.prepare('DELETE FROM remote_control WHERE session_id = ?');
  const views = new Map<string, RemoteControlView>();
  const steps = new Map<string, Promise<void>>();
  const listeners = new Set<(views: Record<string, RemoteControlView>) => void>();

  const all = (): Record<string, RemoteControlView> => Object.fromEntries(views);
  const show = (sessionId: string, view: RemoteControlView | null): void => {
    if (view === null) views.delete(sessionId);
    else views.set(sessionId, view);
    callEach(listeners, [all()]);
  };
  const drop = (sessionId: string): void => {
    remove.run(sessionId);
    show(sessionId, null);
  };
  const queue = (sessionId: string, step: () => Promise<void>): void => {
    const next = (steps.get(sessionId) ?? Promise.resolve()).then(step).catch(() => {});
    steps.set(sessionId, next);
    void next.then(() => steps.get(sessionId) === next && steps.delete(sessionId));
  };

  function connect(sessionId: string, session: Linker, name: string | null, restart: boolean): void {
    show(sessionId, { state: 'connecting', url: null, name, detail: null });
    queue(sessionId, async () => {
      try {
        const url = await session.remoteControl(true, name ?? undefined);
        const view = views.get(sessionId);
        if (view === undefined) return;
        save.run(sessionId, name, url, now());
        show(sessionId, { ...view, state: view.state === 'connecting' ? 'connected' : view.state, url });
        if (!restart) notice(sessionId, onText(name, url));
      } catch (error) {
        if (views.get(sessionId) === undefined) return;
        drop(sessionId);
        notice(sessionId, restart ? `Remote Control ended at the restart of the Harness: ${reasonOf(error)}.` : `Remote Control did not start: ${reasonOf(error)}.`);
      }
    });
  }

  return {
    views: all,
    ids: () => [...views.keys()],
    on: (sessionId, session, name) => connect(sessionId, session, name, false),
    off(sessionId, session) {
      const had = views.has(sessionId);
      drop(sessionId);
      if (session === undefined) {
        if (had) notice(sessionId, 'Remote Control is off.');
        return;
      }
      queue(sessionId, async () => {
        try {
          await session.remoteControl(false);
          notice(sessionId, 'Remote Control is off.');
        } catch (error) {
          notice(sessionId, `Remote Control did not stop cleanly: ${reasonOf(error)}.`);
        }
      });
    },
    reattach(sessionId, session) {
      const row = stored.all().find((item) => item.session_id === sessionId);
      if (row !== undefined) connect(sessionId, session, typeof row.name === 'string' ? row.name : null, true);
    },
    forget(kept) {
      for (const row of stored.all()) if (!kept.has(String(row.session_id))) remove.run(String(row.session_id));
    },
    message(sessionId, message) {
      const raw = record(message);
      const view = views.get(sessionId);
      if (raw.type !== 'system' || raw.subtype !== 'bridge_state' || view === undefined || view.state === 'connecting') return;
      const state = text(raw.state);
      const detail = text(raw.detail) || null;
      if (state === 'connected') {
        show(sessionId, { ...view, state: 'connected', detail: null });
        if (view.state === 'failed') notice(sessionId, 'Remote Control is connected again.');
      } else if (state === 'reconnecting') {
        show(sessionId, { ...view, state: 'reconnecting', detail });
      } else if (state === 'failed') {
        show(sessionId, { ...view, state: 'failed', detail });
        notice(sessionId, `Remote Control lost the connection${detail === null ? '' : `: ${clause(detail)}`}. Type /rc to connect again.`);
      } else if (state === 'policy_disabled') {
        drop(sessionId);
        notice(sessionId, `Remote Control stopped${detail === null ? '' : `: ${clause(detail)}`}.`);
      }
    },
    ended(sessionId) {
      if (!views.has(sessionId)) return;
      drop(sessionId);
      notice(sessionId, 'Remote Control ended, because the Session stopped.');
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
