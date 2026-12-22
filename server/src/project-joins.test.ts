import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { ListedSession } from '@harness/protocol/sessions';
import { migrations } from './migrations.ts';
import { createProjectHomes, openProjectJoins } from './project-joins.ts';
import { openSideStore, type SideStore } from './side-store.ts';

const laptop = '0b000000-0000-4000-8000-0000000000aa';
const server = '0b000000-0000-4000-8000-0000000000bb';

let tmp: string;
let store: SideStore;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-project-joins-'));
  store = openSideStore(tmp, migrations);
});

afterEach(() => {
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('a choice stays after a restart, the rule takes it back, and a removed Device takes its rows along', () => {
  const joins = openProjectJoins(store.db);
  joins.set(laptop, 'D:\\Work\\demo\\', 'alone');
  joins.set(laptop, 'D:/work/game', { path: 'C:\\work\\demo-game' });
  joins.set(server, 'E:\\demo', 'alone');
  joins.set(laptop, 'D:\\work\\DEMO', { path: 'C:\\work\\demo' });
  store.close();
  store = openSideStore(tmp, migrations);
  const again = openProjectJoins(store.db);
  expect(again.all()).toEqual([
    { device: laptop, project: 'd:\\work\\demo', joined: 'C:\\work\\demo' },
    { device: laptop, project: 'd:\\work\\game', joined: 'C:\\work\\demo-game' },
    { device: server, project: 'e:\\demo', joined: null },
  ]);
  again.set(laptop, 'D:\\work\\game', 'rule');
  again.forget((device) => device === laptop);
  expect(again.all()).toEqual([{ device: server, project: 'e:\\demo', joined: null }]);
});

test('a filter of a Project here names the folders of the same Project on the other PC', () => {
  const sessions = [{ project: { path: 'C:\\work\\demo-game', name: 'demo-game', folderGone: false, repo: 'github.com/demo/game' }, lastActivity: 1 } as ListedSession];
  const homes = createProjectHomes({ sessions: () => sessions, joins: () => [], peers: () => [{ device: laptop, path: 'D:\\code\\game', name: 'game', repo: 'github.com/demo/game', newest: 1 }, { device: laptop, path: 'D:\\code\\other', name: 'other', newest: 1 }] });
  expect(homes.on(laptop, ['C:\\work\\demo-game', 'C:\\work\\else'])).toEqual(['D:\\code\\game', 'C:\\work\\demo-game', 'C:\\work\\else']);
  expect(homes.of(laptop, 'D:\\code\\game')?.name).toBe('demo-game');
});
