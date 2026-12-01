import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { contextOf } from './context-size.ts';

let tmp: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-context-'));
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('the context size of a Session is input plus cache writes plus cache reads of the last reply on the main chain, with the time of that reply and the time of the request that it answers', async () => {
  const file = path.join(tmp, 's1.jsonl');
  const reply = (uuid: string, second: number, usage: Record<string, number>, sidechain = false) => JSON.stringify({ type: 'assistant', uuid, isSidechain: sidechain, timestamp: new Date(Date.UTC(2026, 10, 1, 12, 0, second)).toISOString(), message: { role: 'assistant', content: [], usage } });
  fs.writeFileSync(file, [
    reply('a1', 1, { input_tokens: 1, cache_creation_input_tokens: 2, cache_read_input_tokens: 3, output_tokens: 9 }),
    JSON.stringify({ type: 'user', uuid: 'r1', isSidechain: false, timestamp: new Date(Date.UTC(2026, 10, 1, 11, 54, 2)).toISOString(), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'done' }] } }),
    JSON.stringify({ type: 'user', uuid: 'r2', isSidechain: true, timestamp: new Date(Date.UTC(2026, 10, 1, 11, 58, 0)).toISOString(), message: { role: 'user', content: 'side' } }),
    reply('a2', 2, { input_tokens: 10, cache_creation_input_tokens: 2000, cache_read_input_tokens: 120000, output_tokens: 50 }),
    reply('s1', 3, { input_tokens: 5, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 1 }, true),
    JSON.stringify({ type: 'assistant', uuid: 'e1', isSidechain: false, isApiErrorMessage: true, timestamp: new Date(Date.UTC(2026, 10, 1, 12, 0, 4)).toISOString(), message: { role: 'assistant', model: '<synthetic>', content: [{ type: 'text', text: 'API Error: 529' }], usage: { input_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 0 } } }),
    JSON.stringify({ type: 'user', uuid: 'u1', message: { role: 'user', content: 'Next' } }),
  ].join('\n') + '\n');

  expect(await contextOf(file)).toEqual({ size: 122010, lastReplyAt: Date.UTC(2026, 10, 1, 12, 0, 2), cacheAt: Date.UTC(2026, 10, 1, 11, 54, 2) });
  expect(await contextOf(path.join(tmp, 'missing.jsonl'))).toBeNull();
});
