import type { DatabaseSync } from 'node:sqlite';
import { Draft, draftOf, draftText } from '@harness/protocol/draft';

export type Drafts = {
  load(owner: string): Draft;
  save(owner: string, draft: Draft): void;
};

export function createDrafts(db: DatabaseSync): Drafts {
  const select = db.prepare('SELECT text, data FROM drafts WHERE owner = ?');
  const upsert = db.prepare('INSERT INTO drafts (owner, text, data, saved_at) VALUES (?, ?, ?, ?) ON CONFLICT (owner) DO UPDATE SET text = excluded.text, data = excluded.data, saved_at = CASE WHEN drafts.text = excluded.text THEN drafts.saved_at ELSE excluded.saved_at END');
  return {
    load(owner) {
      const row = select.get(owner);
      if (row === undefined) return draftOf('');
      try {
        const parsed = Draft.safeParse(JSON.parse(String(row.data)));
        if (parsed.success) return parsed.data;
      } catch {}
      return draftOf(String(row.text ?? ''));
    },
    save(owner, draft) {
      upsert.run(owner, draftText(draft.parts), JSON.stringify(draft), Date.now());
    },
  };
}
