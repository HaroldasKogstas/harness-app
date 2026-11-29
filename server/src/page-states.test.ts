import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { migrations } from './migrations.ts';
import { createPageStates } from './page-states.ts';
import { openSideStore, type SideStore } from './side-store.ts';

let tmp: string;
let store: SideStore;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-page-states-'));
  store = openSideStore(tmp, migrations);
});

afterEach(() => {
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('the side store keeps the last state of each page, and a page with no row gives null', async () => {
  const pages = createPageStates(store.db);
  expect(await pages.get('stats.main')).toBeNull();

  await pages.set('stats.main', { range: '7d', per: 'day' });
  await pages.set('stats.main', { range: '30d', per: 'week' });
  await pages.set('other.main', { filter: 'x' });

  expect(await createPageStates(store.db).get('stats.main')).toEqual({ range: '30d', per: 'week' });
  expect(await pages.get('other.main')).toEqual({ filter: 'x' });
});
