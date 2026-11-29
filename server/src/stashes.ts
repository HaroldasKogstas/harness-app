import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { DraftPart, draftText } from '@harness/protocol/draft';
import type { History } from './history/history.ts';

export type Stashes = {
  load(owner: string): DraftPart[] | null;
  put(owner: string, parts: readonly DraftPart[], project: string | null, sessionId: string | null): void;
  take(owner: string): DraftPart[] | null;
};

export function createStashes(db: DatabaseSync, history: Pick<History, 'unsent'>): Stashes {
  const select = db.prepare('SELECT parts FROM stashes WHERE owner = ?');
  const upsert = db.prepare('INSERT INTO stashes (owner, parts) VALUES (?, ?) ON CONFLICT (owner) DO UPDATE SET parts = excluded.parts');
  const remove = db.prepare('DELETE FROM stashes WHERE owner = ?');
  const load = (owner: string): DraftPart[] | null => {
    const row = select.get(owner);
    if (row === undefined) return null;
    const parsed = z.array(DraftPart).safeParse(JSON.parse(String(row.parts)));
    return parsed.success ? parsed.data : null;
  };
  return {
    load,
    put(owner, parts, project, sessionId) {
      const old = load(owner);
      if (old !== null && project !== null && draftText(old).trim() !== '') history.unsent(project, sessionId, old);
      upsert.run(owner, JSON.stringify(parts));
    },
    take(owner) {
      const parts = load(owner);
      remove.run(owner);
      return parts;
    },
  };
}
