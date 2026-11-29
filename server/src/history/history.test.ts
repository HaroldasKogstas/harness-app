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

test('each Project keeps its last 20 unsent drafts', async () => {
  const history = createHistory({ db: store.db, claudeFolder: path.join(tmp, 'none'), sessions: { list: () => [] } });
  for (let index = 0; index < 25; index++) history.unsent('C:\\work\\demo', null, text(`Draft ${index}`));

  const entries = await history.entries(null, 'C:\\work\\demo');

  expect(entries).toHaveLength(20);
  expect(plain(entries[0]?.parts ?? [])).toBe('Draft 24');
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
