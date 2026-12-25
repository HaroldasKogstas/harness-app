import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { migrations } from './migrations.ts';
import { createSentPrompts, reachedEngine } from './sent-prompts.ts';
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

  expect(sent.last('s1')).toEqual({ uuid: 'u2', parts: [{ kind: 'text', text: 'second' }], at: expect.any(Number) });
  expect(sent.last('s3')).toBeNull();
});

test('a queued Prompt that the Queue gives to the Engine again after a reorder keeps one record with its uuid', () => {
  const sent = createSentPrompts(store.db);
  sent.record('s1', 'u1', [{ kind: 'text', text: 'Alpha' }]);
  sent.record('s1', 'u1', [{ kind: 'text', text: 'Alpha' }]);

  expect([...sent.of('s1')]).toEqual(['u1']);
  expect(sent.parts('s1', 'u1')).toEqual([{ kind: 'text', text: 'Alpha' }]);
});

const line = (value: unknown): string => `${JSON.stringify(value)}\n`;
const sent = { uuid: 'b7c1d2e3-0000-4000-8000-000000000001', at: Date.parse('2026-10-02T12:40:00.000Z'), text: 'Check the pages.' };
const queued = (operation: string, time: string, content: string, more = {}): string => line({ type: 'queue-operation', operation, timestamp: time, sessionId: 's1', content, ...more });

test('a Prompt reached the Engine when the transcript has its line, when the Engine holds it in its queue, or when a running turn took it, so a restart of the engine server does not send it again', () => {
  expect(reachedEngine(line({ type: 'user', uuid: sent.uuid, message: { role: 'user', content: sent.text } }), sent)).toBe(true);
  expect(reachedEngine(queued('enqueue', '2026-10-02T12:40:00.200Z', `${sent.text}\n\n<harness-note>\nA note.\n</harness-note>`), sent)).toBe(true);
  expect(reachedEngine(line({ type: 'attachment', uuid: 'a1', attachment: { type: 'queued_command', prompt: sent.text, source_uuid: sent.uuid } }), sent)).toBe(true);
  expect(reachedEngine(queued('remove', '2026-10-02T12:41:00.000Z', sent.text, { commandUuid: sent.uuid }), sent)).toBe(true);
  expect(reachedEngine(queued('enqueue', '2026-10-02T12:40:01.000Z', '[Image]'), { ...sent, text: '' })).toBe(true);
});

test('a Prompt is lost when the transcript has nothing of it: an older Prompt with the same text and the report of a task do not count', () => {
  expect(reachedEngine('', sent)).toBe(false);
  expect(reachedEngine(queued('enqueue', '2026-10-02T12:30:00.000Z', sent.text), sent)).toBe(false);
  expect(reachedEngine(queued('enqueue', '2026-10-02T12:40:10.000Z', '<task-notification>\n<task-id>t1</task-id>'), sent)).toBe(false);
  expect(reachedEngine(queued('enqueue', '2026-10-02T12:40:10.000Z', '<task-notification>\n<task-id>t1</task-id>'), { ...sent, text: '' })).toBe(false);
  expect(reachedEngine('{ cut "queue-operation" "enqueue"\n', sent)).toBe(false);
});

test('a Prompt that the user takes back is no longer the last sent one and has no text, and its uuid stays known', () => {
  const sent = createSentPrompts(store.db);
  sent.record('s1', 'u1', [{ kind: 'text', text: 'first' }]);
  sent.record('s1', 'u2', [{ kind: 'text', text: 'second' }]);

  sent.takenBack('s1', 'u2');

  expect(sent.last('s1')?.uuid).toBe('u1');
  expect(sent.parts('s1', 'u2')).toBeNull();
  expect([...sent.of('s1')]).toEqual(['u1', 'u2']);
});
