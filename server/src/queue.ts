import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { DraftPart } from '@harness/protocol/draft';

export type Queued = { uuid: string; parts: DraftPart[]; held: boolean; later: boolean };

export type QueueStore = {
  add(sessionId: string, parts: readonly DraftPart[], later: boolean, id?: string): Queued;
  list(sessionId: string): Queued[];
  hold(uuid: string, held: boolean): void;
  remove(uuid: string): void;
  move(sessionId: string, order: readonly string[]): void;
  sessions(): string[];
  find(uuid: string): (Queued & { sessionId: string }) | null;
};

export function createQueueStore(db: DatabaseSync): QueueStore {
  const insert = db.prepare('INSERT INTO queued_prompts (uuid, session_id, position, parts, held, later) VALUES (?, ?, ?, ?, 0, ?)');
  const last = db.prepare('SELECT MAX(position) AS position FROM queued_prompts WHERE session_id = ?');
  const select = db.prepare('SELECT uuid, parts, held, later FROM queued_prompts WHERE session_id = ? ORDER BY position');
  const setHeld = db.prepare('UPDATE queued_prompts SET held = ? WHERE uuid = ?');
  const setPosition = db.prepare('UPDATE queued_prompts SET position = ? WHERE uuid = ? AND session_id = ?');
  const remove = db.prepare('DELETE FROM queued_prompts WHERE uuid = ?');
  const sessions = db.prepare('SELECT DISTINCT session_id FROM queued_prompts ORDER BY session_id');
  const owner = db.prepare('SELECT session_id FROM queued_prompts WHERE uuid = ?');
  return {
    add(sessionId, parts, later, id) {
      const uuid = id ?? randomUUID();
      const position = Number(last.get(sessionId)?.position ?? -1) + 1;
      insert.run(uuid, sessionId, position, JSON.stringify(parts), later ? 1 : 0);
      return { uuid, parts: [...parts], held: false, later };
    },
    list: (sessionId) =>
      select.all(sessionId).map((row) => ({
        uuid: String(row.uuid),
        parts: z.array(DraftPart).catch([]).parse(JSON.parse(String(row.parts))),
        held: row.held === 1,
        later: row.later === 1,
      })),
    hold: (uuid, held) => void setHeld.run(held ? 1 : 0, uuid),
    remove: (uuid) => void remove.run(uuid),
    move(sessionId, order) {
      order.forEach((uuid, position) => setPosition.run(position, uuid, sessionId));
    },
    sessions: () => sessions.all().map((row) => String(row.session_id)),
    find(uuid) {
      const sessionId = owner.get(uuid)?.session_id;
      if (sessionId === undefined) return null;
      const item = this.list(String(sessionId)).find((each) => each.uuid === uuid);
      return item === undefined ? null : { ...item, sessionId: String(sessionId) };
    },
  };
}
