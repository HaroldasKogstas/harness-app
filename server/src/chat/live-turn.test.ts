import { expect, test } from 'vitest';
import type { ChatRow, ChatToolCall, ChatTurn } from '@harness/protocol/chat';
import { hasReply, joinLive, liveIn, liveOf, nextLive, startLive, type LiveState } from './live-turn.ts';

const cwd = 'C:\\work\\demo';
const run = (messages: readonly unknown[]): LiveState | null => messages.reduce<LiveState | null>((state, message) => nextLive(state, message, cwd), startLive(1000));

const stream = (event: Record<string, unknown>, parent: string | null = null): unknown => ({ type: 'stream_event', event, parent_tool_use_id: parent });
const text = (value: string): unknown => stream({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: value } });

test('a running Turn sums the output tokens of each message from the partial stream events, and the reply grows as Claude writes it', () => {
  const state = run([
    stream({ type: 'message_start', message: { usage: { output_tokens: 1 } } }),
    text('The build '),
    text('runs.'),
    stream({ type: 'message_delta', usage: { output_tokens: 40 } }),
    stream({ type: 'message_stop' }),
    stream({ type: 'message_start', message: { usage: { output_tokens: 2 } } }),
    stream({ type: 'message_delta', usage: { output_tokens: 25 } }),
  ]);

  expect(state === null ? null : liveOf(state)).toEqual({ startedAt: 1000, outputTokens: 65, now: null, reply: 'The build runs.', said: true, toolSeconds: null, waiting: null, activity: null });
});

test('the output tokens grow while a reply or tool input streams, as the Pulse line moves, stand still in hidden thinking, and take the exact count at the end of the message', () => {
  const tokens = (messages: readonly unknown[]): number | null => {
    const state = run(messages);
    return state === null ? null : liveOf(state).outputTokens;
  };
  const start = stream({ type: 'message_start', message: { usage: { output_tokens: 3 } } });
  const hidden = stream({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: '' } });
  const input = stream({ type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"command":"npm test"}' } });
  expect(tokens([start, hidden, hidden])).toBe(3);
  expect(tokens([start, hidden, text('a'.repeat(400))])).toBe(100);
  expect(tokens([start, text('a'.repeat(400)), input])).toBe(106);
  expect(tokens([start, text('a'.repeat(400)), stream({ type: 'message_delta', usage: { output_tokens: 700 } })])).toBe(700);
});

const step = (state: LiveState | null, message: unknown, at: number): LiveState | null => nextLive(state, message, cwd, at);
const activity = (state: LiveState | null): unknown => (state === null ? null : liveOf(state).activity);
const assistant = (...blocks: unknown[]): unknown => ({ type: 'assistant', parent_tool_use_id: null, message: { content: blocks } });
const done = (...ids: string[]): unknown => ({ type: 'user', parent_tool_use_id: null, message: { content: ids.map((id) => ({ type: 'tool_result', tool_use_id: id, content: 'ok' })) } });
const use = (id: string, name: string, input: Record<string, unknown>): unknown => ({ type: 'tool_use', id, name, input });

test('the activity is one wait for Claude from the Prompt until the model shows work, then Thinking from the first estimate, and Writing while text streams, each with its start time; a block stays until the next one starts', () => {
  expect(liveOf(startLive(1000)).activity).toEqual({ text: 'Waiting for Claude', since: 1000 });
  let state = step(startLive(1000), stream({ type: 'message_start', message: { usage: { output_tokens: 8 } } }), 1500);
  state = step(state, stream({ type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } }), 2000);
  state = step(state, stream({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: '' } }), 61_000);
  expect(activity(state)).toEqual({ text: 'Waiting for Claude', since: 1000 });
  expect(state === null ? null : liveOf(state).outputTokens).toBe(8);
  state = step(state, { type: 'system', subtype: 'thinking_tokens', estimated_tokens: 50, estimated_tokens_delta: 50 }, 62_000);
  state = step(state, { type: 'system', subtype: 'thinking_tokens', estimated_tokens: 200, estimated_tokens_delta: 150 }, 63_000);
  expect(activity(state)).toEqual({ text: 'Thinking', since: 62_000 });
  expect(state === null ? null : liveOf(state).outputTokens).toBe(200);
  state = step(state, stream({ type: 'content_block_stop', index: 0 }), 63_500);
  expect(activity(state)).toEqual({ text: 'Thinking', since: 62_000 });
  state = step(state, stream({ type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } }), 64_000);
  state = step(state, text('Done.'), 64_500);
  expect(activity(state)).toEqual({ text: 'Writing', since: 64_000 });
  state = step(state, stream({ type: 'content_block_start', index: 2, content_block: { type: 'tool_use', id: 't1', name: 'mcp__playwright__browser_click', input: {} } }), 65_000);
  expect(activity(state)).toEqual({ text: 'browser click', since: 65_000 });
  state = step(state, stream({ type: 'message_stop' }), 66_000);
  expect(activity(state)).toBeNull();
});

test('a running tool call is the activity with its description or its short form; calls at once show the newest and +N; a result ends its call; task tools and Subagent calls change nothing', () => {
  let state = step(startLive(1000), stream({ type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 't1', name: 'Bash', input: {} } }), 2000);
  state = step(state, stream({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{' } }), 2000);
  expect(activity(state)).toEqual({ text: 'Bash', since: 2000 });
  state = step(state, assistant(use('t1', 'Bash', { command: 'npm run build', description: 'Build the made-up app' })), 2100);
  state = step(state, stream({ type: 'content_block_stop', index: 0 }), 2200);
  expect(activity(state)).toEqual({ text: 'Build the made-up app', since: 2100 });
  state = step(state, assistant(use('t2', 'Read', { file_path: 'C:\\work\\demo\\src\\app.ts' }), use('t3', 'Grep', { pattern: 'clock' })), 3000);
  expect(activity(state)).toEqual({ text: 'Search for clock +2', since: 3000 });
  state = step(state, assistant(use('t4', 'TaskUpdate', { taskId: '1', status: 'completed' })), 3500);
  state = step(state, { type: 'assistant', parent_tool_use_id: 't9', message: { content: [use('s1', 'Grep', { pattern: 'inner' })] } }, 3600);
  expect(activity(state)).toEqual({ text: 'Search for clock +2', since: 3000 });
  state = step(state, done('t3', 't4'), 4000);
  expect(activity(state)).toEqual({ text: 'Read src/app.ts +1', since: 3000 });
  state = step(state, done('t1', 't2'), 5000);
  expect(activity(state)).toEqual({ text: 'Waiting for Claude', since: 5000 });
});

test('a tool call becomes the current tool call, with its run time from the tool progress, and its result ends it; text before a tool call stays as a text that Claude said, until the next message', () => {
  const calling = run([
    text('I will build it.'),
    stream({ type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 't1', name: 'Bash', input: {} } }),
    { type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'npm run build' } }] } },
    { type: 'tool_progress', tool_use_id: 't1', tool_name: 'Bash', parent_tool_use_id: null, elapsed_time_seconds: 41 },
    { type: 'tool_progress', tool_use_id: 's1', tool_name: 'Grep', parent_tool_use_id: 't9', elapsed_time_seconds: 3 },
  ]);
  expect(calling === null ? null : liveOf(calling)).toMatchObject({ now: 'Bash(npm run build)', reply: 'I will build it.', said: true, toolSeconds: 41 });

  const answered = nextLive(calling, { type: 'user', parent_tool_use_id: null, message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] } }, cwd);
  expect(answered === null ? null : liveOf(answered)).toMatchObject({ now: null, toolSeconds: null });
  const next = nextLive(answered, stream({ type: 'message_start', message: { usage: { output_tokens: 1 } } }), cwd);
  expect(next === null ? null : liveOf(next)).toMatchObject({ reply: '' });
});

const turn = (work: string[], reply = '', end: ChatTurn['end'] = null): ChatTurn => ({
  kind: 'turn',
  id: 'turn-p1',
  work: work.map((note, index) => ({ kind: 'note', id: `n${index}`, text: note })),
  counts: { tools: 0, subagents: 0, thinking: 0, thinkingMs: 0, errors: 0 },
  reply,
  end,
  ms: null,
  started: null,
  model: null,
  finished: null,
  outputTokens: null,
});

test('a text that a tool call ended stays in the live Turn until the transcript has it, so it never goes and comes back', () => {
  const state = run([
    stream({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }),
    text('I look at '),
    text('the clock.'),
    stream({ type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } }),
    text('Then I build it.'),
    stream({ type: 'content_block_start', index: 2, content_block: { type: 'tool_use', id: 't1', name: 'Bash', input: {} } }),
  ]);
  const live = state === null ? null : liveOf(state);
  if (live === null) throw new Error('no live Turn');

  expect(liveIn([turn(['An older note.'])], live)).toMatchObject({ reply: 'I look at the clock.\n\nThen I build it.' });
  expect(liveIn([turn(['An older note.'])], live)).not.toHaveProperty('said');
  expect(liveIn([turn(['An older note.'], 'I look at the clock.\n\nThen I build it.')], live)).toMatchObject({ reply: '' });
  expect(liveIn([turn(['An older note.', 'I look at the clock.', 'Then I build it.']), turn([])], live)).toMatchObject({ reply: '' });
});

test('a text of a new message with no tool call between, as after a stop hook, comes under the text that the transcript has', () => {
  const state = run([text('The clock is ready.'), stream({ type: 'message_stop' }), stream({ type: 'message_start', message: {} }), text('The checks')]);
  const live = state === null ? null : liveOf(state);
  if (live === null) throw new Error('no live Turn');

  expect(live).toMatchObject({ reply: 'The checks' });
  expect(liveIn([turn([], 'The clock is ready.')], live)).toMatchObject({ reply: 'The clock is ready.\n\nThe checks' });
  expect(liveIn([turn([], 'The clock is ready.\n\nThe checks')], live)).toMatchObject({ reply: 'The clock is ready.\n\nThe checks' });
  expect(liveIn([turn([], 'An older reply.', 'reply')], live)).toMatchObject({ reply: 'The checks' });
});

test('an engine server that comes to a Turn in the middle of a reply shows that the start of the text is missing, says Writing, and gives the whole text as soon as the transcript has it', () => {
  const prompt: ChatRow = { kind: 'prompt', id: 'p1', text: 'Explain the parser.', time: '2026-10-02T12:40:00.000Z', pastes: [] };
  const start = Date.parse('2026-10-02T12:40:00.000Z');
  const joined = joinLive(start + 60_000);
  expect(liveIn([prompt], liveOf(joined))).toEqual({ startedAt: start, outputTokens: 0, now: null, reply: '', toolSeconds: null, waiting: null, activity: null });

  let state = step(step(joined, text('ld line by '), start + 61_000), text('line.'), start + 62_000);
  const live = state === null ? null : liveOf(state);
  if (live === null) throw new Error('no live Turn');
  expect(liveIn([prompt], live)).toMatchObject({ startedAt: start, reply: '…ld line by line.', activity: { text: 'Writing', since: start + 61_000 } });
  expect(liveIn([prompt], live)).not.toHaveProperty('joined');
  expect(liveIn([prompt], live)).not.toHaveProperty('partial');

  const written = { ...turn([], 'It reads the old line by line.'), started: prompt.time, outputTokens: 900 };
  expect(liveIn([prompt, written], live)).toMatchObject({ reply: 'It reads the old line by line.', outputTokens: 900 });
  expect(hasReply([prompt, written], live)).toBe(true);

  state = step(state, stream({ type: 'message_start', message: {} }), start + 70_000);
  state = step(state, stream({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }), start + 70_500);
  state = step(state, text('The tests pass.'), start + 71_000);
  expect(state === null ? null : liveIn([prompt, { ...turn(['It reads the old line by line.']), started: prompt.time }], liveOf(state))).toMatchObject({ startedAt: start, reply: 'The tests pass.' });
});

test('an engine server that comes to a Turn while a tool runs names that tool, not a wait for Claude', () => {
  const call: ChatToolCall = { kind: 'tool', id: 't1', name: 'Bash', label: 'Run', argument: 'npm test', activity: 'Run the tests', time: '2026-10-02T12:41:00.000Z', result: null, error: false, errorText: null, quiet: false, subagent: null, details: null, outputFile: null, tail: null };
  const joined = joinLive(Date.parse('2026-10-02T12:45:00.000Z'));
  expect(liveIn([{ ...turn([]), work: [call] }], liveOf(joined)).activity).toEqual({ text: 'Run the tests', since: Date.parse('2026-10-02T12:41:00.000Z') });
  const next = step(joined, done('t1'), 9000);
  expect(next === null ? null : liveIn([{ ...turn([]), work: [{ ...call, result: 'ok' }] }], liveOf(next)).activity).toEqual({ text: 'Waiting for Claude', since: 9000 });
});

test('the stream of a Subagent changes nothing, and the result ends the running Turn', () => {
  const state = run([stream({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'From a Subagent.' } }, 't1')]);
  expect(state === null ? null : liveOf(state).reply).toBe('');
  expect(nextLive(state, { type: 'result', subtype: 'success' }, cwd)).toBeNull();
});

test('a retry of the Engine says what is wrong and which try it is, until Claude answers or a Subagent goes on', () => {
  const retry = (attempt: number, more: Record<string, unknown>): unknown => ({ type: 'system', subtype: 'api_retry', attempt, max_retries: 10, retry_delay_ms: 600, ...more });
  let state = step(startLive(1000), retry(1, { error_status: 529, error: 'overloaded' }), 1200);
  expect(activity(state)).toEqual({ text: 'Claude is overloaded · try 1 of 10', since: null });
  state = step(state, { type: 'system', subtype: 'status', status: 'requesting' }, 1300);
  state = step(state, retry(2, { error_status: null, error: 'unknown' }), 1900);
  expect(activity(state)).toEqual({ text: 'No connection to Claude · try 2 of 10', since: null });
  state = step(state, stream({ type: 'message_start', message: { usage: { output_tokens: 1 } } }), 2500);
  expect(activity(state)).toEqual({ text: 'Waiting for Claude', since: 1000 });

  state = step(state, assistant(use('t1', 'Bash', { command: 'npm test', description: 'Run the tests' })), 3000);
  state = step(state, retry(1, { error_status: 500, error: 'server_error' }), 3500);
  expect(activity(state)).toEqual({ text: 'The server of Claude had an error · try 1 of 10', since: null });
  state = step(state, { type: 'assistant', parent_tool_use_id: 't1', message: { content: [] } }, 4000);
  expect(activity(state)).toEqual({ text: 'Run the tests', since: 3000 });
  expect(state === null ? null : liveOf(state)).not.toHaveProperty('retries');
});

test('a hook that Claude Code waits for is in the live Turn until it answers, and one that runs beside the Turn only until the next message', () => {
  const started = (id: string, event: string, name: string) => ({ type: 'system', subtype: 'hook_started', hook_id: id, hook_event: event, hook_name: name });
  const hook = (messages: readonly unknown[]) => messages.reduce<ReturnType<typeof nextLive>>((state, message, index) => nextLive(state, message, undefined, 2000 + index), startLive(1000))?.hook;
  const pre = started('h1', 'PreToolUse', 'PreToolUse:Bash');
  expect(hook([pre])).toEqual({ text: 'Waiting for the hook PreToolUse:Bash', since: 2000 });
  expect(hook([pre, started('h2', 'PreToolUse', 'PreToolUse:Read'), { type: 'system', subtype: 'hook_response', hook_id: 'h1' }])).toEqual({ text: 'Waiting for the hook PreToolUse:Read', since: 2001 });
  expect(hook([pre, { type: 'system', subtype: 'hook_response', hook_id: 'h1' }])).toBeUndefined();
  expect(hook([pre, { type: 'stream_event', parent_tool_use_id: null, event: { type: 'message_stop' } }])).toBeDefined();
  expect(hook([pre, { type: 'stream_event', parent_tool_use_id: null, event: { type: 'message_start', message: {} } }])).toBeUndefined();
  expect(hook([pre, { type: 'tool_progress', parent_tool_use_id: null, elapsed_time_seconds: 3 }])).toBeUndefined();
  expect(hook([started('h1', 'Notification', 'Notification')])).toBeUndefined();
});

test('a compacting status marks the live Turn until the next status clears it', () => {
  const status = (value: string | null): unknown => ({ type: 'system', subtype: 'status', status: value });
  const compacting = run([status('compacting')]);
  expect(compacting === null ? null : liveOf(compacting).compacting).toBe(true);
  const after = nextLive(compacting, status(null), cwd);
  expect(after === null ? null : 'compacting' in liveOf(after)).toBe(false);
});
