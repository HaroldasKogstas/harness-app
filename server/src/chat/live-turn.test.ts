import { expect, test } from 'vitest';
import { liveOf, nextLive, startLive, type LiveState } from './live-turn.ts';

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

  expect(state === null ? null : liveOf(state)).toEqual({ startedAt: 1000, outputTokens: 65, now: null, reply: 'The build runs.', toolSeconds: null, waiting: null, activity: null });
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

test('the activity is Waiting from the Prompt until the model shows work, then Thinking from the first estimate, Writing while text streams, and nothing between blocks, each with its start time', () => {
  let state = step(startLive(1000), stream({ type: 'message_start', message: { usage: { output_tokens: 8 } } }), 1500);
  state = step(state, stream({ type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } }), 2000);
  state = step(state, stream({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: '' } }), 61_000);
  expect(activity(state)).toEqual({ text: 'Waiting', since: 1000 });
  expect(state === null ? null : liveOf(state).outputTokens).toBe(8);
  state = step(state, { type: 'system', subtype: 'thinking_tokens', estimated_tokens: 50, estimated_tokens_delta: 50 }, 62_000);
  state = step(state, { type: 'system', subtype: 'thinking_tokens', estimated_tokens: 200, estimated_tokens_delta: 150 }, 63_000);
  expect(activity(state)).toEqual({ text: 'Thinking', since: 62_000 });
  expect(state === null ? null : liveOf(state).outputTokens).toBe(200);
  state = step(state, stream({ type: 'content_block_stop', index: 0 }), 3000);
  expect(activity(state)).toBeNull();
  state = step(state, stream({ type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } }), 4000);
  state = step(state, text('Done.'), 4500);
  expect(activity(state)).toEqual({ text: 'Writing', since: 4000 });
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
  expect(activity(state)).toBeNull();
});

test('a tool call becomes the current tool call, with its run time from the tool progress, and its result ends it; text before a tool call leaves the reply', () => {
  const calling = run([
    text('I will build it.'),
    stream({ type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 't1', name: 'Bash', input: {} } }),
    { type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'npm run build' } }] } },
    { type: 'tool_progress', tool_use_id: 't1', tool_name: 'Bash', parent_tool_use_id: null, elapsed_time_seconds: 41 },
    { type: 'tool_progress', tool_use_id: 's1', tool_name: 'Grep', parent_tool_use_id: 't9', elapsed_time_seconds: 3 },
  ]);
  expect(calling === null ? null : liveOf(calling)).toMatchObject({ now: 'Bash(npm run build)', reply: '', toolSeconds: 41 });

  const answered = nextLive(calling, { type: 'user', parent_tool_use_id: null, message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] } }, cwd);
  expect(answered === null ? null : liveOf(answered)).toMatchObject({ now: null, toolSeconds: null });
});

test('the stream of a Subagent changes nothing, and the result ends the running Turn', () => {
  const state = run([stream({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'From a Subagent.' } }, 't1')]);
  expect(state === null ? null : liveOf(state).reply).toBe('');
  expect(nextLive(state, { type: 'result', subtype: 'success' }, cwd)).toBeNull();
});

test('a compacting status marks the live Turn until the next status clears it', () => {
  const status = (value: string | null): unknown => ({ type: 'system', subtype: 'status', status: value });
  const compacting = run([status('compacting')]);
  expect(compacting === null ? null : liveOf(compacting).compacting).toBe(true);
  const after = nextLive(compacting, status(null), cwd);
  expect(after === null ? null : 'compacting' in liveOf(after)).toBe(false);
});
