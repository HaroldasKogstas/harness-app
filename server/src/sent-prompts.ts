import type { DatabaseSync, SQLOutputValue } from 'node:sqlite';
import { z } from 'zod';
import { DraftPart } from '@harness/protocol/draft';

export type SentPrompts = {
  record(sessionId: string, uuid: string, parts?: readonly DraftPart[]): void;
  copied(sessionId: string, uuids: readonly string[]): void;
  takenBack(sessionId: string, uuid: string): void;
  parts(sessionId: string, uuid: string): DraftPart[] | null;
  of(sessionId: string): ReadonlySet<string>;
  last(sessionId: string): { uuid: string; parts: DraftPart[]; at: number } | null;
  all(): ReadonlySet<string>;
};

const clockSlackMs = 1000;

function heldIn(line: string, prompt: { at: number; text: string }): boolean {
  if (!line.includes('"queue-operation"') || !line.includes('"enqueue"')) return false;
  try {
    const { timestamp, content } = JSON.parse(line) as { timestamp?: unknown; content?: unknown };
    const text = typeof content === 'string' ? content : JSON.stringify(content ?? '');
    return Date.parse(String(timestamp)) >= prompt.at - clockSlackMs && (prompt.text === '' ? !text.trimStart().startsWith('<') : text.includes(prompt.text));
  } catch {
    return false;
  }
}

export function reachedEngine(transcript: string, prompt: { uuid: string; at: number; text: string }): boolean {
  if (['uuid', 'source_uuid', 'commandUuid'].some((key) => transcript.includes(`"${key}":"${prompt.uuid}"`))) return true;
  return transcript.split('\n').some((line) => heldIn(line, prompt));
}

const uuids = (rows: Record<string, SQLOutputValue>[]): Set<string> => new Set(rows.map((row) => String(row.uuid)));

export function createSentPrompts(db: DatabaseSync): SentPrompts {
  const insert = db.prepare('INSERT INTO sent_prompts (session_id, uuid, sent_at, data) VALUES (?, ?, ?, ?) ON CONFLICT (session_id, uuid) DO UPDATE SET sent_at = excluded.sent_at, data = excluded.data');
  const insertCopies = db.prepare('INSERT INTO sent_prompts (session_id, uuid, sent_at, data) SELECT ?, value, 0, NULL FROM json_each(?) WHERE true ON CONFLICT DO NOTHING');
  const emptied = db.prepare('UPDATE sent_prompts SET data = NULL, sent_at = 0 WHERE session_id = ? AND uuid = ?');
  const selectParts = db.prepare('SELECT data FROM sent_prompts WHERE session_id = ? AND uuid = ?');
  const selectSession = db.prepare('WITH RECURSIVE sources(id) AS (SELECT ? UNION SELECT source FROM fork_links JOIN sources ON fork_links.session_id = sources.id) SELECT uuid FROM sent_prompts WHERE session_id IN (SELECT id FROM sources)');
  const selectAll = db.prepare('SELECT uuid FROM sent_prompts');
  const selectLast = db.prepare('SELECT uuid, data, sent_at FROM sent_prompts WHERE session_id = ? ORDER BY sent_at DESC, rowid DESC LIMIT 1');
  return {
    record(sessionId, uuid, parts) {
      insert.run(sessionId, uuid, Date.now(), parts === undefined ? null : JSON.stringify(parts));
    },
    copied: (sessionId, copies) => void insertCopies.run(sessionId, JSON.stringify(copies)),
    takenBack: (sessionId, uuid) => void emptied.run(sessionId, uuid),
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
      return parsed.success ? { uuid: String(row.uuid), parts: parsed.data, at: Number(row.sent_at) } : null;
    },
    all: () => uuids(selectAll.all()),
  };
}
