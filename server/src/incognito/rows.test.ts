import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { migrations } from '../migrations.ts';
import { openSideStore, sessionTables, type SideStore } from '../side-store.ts';
import { createDrafts } from '../drafts.ts';
import { createQueueStore } from '../queue.ts';
import { openMemoryRows } from './rows.ts';

const hidden = '11111111-1111-4111-8111-111111111111';
const normal = '22222222-2222-4222-8222-222222222222';
const secret = 'zebrafalcon';
let folder = '';
let store: SideStore;

beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-rows-'));
  store = openSideStore(folder, migrations);
});

afterEach(() => {
  store.close();
  fs.rmSync(folder, { recursive: true, force: true });
});

const onDisk = (): string => fs.readdirSync(folder).map((name) => fs.readFileSync(path.join(folder, name), 'latin1')).join('');

test('each table with a Session column keeps the row of an incognito Session out of the file', () => {
  const rows = openMemoryRows(store.db);
  rows.open('tab', [hidden], [hidden]);
  for (const { table, column } of sessionTables) {
    const columns = store.db.prepare('SELECT name, type, "notnull" AS needed, pk FROM pragma_table_info(?)').all(table);
    const filled = columns.filter((item) => item.name === column || item.needed === 1 || (item.type === 'TEXT' && Number(item.pk) > 0));
    const values = filled.map((item) => (item.name === column ? hidden : item.type === 'TEXT' ? secret : 1));
    rows.db.prepare(`INSERT INTO ${table} (${filled.map((item) => item.name).join(', ')}) VALUES (${filled.map(() => '?').join(', ')})`).run(...values);
    expect(store.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()?.n, table).toBe(0);
    expect(rows.db.prepare(`SELECT * FROM ${table} WHERE ${column} = ?`).all(hidden), table).toHaveLength(1);
  }
  store.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  expect(onDisk()).not.toContain(secret);
  rows.end('tab');
  for (const { table } of sessionTables) expect(rows.db.prepare(`SELECT * FROM ${table}`).all(), table).toEqual([]);
  createDrafts(rows.db).save(hidden, { parts: [{ kind: 'text', text: secret }], caret: 0 } as never);
  rows.db.prepare('INSERT INTO page_states (page, state) VALUES (?, ?)').run('demo', JSON.stringify({ shown: hidden }));
  expect(store.db.prepare('SELECT owner FROM drafts').all()).toEqual([]);
  expect(store.db.prepare('SELECT page FROM page_states').all()).toEqual([]);
});

test('a form that becomes incognito takes its Draft out of the file, and brings it back when the user turns it off', () => {
  const rows = openMemoryRows(store.db);
  const drafts = createDrafts(rows.db);
  drafts.save('tab:one', { parts: [{ kind: 'text', text: secret }], caret: 0 } as never);
  drafts.save('tab:two', { parts: [{ kind: 'text', text: 'Fix the build' }], caret: 0 } as never);
  rows.open('one', ['one', 'tab:one']);
  rows.takeForm('one');
  expect(onDisk()).not.toContain(secret);
  expect(JSON.stringify(drafts.load('tab:one'))).toContain(secret);
  expect(JSON.stringify(drafts.load('tab:two'))).toContain('Fix the build');
  rows.giveForm('one');
  expect(JSON.stringify(drafts.load('tab:one'))).toContain(secret);
  expect(store.db.prepare('SELECT owner FROM drafts ORDER BY owner').all().map((row) => row.owner)).toEqual(['tab:one', 'tab:two']);
});

test('no older version of a Draft that you typed before the toggle stays in the file, also while another connection reads', async () => {
  const rows = openMemoryRows(store.db);
  const drafts = createDrafts(rows.db);
  const type = (owner: string, text: string): void => drafts.save(owner, { parts: [{ kind: 'text', text }], caret: 0 } as never);
  for (let other = 0; other < 30; other++) type(`tab:other-${other}`, 'Fix the build. '.repeat(1 + other * 3));
  for (let step = 1; step < 200; step++) type('tab:one', `Look at ${secret}. `.repeat(step < 150 ? step : 200 - step));
  const reader = new DatabaseSync(path.join(folder, 'side-store.db'), { readOnly: true });
  reader.exec('BEGIN');
  reader.prepare('SELECT COUNT(*) FROM drafts').get();
  rows.open('one', ['one', 'tab:one']);
  rows.takeForm('one');
  reader.exec('COMMIT');
  reader.close();
  await vi.waitFor(() => expect(onDisk()).not.toContain(secret), { timeout: 3000, interval: 50 });
  expect(JSON.stringify(drafts.load('tab:one'))).toContain(secret);
});

test('a normal Session and an incognito Session use the same stores, and a call by another key finds both', () => {
  const rows = openMemoryRows(store.db);
  rows.open('tab', ['tab:one', hidden], [hidden]);
  const drafts = createDrafts(rows.db);
  drafts.save('tab:one', { parts: [{ kind: 'text', text: secret }], caret: 0 } as never);
  drafts.save('tab:two', { parts: [{ kind: 'text', text: 'Fix the build' }], caret: 0 } as never);
  expect(JSON.stringify(drafts.load('tab:one'))).toContain(secret);
  expect(JSON.stringify(drafts.load('tab:two'))).toContain('Fix the build');
  const queue = createQueueStore(rows.db);
  queue.add(hidden, [{ kind: 'text', text: secret }], false, 'uuid-1');
  queue.add(normal, [{ kind: 'text', text: 'Fix the build' }], false, 'uuid-2');
  queue.hold('uuid-1', true);
  expect(queue.list(hidden)).toHaveLength(1);
  expect(queue.list(normal)).toHaveLength(1);
  queue.remove('uuid-1');
  expect(queue.list(hidden)).toEqual([]);
  expect(queue.list(normal)).toHaveLength(1);
  expect(store.db.prepare('SELECT owner FROM drafts').all().map((row) => row.owner)).toEqual(['tab:two']);
});

test('a value that holds the ID of an incognito Session stays out of the file, and a list of IDs still cleans the file', () => {
  const rows = openMemoryRows(store.db);
  rows.open('tab', [hidden], [hidden]);
  rows.db.prepare('INSERT INTO page_states (page, state) VALUES (?, ?) ON CONFLICT (page) DO UPDATE SET state = excluded.state').run('demo', JSON.stringify({ shown: hidden }));
  expect(store.db.prepare('SELECT * FROM page_states').all()).toEqual([]);
  store.db.prepare('INSERT INTO session_origins (session_id, origin) VALUES (?, ?)').run(normal, 'harness');
  const ids = JSON.stringify([hidden, normal]);
  expect(rows.db.prepare('SELECT session_id FROM session_origins WHERE session_id IN (SELECT value FROM json_each(?))').all(ids)).toHaveLength(1);
  rows.db.prepare('DELETE FROM session_origins WHERE session_id IN (SELECT value FROM json_each(?))').run(ids);
  expect(store.db.prepare('SELECT session_id FROM session_origins').all()).toEqual([]);
});

test('the rows come back after a restart, also when the new build has more columns', () => {
  const rows = openMemoryRows(store.db);
  rows.open('tab', [hidden], [hidden]);
  const insert = 'INSERT INTO side_chat (session_id, question, asked_at) VALUES (?, ?, ?)';
  rows.db.prepare(insert).run(hidden, secret, 1);
  const kept = JSON.parse(JSON.stringify(rows.dump('tab')));
  store.db.exec('ALTER TABLE side_chat ADD COLUMN made_up TEXT');
  const next = openMemoryRows(store.db);
  next.open('tab', [hidden], [hidden]);
  next.restore('tab', kept);
  const [row] = next.db.prepare('SELECT id, question, made_up FROM side_chat WHERE session_id = ?').all(hidden);
  expect(row?.question).toBe(secret);
  expect(Number(row?.id)).toBeGreaterThan(1_000_000_000_000);
  next.db.prepare('UPDATE side_chat SET answer = ? WHERE id = ?').run('An answer', Number(row?.id));
  expect(next.db.prepare('SELECT answer FROM side_chat WHERE session_id = ?').get(hidden)?.answer).toBe('An answer');
});

test('a reader of all Sessions sees no row of an incognito Session, and still writes such a row to the memory', () => {
  const rows = openMemoryRows(store.db);
  rows.open('tab', [hidden], [hidden]);
  const insert = 'INSERT INTO sent_prompts (session_id, uuid, sent_at, data) VALUES (?, ?, ?, ?)';
  rows.apart.prepare(insert).run(hidden, 'uuid-1', 1, secret);
  rows.apart.prepare(insert).run(normal, 'uuid-2', 1, 'Fix the build');
  expect(rows.apart.prepare('SELECT uuid FROM sent_prompts').all().map((row) => row.uuid)).toEqual(['uuid-2']);
  expect(rows.db.prepare('SELECT uuid FROM sent_prompts').all().map((row) => row.uuid)).toEqual(['uuid-2', 'uuid-1']);
  expect(rows.apart.prepare('SELECT uuid FROM sent_prompts WHERE session_id = ?').all(hidden).map((row) => row.uuid)).toEqual(['uuid-1']);
  expect(store.db.prepare('SELECT uuid FROM sent_prompts').all().map((row) => row.uuid)).toEqual(['uuid-2']);
});
