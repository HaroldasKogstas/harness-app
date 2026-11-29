import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { migrations } from './migrations.ts';
import { createSentPrompts } from './sent-prompts.ts';
import { openSideStore, type SideStore } from './side-store.ts';

let tmp: string;
let store: SideStore;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-sent-'));
  store = openSideStore(tmp, migrations);
});

afterEach(() => {
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('the last sent Prompt of a Session gives its uuid and its parts', async () => {
  const sent = createSentPrompts(store.db);
  sent.record('s1', 'u1', [{ kind: 'text', text: 'first' }]);
  await new Promise((resolve) => setTimeout(resolve, 5));
  sent.record('s1', 'u2', [{ kind: 'text', text: 'second' }]);
  sent.record('s2', 'u3', [{ kind: 'text', text: 'other' }]);

  expect(sent.last('s1')).toEqual({ uuid: 'u2', parts: [{ kind: 'text', text: 'second' }] });
  expect(sent.last('s3')).toBeNull();
});

test('a queued Prompt that the Queue gives to the Engine again after a reorder keeps one record with its uuid', () => {
  const sent = createSentPrompts(store.db);
  sent.record('s1', 'u1', [{ kind: 'text', text: 'Alpha' }]);
  sent.record('s1', 'u1', [{ kind: 'text', text: 'Alpha' }]);

  expect([...sent.of('s1')]).toEqual(['u1']);
  expect(sent.parts('s1', 'u1')).toEqual([{ kind: 'text', text: 'Alpha' }]);
});
