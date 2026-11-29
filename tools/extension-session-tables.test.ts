import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from 'vitest';
import type { ServerDefinition } from '@harness/extension-api';
import { createDeletes, keptDays, type DeletesOptions } from '../server/src/deletes.ts';
import { openExtensionStores } from '../server/src/extension-stores.ts';
import { migrations } from '../server/src/migrations.ts';
import { addSessionTables, moveSessionRows } from '../server/src/side-store.ts';

const root = path.join(import.meta.dirname, '..', 'extensions');
const names = fs.readdirSync(root).filter((name) => fs.existsSync(path.join(root, name, 'server.ts')));

async function store(): Promise<{ db: DatabaseSync; definitions: Map<string, ServerDefinition> }> {
  const db = new DatabaseSync(':memory:');
  for (const migration of migrations) db.exec(migration.sql);
  const stores = openExtensionStores(db);
  const definitions = new Map<string, ServerDefinition>();
  for (const name of names) {
    const definition = ((await import(pathToFileURL(path.join(root, name, 'server.ts')).href)) as { default: ServerDefinition }).default;
    definitions.set(name, definition);
    stores.migrate(name, definition.tables ?? []);
    addSessionTables(definition.sessionTables ?? []);
  }
  return { db, definitions };
}

test('each Extension names every table of its own with a session_id or an owner column as a session table', async () => {
  const { db, definitions } = await store();
  for (const [name, definition] of definitions) {
    const prefix = `ext_${name.replace(/-/g, '_')}_`;
    const withSessionId = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all()
      .map((row) => String(row.name))
      .filter((table) => table.startsWith(prefix) && db.prepare(`PRAGMA table_info(${table})`).all().some((column) => column.name === 'session_id' || column.name === 'owner'));
    expect([name, (definition.sessionTables ?? []).map(({ table }) => table).sort()]).toEqual([name, withSessionId.sort()]);
  }
});

test('an app rewind moves the Diff comments and the Inbox events to the new ID; a Delete cleanup removes the Diff comments and keeps the Inbox events', async () => {
  const { db } = await store();
  db.prepare("INSERT INTO ext_diff_review_comments (session_id, id, position, record) VALUES ('S1', 'c1', 0, '{}')").run();
  db.prepare("INSERT INTO ext_inbox_events (kind, session_id, at, text) VALUES ('finished', 'S1', 1, 'Done.')").run();

  moveSessionRows(db, [{ from: 'S1', to: 'S2' }]);
  const sessionsOf = (table: string): unknown[] => db.prepare(`SELECT session_id FROM ${table}`).all().map((row) => row.session_id);
  expect(sessionsOf('ext_diff_review_comments')).toEqual(['S2']);
  expect(sessionsOf('ext_inbox_events')).toEqual(['S2']);

  db.prepare("INSERT INTO deleted_sessions (session_id, deleted_at) VALUES ('S2', 0)").run();
  createDeletes({ db, sessions: { list: () => [] }, now: () => (keptDays + 1) * 86_400_000 } as unknown as DeletesOptions).cleanup();
  expect(sessionsOf('ext_diff_review_comments')).toEqual([]);
  expect(sessionsOf('ext_inbox_events')).toEqual(['S2']);
});
