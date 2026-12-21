import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { DraftPart } from '@harness/protocol/draft';
import { migrations } from '../migrations.ts';
import { createSentPrompts } from '../sent-prompts.ts';
import { openSideStore, type SideStore } from '../side-store.ts';
import { createHistory } from './history.ts';

let tmp: string;
let store: SideStore;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-history-'));
  store = openSideStore(path.join(tmp, 'data'), migrations);
});

afterEach(() => {
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const text = (value: string): DraftPart[] => [{ kind: 'text', text: value }];
const plain = (parts: readonly DraftPart[]): string => parts.map((part) => part.text).join('');

test('Up shows this Session first, newest first, with its unsent drafts by time, then the other Sessions of the Project with CLI and app Prompts, a Prompt sent twice in a row one time, and no limit', async () => {
  const claude = path.join(tmp, 'claude');
  fs.mkdirSync(claude);
  fs.writeFileSync(path.join(claude, 'history.jsonl'), [
    JSON.stringify({ display: 'CLI in demo', pastedContents: {}, project: 'C:\\work\\demo', sessionId: 'cli-1', timestamp: 3000 }),
    JSON.stringify({ display: 'CLI elsewhere', pastedContents: {}, project: 'C:\\work\\other', sessionId: 'cli-2', timestamp: 3500 }),
  ].join('\n') + '\n');
  const appFile = path.join(tmp, 'app.jsonl');
  fs.writeFileSync(appFile, [
    JSON.stringify({ type: 'user', uuid: 'a1', isSidechain: false, timestamp: new Date(2500).toISOString(), message: { role: 'user', content: 'App Prompt' } }),
    JSON.stringify({ type: 'user', uuid: 'a2', isSidechain: false, timestamp: new Date(2600).toISOString(), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't', content: 'x' }] } }),
    JSON.stringify({ type: 'user', uuid: 'a3', isMeta: true, timestamp: new Date(2700).toISOString(), message: { role: 'user', content: 'Hidden' } }),
  ].join('\n') + '\n');
  const sent = createSentPrompts(store.db);
  const sentAt = (sessionId: string, uuid: string, value: string, at: number): void => {
    sent.record(sessionId, uuid, text(value));
    store.db.prepare('UPDATE sent_prompts SET sent_at = ? WHERE uuid = ?').run(at, uuid);
  };
  sentAt('h1', 'p1', 'First', 1000);
  sentAt('h1', 'p2', 'Second', 2000);
  sentAt('h1', 'p3', 'Second', 2100);
  sentAt('h2', 'p4', 'Other Harness', 2200);
  let now = 2050;
  const history = createHistory({
    db: store.db,
    claudeFolder: claude,
    now: () => now,
    sessions: {
      list: () => [
        { sessionId: 'h1', file: '', origin: 'harness', project: { path: 'C:\\work\\demo' } },
        { sessionId: 'h2', file: '', origin: 'harness', project: { path: 'C:/work/demo/' } },
        { sessionId: 'app-1', file: appFile, origin: 'app', project: { path: 'C:\\work\\demo' } },
        { sessionId: 'cli-1', file: '', origin: 'cli', project: { path: 'C:\\work\\demo' } },
      ],
    },
  });
  history.unsent('C:\\work\\demo', 'h1', text('Never sent'));
  now = 9000;

  const entries = await history.entries('h1', null);

  expect(entries.map((entry) => [plain(entry.parts), entry.unsent])).toEqual([
    ['Second', false],
    ['Never sent', true],
    ['First', false],
    ['CLI in demo', false],
    ['App Prompt', false],
    ['Other Harness', false],
  ]);
  expect((await history.entries(null, 'C:\\work\\other')).map((entry) => plain(entry.parts))).toEqual(['CLI elsewhere']);
});

test('each Project keeps its newest 500 unsent drafts', async () => {
  const insert = store.db.prepare('INSERT INTO unsent_drafts (id, project, session_id, time, parts) VALUES (?, ?, ?, ?, ?)');
  store.db.exec('BEGIN');
  for (let index = 0; index < 499; index++) insert.run(`old-${index}`, 'C:\\work\\demo', null, index, JSON.stringify(text(`Draft ${index}`)));
  insert.run('elsewhere', 'C:\\work\\other', null, 0, JSON.stringify(text('Draft elsewhere')));
  store.db.exec('COMMIT');
  let now = 1000;
  const history = createHistory({ db: store.db, claudeFolder: path.join(tmp, 'none'), now: () => now++, sessions: { list: () => [] } });
  history.unsent('C:\\work\\demo', null, text('Draft 499'));
  history.unsent('C:\\work\\demo', null, text('Draft 500'));

  const entries = await history.entries(null, 'C:\\work\\demo');

  expect(entries).toHaveLength(501);
  expect(entries.map((entry) => plain(entry.parts)).slice(0, 2)).toEqual(['Draft 500', 'Draft 499']);
  expect(entries.map((entry) => plain(entry.parts))).not.toContain('Draft 0');
  expect(entries.map((entry) => plain(entry.parts))).toContain('Draft 1');
  expect(entries.map((entry) => plain(entry.parts))).toContain('Draft elsewhere');
});

test('a record of a Draft owner replaces the older record of that owner, a drop removes it, and a release keeps it as a plain unsent draft', async () => {
  let now = 1000;
  const history = createHistory({ db: store.db, claudeFolder: path.join(tmp, 'none'), now: () => now++, sessions: { list: () => [] } });
  const texts = async (): Promise<string[]> => (await history.entries(null, 'C:\\work\\demo')).map((entry) => plain(entry.parts));
  history.unsent('C:\\work\\demo', null, text('Fix the'), 'tab:1');
  history.unsent('C:\\work\\demo', null, text('Fix the build'), 'tab:1');
  history.unsent('C:\\work\\demo', null, text('Other Tab'), 'tab:2');
  history.unsent('C:\\work\\demo', null, text('Plain'));
  expect(await texts()).toEqual(['Plain', 'Other Tab', 'Fix the build']);

  history.drop('tab:1');
  history.release('tab:2');
  history.unsent('C:\\work\\demo', null, text('New text in Tab 2'), 'tab:2');

  expect(await texts()).toEqual(['New text in Tab 2', 'Plain', 'Other Tab']);
  expect(store.db.prepare('SELECT owner FROM unsent_drafts ORDER BY time').all().map((row) => row.owner)).toEqual([null, null, 'tab:2']);
});

test('Up on a New Session page also shows the unsent New Session drafts of every folder, newest first among its Prompts, while a Session keeps its own scope', async () => {
  const sent = createSentPrompts(store.db);
  sent.record('h1', 'p1', text('Sent in demo'));
  store.db.prepare('UPDATE sent_prompts SET sent_at = 1500 WHERE uuid = ?').run('p1');
  sent.record('h2', 'p2', text('Sent elsewhere'));
  store.db.prepare('UPDATE sent_prompts SET sent_at = 1600 WHERE uuid = ?').run('p2');
  let now = 1000;
  const history = createHistory({
    db: store.db,
    claudeFolder: path.join(tmp, 'none'),
    now: () => now,
    sessions: {
      list: () => [
        { sessionId: 'h1', file: '', origin: 'harness', project: { path: 'C:\\work\\demo' } },
        { sessionId: 'h2', file: '', origin: 'harness', project: { path: 'C:\\work\\other' } },
      ],
    },
  });
  history.unsent('C:\\work\\demo', null, text('New Session draft in demo'));
  now = 2000;
  history.unsent('C:\\work\\other', null, text('New Session draft elsewhere'));
  now = 3000;
  history.unsent('C:\\work\\other', 'h2', text('Session draft elsewhere'));

  expect((await history.entries(null, 'C:\\work\\demo')).map((entry) => [plain(entry.parts), entry.unsent])).toEqual([
    ['New Session draft elsewhere', true],
    ['Sent in demo', false],
    ['New Session draft in demo', true],
  ]);
  expect((await history.entries('h1', null)).map((entry) => plain(entry.parts))).toEqual(['Sent in demo', 'New Session draft in demo']);
});

test('the same draft text recorded again replaces the old record, and an unsent draft whose text you send later no longer shows as unsent', async () => {
  const sent = createSentPrompts(store.db);
  let now = 1000;
  const history = createHistory({ db: store.db, claudeFolder: path.join(tmp, 'none'), now: () => now, sessions: { list: () => [{ sessionId: 'h1', file: '', origin: 'harness', project: { path: 'C:\\work\\demo' } }] } });
  history.unsent('C:\\work\\demo', null, text('Fix the build'));
  now = 2000;
  history.unsent('C:\\work\\other', null, text('Fix the build\n'));
  now = 2100;
  history.unsent('C:\\work\\demo', null, text('Sent before'));
  now = 3000;
  history.unsent('C:\\work\\demo', null, text('Sent after'));
  sent.record('h1', 'p1', text('Sent before'));
  store.db.prepare('UPDATE sent_prompts SET sent_at = 1500 WHERE uuid = ?').run('p1');
  sent.record('h1', 'p2', text('Sent after'));
  store.db.prepare('UPDATE sent_prompts SET sent_at = 3500 WHERE uuid = ?').run('p2');

  expect(store.db.prepare('SELECT project, time FROM unsent_drafts WHERE parts LIKE ?').all('%Fix the build%').map((row) => ({ ...row }))).toEqual([{ project: 'C:\\work\\other', time: 2000 }]);
  expect((await history.entries(null, 'C:\\work\\demo')).map((entry) => [plain(entry.parts), entry.unsent, entry.time])).toEqual([
    ['Sent after', false, 3500],
    ['Sent before', true, 2100],
    ['Fix the build\n', true, 2000],
    ['Sent before', false, 1500],
  ]);
  expect((await history.search(null, 'C:\\work\\demo')).filter((entry) => entry.unsent).map((entry) => plain(entry.parts))).toEqual(['Sent before', 'Fix the build\n']);
});

test('the search list holds every Prompt of all Projects, newest first, each with the smallest scope that holds it', async () => {
  const claude = path.join(tmp, 'claude');
  fs.mkdirSync(claude);
  fs.writeFileSync(path.join(claude, 'history.jsonl'), `${JSON.stringify({ display: 'CLI elsewhere', pastedContents: {}, project: 'C:\work\other', sessionId: 'cli-2', timestamp: 3500 })}\n`);
  const sent = createSentPrompts(store.db);
  const sentAt = (sessionId: string, uuid: string, value: string, at: number): void => {
    sent.record(sessionId, uuid, text(value));
    store.db.prepare('UPDATE sent_prompts SET sent_at = ? WHERE uuid = ?').run(at, uuid);
  };
  sentAt('h1', 'p1', 'Mine', 1000);
  sentAt('h2', 'p2', 'Same Project', 2000);
  sentAt('h3', 'p3', 'Other Project', 3000);
  let now = 2500;
  const history = createHistory({
    db: store.db,
    claudeFolder: claude,
    now: () => now,
    sessions: {
      list: () => [
        { sessionId: 'h1', file: '', origin: 'harness', project: { path: 'C:\work\demo' } },
        { sessionId: 'h2', file: '', origin: 'harness', project: { path: 'C:\work\demo' } },
        { sessionId: 'h3', file: '', origin: 'harness', project: { path: 'C:\work\other' } },
      ],
    },
  });
  history.unsent('C:\work\other', null, text('Unsent elsewhere'));
  now = 9000;

  const entries = await history.search('h1', null);

  expect(entries.map((entry) => [plain(entry.parts), entry.scope, entry.unsent])).toEqual([
    ['CLI elsewhere', 'all', false],
    ['Other Project', 'all', false],
    ['Unsent elsewhere', 'all', true],
    ['Same Project', 'project', false],
    ['Mine', 'session', false],
  ]);
});
