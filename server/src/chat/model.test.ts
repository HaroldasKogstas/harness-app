import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { agentPrompt } from '@harness/protocol/agent-message';
import type { ChatModel, WorkItem } from '@harness/protocol/chat';
import { atOnce } from '@harness/protocol/slices';
import { longTranscriptLines } from '../../../test/helpers/long-transcript.ts';
import { createSessionCache, readSession } from '../transcript/reader.ts';
import { apiErrorText } from '../transcript/rules.ts';
import { chatBuilder, chatOf, laneTools, targetsOf } from './model.ts';
import { reportOf } from './reports.ts';

type Line = Record<string, unknown>;

let tmp: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-chat-'));
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

const at = (second: number): string => new Date(Date.UTC(2026, 9, 2, 12, 40, 0) + second * 1000).toISOString();

const message = (uuid: string, parentUuid: string | null, second: number, extra: Line): Line => ({
  parentUuid,
  isSidechain: false,
  uuid,
  timestamp: at(second),
  entrypoint: 'cli',
  cwd: 'C:\\work\\demo',
  version: '2.1.286',
  gitBranch: 'feature/chat-view',
  ...extra,
});

const prompt = (uuid: string, parentUuid: string | null, second: number, text: string, extra: Line = {}): Line =>
  message(uuid, parentUuid, second, { type: 'user', message: { role: 'user', content: text }, origin: { kind: 'human' }, promptSource: 'typed', ...extra });

const reply = (uuid: string, parentUuid: string, second: number, id: string, block: Line, options: { stop?: string; out?: number } = {}): Line =>
  message(uuid, parentUuid, second, {
    type: 'assistant',
    message: { id, role: 'assistant', model: 'claude-opus-5-5', content: [block], stop_reason: options.stop ?? null, usage: { input_tokens: 5, output_tokens: options.out ?? 1 } },
  });

const text = (value: string): Line => ({ type: 'text', text: value });

const call = (id: string, name: string, input: Line = {}): Line => ({ type: 'tool_use', id, name, input });

const result = (uuid: string, parentUuid: string, second: number, toolUseId: string, output: string, isError = false): Line =>
  message(uuid, parentUuid, second, { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: toolUseId, content: output, is_error: isError }] } });

const duration = (uuid: string, parentUuid: string, second: number, ms: number): Line => message(uuid, parentUuid, second, { type: 'system', subtype: 'turn_duration', durationMs: ms });

async function chatOfLines(lines: readonly Line[], sentPrompts?: ReadonlySet<string>): Promise<ReturnType<typeof chatOf>> {
  const file = path.join(tmp, 'c4a7e000-0000-4000-8000-000000000001.jsonl');
  fs.writeFileSync(file, lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
  return chatOf(await readSession(file, { sentPrompts }));
}

test('a Prompt is its own row before its Turn, and a finished Turn holds the reply, the model, the finish time, the tokens, and the time of turn_duration', async () => {
  const chat = await chatOfLines([
    prompt('p1', null, 0, 'Say hello.'),
    reply('a1', 'p1', 2, 'msg_1', text('Hello.'), { stop: 'end_turn', out: 12 }),
    duration('d1', 'a1', 3, 2500),
  ]);

  expect(chat.rows).toEqual([
    { kind: 'prompt', id: 'p1', text: 'Say hello.', time: at(0), pastes: [] },
    {
      kind: 'turn',
      id: 'turn-p1',
      work: [],
      counts: { tools: 0, subagents: 0, thinking: 0, thinkingMs: 0, errors: 0 },
      reply: 'Hello.',
      end: 'reply',
      ms: 2500,
      started: at(0),
      model: 'claude-opus-5-5',
      finished: at(2),
      outputTokens: 12,
      workTokens: { total: 12, main: 12, subagents: null, cacheReads: null },
      replyKind: 'interim',
      endLine: 'a1',
    },
  ]);
});

test('the last reply that a Fork copied shows no time of its own, because its line has the time of the Fork', async () => {
  const copied = (line: Line): Line => ({ ...line, forkedFrom: { sessionId: 'source', messageUuid: line['uuid'] } });
  const read = [copied(prompt('p1', null, 0, 'Read the file.')), copied(reply('a1', 'p1', 2, 'msg_1', call('t1', 'Read'))), copied(result('r1', 'a1', 3, 't1', 'done'))];
  const times = async (lines: readonly Line[]): Promise<unknown> => (await chatOfLines(lines)).rows.flatMap((row) => (row.kind === 'turn' ? [[row.ms, row.finished]] : []));
  const next = [prompt('p2', 'a2', 50, 'Go on.'), reply('a3', 'p2', 54, 'msg_3', text('Right.'), { stop: 'end_turn' })];

  expect(await times([...read, copied(reply('a2', 'r1', 45, 'msg_2', text('Done.'), { stop: 'end_turn' })), ...next])).toEqual([[3000, null], [4000, at(54)]]);
  expect(await times([copied(prompt('p1', null, 0, 'Say one thing.')), copied(reply('a2', 'p1', 45, 'msg_2', text('One thing.'), { stop: 'end_turn' })), ...next])).toEqual([[null, null], [4000, at(54)]]);
});

test('a Turn holds the effort and the fast mode of its reply line, and a Turn of an older transcript with no effort has none', async () => {
  const tuned = (line: Line, effort: string, speed: string): Line => {
    const body = line.message as Line;
    return { ...line, effort, message: { ...body, usage: { ...(body.usage as Line), speed } } };
  };
  const chat = await chatOfLines([
    prompt('p1', null, 0, 'Say hello.'),
    tuned(reply('a1', 'p1', 1, 'msg_1', call('t1', 'Bash', { command: 'npm test' }), { stop: 'tool_use' }), 'max', 'standard'),
    result('r1', 'a1', 2, 't1', 'ok'),
    tuned(reply('a2', 'r1', 3, 'msg_2', text('Hello.'), { stop: 'end_turn' }), 'high', 'standard'),
    prompt('p2', 'a2', 4, 'Again, fast.'),
    tuned(reply('a3', 'p2', 5, 'msg_3', text('Hello again.'), { stop: 'end_turn' }), 'xhigh', 'fast'),
    prompt('p3', 'a3', 6, 'Once more.'),
    reply('a4', 'p3', 7, 'msg_4', text('Hello once more.'), { stop: 'end_turn' }),
  ]);

  expect(chat.rows.flatMap((row) => (row.kind === 'turn' ? [[row.id, row.effort, row.fast]] : []))).toEqual([
    ['turn-p1', 'high', undefined],
    ['turn-p2', 'xhigh', true],
    ['turn-p3', undefined, undefined],
  ]);
});

test('the text that Claude writes between tool calls goes into the Work line, the reply is the text after the last tool call, and the chips count the tool calls, the Subagents, and the errors', async () => {
  const chat = await chatOfLines([
    prompt('p1', null, 0, 'Find the slow test.'),
    reply('a1', 'p1', 1, 'msg_1', text('I will look at the timers first.')),
    reply('a2', 'a1', 2, 'msg_1', call('t1', 'Grep', { pattern: 'setTimeout' }), { stop: 'tool_use', out: 40 }),
    result('r1', 'a2', 3, 't1', '3 matches'),
    reply('a3', 'r1', 4, 'msg_2', call('t2', 'Bash', { command: 'npm test' }), { stop: 'tool_use', out: 30 }),
    result('r2', 'a3', 9, 't2', 'exit 1', true),
    reply('a4', 'r2', 10, 'msg_3', text('The test waits for a real timer.')),
    reply('a5', 'a4', 11, 'msg_3', call('t3', 'Agent', { description: 'Check the other suites' }), { stop: 'tool_use', out: 50 }),
    result('r3', 'a5', 30, 't3', 'No other slow test.'),
    reply('a6', 'r3', 31, 'msg_4', text('The test now uses fake timers.'), { stop: 'end_turn', out: 60 }),
    reply('a7', 'a6', 31, 'msg_4', text('The suite runs in 2 s.'), { stop: 'end_turn', out: 70 }),
  ]);

  const turn = chat.rows[1];
  expect(turn).toMatchObject({
    kind: 'turn',
    work: [
      { kind: 'note', id: 'a1', text: 'I will look at the timers first.' },
      { kind: 'tool', id: 't1', name: 'Grep', error: false },
      { kind: 'tool', id: 't2', name: 'Bash', error: true },
      { kind: 'note', id: 'a4', text: 'The test waits for a real timer.' },
      { kind: 'tool', id: 't3', name: 'Agent', error: false },
    ],
    counts: { tools: 2, subagents: 1, thinking: 0, thinkingMs: 0, errors: 1 },
    reply: 'The test now uses fake timers.\n\nThe suite runs in 2 s.',
    ms: 31000,
    finished: at(31),
    outputTokens: 40 + 30 + 50 + 70,
  });
});

test('a thinking block goes into the Work line with its text when the transcript has it, and its time is the gap to the line before it, or no time when there is no gap', async () => {
  const chat = await chatOfLines([
    prompt('p1', null, 0, 'Plan the fix.'),
    reply('a1', 'p1', 6, 'msg_1', { type: 'thinking', thinking: 'Look at the timers first.', signature: 's' }),
    reply('a2', 'a1', 6, 'msg_1', call('t1', 'Read'), { stop: 'tool_use' }),
    result('r1', 'a2', 7, 't1', '12 lines'),
    reply('a3', 'r1', 7, 'msg_2', { type: 'thinking', thinking: '', signature: 's' }),
    reply('a4', 'a3', 10.6, 'msg_2', { type: 'redacted_thinking', data: 'x' }),
    reply('a5', 'a4', 11, 'msg_2', text('Done.'), { stop: 'end_turn' }),
  ]);

  expect(chat.rows[1]).toMatchObject({
    work: [
      { kind: 'thinking', id: 'a1', text: 'Look at the timers first.', ms: 6000 },
      { kind: 'tool', id: 't1', name: 'Read' },
      { kind: 'thinking', id: 'a3', text: '', ms: null },
      { kind: 'thinking', id: 'a4', text: '', ms: 3600 },
    ],
    counts: { tools: 1, thinking: 3, thinkingMs: 9600 },
    reply: 'Done.',
  });
});

test('a thinking block that the server tagged as narration is a text for the user: a note in view when tool calls follow it, and the reply of the running Turn while it is the newest line', async () => {
  const summary = 'The plan for the demo-game build is ready, with two packages and a check at the end. Two choices for you: the default limit of the subagents (20, which you can raise in Settings), and one short real Prompt in a scratch Project before the update.';
  const narration = { type: 'thinking', thinking: summary, signature: 'CAESHAoNGAJCCW5hcnJhdGlvbiILZGVtby1jaXBoZXIaBGRlbW8=' };
  const start = [
    prompt('p1', null, 0, 'Fix the build.'),
    reply('a1', 'p1', 2, 'msg_1', { type: 'thinking', thinking: 'Read the build log first.', signature: 'CAESGwoMGAJCCHRoaW5raW5nIgtkZW1vLWNpcGhlchoEZGVtbw==' }),
    reply('a2', 'a1', 3, 'msg_1', narration),
  ];
  const running = await chatOfLines(start);
  expect(running.rows[1]).toMatchObject({ work: [{ kind: 'thinking', id: 'a1', text: 'Read the build log first.' }], reply: summary, end: null });

  const chat = await chatOfLines([...start, reply('a3', 'a2', 4, 'msg_1', call('t1', 'Write'), { stop: 'tool_use' }), result('r1', 'a3', 5, 't1', 'written'), reply('a4', 'r1', 6, 'msg_2', text('Two agents run now.'), { stop: 'end_turn' })]);
  expect(chat.rows[1]).toMatchObject({
    work: [{ kind: 'thinking', id: 'a1' }, { kind: 'note', id: 'a2', text: summary, forYou: true }, { kind: 'tool', id: 't1' }],
    counts: { tools: 1, thinking: 1 },
    reply: 'Two agents run now.',
  });
});

test('only your Prompts are Prompt rows: an isMeta line, a task notification, a Subagent hand-back, and a message from another Session show as other rows, before the Turn that they start', async () => {
  const user = (uuid: string, parentUuid: string, second: number, content: string, extra: Line): Line =>
    message(uuid, parentUuid, second, { type: 'user', message: { role: 'user', content }, ...extra });
  const chat = await chatOfLines([
    prompt('p1', null, 0, 'Run the suite in the background.'),
    reply('a1', 'p1', 1, 'msg_1', text('Started.'), { stop: 'end_turn' }),
    user('m1', 'a1', 2, '<local-command-caveat>Made-up caveat.</local-command-caveat>', { origin: { kind: 'human' }, isMeta: true }),
    user('n1', 'm1', 3, '<task-notification>The suite passed.</task-notification>', { origin: { kind: 'task-notification' } }),
    reply('a2', 'n1', 4, 'msg_2', text('The suite passed.'), { stop: 'end_turn' }),
    user('h1', 'a2', 5, 'Another Claude session sent a message: <agent-message from="helper">[Subagent hand-back] Done.</agent-message>', {
      origin: { kind: 'peer', handback: true },
      turnOrigin: 'peer',
    }),
    reply('a3', 'h1', 6, 'msg_3', text('The helper is done.'), { stop: 'end_turn' }),
    user('x1', 'a3', 7, '<system-reminder>\n<cross-session-message from="other">Made-up note.</cross-session-message>\n</system-reminder>', { turnOrigin: 'sdk' }),
    reply('a4', 'x1', 8, 'msg_4', text('Noted.'), { stop: 'end_turn' }),
  ]);

  expect(chat.rows.map((row) => (row.kind === 'line' ? `line:${row.line}` : row.kind))).toEqual([
    'prompt',
    'turn',
    'line:meta',
    'report',
    'turn',
    'report',
    'turn',
    'message',
    'turn',
  ]);
  expect(chat.rows.filter((row) => row.kind === 'prompt').map((row) => row.id)).toEqual(['p1']);
  expect(chat.rows.flatMap((row) => (row.kind === 'turn' ? [row.reply] : []))).toEqual(['Started.', 'The suite passed.', 'The helper is done.', 'Noted.']);
});

test('a user line with plain text and no origin is a Message row, and a system reminder with no origin stays hidden', async () => {
  const user = (uuid: string, parentUuid: string | null, second: number, content: string, extra: Line): Line =>
    message(uuid, parentUuid, second, { type: 'user', message: { role: 'user', content }, ...extra });
  const chat = await chatOfLines([
    user('t1', null, 0, '<system-reminder>\nLinked sessions now.\n</system-reminder>\n\nDo the made-up task.', { entrypoint: 'claude-desktop', promptSource: 'sdk', turnOrigin: 'sdk' }),
    reply('a1', 't1', 1, 'msg_1', text('Done.'), { stop: 'end_turn' }),
    user('c1', 'a1', 2, '/compact', {}),
    user('s1', 'c1', 3, '<system-reminder>\n<side-sessions-event>Made-up event.</side-sessions-event>\n</system-reminder>', { entrypoint: 'claude-desktop', promptSource: 'sdk' }),
    user('s2', 's1', 4, '<system-reminder>\nThe session "Demo" ended its turn.\n</system-reminder>\n\n<side-sessions-event>Made-up event.</side-sessions-event>', { entrypoint: 'claude-desktop', promptSource: 'sdk', turnOrigin: 'sdk' }),
    user('s3', 's2', 5, '<system-reminder>\nLinked sessions now.\n</system-reminder>\n\n<side-sessions-event>None of the sessions works now.</side-sessions-event>', { entrypoint: 'claude-desktop', promptSource: 'sdk' }),
  ]);

  expect(chat.rows.map((row) => (row.kind === 'message' ? `message:${row.from}:${row.text}` : row.kind === 'line' ? `line:${row.line}` : row.kind))).toEqual([
    'message:the Claude app:Do the made-up task.',
    'turn',
    'message:Claude Code:/compact',
  ]);
});

test('a Prompt shows only the words of the user, not the system reminder that the Claude app put in front of them', async () => {
  const chat = await chatOfLines([
    prompt('p1', null, 0, '<system-reminder>\nThe session "Demo" ended its turn.\n</system-reminder>\n\nHow do I continue?', { entrypoint: 'claude-desktop' }),
    reply('a1', 'p1', 1, 'msg_1', text('Send the next Prompt.'), { stop: 'end_turn' }),
  ]);

  expect(chat.rows.flatMap((row) => (row.kind === 'prompt' ? [row.text] : []))).toEqual(['How do I continue?']);
});

test('a Prompt that Claude reads in the middle of a Turn is a Prompt row at its place in the Turn, and a message of a subagent read there is a report row', async () => {
  const queued = (uuid: string, parentUuid: string, second: number, prompt: string, extra: Line): Line =>
    message(uuid, parentUuid, second, { type: 'attachment', attachment: { type: 'queued_command', prompt, commandMode: 'prompt', ...extra } });
  const file = path.join(tmp, 'c4a7e000-0000-4000-8000-000000000001.jsonl');
  fs.writeFileSync(
    file,
    [
      prompt('p1', null, 0, 'Fix the build.', { promptSource: 'sdk', entrypoint: 'claude-desktop' }),
      reply('a1', 'p1', 2, 'msg_1', call('t1', 'Bash'), { stop: 'tool_use', out: 20 }),
      result('r1', 'a1', 8, 't1', 'exit 0'),
      queued('q1', 'r1', 9, 'Also run the tests.', { origin: { kind: 'human' } }),
      queued('q2', 'q1', 9, 'A made-up hand-back.', { origin: { kind: 'peer' }, isMeta: true }),
      queued('q3', 'q2', 9, 'Sent by the Harness.', { source_uuid: 'sent-1' }),
      reply('a2', 'q3', 10, 'msg_2', text('The build and the tests pass.'), { stop: 'end_turn', out: 40 }),
    ]
      .map((line) => `${JSON.stringify(line)}\n`)
      .join(''),
  );
  const model = await readSession(file, { sentPrompts: new Set(['sent-1']) });
  const chat = chatOf(model);

  expect(model.lines.map((line) => line.kind)).toEqual(['prompt', 'reply', 'tool-result', 'queued-prompt', 'attachment', 'queued-prompt', 'reply']);
  expect(model.turns.map((turn) => [turn.start, turn.end])).toEqual([['p1', 'a2']]);
  expect(chat.rows.map((row) => (row.kind === 'prompt' ? `prompt:${row.text}` : row.id))).toEqual([
    'prompt:Fix the build.',
    'turn-p1',
    'prompt:Also run the tests.',
    'q2',
    'prompt:Sent by the Harness.',
    'turn-q3',
  ]);
});

test('in a Session of the Harness with Remote Control on, a Prompt from the phone is a Prompt row with its own Turn, and one that Claude reads in the middle of a Turn is a Prompt row there', async () => {
  const harness = { entrypoint: 'sdk-ts', promptSource: 'sdk' };
  const queued = (uuid: string, parentUuid: string, second: number, text: string): Line =>
    message(uuid, parentUuid, second, { ...harness, type: 'attachment', attachment: { type: 'queued_command', prompt: text, commandMode: 'prompt', origin: { kind: 'human' } } });
  const chat = await chatOfLines(
    [
      message('p1', null, 0, { ...harness, type: 'user', message: { role: 'user', content: 'Fix the build.' } }),
      reply('a1', 'p1', 2, 'msg_1', text('The build passes.'), { stop: 'end_turn' }),
      { type: 'bridge-session', sessionId: 'c4a7e000-0000-4000-8000-000000000001', bridgeSessionId: 'cse_demo', lastSequenceNum: 0 },
      prompt('p2', 'a1', 30, 'Run the tests.', harness),
      reply('a2', 'p2', 32, 'msg_2', call('t1', 'Bash'), { stop: 'tool_use' }),
      result('r1', 'a2', 40, 't1', 'exit 0'),
      queued('q1', 'r1', 41, 'Also lint it.'),
      reply('a3', 'q1', 44, 'msg_3', text('The tests and the lint pass.'), { stop: 'end_turn' }),
    ],
    new Set(['p1']),
  );

  expect(chat.rows.map((row) => (row.kind === 'prompt' ? `prompt:${row.text}` : `${row.kind}:${row.id}`))).toEqual(['prompt:Fix the build.', 'turn:turn-p1', 'prompt:Run the tests.', 'turn:turn-p2', 'prompt:Also lint it.', 'turn:turn-q1']);
});

test('the work after a Prompt from the Queue counts from the moment when Claude read the Prompt, not from the moment when you sent it', async () => {
  const queued = (uuid: string, parentUuid: string, second: number, text: string): Line =>
    message(uuid, parentUuid, second, { type: 'attachment', attachment: { type: 'queued_command', prompt: text, commandMode: 'prompt', origin: { kind: 'human' } } });
  const chat = await chatOfLines([
    prompt('p1', null, 0, 'Fix the build.'),
    reply('a1', 'p1', 2, 'msg_1', call('t1', 'Bash'), { stop: 'tool_use' }),
    result('r1', 'a1', 602, 't1', 'exit 0'),
    queued('q1', 'r1', 5, 'Also lint it.'),
    queued('q2', 'q1', 8, 'Then run the tests.'),
    reply('a2', 'q2', 605, 'msg_2', { type: 'thinking', thinking: 'The lint first.' }),
    reply('a3', 'a2', 607, 'msg_2', text('All pass.'), { stop: 'end_turn' }),
  ]);

  const turns = chat.rows.filter((row) => row.kind === 'turn');
  expect(turns.map((turn) => [turn.id, turn.ms])).toEqual([
    ['turn-p1', 602_000],
    ['turn-q2', 5_000],
  ]);
  expect(turns.at(-1)?.counts.thinkingMs).toBe(3_000);
});

test('a Prompt after a Turn that ends on a tool call starts a new Turn, and the first Turn ends at its last line with its footer', async () => {
  const chat = await chatOfLines([
    prompt('p1', null, 0, 'Fix the build.', { promptSource: 'sdk', entrypoint: 'claude-desktop' }),
    reply('a1', 'p1', 2, 'msg_1', text('I will start with the compiler errors.')),
    reply('a2', 'a1', 3, 'msg_1', call('t1', 'Bash'), { stop: 'tool_use', out: 20 }),
    result('r1', 'a2', 8, 't1', 'exit 0'),
    prompt('p2', 'r1', 9, 'Also run the tests.', { promptSource: 'sdk', entrypoint: 'claude-desktop' }),
    reply('a3', 'p2', 10, 'msg_2', call('t2', 'Bash'), { stop: 'tool_use', out: 30 }),
    result('r2', 'a3', 20, 't2', 'exit 0'),
    reply('a4', 'r2', 21, 'msg_3', text('The build and the tests pass.'), { stop: 'end_turn', out: 40 }),
  ]);

  expect(chat.rows).toMatchObject([
    { kind: 'prompt', id: 'p1' },
    {
      kind: 'turn',
      id: 'turn-p1',
      work: [{ kind: 'note', text: 'I will start with the compiler errors.' }, { kind: 'tool', id: 't1' }],
      reply: '',
      end: 'reply',
      ms: 8000,
      model: 'claude-opus-5-5',
      finished: at(8),
      outputTokens: 20,
    },
    { kind: 'prompt', id: 'p2', text: 'Also run the tests.' },
    { kind: 'turn', id: 'turn-p2', work: [{ kind: 'tool', id: 't2' }], reply: 'The build and the tests pass.', end: 'reply', ms: 12000, finished: at(21), outputTokens: 70 },
  ]);
});

test('the model has the start time and the version of the first line for the first row, and the branch of the latest line for the chat header', async () => {
  const chat = await chatOfLines([
    prompt('p1', null, 0, 'Start.', { version: '2.1.280', gitBranch: 'main' }),
    reply('a1', 'p1', 1, 'msg_1', text('Started.'), { stop: 'end_turn' }),
    prompt('p2', 'a1', 60, 'Go on.', { version: '2.1.286', gitBranch: 'feature/chat-view' }),
    reply('a2', 'p2', 61, 'msg_2', text('Done.'), { stop: 'end_turn' }),
  ]);

  expect(chat).toMatchObject({ start: at(0), version: '2.1.280', branch: 'feature/chat-view' });
});

test('the text of an API error is a sentence, also when the API answered with JSON', () => {
  expect(apiErrorText('API Error: 529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}')).toBe('API Error: 529 Overloaded');
  expect(apiErrorText('API Error: 500 {"message":"Internal server error"}')).toBe('API Error: 500 Internal server error');
  expect(apiErrorText('API Error: 400 {"type":"error"}')).toBe('API Error: 400 {"type":"error"}');
  expect(apiErrorText('API Error: the tool {name} is unknown')).toBe('API Error: the tool {name} is unknown');
  expect(apiErrorText('API Error: Connection lost mid-response.')).toBe('API Error: Connection lost mid-response.');
});

test('the text of an API error holds no request ID, no name of a variable, and no words for an engineer', () => {
  expect(apiErrorText("API Error: Claude's response exceeded the 32000 output token maximum. To configure this behavior, set the CLAUDE_CODE_MAX_OUTPUT_TOKENS environment variable.")).toBe('The answer is cut, because it reached its maximum length. Ask Claude to go on.');
  expect(apiErrorText('Failed to authenticate. API Error: 401 OAuth token has expired. Please obtain a new token or refresh your existing token.')).toBe('Your sign-in is no longer valid.');
  expect(apiErrorText('Failed to authenticate: OAuth token revoked. Log in again.')).toBe('Your sign-in is no longer valid.');
  expect(apiErrorText('Failed to authenticate. API Error: 403 Attention Required! | Cloudflare')).toBe('Failed to authenticate. API Error: 403 Attention Required! | Cloudflare');
  expect(apiErrorText("API Error: Opus 5.6's safeguards flagged this message (https://www.anthropic.com/legal/aup). Claude Code can't respond to this message.\n\nTry rephrasing the request.\n\nRequest ID: req_demo1\n\nMessage ID: msg_demo1")).toBe("Opus 5.6's safeguards flagged this message (https://www.anthropic.com/legal/aup). Claude Code can't respond to this message.\n\nTry rephrasing the request.");
  expect(apiErrorText('Agent terminated early due to an API error: API Error: 529 Overloaded. Try again in a moment. (error type overloaded_error, HTTP 529, request id req_demo1, model sent to the API: claude-opus-5-5)')).toBe('Overloaded. Try again in a moment.');
});

test('an API error that stops a Turn shows after its Work line, tries of the API in a row are one line of the Work line and no error, and a Turn that you stopped ends with its interrupt line in the Work line', async () => {
  const chat = await chatOfLines([
    prompt('p1', null, 0, 'Try it.'),
    message('e0', 'p1', 4, { type: 'system', subtype: 'api_error', retryAttempt: 1, maxRetries: 10 }),
    message('e1', 'e0', 5, { type: 'system', subtype: 'api_error', error: { status: 529, formatted: '529 Overloaded', connection: null }, retryAttempt: 2, maxRetries: 10 }),
    message('e2', 'e1', 30, {
      type: 'assistant',
      isApiErrorMessage: true,
      apiErrorStatus: 529,
      message: { id: 'msg_e', role: 'assistant', model: '<synthetic>', content: [text('API Error: overloaded')] },
    }),
    prompt('p2', 'e2', 60, 'Try again.'),
    reply('a1', 'p2', 61, 'msg_1', call('t1', 'Read'), { stop: 'tool_use' }),
    message('i1', 'a1', 62, { type: 'user', message: { role: 'user', content: [text('[Request interrupted by user for tool use]')] } }),
  ]);

  expect(chat.rows).toMatchObject([
    { kind: 'prompt', id: 'p1' },
    { kind: 'turn', work: [{ kind: 'notice', id: 'e0', tone: 'warn', text: 'Claude is overloaded · try 2 of 10' }], counts: { errors: 0 }, end: 'api-error', reply: '' },
    { kind: 'notice', id: 'e2', tone: 'error', text: 'API Error: overloaded' },
    { kind: 'prompt', id: 'p2' },
    { kind: 'turn', work: [{ kind: 'tool', id: 't1' }, { kind: 'interrupt', id: 'i1', time: at(62) }], end: 'interrupt', reply: '' },
  ]);
});

test('a call that you refused in your own words is a refused call with your words, and no error of the Turn', async () => {
  const chat = await chatOfLines([
    prompt('p1', null, 0, 'Add the numbers.'),
    reply('a1', 'p1', 2, 'msg_1', call('t1', 'Bash', { command: 'echo 2' }), { stop: 'tool_use' }),
    { ...result('r1', 'a1', 4, 't1', 'Use a calculator', true), toolDenialKind: 'permission-rule', permissionDecision: { decision: 'reject', source: 'user_reject', reasonCode: 'unknown' } },
    reply('a2', 'r1', 6, 'msg_2', call('t2', 'Bash', { command: 'calc 2' }), { stop: 'tool_use' }),
    result('r2', 'a2', 7, 't2', 'Use a calculator', true),
    reply('a3', 'r2', 9, 'msg_3', text('I use one.'), { stop: 'end_turn' }),
  ]);

  expect(chat.rows.find((row) => row.kind === 'turn')).toMatchObject({
    counts: { errors: 1, refused: 1 },
    work: [
      { kind: 'tool', id: 't1', error: false, result: 'refused', refused: 'You refused this call and said: Use a calculator' },
      { kind: 'tool', id: 't2', error: true, errorText: 'Use a calculator' },
    ],
  });
});

test('a call that a deny rule of your own settings stopped names the rule, and not you', async () => {
  const chat = await chatOfLines([
    prompt('p1', null, 0, 'Add the numbers.'),
    reply('a1', 'p1', 2, 'msg_1', call('t1', 'Bash', { command: 'echo 2' }), { stop: 'tool_use' }),
    { ...result('r1', 'a1', 4, 't1', 'Permission to use Bash with command echo 2 has been denied.', true), toolDenialKind: 'permission-rule', permissionDecision: { decision: 'reject', source: 'user_reject', reasonType: 'rule', ruleSource: 'localSettings', reasonCode: 'rule:localSettings' } },
    reply('a2', 'r1', 6, 'msg_2', text('A rule denies it.'), { stop: 'end_turn' }),
  ]);

  expect(chat.rows.find((row) => row.kind === 'turn')).toMatchObject({ work: [{ kind: 'tool', id: 't1', error: false, result: 'refused', refused: 'A deny rule in your settings refused this call.' }] });
});

test('a Turn that ends with a synthetic line shows the model of its last real reply, or no model', async () => {
  const synthetic = (uuid: string, parentUuid: string, second: number, value: string, extra: Line): Line =>
    message(uuid, parentUuid, second, { type: 'assistant', ...extra, message: { id: `msg_${uuid}`, role: 'assistant', model: '<synthetic>', content: [text(value)], stop_reason: 'stop_sequence', usage: { input_tokens: 0, output_tokens: 0 } } });
  const chat = await chatOfLines([
    prompt('p1', null, 0, 'Try it.'),
    reply('a1', 'p1', 1, 'msg_1', text('Part one.')),
    synthetic('e1', 'a1', 2, 'API Error: overloaded', { isApiErrorMessage: true, apiErrorStatus: 529 }),
    prompt('p2', 'e1', 3, 'Never mind.'),
    synthetic('n1', 'p2', 4, 'No response requested.', {}),
  ]);

  expect(chat.rows.flatMap((row) => (row.kind === 'turn' ? [row.model] : []))).toEqual(['claude-opus-5-5', null]);
});

test('a Turn that the end of its program cut has no reply, no time after its last line, and no tokens, also when the Engine wrote its own line for it', async () => {
  const noResponse = (uuid: string, parentUuid: string, second: number): Line =>
    message(uuid, parentUuid, second, { type: 'assistant', message: { id: `msg_${uuid}`, role: 'assistant', model: '<synthetic>', content: [text('No response requested.')], stop_reason: 'stop_sequence', usage: { input_tokens: 0, output_tokens: 0 } } });
  const chat = await chatOfLines([
    prompt('p1', null, 0, 'Try it.'),
    noResponse('n1', 'p1', 50),
    prompt('p2', 'n1', 51, 'Run it.'),
    reply('a1', 'p2', 53, 'msg_1', call('t1', 'Bash', { command: 'ls' }), { stop: 'tool_use' }),
    result('r1', 'a1', 54, 't1', 'a.ts'),
    noResponse('n2', 'r1', 59),
    prompt('p3', 'n2', 59, 'Go on.'),
  ]);

  expect(chat.rows).toMatchObject([
    { kind: 'prompt' },
    { kind: 'turn', cut: true, end: null, reply: '', ms: null, outputTokens: null, finished: null, work: [] },
    { kind: 'prompt' },
    { kind: 'turn', cut: true, end: null, reply: '', ms: 3000, work: [{ kind: 'tool', id: 't1' }] },
    { kind: 'prompt' },
  ]);
});

test('a Turn that the end of its program cut in a call counts no time until the resume, where the Engine writes the result of the call', async () => {
  const chat = await chatOfLines([
    prompt('p1', null, 0, 'Run it.'),
    reply('a1', 'p1', 3, 'msg_1', call('t1', 'Bash', { command: 'npm test' }), { stop: 'tool_use' }),
    { ...result('r1', 'a1', 3600, 't1', "[Tool call interrupted: the session ended before this call's result was recorded, so its outcome is unknown.]", true), toolDenialKind: 'interrupted', toolCallEnded: 'end_unknown' },
    message('n1', 'r1', 3600, { type: 'assistant', message: { id: 'msg_n1', role: 'assistant', model: '<synthetic>', content: [text('No response requested.')], stop_reason: 'stop_sequence', usage: { input_tokens: 0, output_tokens: 0 } } }),
    prompt('p2', 'n1', 3600, 'Go on.'),
  ]);

  expect(chat.rows).toMatchObject([{ kind: 'prompt' }, { kind: 'turn', cut: true, ms: 3000, work: [{ kind: 'tool', id: 't1' }] }, { kind: 'prompt' }]);
});

test('a cut Turn that goes on later counts no time of the pause, and the message that was cut off is a side path', async () => {
  const chat = await chatOfLines([
    prompt('p1', null, 0, 'Run it.'),
    reply('a1', 'p1', 3, 'msg_1', call('t1', 'Bash', { command: 'npm test' }), { stop: 'tool_use' }),
    message('g1', 'p1', 3600, { type: 'user', isMeta: true, message: { role: 'user', content: [text('Continue from where you left off.')] } }),
    reply('a2', 'g1', 3604, 'msg_2', text('Done.'), { stop: 'end_turn' }),
  ]);

  expect(chat.rows.find((row) => row.kind === 'turn')).toMatchObject({ ms: 4000, reply: 'Done.' });
  expect(chat.rows.find((row) => row.kind === 'side-path')).toMatchObject({ count: 1, rows: [{ kind: 'turn' }] });
});

test('the line that the Engine writes for itself after a Turn that you stopped makes no Turn of its own', async () => {
  const chat = await chatOfLines([
    prompt('p1', null, 0, 'Try it.'),
    reply('a1', 'p1', 1, 'msg_1', text('I start.')),
    message('i1', 'a1', 2, { type: 'user', message: { role: 'user', content: [text('[Request interrupted by user]')] } }),
    message('n1', 'i1', 50, { type: 'assistant', message: { id: 'msg_n1', role: 'assistant', model: '<synthetic>', content: [text('No response requested.')], stop_reason: 'stop_sequence', usage: { input_tokens: 0, output_tokens: 0 } } }),
    prompt('p2', 'n1', 51, 'Go on.'),
    reply('a2', 'p2', 53, 'msg_2', text('Done.'), { stop: 'end_turn' }),
  ]);

  expect(chat.rows).toMatchObject([{ kind: 'prompt' }, { kind: 'turn', reply: 'I start.', end: 'interrupt' }, { kind: 'prompt' }, { kind: 'turn', reply: 'Done.', end: 'reply' }]);
});

test('an API error that needs a sign-in marks its notice for Sign in, and an API error of another kind does not', async () => {
  const chat = await chatOfLines([
    prompt('p1', null, 0, 'Try it.'),
    message('e1', 'p1', 5, {
      type: 'assistant',
      isApiErrorMessage: true,
      error: 'authentication_failed',
      apiErrorStatus: 403,
      message: { id: 'msg_e1', role: 'assistant', model: '<synthetic>', content: [text('Failed to authenticate. API Error: 403 Attention Required! | Cloudflare')] },
    }),
    prompt('p2', 'e1', 60, 'Try again.'),
    message('e2', 'p2', 65, {
      type: 'assistant',
      isApiErrorMessage: true,
      error: 'oauth_org_not_allowed',
      apiErrorStatus: 403,
      message: { id: 'msg_e2', role: 'assistant', model: '<synthetic>', content: [text('Your organization has disabled Claude subscription access for Claude Code')] },
    }),
  ]);

  const notices = chat.rows.filter((row) => row.kind === 'notice');
  expect(notices).toMatchObject([{ id: 'e1', tone: 'error', signIn: true }, { id: 'e2', tone: 'error' }]);
  expect(notices[1]).not.toHaveProperty('signIn');
});

const fixtures = path.join(import.meta.dirname, '..', '..', '..', 'test', 'fixtures', 'transcripts');

const shapeOf = (chat: ChatModel): string[] =>
  chat.rows.map((row) => {
    if (row.kind === 'line') return `line:${row.line}`;
    if (row.kind !== 'turn') return row.kind;
    return `turn:${row.end}:${row.work.map((item) => (item.kind === 'tool' ? `${item.name}${item.error ? '!' : ''}` : item.kind === 'line' ? item.line : item.kind)).join(',')}`;
  });

test('the chat view model reads a transcript of the Claude app: Prompts, Turns with thinking text and errors, and the open Turn at the end', async () => {
  const chat = chatOf(await readSession(path.join(fixtures, 'reader', 'app.jsonl')));

  expect(shapeOf(chat)).toEqual([
    'prompt',
    'turn:reply:thinking,note,PowerShell,PowerShell!,thinking,thinking,PowerShell,thinking,thinking,PowerShell,thinking,note,PowerShell,thinking,note,Read,thinking,Write,Write,thinking',
    'hooks',
    'prompt',
    'turn:null:thinking,note,Write,Edit',
  ]);
  expect(chat.rows[1]).toMatchObject({
    counts: { tools: 8, subagents: 0, thinking: 9, errors: 1 },
    ms: 193479,
    model: 'claude-fable-5',
    finished: '2026-08-13T21:01:23.709Z',
  });
  expect(chat.rows[1]?.kind === 'turn' && chat.rows[1].work[0]).toMatchObject({ kind: 'thinking', ms: 100644 });
  expect(chat).toMatchObject({ start: '2026-08-13T20:58:10.230Z', version: '2.1.229' });
});

test('the chat view model reads a CLI transcript, where turn_duration gives the Turn time', async () => {
  const chat = chatOf(await readSession(path.join(fixtures, 'chat', 'cli.jsonl')));

  expect(shapeOf(chat)).toEqual([
    'prompt',
    'turn:reply:thinking,note,Grep,thinking,Bash!,note,Edit,Agent,thinking',
    'prompt',
    'turn:reply:',
    'prompt',
    'turn:reply:',
    'prompt',
    'turn:reply:',
  ]);
  expect(chat.rows[1]).toMatchObject({
    counts: { tools: 3, subagents: 1, thinking: 3, thinkingMs: 10000, errors: 1 },
    ms: 597000,
    outputTokens: 800,
  });
  expect(chat.rows[3]).toMatchObject({ reply: 'The notes are updated.', ms: 4000 });
});

test('the chat view model reads an sdk-ts transcript: a Prompt that the engine server sent is a Prompt row, and else the line is a Message row', async () => {
  const file = path.join(fixtures, 'reader', 'sdk-ts.jsonl');
  const sent = new Set(['d17e070b-9386-4614-b712-ce1b3e820c70', '608ed43f-4cc8-4a2f-8b20-2ba611d5a1c5']);

  expect(shapeOf(chatOf(await readSession(file, { sentPrompts: sent })))).toEqual([
    'prompt',
    'turn:reply:thinking,Bash,thinking',
    'report',
    'turn:reply:Read',
    'prompt',
    'turn:reply:',
  ]);
  expect(shapeOf(chatOf(await readSession(file))).filter((shape) => !shape.startsWith('turn'))).toEqual(['message', 'report', 'message']);
});

test('a Prompt that has no reply yet has no Turn row', async () => {
  const chat = await chatOfLines([prompt('p1', null, 0, 'Start.'), reply('a1', 'p1', 1, 'msg_1', text('Started.'), { stop: 'end_turn' }), prompt('p2', 'a1', 9, 'Go on.')]);

  expect(chat.rows.map((row) => row.id)).toEqual(['p1', 'turn-p1', 'p2']);
});

async function chatWith(lines: readonly Line[], subagents: Record<string, { toolUseId: string; agentType: string; lines: readonly Line[] }>, children: Parameters<typeof chatOf>[1] = [], live = true): Promise<ReturnType<typeof chatOf>> {
  const sessionId = 'c4a7e000-0000-4000-8000-000000000002';
  const file = path.join(tmp, `${sessionId}.jsonl`);
  fs.writeFileSync(file, lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
  for (const [agentId, subagent] of Object.entries(subagents)) {
    const folder = path.join(tmp, sessionId, 'subagents');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, `agent-${agentId}.jsonl`), subagent.lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
    fs.writeFileSync(path.join(folder, `agent-${agentId}.meta.json`), JSON.stringify({ toolUseId: subagent.toolUseId, agentType: subagent.agentType }));
  }
  return chatOf(await readSession(file), children, live);
}

const workOfTurn = (chat: ChatModel, index = 1): WorkItem[] => {
  const row = chat.rows[index];
  return row?.kind === 'turn' ? row.work : [];
};

const user = (uuid: string, parentUuid: string | null, second: number, content: string, extra: Line = {}): Line => message(uuid, parentUuid, second, { type: 'user', message: { role: 'user', content }, ...extra });

const replyKindsOf = (chat: ChatModel): Array<[string, string | undefined]> => chat.rows.flatMap((row) => (row.kind === 'turn' ? [[row.id, row.replyKind]] : []));

const notification = (uuid: string, parentUuid: string, second: number): Line => user(uuid, parentUuid, second, '<task-notification><summary>Made-up task completed</summary></task-notification>', { origin: { kind: 'task-notification' } });

test('after a Prompt, the reply of the last Turn is the Final reply, the replies of the Turns before it are Interim replies, and a reply with no Interim reply before it is the only reply', async () => {
  const chat = chatOf(await readSession(path.join(fixtures, 'chat', 'final-replies.jsonl')), [], false);

  expect(replyKindsOf(chat)).toEqual([
    ['turn-f-p1', 'interim'],
    ['turn-f-n1', 'interim'],
    ['turn-f-n2', 'final'],
    ['turn-f-p2', 'only'],
    ['turn-f-p3', 'only'],
    ['turn-f-p4', 'only'],
  ]);
});

test('a new Turn that a task notification starts moves the Final reply to its reply, and a new Prompt keeps it', async () => {
  const file = path.join(tmp, 'c4a7e000-0000-4000-8000-000000000001.jsonl');
  const lines = [
    prompt('p1', null, 0, 'Merge the branches.'),
    reply('a1', 'p1', 1, 'msg_1', text('One check still runs.'), { stop: 'end_turn' }),
    notification('n1', 'a1', 2),
    reply('a2', 'n1', 3, 'msg_2', text('Both are merged.'), { stop: 'end_turn' }),
    prompt('p2', 'a2', 4, 'Thanks.'),
    reply('a3', 'p2', 5, 'msg_3', text('You are welcome.'), { stop: 'end_turn' }),
  ];
  const cache = createSessionCache();
  const build = chatBuilder();
  const steps: Array<Array<[string, string | undefined]>> = [];
  fs.writeFileSync(file, '');
  for (const line of lines) {
    fs.appendFileSync(file, `${JSON.stringify(line)}\n`);
    const model = await cache.read(file);
    const chat = atOnce(build(model, [], false));
    expect(chat).toStrictEqual(chatOf(model, [], false));
    steps.push(replyKindsOf(chat));
  }

  expect(steps).toEqual([
    [],
    [['turn-p1', 'only']],
    [['turn-p1', 'only']],
    [
      ['turn-p1', 'interim'],
      ['turn-n1', 'final'],
    ],
    [
      ['turn-p1', 'interim'],
      ['turn-n1', 'final'],
    ],
    [
      ['turn-p1', 'interim'],
      ['turn-n1', 'final'],
      ['turn-p2', 'only'],
    ],
  ]);
});

test('while the Session runs or its background tasks run, the Turns after the last Prompt have no Final reply yet, and a Turn that you stopped, that an API error ended, or that was cut off has none', async () => {
  const file = path.join(tmp, 'c4a7e000-0000-4000-8000-000000000001.jsonl');
  fs.writeFileSync(
    file,
    [
      prompt('p1', null, 0, 'Merge the branches.'),
      reply('a1', 'p1', 1, 'msg_1', text('One check still runs.'), { stop: 'end_turn' }),
      prompt('p2', 'a1', 2, 'Look again.'),
      reply('a2', 'p2', 3, 'msg_2', text('Half of the answer.')),
      user('i1', 'a2', 4, '[Request interrupted by user]'),
      prompt('p3', 'i1', 5, 'Try again.'),
      reply('a3', 'p3', 6, 'msg_3', text('Looking.')),
      message('e1', 'a3', 7, { type: 'assistant', isApiErrorMessage: true, apiErrorStatus: 529, message: { id: 'msg_e', role: 'assistant', model: '<synthetic>', content: [text('API Error: overloaded')] } }),
      prompt('p4', 'e1', 8, 'Merge them.'),
      reply('a4', 'p4', 9, 'msg_4', text('Both are merged. The checks of the docs still run.'), { stop: 'end_turn' }),
      notification('n1', 'a4', 10),
      reply('a5', 'n1', 11, 'msg_5', text('The docs pass too.')),
    ]
      .map((line) => `${JSON.stringify(line)}\n`)
      .join(''),
  );
  const model = await readSession(file);

  expect(replyKindsOf(chatOf(model, [], true))).toEqual([
    ['turn-p1', 'only'],
    ['turn-p2', undefined],
    ['turn-p3', undefined],
    ['turn-p4', 'interim'],
    ['turn-n1', 'interim'],
  ]);
  expect(replyKindsOf(chatOf(model, [], false))).toEqual([
    ['turn-p1', 'only'],
    ['turn-p2', undefined],
    ['turn-p3', undefined],
    ['turn-p4', 'interim'],
    ['turn-n1', undefined],
  ]);
});

test('each tool call is one line with its label, its argument, and its result; an error keeps its text; an MCP call shows its server; ToolSearch is faint', async () => {
  const chat = await chatOfLines([
    prompt('p1', null, 0, 'Look around.'),
    reply('a1', 'p1', 1, 'msg_1', call('t1', 'Read', { file_path: 'C:\\work\\demo\\src\\app.ts' }), { stop: 'tool_use' }),
    result('r1', 'a1', 2, 't1', '     1\tone\n     2\ttwo'),
    reply('a2', 'r1', 3, 'msg_2', call('t2', 'Bash', { command: 'npm test' }), { stop: 'tool_use' }),
    result('r2', 'a2', 4, 't2', 'Exit code 1\n\x1b[31;1mThe made-up test failed.\x1b[0m', true),
    reply('a3', 'r2', 5, 'msg_3', call('t3', 'mcp__github__create_issue', { title: 'Made-up' }), { stop: 'tool_use' }),
    result('r3', 'a3', 6, 't3', 'Created.'),
    reply('a4', 'r3', 7, 'msg_4', call('t4', 'ToolSearch', { query: 'select:Read' }), { stop: 'tool_use' }),
    result('r4', 'a4', 8, 't4', 'Loaded.'),
    reply('a5', 'r4', 9, 'msg_5', text('Done.'), { stop: 'end_turn' }),
  ]);

  expect(workOfTurn(chat)).toEqual([
    { kind: 'tool', id: 't1', name: 'Read', label: 'Read', argument: 'src/app.ts', result: '2 lines', error: false, errorText: null, quiet: false, subagent: null, details: null, time: at(1), outputFile: null, tail: null },
    { kind: 'tool', id: 't2', name: 'Bash', label: 'Bash', argument: 'npm test', result: 'exit 1', error: true, errorText: 'The made-up test failed.', quiet: false, subagent: null, details: null, time: at(3), outputFile: null, tail: null },
    { kind: 'tool', id: 't3', name: 'mcp__github__create_issue', label: 'github', argument: 'create issue: Made-up', result: null, error: false, errorText: null, quiet: false, subagent: null, details: null, time: at(5), outputFile: null, tail: null },
    { kind: 'tool', id: 't4', name: 'ToolSearch', label: 'ToolSearch', argument: 'select:Read', result: null, error: false, errorText: null, quiet: true, subagent: null, details: null, time: at(7), outputFile: null, tail: null },
  ]);
});

test('an Agent call holds the facts of its Subagent, and the plain lines of the tool calls come from the Subagent file on demand', async () => {
  const chat = await chatWith(
    [
      prompt('p1', null, 0, 'Check the suites.'),
      reply('a1', 'p1', 1, 'msg_1', call('t1', 'Agent', { description: 'Check the suites', subagent_type: 'Explore', prompt: 'Look.' }), { stop: 'tool_use' }),
      result('r1', 'a1', 20, 't1', 'No slow suite.'),
      reply('a2', 'r1', 21, 'msg_2', text('No slow suite.'), { stop: 'end_turn' }),
    ],
    {
      x1: {
        toolUseId: 't1',
        agentType: 'Explore',
        lines: [
          message('s1', null, 2, { type: 'user', isSidechain: true, message: { role: 'user', content: 'Look.' } }),
          reply('s2', 's1', 3, 'msg_s1', call('st1', 'Grep', { pattern: 'setTimeout' }), { stop: 'tool_use' }),
          result('s3', 's2', 4, 'st1', 'a.ts:1: x'),
          reply('s4', 's3', 5, 'msg_s2', call('st2', 'Read', { file_path: 'C:\\work\\demo\\a.ts' }), { stop: 'tool_use' }),
        ],
      },
    },
  );

  const [agent] = workOfTurn(chat);
  expect(agent).toMatchObject({ kind: 'tool', label: 'Agent', argument: 'Check the suites', subagent: { agentId: 'x1', type: 'Explore' } });
  const session = await readSession(path.join(tmp, 'c4a7e000-0000-4000-8000-000000000002.jsonl'));
  expect(laneTools(session, 't1', true)?.map((tool) => [tool.label, tool.argument, tool.result])).toEqual([
    ['Grep', 'setTimeout', '1 match'],
    ['Read', 'a.ts', null],
  ]);
  expect(laneTools(session, 'st1', true)).toBeNull();
  const targets = targetsOf(session, chat);
  expect(targets.get('s3')).toEqual({ row: 'turn-p1', open: true, folds: ['t1'], mark: 't1' });
  expect(targets.has('s3#0')).toBe(false);
  expect(targets.get('a2')).toEqual(chat.targets.get('a2'));
});

const subagentLines = (second: number): Line[] => [
  message('s1', null, second, { type: 'user', isSidechain: true, message: { role: 'user', content: 'Look.' } }),
  reply('s2', 's1', second + 1, 'msg_s1', call('st1', 'Grep', { pattern: 'setTimeout' }), { stop: 'tool_use' }),
  result('s3', 's2', second + 2, 'st1', 'a.ts:1: x'),
  reply('s4', 's3', second + 3, 'msg_s2', call('st2', 'Read', { file_path: 'C:\\work\\demo\\a.ts' }), { stop: 'tool_use', out: 20 }),
];

const agentCall = (second: number): Line => reply('a1', 'p1', second, 'msg_1', call('t1', 'Agent', { description: 'Check the suites', subagent_type: 'Explore', prompt: 'Look.' }), { stop: 'tool_use' });

const laneOfChat = (chat: ChatModel): unknown => {
  const [agent] = workOfTurn(chat);
  if (agent?.kind !== 'tool' || agent.subagent === null) return null;
  return agent.subagent;
};

test('a running lane counts its tool uses, its tokens, and its time from the Subagent file, and names the tool call that runs now', async () => {
  const chat = await chatWith([prompt('p1', null, 0, 'Check the suites.'), agentCall(1)], { x1: { toolUseId: 't1', agentType: 'Explore', lines: subagentLines(2) } });

  expect(laneOfChat(chat)).toEqual({ agentId: 'x1', type: 'Explore', name: 'Check the suites', uses: 2, tokens: 21, context: 25, ms: 3000, running: true, now: 'Read a.ts', since: Date.parse(at(2)) });
});

test('a lane whose tool calls all ended says that its Subagent thinks, not the call before', async () => {
  const lines = [...subagentLines(2), result('s5', 's4', 6, 'st2', 'export const a = 1;')];
  const chat = await chatWith([prompt('p1', null, 0, 'Check the suites.'), agentCall(1)], { x1: { toolUseId: 't1', agentType: 'Explore', lines } });

  expect(laneOfChat(chat)).toMatchObject({ running: true, now: 'Thinking' });
});

test('an Agent call with no result in a Session that is not live is not running', async () => {
  const lines = [prompt('p1', null, 0, 'Check the suites.'), agentCall(1)];
  const subagents = { x1: { toolUseId: 't1', agentType: 'Explore', lines: subagentLines(2) } };
  const sessionId = 'c4a7e000-0000-4000-8000-000000000002';
  await chatWith(lines, subagents);

  expect(laneOfChat(chatOf(await readSession(path.join(tmp, `${sessionId}.jsonl`)), [], false))).toMatchObject({ running: false, now: null });
});

test('a finished lane takes the numbers of the toolUseResult of its Agent call, when it has them', async () => {
  const chat = await chatWith(
    [
      prompt('p1', null, 0, 'Check the suites.'),
      agentCall(1),
      { ...result('r1', 'a1', 20, 't1', 'No slow suite.'), toolUseResult: { agentId: 'x1', totalToolUseCount: 7, totalTokens: 12345, totalDurationMs: 61000 } },
      reply('a2', 'r1', 21, 'msg_2', text('No slow suite.'), { stop: 'end_turn' }),
    ],
    { x1: { toolUseId: 't1', agentType: 'Explore', lines: subagentLines(2) } },
  );

  expect(laneOfChat(chat)).toEqual({ agentId: 'x1', type: 'Explore', name: 'Check the suites', uses: 7, tokens: 21, context: 12345, ms: 61000, running: false, now: null });
});

test('a background lane counts its numbers from the Subagent file, and runs until its task notification comes', async () => {
  const launched = [
    prompt('p1', null, 0, 'Check the suites.'),
    agentCall(1),
    { ...result('r1', 'a1', 2, 't1', 'Async agent launched successfully.'), toolUseResult: { status: 'async_launched', isAsync: true, agentId: 'x1' } },
    reply('a2', 'r1', 3, 'msg_2', text('It runs.'), { stop: 'end_turn' }),
  ];
  const subagents = { x1: { toolUseId: 't1', agentType: 'Explore', lines: subagentLines(2) } };

  expect(laneOfChat(await chatWith(launched, subagents))).toMatchObject({ uses: 2, tokens: 21, context: 25, ms: 3000, running: true, now: 'Read a.ts' });

  const notified = [...launched, user('n1', 'a2', 9, '<task-notification><task-id>x1</task-id><tool-use-id>t1</tool-use-id><status>completed</status><summary>Agent "Check the suites" completed</summary></task-notification>', { origin: { kind: 'task-notification' } })];
  expect(laneOfChat(await chatWith(notified, subagents))).toMatchObject({ uses: 2, tokens: 21, context: 25, ms: 3000, running: false, now: null });
  expect(laneOfChat(await chatWith(notified, subagents))).not.toHaveProperty('ended');
});

test('a Subagent that you stop together with the Turn is a stopped lane, not a failed one', async () => {
  const chat = await chatWith(
    [
      prompt('p1', null, 0, 'Check the suites.'),
      agentCall(1),
      result('r1', 'a1', 20, 't1', "The user doesn't want to proceed with this tool use. The tool use was rejected (eg. if it was a file edit, the new_string was NOT written to the file). Correction to the text above: this call was stopped while running, not refused before it ran.", true),
      user('i1', 'r1', 21, '[Request interrupted by user for tool use]'),
    ],
    { x1: { toolUseId: 't1', agentType: 'Explore', lines: subagentLines(2) } },
  );

  expect(laneOfChat(chat)).toMatchObject({ running: false, ended: 'stopped' });
  expect(chat.rows.at(-1)).toMatchObject({ agents: [{ state: 'stopped' }] });
});

test('a reply that a Stop cut has no token count, because Claude Code never got its real count', async () => {
  const chat = await chatOfLines([
    prompt('p1', null, 0, 'Tell me about the timers.'),
    reply('a1', 'p1', 2, 'msg_1', text('The timers are'), { out: 1 }),
    user('i1', 'a1', 9, '[Request interrupted by user]'),
  ]);

  expect(chat.rows.at(-1)).toMatchObject({ kind: 'turn', end: 'interrupt', reply: 'The timers are', outputTokens: null });
  expect(chat.rows.at(-1)).not.toHaveProperty('workTokens');
});

test('a background lane whose task notice says that it failed is no lane that is done, and its report gives the reason in plain words', async () => {
  const chat = await chatWith(
    [
      prompt('p1', null, 0, 'Check the suites.'),
      agentCall(1),
      { ...result('r1', 'a1', 2, 't1', 'Async agent launched successfully.'), toolUseResult: { status: 'async_launched', isAsync: true, agentId: 'x1' } },
      reply('a2', 'r1', 3, 'msg_2', text('It runs.'), { stop: 'end_turn' }),
      user('n1', 'a2', 9, '<task-notification><task-id>x1</task-id><tool-use-id>t1</tool-use-id><status>failed</status><summary>Agent "Check the suites" failed: Agent terminated early due to an API error: API Error: 529 Overloaded. (error type overloaded_error, HTTP 529)</summary></task-notification>', { origin: { kind: 'task-notification' } }),
    ],
    { x1: { toolUseId: 't1', agentType: 'Explore', lines: subagentLines(2) } },
  );

  expect(laneOfChat(chat)).toMatchObject({ running: false, ended: 'failed' });
  expect(chat.rows.at(-1)).toMatchObject({ kind: 'report', title: 'Check the suites failed: Overloaded.' });
});

test('a Turn lists its subagents with their facts, and its work tokens sum the output tokens of the main agent and of each subagent file', async () => {
  const scan = (second: number): Line[] => [
    message('y1', null, second, { type: 'user', isSidechain: true, message: { role: 'user', content: 'Scan.' } }),
    message('y2', 'y1', second + 1, {
      type: 'assistant',
      message: { id: 'msg_y1', role: 'assistant', model: 'claude-haiku-5-5', content: [call('yt1', 'Grep', { pattern: 'error' })], stop_reason: 'tool_use', usage: { input_tokens: 5, cache_read_input_tokens: 400, output_tokens: 50 } },
    }),
  ];
  const launched = [
    prompt('p1', null, 0, 'Check the suites.'),
    reply('a1', 'p1', 1, 'msg_1', call('t1', 'Agent', { description: 'Check the suites', subagent_type: 'Explore', prompt: 'Look.' }), { stop: 'tool_use', out: 10 }),
    { ...result('r1', 'a1', 20, 't1', 'No slow suite.'), toolUseResult: { agentId: 'x1', totalToolUseCount: 7, totalTokens: 12345, totalDurationMs: 61000 } },
    reply('a2', 'r1', 21, 'msg_2', call('t2', 'Agent', { description: 'Scan the logs', subagent_type: 'general-purpose', run_in_background: true, prompt: 'Scan.' }), { stop: 'tool_use', out: 20 }),
    { ...result('r2', 'a2', 22, 't2', 'Async agent launched successfully.'), toolUseResult: { status: 'async_launched', isAsync: true, agentId: 'z1' } },
    reply('a3', 'r2', 23, 'msg_3', call('t3', 'Agent', { description: 'Fix the build', subagent_type: 'Plan', prompt: 'Fix.' }), { stop: 'tool_use', out: 30 }),
    result('r3', 'a3', 24, 't3', 'Agent terminated early due to an API error.', true),
    reply('a4', 'r3', 25, 'msg_4', text('Two checks are done.'), { stop: 'end_turn', out: 40 }),
  ];
  const subagents = { x1: { toolUseId: 't1', agentType: 'Explore', lines: subagentLines(2) }, z1: { toolUseId: 't2', agentType: 'general-purpose', lines: scan(22) } };
  const turnOf = (chat: ChatModel) => {
    const row = chat.rows[1];
    return row?.kind === 'turn' ? { agents: row.agents, workTokens: row.workTokens } : null;
  };
  const check = { id: 't1', name: 'Check the suites', type: 'Explore', model: 'claude-opus-5-5', started: at(1), ms: 61000, tokens: 21, context: 12345, uses: 7, state: 'done' };
  const fix = { id: 't3', name: 'Fix the build', type: 'Plan', model: null, started: at(23), ms: null, tokens: null, context: null, uses: null, state: 'failed' };

  expect(turnOf(await chatWith(launched, subagents))).toEqual({
    agents: [check, { id: 't2', name: 'Scan the logs', type: 'general-purpose', model: 'claude-haiku-5-5', started: at(21), ms: 1000, tokens: 50, context: 455, uses: 1, state: 'running' }, fix],
    workTokens: { total: 171, main: 100, subagents: 71, cacheReads: 400 },
  });

  const notified = [
    ...launched,
    user('n1', 'a4', 30, '<task-notification><task-id>z1</task-id><tool-use-id>t2</tool-use-id><status>killed</status><summary>Agent "Scan the logs" was stopped</summary><usage><subagent_tokens>900</subagent_tokens><tool_uses>3</tool_uses><duration_ms>4000</duration_ms></usage></task-notification>', { origin: { kind: 'task-notification' } }),
  ];
  expect(turnOf(await chatWith(notified, subagents))?.agents?.[1]).toMatchObject({ ms: 4000, context: 900, uses: 3, state: 'stopped' });
});

test('a background call with no task notification counts as finished when the Session does not run: its lane has no live dot, and its Bash call has no output file to follow', async () => {
  const launched = [
    prompt('p1', null, 0, 'Check the suites.'),
    agentCall(1),
    { ...result('r1', 'a1', 2, 't1', 'Async agent launched successfully.'), toolUseResult: { status: 'async_launched', isAsync: true, agentId: 'x1' } },
    reply('a2', 'r1', 3, 'msg_2', call('t2', 'Bash', { command: 'npm test', run_in_background: true }), { stop: 'tool_use' }),
    result('r2', 'a2', 4, 't2', 'Command running in background with ID: b1. Output is being written to: C:\\tmp\\b1.output'),
    reply('a3', 'r2', 5, 'msg_3', text('Both run.'), { stop: 'end_turn' }),
  ];
  const subagents = { x1: { toolUseId: 't1', agentType: 'Explore', lines: subagentLines(2) } };
  const bash = (chat: ChatModel): unknown => workOfTurn(chat).find((item) => item.kind === 'tool' && item.name === 'Bash');

  const running = await chatWith(launched, subagents);
  expect(laneOfChat(running)).toMatchObject({ running: true });
  expect(bash(running)).toMatchObject({ outputFile: 'C:\\tmp\\b1.output' });

  const stopped = await chatWith(launched, subagents, [], false);
  expect(laneOfChat(stopped)).toMatchObject({ running: false, now: null });
  expect(bash(stopped)).toMatchObject({ outputFile: null });
});

test('a Prompt with images holds their count, and a Prompt with only an image has no text', async () => {
  const image = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'bWFkZS11cA==' } };
  const chat = await chatOfLines([
    message('p1', null, 0, { type: 'user', message: { role: 'user', content: [image, image, { type: 'text', text: 'What is in these?' }] }, origin: { kind: 'human' } }),
    reply('a1', 'p1', 1, 'msg_1', text('Two shots.'), { stop: 'end_turn' }),
    message('p2', 'a1', 2, { type: 'user', message: { role: 'user', content: [image] }, origin: { kind: 'human' } }),
  ]);

  expect(chat.rows.filter((row) => row.kind === 'prompt')).toEqual([
    { kind: 'prompt', id: 'p1', text: 'What is in these?', time: at(0), pastes: [], images: 2 },
    { kind: 'prompt', id: 'p2', text: '', time: at(2), pastes: [], images: 1 },
  ]);
});

test('the Subagents of the copied part of a Fork come from the Subagent folder of its source, and the own folder of the Fork wins', async () => {
  const source = path.join(tmp, 'source', 'subagents');
  fs.mkdirSync(source, { recursive: true });
  fs.writeFileSync(path.join(source, 'agent-x1.jsonl'), subagentLines(2).map((line) => `${JSON.stringify(line)}\n`).join(''));
  fs.writeFileSync(path.join(source, 'agent-x1.meta.json'), JSON.stringify({ toolUseId: 't1', agentType: 'Explore' }));
  const file = path.join(tmp, 'c4a7e000-0000-4000-8000-000000000003.jsonl');
  fs.writeFileSync(file, [prompt('p1', null, 0, 'Check the suites.'), agentCall(1)].map((line) => `${JSON.stringify(line)}\n`).join(''));

  expect(laneOfChat(chatOf(await readSession(file, { subagentFolders: [source] })))).toMatchObject({ agentId: 'x1', uses: 2 });

  const own = path.join(tmp, 'c4a7e000-0000-4000-8000-000000000003', 'subagents');
  fs.mkdirSync(own, { recursive: true });
  fs.writeFileSync(path.join(own, 'agent-x1.jsonl'), subagentLines(2).slice(0, 2).map((line) => `${JSON.stringify(line)}\n`).join(''));
  fs.writeFileSync(path.join(own, 'agent-x1.meta.json'), JSON.stringify({ toolUseId: 't1', agentType: 'Explore' }));
  const session = await readSession(file, { subagentFolders: [source] });
  expect(session.subagents).toHaveLength(1);
  expect(laneOfChat(chatOf(session))).toMatchObject({ agentId: 'x1', uses: 1 });
});

test('a task tool update is one line with the tasks done, the tasks in all, and the task that runs now', async () => {
  const chat = await chatOfLines([
    prompt('p1', null, 0, 'Plan it.'),
    reply('a1', 'p1', 1, 'msg_1', call('t1', 'TaskCreate', { subject: 'Write the test', activeForm: 'Writing the test' }), { stop: 'tool_use' }),
    result('r1', 'a1', 2, 't1', 'Task #1 created successfully: Write the test'),
    reply('a2', 'r1', 3, 'msg_2', call('t2', 'TaskCreate', { subject: 'Fix the code', activeForm: 'Fixing the code' }), { stop: 'tool_use' }),
    result('r2', 'a2', 4, 't2', 'Task #2 created successfully: Fix the code'),
    reply('a3', 'r2', 5, 'msg_3', call('t3', 'TaskUpdate', { taskId: '1', status: 'completed' }), { stop: 'tool_use' }),
    result('r3', 'a3', 6, 't3', 'Updated.'),
    reply('a4', 'r3', 7, 'msg_4', call('t4', 'TaskUpdate', { taskId: '2', status: 'in_progress' }), { stop: 'tool_use' }),
    result('r4', 'a4', 8, 't4', 'Updated.'),
    reply('a5', 'r4', 9, 'msg_5', call('t5', 'TodoWrite', { todos: [{ content: 'One', status: 'completed', activeForm: 'Doing one' }, { content: 'Two', status: 'pending', activeForm: 'Doing two' }] }), { stop: 'tool_use' }),
    result('r5', 'a5', 10, 't5', 'Saved.'),
    reply('a6', 'r5', 11, 'msg_6', text('Planned.'), { stop: 'end_turn' }),
  ]);

  expect(workOfTurn(chat)).toEqual([
    { kind: 'tasks', id: 't1', done: 0, total: 1, now: null },
    { kind: 'tasks', id: 't2', done: 0, total: 2, now: null },
    { kind: 'tasks', id: 't3', done: 1, total: 2, now: null },
    { kind: 'tasks', id: 't4', done: 1, total: 2, now: 'Fixing the code' },
    { kind: 'tasks', id: 't5', done: 1, total: 2, now: null },
  ]);
  expect(chat.rows[1]).toMatchObject({ counts: { tools: 0 } });
  expect(chat.tasks).toEqual([
    { subject: 'One', active: 'Doing one', status: 'completed' },
    { subject: 'Two', active: 'Doing two', status: 'pending' },
  ]);
});

test('the task list comes from update_plan and wrap_up of the main thread; calls of a Subagent do not count; a new list of a later Turn replaces the old list', async () => {
  const items = [
    { content: 'Read the code', status: 'in_progress' },
    { content: 'Fix it', status: 'pending' },
  ];
  const planned = await chatWith(
    [
      prompt('p1', null, 0, 'Plan it.'),
      reply('a1', 'p1', 1, 'msg_1', call('t1', 'mcp__ccd_turn__update_plan', { items, scope: 'first_task' }), { stop: 'tool_use' }),
      result('r1', 'a1', 2, 't1', 'Plan saved.'),
      reply('a2', 'r1', 3, 'msg_2', call('t2', 'mcp__ccd_turn__update_plan', { advance: true }), { stop: 'tool_use' }),
      result('r2', 'a2', 4, 't2', 'Plan saved.'),
      reply('a3', 'r2', 5, 'msg_3', call('t3', 'Agent', { description: 'Check the suites', subagent_type: 'Explore', prompt: 'Look.' }), { stop: 'tool_use' }),
    ],
    {
      x1: {
        toolUseId: 't3',
        agentType: 'Explore',
        lines: [message('s1', null, 6, { type: 'user', isSidechain: true, message: { role: 'user', content: 'Look.' } }), reply('s2', 's1', 7, 'msg_s1', call('st1', 'TaskCreate', { subject: 'Inner task' }), { stop: 'tool_use' })],
      },
    },
  );
  expect(planned.tasks).toEqual([
    { subject: 'Read the code', active: 'Read the code', status: 'completed' },
    { subject: 'Fix it', active: 'Fix it', status: 'in_progress' },
  ]);
  expect(workOfTurn(planned).slice(0, 2)).toEqual([
    { kind: 'tasks', id: 't1', done: 0, total: 2, now: 'Read the code' },
    { kind: 'tasks', id: 't2', done: 1, total: 2, now: 'Fix it' },
  ]);
  expect(workOfTurn(planned)[2]).toMatchObject({ kind: 'tool', name: 'Agent', result: null, activity: 'Check the suites' });

  const lines = [
    prompt('p1', null, 0, 'Plan it.'),
    reply('a1', 'p1', 1, 'msg_1', call('t1', 'mcp__ccd_turn__update_plan', { items }), { stop: 'tool_use' }),
    result('r1', 'a1', 2, 't1', 'Plan saved.'),
    reply('a2', 'r1', 3, 'msg_2', call('t2', 'mcp__ccd_turn__wrap_up', { recap: 'Done.' }), { stop: 'tool_use' }),
    result('r2', 'a2', 4, 't2', 'Shown.'),
    reply('a3', 'r2', 5, 'msg_3', text('Done.'), { stop: 'end_turn' }),
    prompt('p2', 'a3', 6, 'Next.'),
    reply('a4', 'p2', 7, 'msg_4', call('t4', 'TaskCreate', { subject: 'New work', activeForm: 'Working anew' }), { stop: 'tool_use' }),
    result('r4', 'a4', 8, 't4', 'Task #1 created successfully: New work'),
  ];
  const wrapped = await chatOfLines(lines.slice(0, 6));
  expect(workOfTurn(wrapped)[1]).toMatchObject({ kind: 'tool', name: 'mcp__ccd_turn__wrap_up' });
  expect(wrapped.tasks.map((task) => task.status)).toEqual(['completed', 'completed']);
  expect((await chatOfLines(lines)).tasks).toEqual([{ subject: 'New work', active: 'Working anew', status: 'pending' }]);
});

test('a slash command is a row with its output, a ! command is a row with its output and its folder, and a command output with no command stays a plain line', async () => {
  const chat = await chatOfLines([
    user('c1', null, 0, '<command-name>/model</command-name>\n<command-message>model</command-message>\n<command-args>opus</command-args>'),
    user('o1', 'c1', 1, '<local-command-stdout>Set model to Opus.\nSaved as the default.</local-command-stdout>'),
    user('b1', 'o1', 2, '<bash-input>git log --oneline -1</bash-input>'),
    user('o2', 'b1', 3, '<bash-stdout>4c1d2ab Made-up commit</bash-stdout><bash-stderr></bash-stderr>'),
    user('o3', 'o2', 4, '<local-command-stdout>Stray output.</local-command-stdout>'),
  ]);

  expect(chat.rows).toEqual([
    { kind: 'command', id: 'c1', command: '/model opus', output: 'Set model to Opus.\nSaved as the default.', time: at(0) },
    { kind: 'shell', id: 'b1', command: 'git log --oneline -1', output: '4c1d2ab Made-up commit', error: false, time: at(2), folder: 'C:\\work\\demo' },
    { kind: 'line', id: 'o3', line: 'command-output' },
  ]);
});

test('a /compact stands above its divider, also when Claude Code writes the command after the compaction', async () => {
  const chat = await chatOfLines([
    prompt('p1', null, 0, 'Say hello.'),
    reply('a1', 'p1', 2, 'msg_1', text('Hello.'), { stop: 'end_turn', out: 12 }),
    message('k1', null, 60, { type: 'system', subtype: 'compact_boundary', content: 'Conversation compacted', logicalParentUuid: 'a1', compactMetadata: { trigger: 'manual', preTokens: 5200, postTokens: 900, durationMs: 50000 } }),
    user('s1', 'k1', 60, 'This session is being continued.', { isCompactSummary: true }),
    user('m1', 's1', 8, '<local-command-caveat>The command below was run directly in Claude Code.</local-command-caveat>', { isMeta: true }),
    user('c1', 'm1', 8, '<command-name>/compact</command-name>\n<command-message>compact</command-message>\n<command-args>Keep the jump</command-args>'),
    user('o1', 'c1', 61, '<local-command-stdout>Compacted </local-command-stdout>'),
    prompt('p2', 'o1', 70, 'Go on.'),
  ]);

  expect(chat.rows.map((row) => row.kind).filter((kind) => kind !== 'line')).toEqual(['prompt', 'turn', 'command', 'compaction', 'prompt']);
  expect(chat.rows[2]).toEqual({ kind: 'command', id: 'c1', command: '/compact Keep the jump', output: '', time: at(8) });
  expect(chat.rows[3]).toMatchObject({ id: 'k1', summary: 'This session is being continued.' });
});

test('a command that Claude Code does not run in the Harness is a row with its reason', async () => {
  const chat = await chatOfLines([
    message('c1', null, 0, { type: 'system', subtype: 'local_command', content: '/release-notes', level: 'info', isMeta: false }),
    message('o1', 'c1', 0, { type: 'system', subtype: 'local_command', content: "<local-command-stdout>/release-notes isn't available in this environment.</local-command-stdout>", level: 'info', isMeta: false, commandOutcome: { kind: 'unavailable_headless' } }),
  ]);

  expect(chat.rows).toEqual([{ kind: 'command', id: 'c1', command: '/release-notes', output: "/release-notes isn't available in this environment.", time: at(0) }]);
});

test('a Subagent report and a task notification are report rows, a message from another Session names its sender, and a compaction divider holds its numbers and its summary', async () => {
  const chat = await chatOfLines([
    prompt('p1', null, 0, 'Start.'),
    reply('a1', 'p1', 1, 'msg_1', text('Started.'), { stop: 'end_turn' }),
    user('h1', 'a1', 2, 'Another Claude session sent a message: <agent-message from="helper">[Subagent hand-back] The made-up check passed.</agent-message>', { origin: { kind: 'peer', handback: true } }),
    reply('a2', 'h1', 3, 'msg_2', text('Good.'), { stop: 'end_turn' }),
    user('n1', 'a2', 4, '<task-notification><task-id>b1</task-id><status>completed</status><summary>Background command "npm test" completed</summary><result>All 12 made-up tests pass.</result></task-notification>', {
      origin: { kind: 'task-notification' },
    }),
    reply('a3', 'n1', 5, 'msg_3', text('Tests pass.'), { stop: 'end_turn' }),
    user('x1', 'a3', 6, '<system-reminder>\n<cross-session-message from="local_1" from-name="Build manager">Made-up order.</cross-session-message>\n</system-reminder>', { turnOrigin: 'sdk' }),
    reply('a4', 'x1', 7, 'msg_4', text('On it.'), { stop: 'end_turn' }),
    message('k1', 'a4', 8, { type: 'system', subtype: 'compact_boundary', compactMetadata: { trigger: 'manual', preTokens: 349100, postTokens: 19300, durationMs: 121000 } }),
    user('k2', 'k1', 9, 'This session is being continued. Made-up summary.\n\n<system-reminder>\n<tools-used-before-summary>Bash</tools-used-before-summary>\n</system-reminder>', { isCompactSummary: true }),
  ]);

  expect(chat.rows.filter((row) => row.kind !== 'turn' && row.kind !== 'prompt')).toEqual([
    { kind: 'report', id: 'h1', title: 'helper reported back', text: 'The made-up check passed.', time: at(2), from: 'agent' },
    { kind: 'report', id: 'n1', title: 'npm test finished', text: 'All 12 made-up tests pass.', time: at(4), from: 'command' },
    { kind: 'message', id: 'x1', from: 'Build manager', text: 'Made-up order.' },
    { kind: 'compaction', id: 'k1', preTokens: 349100, postTokens: 19300, ms: 121000, trigger: 'manual', summary: 'This session is being continued. Made-up summary.' },
  ]);
});

test('a message that an agent of another Session wrote names that Session and its Device, also when it came while a Turn ran, and it shows no line of the Harness', async () => {
  const sender = { sessionId: 's-lead', name: 'Plan the week', device: '11111111-1111-4111-8111-111111111111', deviceName: 'desk-pc', mode: 'default' };
  const chat = await chatOfLines([
    prompt('p1', null, 0, 'Start.'),
    message('q1', 'p1', 1, { type: 'attachment', attachment: { type: 'queued_command', commandMode: 'prompt', prompt: agentPrompt(sender, '', 'Test the shader too.', true), source_uuid: 'u9' } }),
    reply('a1', 'q1', 2, 'msg_1', text('Both work.'), { stop: 'end_turn' }),
    user('x1', 'a1', 3, agentPrompt(sender, '', 'And now?', false)),
    reply('a2', 'x1', 4, 'msg_2', text('Done.'), { stop: 'end_turn' }),
  ]);
  const row = (id: string, said: string) => ({ kind: 'message', id, from: 'Plan the week', text: said, session: 's-lead', device: sender.device });
  expect(chat.rows.filter((item) => item.kind === 'message')).toEqual([row('q1', 'Test the shader too.'), row('x1', 'And now?')]);
  expect(JSON.stringify(chat.rows)).not.toContain('[Harness:');
});

test('each agent that ends has one report row with its name, also when the Engine sends its report and then a notice', async () => {
  const agent = 'a1b2c3d4e5f600001';
  const launched = (uuid: string, parentUuid: string, second: number): Line => ({ ...result(uuid, parentUuid, second, 't1', 'Async agent launched.'), toolUseResult: { status: 'async_launched', agentId: agent } });
  const report = `[Subagent hand-back] The text below is the final report of a subagent this session delegated to. The report follows:\n  All pages load.\n    - one\n`;
  const notice = (status: string, end: string): string => `<task-notification><task-id>${agent}</task-id><tool-use-id>t1</tool-use-id><status>${status}</status><summary>Agent "Check the &amp; pages" ${end}</summary><result>Read it there.</result></task-notification>`;
  const start = [
    prompt('p1', null, 0, 'Check the pages.'),
    reply('a1', 'p1', 1, 'msg_1', call('t1', 'Agent', { description: 'Check the & pages', prompt: 'x', run_in_background: true }), { stop: 'tool_use' }),
    launched('r1', 'a1', 2),
    reply('a2', 'r1', 3, 'msg_2', text('It runs.'), { stop: 'end_turn' }),
  ];
  fs.mkdirSync(path.join(tmp, 'c4a7e000-0000-4000-8000-000000000001', 'subagents'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'c4a7e000-0000-4000-8000-000000000001', 'subagents', `agent-${agent}.jsonl`), `${JSON.stringify({ ...prompt('s1', null, 1, 'x'), isSidechain: true, agentId: agent })}\n`);

  const both = await chatOfLines([
    ...start,
    user('h1', 'a2', 9, `Another Claude session sent a message:\n<agent-message from="${agent}">\n${report}</agent-message>`, { origin: { kind: 'peer', handback: true } }),
    reply('a3', 'h1', 10, 'msg_3', text('The pages load.'), { stop: 'end_turn' }),
    user('n1', 'a3', 11, notice('completed', 'finished'), { origin: { kind: 'task-notification' } }),
  ]);
  const failed = await chatOfLines([...start, user('n1', 'a2', 11, notice('failed', 'failed: the API gave an error'), { origin: { kind: 'task-notification' } })]);
  fs.rmSync(path.join(tmp, 'c4a7e000-0000-4000-8000-000000000001'), { recursive: true });
  const lost = await chatOfLines([
    ...start.slice(0, 2),
    result('r1', 'a1', 2, 't1', `Async agent launched successfully.\nagentId: ${agent} (internal ID)`),
    reply('a2', 'r1', 3, 'msg_2', text('It runs.'), { stop: 'end_turn' }),
    user('h1', 'a2', 9, `<agent-message from="${agent}">\n${report}</agent-message>`, { origin: { kind: 'peer', handback: true } }),
  ]);

  expect(both.rows.filter((row) => row.kind === 'report')).toEqual([{ kind: 'report', id: 'h1', title: 'Check the & pages reported back', text: 'All pages load.\n  - one', time: at(9), from: 'agent' }]);
  expect(lost.rows.flatMap((row) => (row.kind === 'report' ? [row.title] : []))).toEqual(['Check the & pages reported back']);
  expect(failed.rows.flatMap((row) => (row.kind === 'report' ? [row.title] : []))).toEqual(['Check the & pages failed: the API gave an error']);
});

test('a background agent that ends in the middle of a later Turn is done, not working, while the Session is live', async () => {
  const launched: Line = { ...result('r1', 'a1', 2, 't1', 'Async agent launched.'), toolUseResult: { status: 'async_launched', agentId: 'a1b2c3d4e5f600001' } };
  const notice = '<task-notification><task-id>a1b2c3d4e5f600001</task-id><tool-use-id>t1</tool-use-id><status>completed</status><summary>Agent "Check the pages" finished</summary></task-notification>';
  const chat = await chatOfLines([
    prompt('p1', null, 0, 'Check the pages.'),
    reply('a1', 'p1', 1, 'msg_1', call('t1', 'Agent', { description: 'Check the pages', run_in_background: true }), { stop: 'tool_use' }),
    launched,
    reply('a2', 'r1', 3, 'msg_2', call('t2', 'Bash'), { stop: 'tool_use' }),
    result('r2', 'a2', 8, 't2', 'exit 0'),
    message('n1', 'r2', 9, { type: 'attachment', attachment: { type: 'queued_command', prompt: notice, commandMode: 'task-notification', origin: { kind: 'task-notification' } } }),
    reply('a3', 'n1', 10, 'msg_3', text('All done.'), { stop: 'end_turn' }),
  ]);

  expect(chat.rows.flatMap((row) => (row.kind === 'turn' ? (row.agents ?? []).map((agent) => [agent.name, agent.state]) : []))).toEqual([['Check the pages', 'done']]);
});

test('a tool call names the agent or the task that it is for, and a pasted text of the Claude app is a paste of the Prompt', async () => {
  const chat = await chatOfLines([
    prompt('p1', null, 0, 'Read this:\n\n<pasted_content id="1a2b">\nline one\nline two\n</pasted_content id="1a2b">\n\nThen fix it.'),
    reply('a1', 'p1', 1, 'msg_1', call('t1', 'Bash', { command: 'npm run watch\nnpm test', description: 'Watch the build', run_in_background: true }), { stop: 'tool_use' }),
    result('r1', 'a1', 2, 't1', 'Command running in background with ID: b7x2k9. Output is being written to: C:\\work\\out.txt'),
    reply('a2', 'r1', 3, 'msg_2', call('t2', 'TaskStop', { task_id: 'b7x2k9' }), { stop: 'tool_use' }),
    result('r2', 'a2', 4, 't2', 'Stopped.'),
    reply('a3', 'r2', 5, 'msg_3', text('Done.'), { stop: 'end_turn' }),
  ]);

  expect(chat.rows[0]).toMatchObject({ text: 'Read this:\n\nline one\nline two\n\nThen fix it.', pastes: ['line one\nline two'] });
  expect(chat.rows.flatMap((row) => (row.kind === 'turn' ? row.work.flatMap((item) => (item.kind === 'tool' ? [[item.argument, item.description]] : [])) : []))).toEqual([
    ['npm run watch…', 'Watch the build'],
    ['Watch the build', undefined],
  ]);
});

test('a notice of a background command says where its output is, and never shows its IDs', async () => {
  const chat = await chatOfLines([
    prompt('p1', null, 0, 'Start.'),
    reply('a1', 'p1', 1, 'msg_1', text('Started.'), { stop: 'end_turn' }),
    user('n1', 'a1', 4, '<task-notification>\n<task-id>b7x2k9</task-id>\n<tool-use-id>toolu_1</tool-use-id>\n<output-file>C:\\work\\out.txt</output-file>\n<status>completed</status>\n<summary>Background command "Run the tests" completed (exit code 0)</summary>\n</task-notification>', { origin: { kind: 'task-notification' } }),
  ]);

  expect(chat.rows.at(-1)).toMatchObject({ kind: 'report', title: 'Run the tests finished', text: 'The output is in `C:\\work\\out.txt`.' });
});

test('a report says in plain words what ended and how, and it knows a failure', () => {
  const head = (summary: string): unknown => {
    const { title, from, failed } = reportOf({ names: new Map(), handedBack: new Set() }, { kind: 'task-notification', text: `<task-notification><summary>${summary}</summary></task-notification>` }, { uuid: 'n1', timestamp: undefined }) ?? {};
    return [title, from, failed];
  };
  expect(head('Background command "Run the tests" completed (exit code 0)')).toEqual(['Run the tests finished', 'command', undefined]);
  expect(head('Background command "Find the clock" completed (exit code 1: No matches found)')).toEqual(['Find the clock finished: No matches found', 'command', undefined]);
  expect(head('Background command "Run the tests" failed with exit code 2')).toEqual(['Run the tests failed (exit code 2)', 'command', true]);
  expect(head('Background command "grep "a" b.txt" was stopped after reaching its background time limit')).toEqual(['grep "a" b.txt was stopped after reaching its background time limit', 'command', undefined]);
  expect(head('Monitor event: "errors in the build log"')).toEqual(['Monitor: errors in the build log', 'monitor', undefined]);
  expect(head('Monitor "errors in the build log" stream ended')).toEqual(['Monitor ended: errors in the build log', 'monitor', undefined]);
  expect(head('Agent "Check the pages" failed: the API gave an error')).toEqual(['Check the pages failed: the API gave an error', 'agent', true]);
  expect(head('A made-up task is done')).toEqual(['A made-up task is done', undefined, undefined]);
});

test('a command output shows no color codes, and the row of /compact does not repeat its divider', async () => {
  const esc = String.fromCharCode(27);
  const chat = await chatOfLines([
    user('c1', null, 0, '<command-name>/compact</command-name>', {}),
    user('o1', 'c1', 1, `<local-command-stdout>${esc}[2mCompacted (ctrl+o to see full summary)${esc}[22m</local-command-stdout>`, {}),
    user('c2', 'o1', 2, '<command-name>/model</command-name><command-args>opus</command-args>', {}),
    user('o2', 'c2', 3, `<local-command-stdout>Set model to ${esc}[1mOpus 5${esc}[22m</local-command-stdout>`, {}),
  ]);

  expect(chat.rows.flatMap((row) => (row.kind === 'command' ? [row.output] : []))).toEqual(['', 'Set model to Opus 5']);
});

test('a Limit hit shows its reset time, a notice of the Engine shows its text, a hook run is a hooks row, and an unknown system line with unknown fields is a plain line', async () => {
  const chat = await chatOfLines([
    prompt('p1', null, 0, 'Go.'),
    message('e1', 'p1', 1, {
      type: 'assistant',
      isApiErrorMessage: true,
      quotaLimits: { status: 'rejected', rateLimitType: 'five_hour', resetsAt: 1790000000 },
      message: { id: 'msg_e', role: 'assistant', model: '<synthetic>', content: [text('You hit the limit.')] },
    }),
    message('s1', 'e1', 2, { type: 'system', subtype: 'stop_hook_summary', content: '' }),
    message('s2', 's1', 3, { type: 'system', subtype: 'informational', content: 'Made-up notice of the Engine.' }),
    message('s3', 's2', 4, { type: 'system', subtype: 'made_up_kind', content: 'x', madeUpField: { deep: true } }),
    message('s4', 's3', 5, { type: 'system', subtype: 'model_fallback', level: 'warning', trigger: 'model_not_found', originalModel: 'claude-opus-5-6', fallbackModel: 'claude-opus-5-5', content: 'Switched to Opus 5.5 because Opus 5.6 is not available' }),
    message('s5', 's4', 6, { type: 'system', subtype: 'model_refusal_no_fallback', level: 'warning', content: '' }),
    { type: 'made-up-line-type', uuid: 'u1', parentUuid: 's5' },
  ]);

  expect(chat.rows.slice(2)).toEqual([
    { kind: 'notice', id: 'e1', tone: 'warn', text: '5-hour limit reached', resetsAt: 1790000000 },
    { kind: 'hooks', id: 's1', text: '' },
    { kind: 'notice', id: 's2', tone: 'info', text: 'Made-up notice of the Engine.', resetsAt: null },
    { kind: 'line', id: 's3', line: 'system' },
    { kind: 'notice', id: 's4', tone: 'warn', text: 'Switched to Opus 5.5 because Opus 5.6 is not available', resetsAt: null },
    { kind: 'line', id: 's5', line: 'system' },
  ]);
});

test('a switch of the model that Claude Code makes by itself stands under its Turn, before an error that ends the Turn', async () => {
  const switched = (uuid: string, parentUuid: string, second: number, from: string, to: string) => message(uuid, parentUuid, second, { type: 'system', subtype: 'model_fallback', level: 'warning', trigger: 'model_not_found', content: `Switched to ${to} because ${from} is not available` });
  const chat = await chatOfLines([
    prompt('p1', null, 0, 'Fix the build.'),
    switched('s1', 'p1', 1, 'Opus 5.6', 'Opus 5.5'),
    reply('a1', 's1', 2, 'msg_1', text('Done.'), { stop: 'end_turn' }),
    prompt('p2', 'a1', 3, 'Go on.'),
    switched('s2', 'p2', 4, 'Opus 5.6', 'Opus 5.5'),
    message('e1', 's2', 5, { type: 'assistant', isApiErrorMessage: true, message: { id: 'msg_e', role: 'assistant', model: '<synthetic>', content: [text('The model does not answer.')] } }),
  ]);

  expect(chat.rows.map((row) => (row.kind === 'turn' ? { work: row.work.length, reply: row.reply } : row.kind === 'notice' ? { tone: row.tone, text: row.text } : row.kind))).toEqual([
    'prompt',
    { work: 0, reply: 'Done.' },
    { tone: 'warn', text: 'Switched to Opus 5.5 because Opus 5.6 is not available' },
    'prompt',
    { work: 0, reply: '' },
    { tone: 'warn', text: 'Switched to Opus 5.5 because Opus 5.6 is not available' },
    { tone: 'error', text: 'The model does not answer.' },
  ]);
});

test('the words of a hook for you stand at their place: in the Work line at their call, or under the Turn that the hook ended or sent on; a Prompt that a hook stopped says why and keeps its text', async () => {
  const hook = (uuid: string, parentUuid: string | null, second: number, attachment: Record<string, unknown>) => message(uuid, parentUuid, second, { type: 'attachment', attachment });
  const command = '"C:\\tools\\node.exe" "C:\\work\\demo\\rule.mjs" post';
  const chat = await chatOfLines([
    hook('h0', null, 0, { type: 'hook_system_message', content: 'The start hook says hello.', hookName: 'SessionStart:startup', toolUseID: 'u0', hookEvent: 'SessionStart' }),
    prompt('p1', 'h0', 1, 'Run it.'),
    reply('a1', 'p1', 2, 'msg_1', call('t1', 'Bash', { command: 'echo one' }), { stop: 'tool_use' }),
    hook('h1', 'a1', 3, { type: 'hook_non_blocking_error', hookName: 'PreToolUse:Bash', toolUseID: 't1', hookEvent: 'PreToolUse', stderr: 'Failed with non-blocking status code: The rule file is missing.', stdout: '', exitCode: 1 }),
    hook('h2', 'a1', 3, { type: 'hook_cancelled', hookName: 'PreToolUse:Bash', toolUseID: 't1', hookEvent: 'PreToolUse', timedOut: true, timeoutMs: 3000 }),
    hook('h3', 'a1', 3, { type: 'hook_success', hookName: 'PreToolUse:Bash', toolUseID: 't1', hookEvent: 'PreToolUse', content: '', stdout: 'ok', stderr: '', exitCode: 0 }),
    result('r1', 'a1', 4, 't1', 'one'),
    hook('h4', 'r1', 5, { type: 'hook_blocking_error', hookName: 'PostToolUse:Bash', toolUseID: 't1', hookEvent: 'PostToolUse', blockingError: { blockingError: `[${command}]: The new file has a fault.`, command } }),
    hook('h5', 'h4', 6, { type: 'hook_stopped_continuation', message: 'The rule ends the Turn here.', hookName: 'PostToolUse:Bash', toolUseID: 't1', hookEvent: 'PostToolUse' }),
    prompt('p2', 'h5', 7, 'Go on.'),
    reply('a2', 'p2', 8, 'msg_2', text('Done.'), { stop: 'end_turn' }),
    message('s1', 'a2', 9, { type: 'system', subtype: 'informational', level: 'warning', content: `UserPromptSubmit operation blocked by hook:\n[${command}]: This Prompt cannot go.\n\nOriginal prompt: Fix the build` }),
  ]);

  expect(chat.rows.map((row) => (row.kind === 'turn' ? row.work.map((item) => (item.kind === 'hooks' ? item.text : item.kind)) : row.kind === 'hooks' || row.kind === 'notice' ? row.text : row.kind))).toEqual([
    'A hook says: The start hook says hello.',
    'prompt',
    ['tool', 'The hook PreToolUse:Bash failed: The rule file is missing.', 'The hook PreToolUse:Bash took too long, so Claude Code went on without it.', 'A hook told Claude: The new file has a fault.'],
    'A hook ended this Turn: The rule ends the Turn here.',
    'prompt',
    [],
    'A hook stopped this Prompt: This Prompt cannot go.\n\nFix the build',
  ]);
});

test('an MCP server that did not connect is a notice under the Turn, with its reason', async () => {
  const chat = await chatOfLines([
    prompt('p1', null, 0, 'Go.'),
    message('d1', 'p1', 1, { type: 'attachment', attachment: { type: 'deferred_tools_delta', addedNames: ['Monitor'], failedMcpServers: [{ name: 'docs', errorCode: 'CONNECT_TIMEOUT', error: 'Request timed out' }, { name: 'charts', errorCode: 'CONNECT_TIMEOUT', error: 'MCP server [redacted] connection timed out after 30000ms' }] } }),
    reply('a1', 'd1', 2, 'msg_1', text('Done.'), { stop: 'end_turn' }),
    prompt('p2', 'a1', 3, 'Go on.'),
    message('d2', 'p2', 4, { type: 'attachment', attachment: { type: 'deferred_tools_delta', addedNames: ['WebFetch'], failedMcpServers: [] } }),
    reply('a2', 'd2', 5, 'msg_2', text('Done.'), { stop: 'end_turn' }),
  ]);

  expect(chat.rows.map((row) => (row.kind === 'notice' ? row.text : row.kind))).toEqual(['prompt', 'turn', 'The MCP server docs did not connect: Request timed out.\nThe MCP server charts did not connect: Connection timed out after 30000ms.\nType /mcp to connect it again.', 'prompt', 'turn']);
});

test('a child Session shows where it started: in the Work line during a Turn, or as a row between the Turns', async () => {
  const chat = await chatWith(
    [
      prompt('p1', null, 0, 'Split the work.'),
      reply('a1', 'p1', 2, 'msg_1', call('t1', 'Bash', { command: 'ls' }), { stop: 'tool_use' }),
      result('r1', 'a1', 4, 't1', 'a.ts'),
      reply('a2', 'r1', 6, 'msg_2', text('Split.'), { stop: 'end_turn' }),
      prompt('p2', 'a2', 20, 'Thanks.'),
      reply('a3', 'p2', 21, 'msg_3', text('Welcome.'), { stop: 'end_turn' }),
    ],
    {},
    [
      { sessionId: 'b', name: 'Second helper', created: Date.parse(at(10)) },
      { sessionId: 'a', name: 'First helper', created: Date.parse(at(3)) },
    ],
  );

  expect(workOfTurn(chat).map((item) => item.kind)).toEqual(['tool', 'child']);
  expect(chat.rows.map((row) => row.kind)).toEqual(['prompt', 'turn', 'child', 'prompt', 'turn']);
  expect(chat.rows[2]).toEqual({ kind: 'child', id: 'child-b', sessionId: 'b', name: 'Second helper' });
});

test('the messages that a rewind left are a side path row at the point where they leave the main line, with its count, its time, and its own rows', async () => {
  const chat = await chatOfLines([
    prompt('p1', null, 0, 'Start.'),
    reply('a1', 'p1', 1, 'msg_1', text('Started.'), { stop: 'end_turn' }),
    prompt('p2', 'a1', 10, 'Try the first idea.'),
    reply('a2', 'p2', 11, 'msg_2', text('The first idea.'), { stop: 'end_turn' }),
    prompt('p3', 'a1', 60, 'Try the second idea.'),
    reply('a3', 'p3', 61, 'msg_3', text('The second idea.'), { stop: 'end_turn' }),
  ]);

  expect(chat.rows.map((row) => row.id)).toEqual(['p1', 'turn-p1', 'side-p2', 'p3', 'turn-p3']);
  expect(chat.rows[2]).toMatchObject({ kind: 'side-path', count: 2, time: at(11) });
  expect(chat.rows[2]?.kind === 'side-path' && chat.rows[2].rows.map((row) => [row.id, row.kind === 'turn' ? row.reply : null])).toEqual([
    ['p2', null],
    ['turn-p2', 'The first idea.'],
  ]);
  expect(chat.targets.get('a2')).toEqual({ row: 'side-p2', open: true, folds: [], mark: 'turn-p2' });
});

test('a side path stands at the point where it leaves the chat, also when it leaves at a line that shows nothing', async () => {
  const snapshot = (uuid: string, parentUuid: string, second: number): Line => message(uuid, parentUuid, second, { type: 'attachment', attachment: { type: 'prompt_snapshot' } });
  const chat = await chatOfLines([
    prompt('p1', null, 0, 'Start.'),
    reply('a1', 'p1', 1, 'msg_1', text('Started.'), { stop: 'end_turn' }),
    duration('d1', 'a1', 2, 1000),
    snapshot('s1', 'd1', 2),
    prompt('p2', 's1', 10, 'Try the first idea.'),
    reply('a2', 'p2', 11, 'msg_2', text('The first idea.'), { stop: 'end_turn' }),
    prompt('p3', 's1', 60, 'Try the second idea.'),
    reply('a3', 'p3', 61, 'msg_3', text('The second idea.'), { stop: 'end_turn' }),
  ]);

  expect(chat.rows.map((row) => row.id)).toEqual(['p1', 'turn-p1', 'side-p2', 'p3', 'turn-p3']);
});

test('the older transcript of an app rewind shows as a side path of its Session', async () => {
  const older = path.join(tmp, 'c4a7e000-0000-4000-8000-000000000009.jsonl');
  fs.writeFileSync(older, [prompt('o1', null, 0, 'The old start.'), reply('o2', 'o1', 1, 'msg_o', text('The old reply.'), { stop: 'end_turn' })].map((line) => `${JSON.stringify(line)}\n`).join(''));
  const file = path.join(tmp, 'c4a7e000-0000-4000-8000-000000000010.jsonl');
  fs.writeFileSync(file, [prompt('n1', null, 30, 'The new start.'), reply('n2', 'n1', 31, 'msg_n', text('The new reply.'), { stop: 'end_turn' })].map((line) => `${JSON.stringify(line)}\n`).join(''));

  const chat = chatOf(await readSession(file, { olderFiles: [older] }));

  expect(chat.rows.find((row) => row.kind === 'side-path')).toMatchObject({ kind: 'side-path', count: 2, rows: [{ id: 'o1' }, { id: 'turn-o1' }] });
});

test('a Turn that changed files holds the counts of its Turn diff, and a Turn with no edits holds none', async () => {
  const edit = (uuid: string, parentUuid: string, second: number, toolUseId: string, before: string, after: string): Line => ({
    ...result(uuid, parentUuid, second, toolUseId, 'ok'),
    toolUseResult: { filePath: 'C:\work\demo\a.ts', oldString: 'b', newString: 'B', originalFile: before, replaceAll: false, structuredPatch: [{ oldStart: 1, oldLines: 2, newStart: 1, newLines: 3, lines: [' a', '-b', '+B', '+c'] }], userModified: false },
  });
  const chat = await chatOfLines([
    prompt('p1', null, 0, 'Edit it.'),
    reply('a1', 'p1', 1, 'msg_1', call('t1', 'Edit'), { stop: 'tool_use' }),
    edit('r1', 'a1', 2, 't1', 'a\nb\n', 'a\nB\nc\n'),
    reply('a2', 'r1', 3, 'msg_2', text('Done.'), { stop: 'end_turn' }),
    prompt('p2', 'a2', 4, 'Thanks.'),
    reply('a3', 'p2', 5, 'msg_3', text('Sure.'), { stop: 'end_turn' }),
  ]);

  const turns = chat.rows.filter((row) => row.kind === 'turn');
  expect(turns.map((row) => (row.kind === 'turn' ? row.changes : null))).toEqual([{ files: 1, added: 2, removed: 1 }, undefined]);
});

test('a Turn that took a Prompt in its middle holds the counts of its Turn diff at its end, with the ID of that diff', async () => {
  const edit = (uuid: string, parentUuid: string, second: number, toolUseId: string): Line => ({
    ...result(uuid, parentUuid, second, toolUseId, 'ok'),
    toolUseResult: { filePath: `C:\\work\\demo\\${toolUseId}.ts`, oldString: 'b', newString: 'B', originalFile: 'a\nb\n', replaceAll: false, structuredPatch: [{ oldStart: 1, oldLines: 2, newStart: 1, newLines: 2, lines: [' a', '-b', '+B'] }], userModified: false },
  });
  const chat = await chatOfLines([
    prompt('p1', null, 0, 'Edit it.'),
    reply('a1', 'p1', 1, 'msg_1', call('t1', 'Edit'), { stop: 'tool_use' }),
    edit('r1', 'a1', 2, 't1'),
    message('q1', 'r1', 3, { type: 'attachment', attachment: { type: 'queued_command', prompt: 'Edit the tests too.', commandMode: 'prompt', origin: { kind: 'human' } } }),
    reply('a2', 'q1', 4, 'msg_2', call('t2', 'Edit'), { stop: 'tool_use' }),
    edit('r2', 'a2', 5, 't2'),
    reply('a3', 'r2', 6, 'msg_3', text('Done.'), { stop: 'end_turn' }),
  ]);

  const turns = chat.rows.flatMap((row) => (row.kind === 'turn' ? [{ id: row.id, changes: row.changes, diff: row.diff }] : []));
  expect(turns).toEqual([
    { id: 'turn-p1', changes: undefined, diff: undefined },
    { id: 'turn-q1', changes: { files: 2, added: 2, removed: 2 }, diff: 'p1' },
  ]);
});

const fixtureFolder = path.join(import.meta.dirname, '..', '..', '..', 'test', 'fixtures', 'transcripts');

const mainFixtures = (folder: string): string[] =>
  fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? (entry.name === 'subagents' ? [] : mainFixtures(path.join(folder, entry.name))) : entry.name.endsWith('.jsonl') ? [path.join(folder, entry.name)] : []));

function piecesOf(text: string, count: number): string[] {
  const lines = text.split(/(?<=\n)/);
  const size = Math.max(1, Math.ceil(lines.length / count));
  return Array.from({ length: Math.ceil(lines.length / size) }, (_, index) => lines.slice(index * size, (index + 1) * size).join(''));
}

test('the rows built as a transcript and its Subagent files grow equal a full build at each step, and a growing open Turn rebuilds only the tail', async () => {
  const found = mainFixtures(fixtureFolder);
  expect(found.length).toBeGreaterThan(40);
  for (const [index, source] of found.entries()) {
    for (const count of [3, 40]) {
      const file = path.join(tmp, `grow-${index}-${count}`, 'c4a7e000-0000-4000-8000-000000000001.jsonl');
      const folder = source.slice(0, -'.jsonl'.length);
      const own = file.slice(0, -'.jsonl'.length);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      if (fs.existsSync(folder)) fs.cpSync(folder, own, { recursive: true, filter: (item) => !item.endsWith('.jsonl') });
      const agents = fs.existsSync(path.join(folder, 'subagents')) ? fs.readdirSync(path.join(folder, 'subagents')).filter((name) => name.endsWith('.jsonl')) : [];
      const growing = [{ file, pieces: piecesOf(fs.readFileSync(source, 'utf8'), count) }, ...agents.map((name) => ({ file: path.join(own, 'subagents', name), pieces: piecesOf(fs.readFileSync(path.join(folder, 'subagents', name), 'utf8'), count) }))];
      const cache = createSessionCache();
      const build = chatBuilder();
      const steps = Math.max(...growing.map((item) => item.pieces.length));
      for (let step = 0; step < steps; step++) {
        for (const item of growing) fs.appendFileSync(item.file, item.pieces[step] ?? '');
        const model = await cache.read(file);
        const live = step < steps - 1;
        const children = step % 2 === 0 ? [] : [{ sessionId: 'c4a7e000-0000-4000-8000-0000000000c1', name: 'A child', created: Date.parse(at(step)) }];
        expect(atOnce(build(model, children, live)), `${source} in ${count} pieces, step ${step}`).toStrictEqual(chatOf(model, children, live));
      }
    }
  }
});

test('rows built line by line equal a full build when a finished Turn changes later: a background Subagent grows and reports back, a background call ends, and an edit gets its result', async () => {
  const sessionId = 'c4a7e000-0000-4000-8000-000000000003';
  const file = path.join(tmp, `${sessionId}.jsonl`);
  const folder = path.join(tmp, sessionId, 'subagents');
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'agent-x1.meta.json'), JSON.stringify({ toolUseId: 't1', agentType: 'Explore' }));
  const main = [
    prompt('p1', null, 0, 'Check the suites.'),
    agentCall(1),
    { ...result('r1', 'a1', 2, 't1', 'Async agent launched successfully.'), toolUseResult: { status: 'async_launched', isAsync: true, agentId: 'x1' } },
    reply('a2', 'r1', 3, 'msg_2', call('t2', 'Bash', { command: 'npm test', run_in_background: true }), { stop: 'tool_use' }),
    result('r2', 'a2', 4, 't2', 'Command running in background with ID: b1. Output is being written to: C:\\tmp\\b1.output'),
    reply('a3', 'r2', 5, 'msg_3', call('t3', 'Edit', { file_path: 'C:\work\demo\a.ts', old_string: 'b', new_string: 'B' }), { stop: 'tool_use' }),
    reply('a4', 'a3', 6, 'msg_4', text('Both run.'), { stop: 'end_turn' }),
    prompt('p2', 'a4', 7, 'Any news?'),
    reply('a5', 'p2', 8, 'msg_5', text('Not yet.'), { stop: 'end_turn' }),
    { ...result('r3', 'a5', 9, 't3', 'The file was edited.'), toolUseResult: { filePath: 'C:\work\demo\a.ts', oldString: 'b', newString: 'B', originalFile: 'a\nb\n', replaceAll: false, structuredPatch: [{ oldStart: 1, oldLines: 2, newStart: 1, newLines: 2, lines: [' a', '-b', '+B'] }], userModified: false } },
    user('n1', 'r3', 10, '<task-notification><task-id>b1</task-id><tool-use-id>t2</tool-use-id><status>completed</status><summary>Background command "npm test" completed</summary></task-notification>', { origin: { kind: 'task-notification' } }),
    reply('a6', 'n1', 11, 'msg_6', text('The tests are done.'), { stop: 'end_turn' }),
    user('n2', 'a6', 12, '<task-notification><task-id>x1</task-id><tool-use-id>t1</tool-use-id><status>completed</status><summary>Agent "Check the suites" completed</summary></task-notification>', { origin: { kind: 'task-notification' } }),
  ];
  const agent = subagentLines(2);
  const cache = createSessionCache();
  const build = chatBuilder();
  const agentFile = path.join(folder, 'agent-x1.jsonl');
  const steps: Array<[string, Line]> = [
    ...main.slice(0, 8).map((line): [string, Line] => [file, line]),
    ...agent.flatMap((line, index): Array<[string, Line]> => [[agentFile, line], ...(main[8 + index] === undefined ? [] : [[file, main[8 + index] as Line] as [string, Line]])]),
    ...main.slice(8 + agent.length).map((line): [string, Line] => [file, line]),
  ];
  fs.writeFileSync(file, '');
  for (const [step, [target, line]] of steps.entries()) {
    fs.appendFileSync(target, `${JSON.stringify(line)}\n`);
    const model = await cache.read(file);
    expect(atOnce(build(model)), `step ${step}`).toStrictEqual(chatOf(model));
  }
});

test('a line added to the open Turn of a long Session reuses the rows of all finished Turns', async () => {
  const lines = longTranscriptLines(300, 'c4a7e000-0000-4000-8000-000000000001');
  const file = path.join(tmp, 'c4a7e000-0000-4000-8000-000000000001.jsonl');
  const cut = lines.findIndex((line) => line.uuid === 'L299-n0');
  fs.writeFileSync(file, lines.slice(0, cut).map((line) => `${JSON.stringify(line)}\n`).join(''));
  const cache = createSessionCache();
  const build = chatBuilder();
  const before = atOnce(build(await cache.read(file)));
  for (const line of lines.slice(cut)) {
    fs.appendFileSync(file, `${JSON.stringify(line)}\n`);
    const model = await cache.read(file);
    const after = atOnce(build(model));
    const rebuilt = after.rows.filter((row) => !before.rows.includes(row));
    expect(after).toStrictEqual(chatOf(model));
    expect(rebuilt.map((row) => row.id)).toEqual(['L299-p', 'turn-L299-p']);
  }
});
