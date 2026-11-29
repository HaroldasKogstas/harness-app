import type { DatabaseSync, SQLOutputValue } from 'node:sqlite';
import { z } from 'zod';
import { DraftPart } from '@harness/protocol/draft';

export type SentPrompts = {
  record(sessionId: string, uuid: string, parts?: readonly DraftPart[]): void;
  parts(sessionId: string, uuid: string): DraftPart[] | null;
  of(sessionId: string): ReadonlySet<string>;
  last(sessionId: string): { uuid: string; parts: DraftPart[] } | null;
  all(): ReadonlySet<string>;
};

const uuids = (rows: Record<string, SQLOutputValue>[]): Set<string> => new Set(rows.map((row) => String(row.uuid)));

export function createSentPrompts(db: DatabaseSync): SentPrompts {
  const insert = db.prepare('INSERT INTO sent_prompts (session_id, uuid, sent_at, data) VALUES (?, ?, ?, ?) ON CONFLICT (session_id, uuid) DO UPDATE SET sent_at = excluded.sent_at, data = excluded.data');
  const selectParts = db.prepare('SELECT data FROM sent_prompts WHERE session_id = ? AND uuid = ?');
  const selectSession = db.prepare('SELECT uuid FROM sent_prompts WHERE session_id = ?');
  const selectAll = db.prepare('SELECT uuid FROM sent_prompts');
  const selectLast = db.prepare('SELECT uuid, data FROM sent_prompts WHERE session_id = ? ORDER BY sent_at DESC, rowid DESC LIMIT 1');
  return {
    record(sessionId, uuid, parts) {
      insert.run(sessionId, uuid, Date.now(), parts === undefined ? null : JSON.stringify(parts));
    },
    parts(sessionId, uuid) {
      const data = selectParts.get(sessionId, uuid)?.data;
      if (typeof data !== 'string') return null;
      const parsed = z.array(DraftPart).safeParse(JSON.parse(data));
      return parsed.success ? parsed.data : null;
    },
    of: (sessionId) => uuids(selectSession.all(sessionId)),
    last(sessionId) {
      const row = selectLast.get(sessionId);
      if (row === undefined || typeof row.data !== 'string') return null;
      const parsed = z.array(DraftPart).safeParse(JSON.parse(row.data));
      return parsed.success ? { uuid: String(row.uuid), parts: parsed.data } : null;
    },
    all: () => uuids(selectAll.all()),
  };
}
