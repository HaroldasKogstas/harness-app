import type { DatabaseSync } from 'node:sqlite';
import type { LaunchOptions } from '@harness/protocol/launch';
import { callEach } from './listeners.ts';
import { newerChoice, type NewSessions } from './new-sessions.ts';

export type StoredLaunch = { options: LaunchOptions; savedAt: number | null };

export type LaunchStore = {
  get(sessionId: string): LaunchOptions | null;
  row(sessionId: string): StoredLaunch | null;
  save(sessionId: string, options: LaunchOptions): void;
  subscribe(listener: (sessionId: string) => void): () => void;
};

export function openLaunchStore(db: DatabaseSync, now: () => number = Date.now): LaunchStore {
  const select = db.prepare('SELECT options, saved_at FROM session_launch WHERE session_id = ?');
  const upsert = db.prepare('INSERT INTO session_launch (session_id, options, saved_at) VALUES (?, ?, ?) ON CONFLICT (session_id) DO UPDATE SET options = excluded.options, saved_at = excluded.saved_at');
  const listeners = new Set<(sessionId: string) => void>();
  const row = (sessionId: string): StoredLaunch | null => {
    const found = select.get(sessionId);
    if (found === undefined) return null;
    try {
      return { options: JSON.parse(String(found.options)) as LaunchOptions, savedAt: typeof found.saved_at === 'number' ? found.saved_at : null };
    } catch {
      return null;
    }
  };
  return {
    get: (sessionId) => row(sessionId)?.options ?? null,
    row,
    save(sessionId, options) {
      upsert.run(sessionId, JSON.stringify(options), now());
      callEach(listeners, [sessionId]);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export function sessionLaunch(launches: Pick<LaunchStore, 'row'>, newSessions: Pick<NewSessions, 'resumeLaunch' | 'lastReply'>, sessionId: string): LaunchOptions {
  const stored = launches.row(sessionId);
  if (stored === null) return newSessions.resumeLaunch(sessionId);
  return { ...stored.options, ...newerChoice({ ...stored.options, savedAt: stored.savedAt }, newSessions.lastReply(sessionId)) };
}
