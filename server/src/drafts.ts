import type { DatabaseSync } from 'node:sqlite';
import { Draft, draftOf, draftText, type DraftBy } from '@harness/protocol/draft';

export type Drafts = {
  load(owner: string): Draft;
  save(owner: string, draft: Draft, by?: DraftBy): void;
  saveLate(owner: string, draft: Draft, age: number, by?: DraftBy): boolean;
};

export function createDrafts(db: DatabaseSync): Drafts {
  const select = db.prepare('SELECT text, data, saved_at FROM drafts WHERE owner = ?');
  const upsert = db.prepare('INSERT INTO drafts (owner, text, data, saved_at) VALUES (?, ?, ?, ?) ON CONFLICT (owner) DO UPDATE SET text = excluded.text, data = excluded.data, saved_at = CASE WHEN drafts.text = excluded.text THEN drafts.saved_at ELSE excluded.saved_at END');
  const load = (owner: string): Draft => {
    const row = select.get(owner);
    if (row === undefined) return draftOf('');
    try {
      const parsed = Draft.safeParse(JSON.parse(String(row.data)));
      if (parsed.success) return parsed.data;
    } catch {}
    return draftOf(String(row.text ?? ''));
  };
  const writers = new Map<string, DraftBy>();
  const wrote = (owner: string, by: DraftBy | undefined): void => void (by === undefined ? writers.delete(owner) : writers.set(owner, by));
  return {
    load,
    save(owner, draft, by) {
      const last = writers.get(owner);
      if (last !== undefined && last.page === by?.page && last.n > by.n) return;
      wrote(owner, by);
      upsert.run(owner, draftText(draft.parts), JSON.stringify(draft), Date.now());
    },
    saveLate(owner, draft, age, by) {
      const at = Date.now() - age;
      const row = select.get(owner);
      const empty = load(owner).parts.every((part) => part.kind === 'text' && part.text.trim() === '');
      const own = by !== undefined && writers.get(owner)?.page === by.page;
      if (!empty && !own && Number(row?.saved_at ?? 0) > at) return row?.text === draftText(draft.parts);
      wrote(owner, by);
      upsert.run(owner, draftText(draft.parts), JSON.stringify(draft), at);
      return true;
    },
  };
}
