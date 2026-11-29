import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { migrations } from './migrations.ts';
import { openPanes } from './panes.ts';
import { moveSessionRows, openSideStore, type SideStore } from './side-store.ts';

let tmp: string;
let store: SideStore;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-panes-'));
  store = openSideStore(tmp, migrations);
});

afterEach(() => {
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('the pane of each Session keeps its open pane, width, fill, and the state of each pane, also after a reopen', () => {
  const panes = openPanes(store.db);
  const listener = vi.fn();
  panes.subscribe(listener);

  panes.change('s1', { pane: 'diff-review.diff', states: { 'diff-review.diff': { diff: 'session' } } });
  panes.change('s1', { width: 520 });

  expect(listener).toHaveBeenLastCalledWith('s1', { pane: 'diff-review.diff', width: 520, fill: false, states: { 'diff-review.diff': { diff: 'session' } } });
  expect(openPanes(store.db).all()).toEqual({ s1: { pane: 'diff-review.diff', width: 520, fill: false, states: { 'diff-review.diff': { diff: 'session' } } } });
});

test('after an app rewind moves the side store rows to a new Session ID, the pane state moves with them, and the next change keeps it', () => {
  const panes = openPanes(store.db);
  const listener = vi.fn();
  panes.subscribe(listener);
  panes.change('s1', { pane: 'diff-review.diff', width: 520, states: { 'diff-review.diff': { diff: 'p3' } } });
  moveSessionRows(store.db, [{ from: 's1', to: 's2' }]);

  panes.moved([{ from: 's1', to: 's2' }]);
  panes.change('s2', { fill: true });

  expect(listener).toHaveBeenCalledWith('s1', { pane: null, width: null, fill: false, states: {} });
  expect(openPanes(store.db).all()).toEqual({ s2: { pane: 'diff-review.diff', width: 520, fill: true, states: { 'diff-review.diff': { diff: 'p3' } } } });
});
