import path from 'node:path';
import type { TranscriptEvent } from '@harness/extension-api';
import { inputLogLine, outputLogLine } from '@harness/protocol/incognito';
import { afterEach, expect, test } from 'vitest';
import { promptMedia, toolMedia } from '../chat/tool-detail.ts';
import { memoryText, removeMemoryFiles } from '../transcript/memory-files.ts';
import { createSessionCache } from '../transcript/reader.ts';
import { createMemoryTranscript, type MemoryTranscript } from './transcript.ts';

const sessionId = '11111111-1111-4111-8111-111111111111';
const folder = path.join('C:\\work\\made-up\\incognito', sessionId);
const at = (second: number): string => new Date(Date.UTC(2026, 0, 2, 3, 4, second)).toISOString();

afterEach(() => removeMemoryFiles(folder));

const assistant = (uuid: string, id: string, block: object, more: object = {}) => ({ type: 'assistant', uuid, timestamp: at(2), message: { id, role: 'assistant', model: 'claude-opus-5-6', stop_reason: null, usage: { input_tokens: 10, output_tokens: 1 }, content: [block] }, parent_tool_use_id: null, ...more });
const text = (value: string) => ({ type: 'text', text: value });
const call = (id: string, name: string, input: object) => ({ type: 'tool_use', id, name, input });
const delta = (stop: string) => ({ type: 'stream_event', uuid: `delta-${stop}-${Math.random()}`, event: { type: 'message_delta', delta: { stop_reason: stop }, usage: { output_tokens: 7 } }, parent_tool_use_id: null });
const prompt = (uuid: string, content: unknown, more: object = {}) => ({ type: 'user', uuid, timestamp: at(1), message: { role: 'user', content }, parent_tool_use_id: null, isReplay: true, ...more });
const answer = (uuid: string, id: string, content: string, more: object = {}) => ({ type: 'user', uuid, timestamp: at(3), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content }] }, parent_tool_use_id: null, ...more });
const system = (subtype: string, more: object) => ({ type: 'system', subtype, uuid: `${subtype}-${JSON.stringify(more).length}`, written_at: at(4), ...more });
const result = (uuid: string) => ({ type: 'result', subtype: 'success', uuid, result: 'made-up' });

function open(limit?: number): { memory: MemoryTranscript; events: TranscriptEvent[]; take(...messages: object[]): string[] } {
  const events: TranscriptEvent[] = [];
  const memory = createMemoryTranscript({ folder, sessionId, cwd: 'C:\\work\\demo', sentPrompts: () => new Set(['p1', 'p2', 'p3', 'p4']), emit: (event) => events.push(event), ...(limit === undefined ? {} : { limit }) });
  return {
    memory,
    events,
    take: (...messages) =>
      messages.flatMap((message) => {
        const kept = outputLogLine(JSON.stringify(message));
        if (kept !== null) memory.take(kept);
        return kept === null ? [] : [kept];
      }),
  };
}

const read = (memory: MemoryTranscript) => createSessionCache().read(memory.file, { sentPrompts: new Set(['p1', 'p2', 'p3', 'p4']) });

const talk = [
  prompt('p1', [text('Fix the build')]),
  assistant('a1', 'm1', text('I look first.')),
  assistant('a2', 'm1', call('t1', 'Bash', { command: 'npm test' })),
  delta('tool_use'),
  answer('r1', 't1', 'ok', { tool_use_result: { stdout: 'ok' } }),
  assistant('a3', 'm2', call('t2', 'Agent', { prompt: 'Look around', description: 'Look' })),
  delta('tool_use'),
  system('task_started', { task_id: 'aaa1', tool_use_id: 't2', task_type: 'local_agent', subagent_type: 'Explore', description: 'Look', prompt: 'Look around', is_backgrounded: false }),
  assistant('s1', 'm3', call('t3', 'Read', { file_path: 'a.txt' }), { parent_tool_use_id: 't2', agent_id: 'aaa1' }),
  answer('s2', 't3', 'text', { parent_tool_use_id: 't2', agent_id: 'aaa1' }),
  assistant('s3', 'm4', text('All fine.'), { parent_tool_use_id: 't2', agent_id: 'aaa1' }),
  answer('r2', 't2', 'All fine.', { tool_use_result: { agentId: 'aaa1' } }),
  prompt('p2', 'And the lint', {}),
  assistant('a4', 'm5', text('Done.')),
  delta('end_turn'),
  result('e1'),
];

test('makes the lines of a transcript from the stream of Claude Code', async () => {
  const { memory, events, take } = open();
  take(...talk);
  const session = await read(memory);
  expect(session.lines.map((line) => [line.kind, line.stopReason ?? null])).toEqual([
    ['prompt', null],
    ['reply', 'tool_use'],
    ['reply', 'tool_use'],
    ['tool-result', null],
    ['reply', 'tool_use'],
    ['tool-result', null],
    ['queued-prompt', null],
    ['reply', 'end_turn'],
  ]);
  expect(session.turns.map((turn) => turn.endedBy)).toEqual(['reply']);
  expect(session.subagents.map((agent) => [agent.agentId, agent.agentType, agent.description, agent.toolUseId])).toEqual([['aaa1', 'Explore', 'Look', 't2']]);
  expect(session.subagents[0]?.lines.map((line) => [line.kind, line.stopReason ?? null])).toEqual([['user', null], ['reply', 'tool_use'], ['tool-result', null], ['reply', 'end_turn']]);
  const main = events.flatMap((event) => (event.type === 'lines' && event.file.kind === 'transcript' ? event.lines.map((line) => line.uuid) : []));
  expect(main).toEqual(session.lines.map((line) => line.uuid));
});

test('gives the same transcript again when the lines come a second time', () => {
  const { memory, take } = open();
  const log = take(...talk);
  const once = memoryText(memory.file);
  for (const line of log) memory.take(line);
  expect(memoryText(memory.file)).toBe(once);
  memory.remove();
  const again = open().memory;
  for (const line of log) again.take(line);
  expect(memoryText(again.file)).toBe(once);
});

test('starts a Turn for a background task that reports back, and ends one at an error and at a Stop', async () => {
  const { memory, take } = open();
  take(
    prompt('p1', 'Start the watcher'),
    system('task_started', { task_id: 'bbb1', tool_use_id: 't1', task_type: 'local_bash', is_backgrounded: true }),
    assistant('a1', 'm1', text('It runs.')),
    delta('end_turn'),
    result('e1'),
    system('task_notification', { task_id: 'bbb1', tool_use_id: 't1', status: 'completed', summary: 'Background command "watch" completed (exit code 0)' }),
    assistant('a2', 'm2', text('It is over.')),
    delta('end_turn'),
    result('e2'),
    prompt('p2', 'Go on'),
    assistant('a3', 'm3', text('API Error: 400'), { error: 'invalid_request' }),
    result('e3'),
    prompt('p3', 'Again'),
    assistant('a4', 'm4', text('Half a'), { aborted: true }),
    { type: 'user', uuid: 'i1', message: { role: 'user', content: [text('[Request interrupted by user]')] }, parent_tool_use_id: null },
    result('e4'),
  );
  const session = await read(memory);
  expect(session.lines.map((line) => line.kind)).toEqual(['prompt', 'reply', 'task-notification', 'reply', 'prompt', 'api-error', 'prompt', 'reply', 'interrupt']);
  expect(session.turns.map((turn) => turn.endedBy)).toEqual(['reply', 'reply', 'api-error', 'interrupt']);
});

test('writes a Prompt when its Turn starts, and a command when the Engine names it', () => {
  const { memory, take } = open();
  const kinds = (): string[] => memoryText(memory.file).split('\n').slice(0, -1).map((line) => String((JSON.parse(line) as { message: { content: unknown } }).message.content));
  memory.sent(JSON.stringify(prompt('p1', 'Fix the build', { isReplay: undefined })));
  memory.sent(JSON.stringify(prompt('p2', '/compact', { isReplay: undefined })));
  expect(kinds()).toEqual([]);
  take({ type: 'system', subtype: 'init', uuid: 'i1', user_message_uuids: ['p1'] });
  expect(kinds()).toEqual(['Fix the build']);
  take(prompt('p1', 'Fix the build'), result('e1'), { type: 'system', subtype: 'init', uuid: 'i2', user_message_uuids: ['p2'] });
  expect(kinds()).toEqual(['Fix the build']);
  take(prompt('p2', '<command-name>/compact</command-name>'));
  expect(kinds()).toEqual(['Fix the build', '<command-name>/compact</command-name>']);
});

test('shows the Prompt of the running Turn again after a restart of the engine server, with its time', async () => {
  const { memory, take } = open();
  const kept = inputLogLine(JSON.stringify(prompt('p1', [text('Fix the build')], { isReplay: undefined, timestamp: undefined }))) ?? '';
  memory.take(kept);
  take({ type: 'system', subtype: 'init', uuid: 'i1', user_message_uuids: ['p1'] });
  const session = await read(memory);
  expect(session.lines.map((line) => [line.kind, line.uuid, line.timestamp])).toEqual([['prompt', 'p1', (JSON.parse(kept) as { timestamp: string }).timestamp]]);
  take(prompt('p1', [text('Fix the build')]), assistant('a1', 'm1', text('Done.')), delta('end_turn'), result('e1'));
  expect((await read(memory)).lines.map((line) => line.kind)).toEqual(['prompt', 'reply']);
});

test('ends a Turn at its result when the stream sent no parts of the reply', async () => {
  const { memory, take } = open();
  take(prompt('p1', 'Fix the build'), assistant('a1', 'm1', text('Done.')), result('e1'));
  const session = await read(memory);
  expect(session.lines.map((line) => [line.kind, line.stopReason ?? null])).toEqual([['prompt', null], ['reply', 'end_turn']]);
  expect(session.turns.map((turn) => turn.endedBy)).toEqual(['reply']);
});

test('puts the output of a command below the command, and marks the summary of a compaction', async () => {
  const { memory, take } = open();
  take(
    prompt('p1', 'Fix the build'),
    assistant('a1', 'm1', text('Done.')),
    delta('end_turn'),
    result('e1'),
    system('compact_boundary', { compact_metadata: { trigger: 'manual', pre_tokens: 900, post_tokens: 90 } }),
    prompt('c1', 'The summary', { isReplay: false, isSynthetic: true }),
    prompt('c2', '<local-command-stdout>Compacted</local-command-stdout>'),
    prompt('c3', '<command-name>/compact</command-name>'),
    result('e2'),
  );
  expect((await read(memory)).lines.map((line) => line.kind)).toEqual(['prompt', 'reply', 'compaction', 'compact-summary', 'command', 'command-output']);
});

test('gives the picture of a Prompt and the picture of a tool result from memory', async () => {
  const picture = (bytes: string) => ({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: Buffer.from(bytes).toString('base64') } });
  const { memory, take } = open();
  take(prompt('p1', [text('Look at this'), picture('picture of the Prompt')]), assistant('a1', 'm1', call('t1', 'Read', { file_path: 'C:\\work\\demo\\shot.png' })), delta('tool_use'), {
    ...prompt('r1', [{ type: 'tool_result', tool_use_id: 't1', content: [picture('picture of the tool')] }]),
    isReplay: undefined,
  });
  const session = await read(memory);
  expect([(await promptMedia(session, 'p1', 0))?.body.toString(), (await toolMedia(session, 't1', 0))?.body.toString()]).toEqual(['picture of the Prompt', 'picture of the tool']);
});

test('keeps the pasted text of a Prompt, and shortens the oldest lines over the size limit', async () => {
  const { memory, take } = open(20_000);
  const fact = inputLogLine(JSON.stringify({ type: 'user', uuid: 'p1', message: { role: 'user', content: 'Look' }, inline_pastes: [{ id: 1, text: 'made-up paste' }] }));
  if (fact !== null) memory.take(fact);
  take(prompt('p1', 'Look'));
  expect(memoryText(memory.file)).toContain('made-up paste');
  take(assistant('a1', 'm1', text(`first ${'x'.repeat(9000)}`)), delta('end_turn'), assistant('a2', 'm2', text(`second ${'y'.repeat(9000)}`)), delta('end_turn'), assistant('a3', 'm3', text(`third ${'z'.repeat(9000)}`)), delta('end_turn'));
  const kept = memoryText(memory.file);
  expect(kept.length).toBeLessThan(20_000);
  expect(kept).toContain('third');
  expect(kept).toContain('first');
  expect((await read(memory)).lines).toHaveLength(4);
});
