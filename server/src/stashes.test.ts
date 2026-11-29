import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { createHistory } from './history/history.ts';
import { migrations } from './migrations.ts';
import { openSideStore, type SideStore } from './side-store.ts';
import { createStashes } from './stashes.ts';

let tmp: string;
let store: SideStore;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-stash-'));
  store = openSideStore(tmp, migrations);
});

afterEach(() => {
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const text = (value: string) => [{ kind: 'text' as const, text: value }];

test('each Draft owner has one stash slot that the side store keeps, and a take empties the slot', () => {
  const history = createHistory({ db: store.db, claudeFolder: tmp, sessions: { list: () => [] } });
  const stashes = createStashes(store.db, history);
  stashes.put('s1', text('first idea'), 'C:\\work\\app', 's1');
  stashes.put('tab:7', text('new page idea'), 'C:\\work\\app', null);

  const again = createStashes(store.db, history);
  expect(again.load('s1')).toEqual(text('first idea'));
  expect(again.load('tab:7')).toEqual(text('new page idea'));
  expect(again.load('s2')).toBeNull();

  expect(again.take('s1')).toEqual(text('first idea'));
  expect(again.load('s1')).toBeNull();
  expect(again.take('s1')).toBeNull();
});

test('a new stash sends the old one to the unsent drafts of the Project', async () => {
  const history = createHistory({ db: store.db, claudeFolder: tmp, sessions: { list: () => [] } });
  const stashes = createStashes(store.db, history);
  stashes.put('s1', text('first idea'), 'C:\\work\\app', 's1');
  stashes.put('s1', text('second idea'), 'C:\\work\\app', 's1');

  expect(stashes.load('s1')).toEqual(text('second idea'));
  const entries = await history.entries(null, 'C:\\work\\app');
  expect(entries.map((entry) => [entry.parts, entry.unsent])).toEqual([[text('first idea'), true]]);
});
