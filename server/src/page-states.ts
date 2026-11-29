import type { DatabaseSync } from 'node:sqlite';
import type { PageStates } from '@harness/extension-api';

export function createPageStates(db: DatabaseSync): PageStates {
  const select = db.prepare('SELECT state FROM page_states WHERE page = ?');
  const upsert = db.prepare('INSERT INTO page_states (page, state) VALUES (?, ?) ON CONFLICT (page) DO UPDATE SET state = excluded.state');
  return {
    async get(page) {
      const row = select.get(page);
      return row === undefined ? null : (JSON.parse(String(row.state)) as unknown);
    },
    async set(page, state) {
      upsert.run(page, JSON.stringify(state));
    },
  };
}
