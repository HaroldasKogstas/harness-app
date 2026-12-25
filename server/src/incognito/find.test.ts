import { expect, test } from 'vitest';
import { searchKinds } from '@harness/protocol/search';
import { appendMemoryFile, removeMemoryFiles } from '../transcript/memory-files.ts';
import { readSession } from '../transcript/reader.ts';
import { findInModel } from './find.ts';

test('Find in an incognito Session finds a word of a Prompt, a reply, and a tool call in the memory', async () => {
  const file = 'C:/own/projects/demo/11111111-1111-4111-8111-111111111111.jsonl';
  const line = (uuid: string, parent: string | null, type: string, message: unknown, origin?: unknown): string => JSON.stringify({ origin, parentUuid: parent, isSidechain: false, type, message, uuid, timestamp: '2026-01-01T10:00:00.000Z', sessionId: '11111111-1111-4111-8111-111111111111', cwd: 'C:\\work\\demo', userType: 'external', version: '2.1.355' });
  appendMemoryFile(file, `${[
    line('a1', null, 'user', { role: 'user', content: 'Fix the build of the lighthouse' }, { kind: 'human' }),
    line('a2', 'a1', 'assistant', { id: 'm1', role: 'assistant', model: 'claude-x', content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls lighthouse' } }] }),
    line('a3', 'a2', 'user', { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] }),
    line('a4', 'a3', 'assistant', { id: 'm2', role: 'assistant', model: 'claude-x', content: [{ type: 'text', text: 'The lighthouse builds now.' }] }),
  ].join('\n')}\n`);
  const model = await readSession(file, { olderFiles: [] });
  const hits = findInModel(model, { main: 'lighthouse', name: '', scope: [...searchKinds], forms: true });
  expect(hits.map((hit) => [hit.uuid, hit.kind])).toEqual([['a1', 'prompt'], ['a2', 'tool-call'], ['a4', 'reply']]);
  expect(findInModel(model, { main: 'harbor', name: '', scope: [...searchKinds], forms: true })).toEqual([]);
  removeMemoryFiles('C:/own');
});
