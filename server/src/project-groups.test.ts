import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { migrations } from './migrations.ts';
import { openProjectGroups } from './project-groups.ts';
import { openProjectViews } from './project-views.ts';
import { openSideStore, type SideStore } from './side-store.ts';

let tmp: string;
let store: SideStore;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-project-groups-'));
  store = openSideStore(tmp, migrations);
});

afterEach(() => {
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const open = () => {
  const views = openProjectViews(store.db);
  return { views, groups: openProjectGroups(store.db, views) };
};

test('a Project group keeps its name, order, fold, and Projects after a restart, and a delete moves its Projects back to the rest', () => {
  const { views, groups } = open();
  groups.run({ do: 'new', id: 'g1', name: 'Games', project: 'C:\\work\\demo-game' });
  groups.run({ do: 'new', id: 'g2', name: 'Tools' });
  groups.run({ do: 'place', project: 'C:\\work\\demo-tool', group: 'g1', order: [] });
  groups.run({ do: 'rename', id: 'g2', name: 'Apps' });
  groups.run({ do: 'fold', id: 'g1', folded: true });
  groups.run({ do: 'order', ids: ['g2', 'g1'] });
  groups.run({ do: 'place', project: 'C:\\work\\demo-tool', group: 'g1', order: ['C:\\work\\demo-tool', 'C:\\work\\demo-game'] });
  groups.run({ do: 'place', project: 'C:\\work\\demo-app', group: 'missing', order: [] });
  expect(groups.all()).toEqual([
    { id: 'g2', name: 'Apps', folded: false },
    { id: 'g1', name: 'Games', folded: true },
  ]);
  expect(views.all()).toEqual({ 'C:\\work\\demo-game': { collapsed: false, more: false, group: 'g1', position: 1 }, 'C:\\work\\demo-tool': { collapsed: false, more: false, group: 'g1', position: 0 } });
  store.close();

  store = openSideStore(tmp, migrations);
  const again = open();
  expect(again.groups.all().map((group) => group.name)).toEqual(['Apps', 'Games']);
  expect(again.views.all()['C:\\work\\demo-tool']).toEqual({ collapsed: false, more: false, group: 'g1', position: 0 });
  again.groups.run({ do: 'place', project: 'C:\\work\\demo-game', group: 'g2', order: [] });
  expect(again.views.all()['C:\\work\\demo-game']).toEqual({ collapsed: false, more: false, group: 'g2', position: 0 });
  again.groups.run({ do: 'delete', id: 'g1' });
  expect(again.groups.all()).toEqual([{ id: 'g2', name: 'Apps', folded: false }]);
  expect(again.views.all()['C:\\work\\demo-tool']).toEqual({ collapsed: false, more: false, position: 0 });
  again.groups.run({ do: 'place', project: 'C:\\work\\demo-game', group: null, order: [] });
  expect(again.views.all()['C:\\work\\demo-game']).toEqual({ collapsed: false, more: false });
});
