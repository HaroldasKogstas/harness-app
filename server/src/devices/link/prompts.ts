import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { DraftPart, draftText } from '@harness/protocol/draft';
import { promptLimit, textLimit, type PromptEntry } from './messages.ts';

export type PromptChange = { entries: PromptEntry[]; removed: string[]; cursor: number };

export type PromptSource = { since(cursor: number | null, now: number): PromptChange };

const partsOf = (data: unknown): DraftPart[] => {
  try {
    return z.array(DraftPart).catch([]).parse(typeof data === 'string' ? JSON.parse(data) : []);
  } catch {
    return [];
  }
};

const fits = (text: string): boolean => text.trim() !== '' && text.length <= textLimit;

const shortId = (value: unknown): string | null => {
  const text = value === null || value === undefined ? '' : String(value);
  return /^[A-Za-z0-9_-]{1,100}$/.test(text) ? text : null;
};

export function createPromptSource(db: DatabaseSync, projectOf: (sessionId: string) => string | null): PromptSource {
  const sent = db.prepare('SELECT session_id, uuid, sent_at, data FROM sent_prompts WHERE data IS NOT NULL AND sent_at > ? AND sent_at <= ?');
  const unsent = db.prepare('SELECT id, project, session_id, time, parts FROM unsent_drafts WHERE time > ? AND time <= ?');
  const drafts = db.prepare('SELECT owner, text, saved_at FROM drafts WHERE saved_at > ? AND saved_at <= ?');
  const oldDrafts = db.prepare('SELECT owner, text, saved_at FROM drafts WHERE saved_at IS NULL');
  return {
    since(cursor, now) {
      const upTo = now - 1;
      const from = cursor ?? -1;
      const entries: PromptEntry[] = [];
      const removed: string[] = [];
      for (const row of sent.all(from, upTo)) {
        const text = draftText(partsOf(row.data));
        const sessionId = shortId(row.session_id);
        if (fits(text)) entries.push({ id: `sent:${String(row.session_id)}:${String(row.uuid)}`, kind: 'sent', text, at: Number(row.sent_at), remoteSession: sessionId, project: sessionId === null ? null : projectOf(sessionId) });
      }
      for (const row of unsent.all(from, upTo)) {
        const text = draftText(partsOf(row.parts));
        if (fits(text)) entries.push({ id: `unsent:${String(row.id)}`, kind: 'unsent', text, at: Number(row.time), remoteSession: shortId(row.session_id), project: row.project === null ? null : String(row.project) });
      }
      const draftRows = [...drafts.all(from, upTo), ...(cursor === null ? oldDrafts.all() : [])];
      for (const row of draftRows) {
        const owner = String(row.owner);
        const id = `draft:${owner}`;
        const text = String(row.text ?? '');
        const sessionId = owner.startsWith('tab:') ? null : shortId(owner);
        if (fits(text)) entries.push({ id, kind: 'unsent', text, at: Number(row.saved_at ?? 0), remoteSession: sessionId, project: sessionId === null ? null : projectOf(sessionId) });
        else if (cursor !== null) removed.push(id);
      }
      entries.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      return { entries: entries.slice(-promptLimit), removed, cursor: Math.max(from, upTo) };
    },
  };
}
