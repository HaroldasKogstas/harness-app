import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { Log } from '@harness/protocol/log';
import { createDrafts } from './drafts.ts';
import { migrations } from './migrations.ts';
import { openSideStore, type Migration, type SideStore } from './side-store.ts';

let tmp: string;
const opened: SideStore[] = [];

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-side-store-'));
});

afterEach(() => {
  for (const store of opened.splice(0)) if (store.db.isOpen) store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

function open(migrations: Migration[], log?: Log): SideStore {
  const store = openSideStore(tmp, migrations, log);
  opened.push(store);
  return store;
}

const marks: Migration = { number: 1, sql: 'CREATE TABLE marks (session TEXT PRIMARY KEY)' };
const pinned: Migration = { number: 2, sql: 'ALTER TABLE marks ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0' };

test('a write does not wait for the disk, because each write stops the engine server', () => {
  expect(open([marks]).db.prepare('PRAGMA synchronous').get()).toEqual({ synchronous: 1 });
});

test('runs the numbered migrations in order on side-store.db in WAL mode with a WAL file of at most 4 MiB after a checkpoint, and records the number of the last one', () => {
  const store = open([marks, pinned]);
  store.db.prepare('INSERT INTO marks (session, pinned) VALUES (?, ?)').run('s1', 1);

  expect(store.version).toBe(2);
  expect(store.db.prepare('SELECT session, pinned FROM marks').all()).toEqual([{ session: 's1', pinned: 1 }]);
  expect(store.db.prepare('PRAGMA journal_mode').get()).toEqual({ journal_mode: 'wal' });
  expect(store.db.prepare('PRAGMA journal_size_limit').get()).toEqual({ journal_size_limit: 4 * 1024 * 1024 });
  expect(fs.existsSync(path.join(tmp, 'side-store.db'))).toBe(true);
});

const copiesDir = (): string => path.join(tmp, 'side-store-copies');

const copies = (): string[] => (fs.existsSync(copiesDir()) ? fs.readdirSync(copiesDir()).sort() : []);

function readCopy<T>(name: string, read: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(path.join(copiesDir(), name), { readOnly: true });
  try {
    return read(db);
  } finally {
    db.close();
  }
}

test('copies the side store into side-store-copies before a migration, and not when the side store is new', () => {
  const first = open([marks]);
  first.db.prepare('INSERT INTO marks (session) VALUES (?)').run('s1');
  first.close();
  expect(copies()).toEqual([]);

  open([marks, pinned]);

  expect(copies()).toHaveLength(1);
  const copy = readCopy(copies()[0] ?? '', (db) => ({
    version: db.prepare('PRAGMA user_version').get(),
    rows: db.prepare('SELECT * FROM marks').all(),
  }));
  expect(copy).toEqual({ version: { user_version: 1 }, rows: [{ session: 's1' }] });
});

test('keeps the newest 5 copies', () => {
  const tables = Array.from({ length: 8 }, (_, i): Migration => ({ number: i + 1, sql: `CREATE TABLE t${i + 1} (id INTEGER)` }));

  for (let count = 1; count <= tables.length; count++) open(tables.slice(0, count)).close();

  expect(copies().map((name) => readCopy(name, (db) => db.prepare('PRAGMA user_version').get()?.user_version))).toEqual([3, 4, 5, 6, 7]);
});

test('a start that migrates succeeds while another program holds an old copy open, and it keeps and logs that copy', () => {
  const tables = Array.from({ length: 7 }, (_, i): Migration => ({ number: i + 1, sql: `CREATE TABLE t${i + 1} (id INTEGER)` }));
  for (let count = 1; count <= 6; count++) open(tables.slice(0, count)).close();
  const oldest = copies()[0] ?? '';
  const viewer = new DatabaseSync(path.join(copiesDir(), oldest));
  const logged: unknown[] = [];

  try {
    expect(open(tables, (event, data) => logged.push([event, data])).version).toBe(7);
    expect(copies()).toContain(oldest);
    expect(logged).toEqual([['side-store-copy-delete-failed', expect.objectContaining({ file: oldest })]]);
  } finally {
    viewer.close();
  }
});

test('a damaged side store goes into side-store-copies, and the newest good copy, or a new side store, takes its place', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-side-damaged-'));
  const file = path.join(dir, 'side-store.db');
  const damage = (): void => fs.writeFileSync(file, 'This is not a database. '.repeat(400));
  const first = [{ number: 1, sql: 'CREATE TABLE marks (name TEXT)' }];
  const second = [...first, { number: 2, sql: 'CREATE TABLE more (name TEXT)' }];
  try {
    const old = openSideStore(dir, first);
    old.db.exec("INSERT INTO marks VALUES ('kept')");
    old.close();
    openSideStore(dir, second).close();

    damage();
    const restored = openSideStore(dir, second);
    expect(restored.restored).toMatch(/^side-store-.+-v1\.db$/);
    expect(restored.version).toBe(2);
    expect(restored.db.prepare('SELECT name FROM marks').all()).toEqual([{ name: 'kept' }]);
    restored.close();
    expect(fs.readdirSync(path.join(dir, 'side-store-copies')).filter((name) => name.startsWith('damaged-'))).toHaveLength(1);

    for (const name of fs.readdirSync(path.join(dir, 'side-store-copies'))) fs.rmSync(path.join(dir, 'side-store-copies', name));
    damage();
    const empty = openSideStore(dir, second);
    expect(empty.restored).toBe('');
    expect(empty.db.prepare('SELECT name FROM marks').all()).toEqual([]);
    empty.close();
    const again = openSideStore(dir, second);
    expect(again.restored).toBeNull();
    again.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('an older build opens a side store that a newer migration changed, and keeps the tables and columns that it does not know', () => {
  const newer: Migration[] = [
    ...migrations,
    { number: migrations.length + 1, sql: 'ALTER TABLE drafts ADD COLUMN cursor INTEGER; CREATE TABLE layouts (id TEXT PRIMARY KEY)' },
  ];
  const newerStore = open(newer);
  newerStore.db.prepare('INSERT INTO drafts (owner, text, cursor) VALUES (?, ?, ?)').run('s1', 'From the newer build', 7);
  newerStore.db.prepare('INSERT INTO layouts (id) VALUES (?)').run('t1');
  newerStore.close();

  const older = open(migrations);
  const drafts = createDrafts(older.db);
  expect(older.version).toBe(newer.length);
  expect(drafts.load('s1')).toEqual({ parts: [{ kind: 'text', text: 'From the newer build' }], cursor: 20 });
  drafts.save('s1', { parts: [{ kind: 'text', text: 'From the older build' }], cursor: 0 });
  older.close();

  const again = open(newer);
  expect(again.db.prepare('SELECT text, cursor FROM drafts').all()).toEqual([{ text: 'From the older build', cursor: 7 }]);
  expect(again.db.prepare('SELECT id FROM layouts').all()).toEqual([{ id: 't1' }]);
  expect(copies()).toEqual([]);
});

test('the core migrations are numbered from 1 in order, and they only add tables and columns', () => {
  const statements = migrations.flatMap((migration) =>
    migration.sql
      .split(';')
      .map((statement) => statement.trim())
      .filter((statement) => statement !== ''),
  );

  expect(migrations.map((migration) => migration.number)).toEqual(migrations.map((_, index) => index + 1));
  for (const statement of statements) expect(statement).toMatch(/^(CREATE TABLE|CREATE (UNIQUE )?INDEX|ALTER TABLE \w+ ADD COLUMN) /i);
});
