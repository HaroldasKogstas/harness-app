import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Draft } from '@harness/protocol/draft';
import { createDrafts } from './drafts.ts';
import { migrations } from './migrations.ts';
import { createSentPrompts } from './sent-prompts.ts';
import { deleteSessionRows, moveSessionRows, openSideStore } from './side-store.ts';

let tmp: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-drafts-'));
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

const withChip: Draft = {
  parts: [
    { kind: 'text', text: 'Look at this: ' },
    { kind: 'paste', id: 1, text: 'one\ntwo\nthree\nfour' },
    { kind: 'text', text: ' and fix it.' },
  ],
  cursor: 15,
};

test('a saved Draft comes back with its text, its paste chips, and its cursor after the side store opens again, and each owner has its own Draft', () => {
  const first = openSideStore(tmp, migrations);
  const drafts = createDrafts(first.db);
  expect(drafts.load('s1')).toEqual({ parts: [], cursor: 0 });
  drafts.save('s1', { parts: [{ kind: 'text', text: 'Half a thought' }], cursor: 4 });
  drafts.save('s1', withChip);
  drafts.save('new-window', { parts: [{ kind: 'text', text: 'Another' }], cursor: 7 });
  first.close();

  const second = openSideStore(tmp, migrations);
  const again = createDrafts(second.db);
  expect([again.load('s1'), again.load('new-window')]).toEqual([withChip, { parts: [{ kind: 'text', text: 'Another' }], cursor: 7 }]);
  expect(second.db.prepare("SELECT text FROM drafts WHERE owner = 's1'").get()?.text).toBe('Look at this: one\ntwo\nthree\nfour and fix it.');
  second.close();
});

test('a Draft that an older build saved as plain text loads as text with the cursor at its end', () => {
  const store = openSideStore(tmp, migrations);
  store.db.prepare("INSERT INTO drafts (owner, text) VALUES ('window', 'Old text')").run();

  expect(createDrafts(store.db).load('window')).toEqual({ parts: [{ kind: 'text', text: 'Old text' }], cursor: 8 });
  store.close();
});

test('a Draft from the first side store still loads after every later migration, the cleanup of a deleted Session drops only its own Draft, and an app rewind moves the Draft to the new Session ID', () => {
  const first = openSideStore(tmp, migrations.slice(0, 1));
  first.db.prepare("INSERT INTO drafts (owner, text) VALUES ('s-old', 'Written weeks ago')").run();
  first.close();

  const store = openSideStore(tmp, migrations);
  const drafts = createDrafts(store.db);
  expect(drafts.load('s-old')).toEqual({ parts: [{ kind: 'text', text: 'Written weeks ago' }], cursor: 17 });
  expect(store.db.prepare('SELECT name FROM pragma_table_info(?)').all('drafts').map((row) => row.name)).toEqual(['owner', 'text', 'data', 'saved_at']);

  drafts.save('s-deleted', withChip);
  drafts.save('s-rewound', withChip);
  drafts.save('tab:t1', withChip);
  deleteSessionRows(store.db, 's-deleted');
  moveSessionRows(store.db, [{ from: 's-rewound', to: 's-after-rewind' }]);

  expect(store.db.prepare('SELECT owner FROM drafts ORDER BY owner').all().map((row) => row.owner)).toEqual(['s-after-rewind', 's-old', 'tab:t1']);
  expect(drafts.load('s-after-rewind')).toEqual(withChip);
  store.close();
});

test('a Draft keeps the time of its last text change: a save with the same text, such as a caret move, keeps the time', () => {
  const store = openSideStore(tmp, migrations);
  const drafts = createDrafts(store.db);
  const savedAt = (): unknown => store.db.prepare("SELECT saved_at FROM drafts WHERE owner = 's1'").get()?.saved_at;
  vi.useFakeTimers({ now: 1_000 });
  drafts.save('s1', { parts: [{ kind: 'text', text: 'Fix the build' }], cursor: 3 });
  vi.setSystemTime(5_000);
  drafts.save('s1', { parts: [{ kind: 'text', text: 'Fix the build' }], cursor: 9 });
  expect(savedAt()).toBe(1_000);
  drafts.save('s1', { parts: [{ kind: 'text', text: 'Fix the build now' }], cursor: 17 });
  expect(savedAt()).toBe(5_000);
  vi.useRealTimers();
  store.close();
});

test('a late save of a window that was away does not replace a text that another window typed after it, and a late save of a newer text does', () => {
  const store = openSideStore(tmp, migrations);
  const drafts = createDrafts(store.db);
  const text = (value: string): Draft => ({ parts: [{ kind: 'text', text: value }], cursor: 0 });
  vi.useFakeTimers({ now: 10_000 });
  drafts.save('s1', text('Typed on the PC'));
  vi.setSystemTime(20_000);

  expect(drafts.saveLate('s1', text('Typed on the phone before'), 15_000)).toBe(false);
  expect(drafts.load('s1')).toEqual(text('Typed on the PC'));
  expect(drafts.saveLate('s1', text('Typed on the PC'), 15_000)).toBe(true);
  expect(drafts.saveLate('s1', text('Typed on the phone after'), 5_000)).toBe(true);
  expect(drafts.load('s1')).toEqual(text('Typed on the phone after'));
  expect(drafts.saveLate('s1', text('Typed between the two'), 7_000)).toBe(false);
  expect(drafts.saveLate('s2', text('The first text of this Session'), 7_000)).toBe(true);
  drafts.save('s1', text(''));
  expect(drafts.saveLate('s1', text('Typed after the send, before the send went out'), 7_000)).toBe(true);
  expect(drafts.load('s1')).toEqual(text('Typed after the send, before the send went out'));
  vi.useRealTimers();
  store.close();
});

test('the newest text of a page stays, also when the saves of its old connection come late, before or after it', () => {
  const store = openSideStore(tmp, migrations);
  const drafts = createDrafts(store.db);
  const text = (value: string): Draft => ({ parts: [{ kind: 'text', text: value }], cursor: 0 });
  vi.useFakeTimers({ now: 20_000 });
  drafts.save('s1', text('Fix'), { page: 'phone', n: 1 });
  expect(drafts.saveLate('s1', text('Fix the build'), 6_000, { page: 'phone', n: 3 })).toBe(true);
  drafts.save('s1', text('Fix the'), { page: 'phone', n: 2 });
  expect(drafts.load('s1')).toEqual(text('Fix the build'));

  drafts.save('s1', text('Typed on the PC'), { page: 'desk', n: 1 });
  expect(drafts.saveLate('s1', text('Typed on the phone before'), 5_000, { page: 'phone', n: 4 })).toBe(false);
  drafts.save('s1', text('Given back by the engine server'));
  expect(drafts.saveLate('s1', text('Typed on the PC before'), 5_000, { page: 'desk', n: 2 })).toBe(false);
  expect(drafts.load('s1')).toEqual(text('Given back by the engine server'));
  vi.useRealTimers();
  store.close();
});

test('the side store records each sent Prompt with its parts, so the chat view can show its paste chips', () => {
  const store = openSideStore(tmp, migrations);
  const sent = createSentPrompts(store.db);
  sent.record('s1', 'u1', withChip.parts);
  sent.record('s1', 'u2');

  expect(sent.parts('s1', 'u1')).toEqual(withChip.parts);
  expect(sent.parts('s1', 'u2')).toBeNull();
  expect([...sent.of('s1')].sort()).toEqual(['u1', 'u2']);
  store.close();
});
