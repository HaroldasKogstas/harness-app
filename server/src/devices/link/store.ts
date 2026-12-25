import type { DatabaseSync } from 'node:sqlite';
import { PeerSession } from '@harness/protocol/devices';
import type { SessionState } from '@harness/protocol/sessions';
import { newestFirst, promptLimit, sessionLimit, type PromptEntry } from './messages.ts';

export type PeerPrompt = { deviceId: string; kind: 'sent' | 'unsent'; text: string; at: number; remoteSession: string | null };

export type PeerStore = {
  sessions(deviceId: string): PeerSession[];
  session(deviceId: string, sessionId: string): PeerSession | undefined;
  count(deviceId: string): number;
  states(deviceId: string): Record<string, SessionState>;
  putSessions(deviceId: string, change: { full: boolean; sessions: PeerSession[]; removed: string[]; states: Record<string, SessionState> }, at: number): void;
  clearStates(deviceId: string): void;
  clearSessions(deviceId: string): void;
  viewers(deviceId: string): ReadonlySet<string>;
  putViewers(deviceId: string, viewers: readonly string[], at: number): void;
  putPrompts(deviceId: string, change: { full: boolean; entries: PromptEntry[]; removed: string[] }): void;
  clearPrompts(deviceId?: string): void;
  prompts(): PeerPrompt[];
  devices(): string[];
};

const viewersRow = '';

export function openPeerStore(db: DatabaseSync): PeerStore {
  const selectSessions = db.prepare('SELECT remote_session, data FROM peer_sessions WHERE device_id = ?');
  const upsertSession = db.prepare('INSERT INTO peer_sessions (device_id, remote_session, data, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT (device_id, remote_session) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at');
  const deleteSession = db.prepare('DELETE FROM peer_sessions WHERE device_id = ? AND remote_session = ?');
  const deleteSessions = db.prepare('DELETE FROM peer_sessions WHERE device_id = ?');
  const replaceSessions = db.prepare('DELETE FROM peer_sessions WHERE device_id = ? AND remote_session <> ?');
  const selectViewers = db.prepare('SELECT data FROM peer_sessions WHERE device_id = ? AND remote_session = ?');
  const upsertPrompt = db.prepare(
    'INSERT INTO peer_prompts (device_id, entry_id, kind, text, at, remote_session, project) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (device_id, entry_id) DO UPDATE SET kind = excluded.kind, text = excluded.text, at = excluded.at, remote_session = excluded.remote_session, project = excluded.project',
  );
  const deletePrompt = db.prepare('DELETE FROM peer_prompts WHERE device_id = ? AND entry_id = ?');
  const deletePrompts = db.prepare('DELETE FROM peer_prompts WHERE device_id = ?');
  const deleteAllPrompts = db.prepare('DELETE FROM peer_prompts');
  const prunePrompts = db.prepare('DELETE FROM peer_prompts WHERE device_id = ? AND entry_id NOT IN (SELECT entry_id FROM peer_prompts WHERE device_id = ? ORDER BY at DESC LIMIT ?)');
  const selectPrompts = db.prepare('SELECT device_id, kind, text, at, remote_session FROM peer_prompts');
  const selectDevices = db.prepare('SELECT DISTINCT device_id FROM peer_sessions UNION SELECT DISTINCT device_id FROM peer_prompts');
  const cache = new Map<string, Map<string, PeerSession>>();
  const live = new Map<string, Map<string, SessionState>>();
  const viewers = new Map<string, ReadonlySet<string>>();

  const inTransaction = (work: () => void): void => {
    db.exec('BEGIN');
    try {
      work();
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  };

  const sessionsOf = (deviceId: string): Map<string, PeerSession> => {
    const known = cache.get(deviceId);
    if (known !== undefined) return known;
    const loaded = new Map<string, PeerSession>();
    for (const row of selectSessions.all(deviceId)) {
      try {
        const parsed = PeerSession.safeParse(JSON.parse(String(row.data)));
        if (parsed.success) loaded.set(parsed.data.sessionId, parsed.data);
      } catch {}
    }
    cache.set(deviceId, loaded);
    return loaded;
  };

  return {
    sessions: (deviceId) => [...sessionsOf(deviceId).values()].sort(newestFirst),
    session: (deviceId, sessionId) => sessionsOf(deviceId).get(sessionId),
    count: (deviceId) => sessionsOf(deviceId).size,
    states: (deviceId) => Object.fromEntries(live.get(deviceId) ?? []),
    putSessions(deviceId, change, at) {
      const known = sessionsOf(deviceId);
      const states = change.full ? new Map<string, SessionState>() : (live.get(deviceId) ?? new Map<string, SessionState>());
      inTransaction(() => {
        if (change.full) {
          replaceSessions.run(deviceId, viewersRow);
          known.clear();
        }
        for (const session of change.sessions) {
          upsertSession.run(deviceId, session.sessionId, JSON.stringify(session), at);
          known.set(session.sessionId, session);
        }
        for (const sessionId of change.removed) {
          deleteSession.run(deviceId, sessionId);
          known.delete(sessionId);
          states.delete(sessionId);
        }
        if (known.size > sessionLimit) {
          for (const old of [...known.values()].sort(newestFirst).slice(sessionLimit)) {
            deleteSession.run(deviceId, old.sessionId);
            known.delete(old.sessionId);
            states.delete(old.sessionId);
          }
        }
      });
      for (const [sessionId, state] of Object.entries(change.states)) if (known.has(sessionId)) states.set(sessionId, state);
      live.set(deviceId, states);
    },
    clearStates(deviceId) {
      live.delete(deviceId);
    },
    clearSessions(deviceId) {
      deleteSessions.run(deviceId);
      cache.delete(deviceId);
      live.delete(deviceId);
      viewers.delete(deviceId);
    },
    viewers(deviceId) {
      const known = viewers.get(deviceId) ?? new Set(JSON.parse(String(selectViewers.get(deviceId, viewersRow)?.data ?? '[]')) as string[]);
      viewers.set(deviceId, known);
      return known;
    },
    putViewers(deviceId, list, at) {
      upsertSession.run(deviceId, viewersRow, JSON.stringify(list), at);
      viewers.set(deviceId, new Set(list));
    },
    putPrompts(deviceId, change) {
      inTransaction(() => {
        if (change.full) deletePrompts.run(deviceId);
        for (const entry of change.entries) upsertPrompt.run(deviceId, entry.id, entry.kind, entry.text, entry.at, entry.remoteSession, entry.project);
        for (const id of change.removed) deletePrompt.run(deviceId, id);
        prunePrompts.run(deviceId, deviceId, promptLimit);
      });
    },
    clearPrompts(deviceId) {
      if (deviceId === undefined) deleteAllPrompts.run();
      else deletePrompts.run(deviceId);
    },
    prompts: () =>
      selectPrompts.all().map((row) => ({
        deviceId: String(row.device_id),
        kind: row.kind === 'sent' ? 'sent' : 'unsent',
        text: String(row.text),
        at: Number(row.at),
        remoteSession: row.remote_session === null ? null : String(row.remote_session),
      })),
    devices: () => selectDevices.all().map((row) => String(row.device_id)),
  };
}
