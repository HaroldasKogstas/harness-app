import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { migrations } from './migrations.ts';
import { createQueueStore } from './queue.ts';
import { openSideStore, type SideStore } from './side-store.ts';

let tmp: string;
let store: SideStore;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-queue-'));
  store = openSideStore(tmp, migrations);
});

afterEach(() => {
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const text = (value: string) => [{ kind: 'text' as const, text: value }];

test('the side store keeps each queued Prompt in order with its parts and whether the Engine holds it, a new order sticks, and a removed Prompt goes', () => {
  const queue = createQueueStore(store.db);
  const a = queue.add('s1', text('one'), false);
  const b = queue.add('s1', text('two'), false);
  const c = queue.add('s1', text('/compact'), true);
  queue.add('s2', text('other'), false);
  queue.hold(a.uuid, true);

  expect(createQueueStore(store.db).list('s1')).toEqual([
    { uuid: a.uuid, parts: text('one'), held: true, later: false },
    { uuid: b.uuid, parts: text('two'), held: false, later: false },
    { uuid: c.uuid, parts: text('/compact'), held: false, later: true },
  ]);

  queue.move('s1', [c.uuid, a.uuid, b.uuid]);
  queue.remove(a.uuid);
  expect(queue.list('s1').map((item) => item.parts[0]?.text)).toEqual(['/compact', 'two']);
  expect(queue.sessions()).toEqual(['s1', 's2']);
});
