import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { migrations } from './migrations.ts';
import { openRecentCommands, recentCommandsKept } from './recent-commands.ts';
import { openSideStore, type SideStore } from './side-store.ts';

let tmp: string;
let store: SideStore;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-recent-'));
  store = openSideStore(tmp, migrations);
});

afterEach(() => {
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('the recent command lines of a Project are newest first, with no doubles, at most 10, and one can go', () => {
  const recent = openRecentCommands(store.db, () => 1000);
  for (let index = 1; index <= 12; index++) recent.add('C:\\work\\motor', `echo ${index}`);
  recent.add('C:\\work\\motor', ' echo 5 ');
  recent.add('C:\\work\\motor', '   ');
  recent.add('C:\\work\\other', 'npm test');

  expect(recentCommandsKept).toBe(10);
  expect(recent.list('c:/work/motor/')).toEqual(['echo 5', 'echo 12', 'echo 11', 'echo 10', 'echo 9', 'echo 8', 'echo 7', 'echo 6', 'echo 4', 'echo 3']);
  recent.remove('C:\\work\\motor', 'echo 12');
  expect(recent.list('C:\\work\\motor')).toEqual(['echo 5', 'echo 11', 'echo 10', 'echo 9', 'echo 8', 'echo 7', 'echo 6', 'echo 4', 'echo 3']);
  expect(openRecentCommands(store.db).list('C:\\work\\other')).toEqual(['npm test']);
});
