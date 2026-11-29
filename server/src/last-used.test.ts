import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { openLastUsed } from './last-used.ts';
import { migrations } from './migrations.ts';
import { openSideStore, type SideStore } from './side-store.ts';

let tmp: string;
let store: SideStore;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-last-used-'));
  store = openSideStore(tmp, migrations);
});

afterEach(() => {
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('a record is the last used options globally and in its Project, in any path form, and survives a restart', () => {
  const used = openLastUsed(store.db);
  expect(used.get(null)).toBeNull();
  used.record('C:/work/motor', { model: 'claude-sonnet-5-5', effort: 'high', permissionMode: 'plan' }, 10);
  used.record('C:/work/demo', { model: 'claude-haiku-5-5', effort: null, permissionMode: 'auto' }, 20);
  expect(used.get(null)).toEqual({ model: 'claude-haiku-5-5', effort: null, permissionMode: 'auto' });
  expect(used.get('c:/work/motor/')).toEqual({ model: 'claude-sonnet-5-5', effort: 'high', permissionMode: 'plan' });
  expect(used.get('C:/work/other')).toBeNull();

  store.close();
  store = openSideStore(tmp, migrations);
  expect(openLastUsed(store.db).get('C:/work/demo')).toEqual({ model: 'claude-haiku-5-5', effort: null, permissionMode: 'auto' });
});

test('an older record that comes late does not replace a newer one', () => {
  const used = openLastUsed(store.db);
  used.record('C:/work/motor', { model: 'claude-sonnet-5-5', effort: 'high', permissionMode: 'plan' }, 30);
  used.record('C:/work/motor', { model: 'claude-haiku-5-5', effort: 'low', permissionMode: 'auto' }, 20);
  expect(used.get(null)?.model).toBe('claude-sonnet-5-5');
  expect(used.get('C:/work/motor')?.model).toBe('claude-sonnet-5-5');
});
