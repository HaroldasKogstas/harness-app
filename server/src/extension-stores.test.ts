import { DatabaseSync } from 'node:sqlite';
import { expect, test, vi } from 'vitest';
import { migrations } from './migrations.ts';
import { openExtensionStores } from './extension-stores.ts';

function storeDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  for (const migration of migrations) db.exec(migration.sql);
  return db;
}

test('the table steps of an Extension run one time each, with a copy of the side store before new steps', async () => {
  const db = storeDb();
  const copy = vi.fn();
  const stores = openExtensionStores(db, copy);
  const steps = ['CREATE TABLE ext_my_ext_rows (id TEXT PRIMARY KEY, n INTEGER NOT NULL)'];

  stores.migrate('my-ext', steps);
  stores.migrate('my-ext', steps);
  expect(copy).toHaveBeenCalledTimes(1);

  stores.migrate('my-ext', [...steps, 'ALTER TABLE ext_my_ext_rows ADD COLUMN note TEXT', 'CREATE INDEX ext_my_ext_rows_n ON ext_my_ext_rows (n)']);
  expect(copy).toHaveBeenCalledTimes(2);

  const store = stores.store('my-ext');
  await store.run('INSERT INTO ext_my_ext_rows (id, n, note) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET n = excluded.n', ['a', 3, 'x']);
  expect(await store.all('SELECT id, n, note FROM ext_my_ext_rows')).toEqual([{ id: 'a', n: 3, note: 'x' }]);
});

test('a table step that does not only add, or that names a table of another owner, fails and changes nothing', () => {
  const db = storeDb();
  const stores = openExtensionStores(db);

  expect(() => stores.migrate('my-ext', ['DROP TABLE marks'])).toThrow('only adds');
  expect(() => stores.migrate('my-ext', ['CREATE TABLE marks2 (id TEXT)'])).toThrow('ext_my_ext_');
  expect(() => stores.migrate('my-ext', ['CREATE INDEX ext_my_ext_i ON marks (session_id)'])).toThrow('ext_my_ext_');
  expect(() => stores.migrate('my-ext', ['CREATE TABLE ext_my_ext_a (id TEXT); DROP TABLE marks'])).toThrow('only adds');
  expect(db.prepare('SELECT count(*) AS n FROM extension_migrations').get()?.n).toBe(0);
});

test('a failed step rolls back all new steps of the Extension', () => {
  const db = storeDb();
  const stores = openExtensionStores(db);

  expect(() => stores.migrate('my-ext', ['CREATE TABLE ext_my_ext_a (id TEXT)', 'ALTER TABLE ext_my_ext_missing ADD COLUMN x TEXT'])).toThrow();
  expect(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name = 'ext_my_ext_a'").get()?.n).toBe(0);
});
