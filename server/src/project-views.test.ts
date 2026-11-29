import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { migrations } from './migrations.ts';
import { openProjectViews } from './project-views.ts';
import { openSideStore, type SideStore } from './side-store.ts';

let tmp: string;
let store: SideStore;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-project-views-'));
  store = openSideStore(tmp, migrations);
});

afterEach(() => {
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('a Project starts open with its first rows, and the collapsed state and "Show more" of each Project survive a restart', () => {
  const views = openProjectViews(store.db);
  expect(views.all()).toEqual({});
  views.change('C:\\work\\demo', { collapsed: true });
  views.change('C:\\work\\motor', { more: true });
  views.change('C:\\work\\demo', { more: true });
  expect(views.all()).toEqual({ 'C:\\work\\demo': { collapsed: true, more: true }, 'C:\\work\\motor': { collapsed: false, more: true } });
  store.close();

  store = openSideStore(tmp, migrations);
  expect(openProjectViews(store.db).all()).toEqual({ 'C:\\work\\demo': { collapsed: true, more: true }, 'C:\\work\\motor': { collapsed: false, more: true } });
});

test('each change tells the listeners all views', () => {
  const views = openProjectViews(store.db);
  const seen: unknown[] = [];
  views.subscribe((all) => seen.push(all));
  views.change('C:\\work\\demo', { collapsed: true });
  views.change('C:\\work\\demo', { collapsed: false });
  expect(seen).toEqual([{ 'C:\\work\\demo': { collapsed: true, more: false } }, { 'C:\\work\\demo': { collapsed: false, more: false } }]);
});

test('a drag order gives each Project its place, keeps the other view state, and survives a restart', () => {
  const views = openProjectViews(store.db);
  views.change('C:\work\demo', { collapsed: true });
  views.order(['C:\work\motor', 'C:\work\demo']);
  views.change('C:\work\motor', { more: true });
  const expected = { 'C:\work\demo': { collapsed: true, more: false, position: 1 }, 'C:\work\motor': { collapsed: false, more: true, position: 0 } };
  expect(views.all()).toEqual(expected);
  store.close();

  store = openSideStore(tmp, migrations);
  expect(openProjectViews(store.db).all()).toEqual(expected);
});

test('the open fold of unimportant Sessions and the open state of an unimportant Project survive a restart', () => {
  const views = openProjectViews(store.db);
  views.change('C:\work\demo', { fold: true });
  views.change('C:\work\motor', { opened: true });
  views.change('', { fold: true });
  store.close();
  store = openSideStore(tmp, migrations);
  expect(openProjectViews(store.db).all()).toEqual({ 'C:\work\demo': { collapsed: false, more: false, fold: true }, 'C:\work\motor': { collapsed: false, more: false, opened: true }, '': { collapsed: false, more: false, fold: true } });
});
