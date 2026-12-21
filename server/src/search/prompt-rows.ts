import type { DatabaseSync } from 'node:sqlite';

export type PromptText = { session: string; uuid: string; text: string };

const all = "SELECT session, uuid, block, text FROM search WHERE kind = 'prompt' ORDER BY rowid";

const ofSession =
  "SELECT s.session, s.uuid, s.block, s.text FROM files f CROSS JOIN keys k CROSS JOIN search s WHERE k.file = f.id AND s.rowid = k.row AND f.session = ? AND s.kind = 'prompt' ORDER BY s.rowid";

export function promptRows(db: DatabaseSync, sessions: readonly string[] | null): PromptText[] {
  const rows = sessions === null ? db.prepare(all).all() : sessions.flatMap((session) => db.prepare(ofSession).all(session));
  const found = new Map<string, { session: string; uuid: string; text: string; block: number }>();
  for (const row of rows) {
    const session = String(row.session);
    const uuid = String(row.uuid);
    const block = Number(row.block);
    const key = `${session} ${uuid}`;
    const known = found.get(key);
    if (known === undefined) found.set(key, { session, uuid, text: String(row.text), block });
    else {
      known.text += known.block === block ? String(row.text) : `\n${String(row.text)}`;
      known.block = block;
    }
  }
  return [...found.values()].map(({ session, uuid, text }) => ({ session, uuid, text }));
}
