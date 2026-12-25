import { expect, test } from 'vitest';
import type { SessionState, TranscriptLine } from '@harness/extension-api';
import { applyEvent, applyLine, buildTrack, describe, viewOf, workedAt } from './tracker.ts';

type Line = TranscriptLine;

const at = (second: number): string => new Date(Date.UTC(2026, 10, 1, 10, 0, second)).toISOString();
const start = Date.parse(at(0));
const line = (uuid: string, second: number, fields: Partial<Line>): Line => ({ uuid, parent: null, type: 'user', kind: 'user', sidePath: false, timestamp: at(second), ...fields });
const use = (id: string, name: string, input: Record<string, unknown>) => ({ type: 'tool_use', id, name, input });
const reply = (uuid: string, second: number, content: Line['content'], stopReason = 'tool_use', usage?: Record<string, number>): Line =>
  line(uuid, second, { type: 'assistant', kind: 'reply', messageId: uuid, content, stopReason, ...(usage === undefined ? {} : { usage }) });
const result = (uuid: string, second: number, id: string, error = false): Line => line(uuid, second, { kind: 'tool-result', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok', is_error: error }] });

const running: SessionState = { state: 'running', needs: null, tasks: false, busy: true, turnEnd: null };
const idle: SessionState = { state: 'idle', needs: null, tasks: false, busy: false, turnEnd: null };

const old = [line('p0', 0, { kind: 'prompt', content: 'old' }), reply('a0', 1, [use('t0', 'Agent', { description: 'Old helper' })]), result('r0', 2, 't0')];
const main = [
  line('p1', 10, { kind: 'prompt', content: 'Fix it.' }),
  reply('a1', 11, [use('t-read', 'Read', { file_path: 'C:\\work\\src\\a.ts' })], 'tool_use', { input_tokens: 10, cache_read_input_tokens: 1000, output_tokens: 5 }),
  result('r1', 12, 't-read'),
  reply('a2', 13, [use('t-agent', 'Agent', { description: 'Find the bug', subagent_type: 'Explore', prompt: 'Look.' }), use('t-agent2', 'Agent', { description: 'Write tests', prompt: 'Test.' })]),
];
const finder = [line('k0', 14, { kind: 'user', content: 'Look.' }), reply('k1', 15, [use('t-grep', 'Grep', { pattern: 'bug' })], 'tool_use', { input_tokens: 400 }), result('k2', 16, 't-grep'), reply('k3', 17, [{ type: 'text', text: 'Found.' }], 'end_turn')];
const nested = [line('n0', 18, { kind: 'user', content: 'Deeper.' }), reply('n1', 19, [use('t-bash', 'Bash', { command: 'npm test', description: 'Run the tests' })])];
const writer = [line('w0', 14, { kind: 'user', content: 'Test.' }), reply('w1', 15, [use('t-sub', 'Agent', { description: 'Deeper look', prompt: 'Deeper.' })])];
const stale = [line('s0', 1, { kind: 'user', content: 'Old.' }), reply('s1', 2, [{ type: 'text', text: 'Done.' }], 'end_turn')];

const model = {
  lines: [...old, ...main],
  subagents: [
    { agentId: 'finder', file: 'f', toolUseId: 't-agent', callLine: 'a2', parentAgentId: null, agentType: 'Explore', description: 'Find the bug', lines: finder },
    { agentId: 'writer', file: 'w', toolUseId: 't-agent2', callLine: 'a2', parentAgentId: null, lines: writer },
    { agentId: 'deep', file: 'd', toolUseId: 't-sub', callLine: 'w1', parentAgentId: 'writer', lines: nested },
    { agentId: 'stale', file: 's', toolUseId: 't0', callLine: 'a0', parentAgentId: null, lines: stale },
  ],
};

test('the view of a running Turn shows the main agent and its subagent tree, with the current tool, the tokens, and the ended subagent as done', () => {
  const track = buildTrack('s1', model);
  const view = viewOf(track, running, 'Fix', 'demo', start + 20_000);
  expect(view.agents.map((agent) => [agent.id, agent.parent, agent.name, agent.type, agent.state])).toEqual([
    ['s1', null, 'Fix', null, 'running'],
    ['finder', 's1', 'Find the bug', 'Explore', 'done'],
    ['writer', 's1', 'Write tests', null, 'running'],
    ['deep', 'writer', 'Deeper look', null, 'running'],
  ]);
  const [top, finderView, , deep] = view.agents;
  expect(top?.tokens).toBe(1015);
  expect(top?.now?.tool).toBe('Agent');
  expect(finderView?.now).toBeNull();
  expect(finderView?.calls.map((call) => [call.tool, call.status, call.took])).toEqual([['Grep', 'ok', 1000]]);
  expect(deep?.now?.tool).toBe('Bash');
  expect(view.ticks).toHaveLength(6);
});

test('the timeline keeps a call that runs for more than 10 minutes, and one that ended in the last 10 minutes, also after 300 newer calls', () => {
  const minute = 60;
  const track = buildTrack('s1', { lines: [line('p1', 0, { kind: 'prompt', content: 'Go.' })], subagents: [] });
  const call = (id: string, at: number) => applyLine(track, reply(`a-${id}`, at, [use(id, 'Bash', { command: 'npm test' })]));
  const end = (id: string, at: number) => applyLine(track, result(`r-${id}`, at, id));
  call('short', 1);
  end('short', 2);
  call('ended', 3);
  end('ended', 6 * minute);
  call('long', 4);
  const starts = (at: number): number[] => viewOf(track, running, 'Fix', null, start + at * 1000).ticks.map((tick) => (tick.at - start) / 1000);
  expect(starts(12 * minute)).toEqual([3, 4]);
  expect(starts(17 * minute)).toEqual([4]);
  expect(viewOf(track, idle, 'Fix', null, start + 17 * minute * 1000).ticks).toEqual([]);
  for (let index = 0; index < 320; index++) {
    call(`c${index}`, 17 * minute + index);
    end(`c${index}`, 17 * minute + index);
  }
  expect(starts(23 * minute)[0]).toBe(4);
});

test('a subagent with no end reply in its file ends at the result of its call or at its task notification, and runs again when its file grows', () => {
  const track = buildTrack('s1', { lines: main, subagents: [] });
  applyLine(track, line('w0', 14, { kind: 'user', content: 'Test.' }), 'writer');
  applyLine(track, reply('w1', 15, [use('t-w', 'Read', { file_path: 'a.ts' })]), 'writer');
  applyLine(track, result('w2', 16, 't-w'), 'writer');
  applyLine(track, line('b0', 14, { kind: 'user', content: 'Look.' }), 'bg');
  applyLine(track, reply('b1', 15, [use('t-b', 'Read', { file_path: 'b.ts' })]), 'bg');
  applyLine(track, result('b2', 16, 't-b'), 'bg');
  const states = (second: number) => Object.fromEntries(viewOf(track, running, 'Fix', null, start + second * 1000).agents.map((agent) => [agent.id, agent.state]));
  expect(states(17)).toMatchObject({ writer: 'running', bg: 'running' });

  applyLine(track, line('r2', 18, { kind: 'tool-result', content: [{ type: 'tool_result', tool_use_id: 't-agent2', content: 'done' }], toolUseResult: { status: 'completed', agentId: 'writer' } }));
  applyLine(track, line('r3', 18, { kind: 'tool-result', content: [{ type: 'tool_result', tool_use_id: 't-agent', content: 'launched' }], toolUseResult: { status: 'async_launched', agentId: 'bg' } }));
  expect(states(19)).toMatchObject({ writer: 'done', bg: 'running' });

  applyLine(track, line('t1', 20, { kind: 'task-notification', content: '<task-notification>\n<task-id>bg</task-id>\n<tool-use-id>t-agent</tool-use-id>\n<status>completed</status>\n</task-notification>' }));
  expect(states(21)).toMatchObject({ writer: 'done', bg: 'done' });

  applyLine(track, reply('b3', 22, [use('t-b2', 'Read', { file_path: 'c.ts' })]), 'bg');
  expect(states(23)).toMatchObject({ bg: 'running' });

  const notice = { operation: 'enqueue', timestamp: at(24), content: '<task-notification>\n<task-id>bg</task-id>\n<status>completed</status>\n</task-notification>' };
  applyEvent(track, { type: 'lines', file: { path: 'x', kind: 'transcript', projectFolder: 'p', sessionId: 's1' }, from: 0, to: 0, lines: [], customTitles: [], aiTitles: [], queue: [notice] });
  expect(states(25)).toMatchObject({ bg: 'done' });
  const built = buildTrack('s1', { lines: main, subagents: [{ agentId: 'bg', file: 'b', toolUseId: 't-agent', callLine: 'a2', parentAgentId: null, lines: [line('b0', 14, { kind: 'user', content: 'Look.' }), reply('b1', 15, [use('t-b', 'Read', { file_path: 'b.ts' })])] }], queue: [notice] });
  expect(viewOf(built, running, 'Fix', null, start + 25_000).agents.find((agent) => agent.id === 'bg')?.state).toBe('done');
});

test('after the Turn ends, only the subagents that still run stay, and a new subagent takes its name from its meta file', () => {
  const track = buildTrack('s1', model);
  applyLine(track, reply('a3', 30, [{ type: 'text', text: 'Done.' }], 'end_turn'));
  expect(viewOf(track, { ...idle, busy: true }, 'Fix', null, start + 31_000).agents.map((agent) => agent.id)).toEqual(['s1', 'writer', 'deep']);
  expect(viewOf(track, idle, 'Fix', null, start + 31_000).agents.map((agent) => agent.id)).toEqual(['s1']);
  applyLine(track, line('p2', 40, { kind: 'prompt', content: 'Again.' }));
  applyLine(track, reply('a4', 41, [use('t-new', 'Agent', { description: 'Review', subagent_type: 'reviewer', prompt: 'Review.' })]));
  applyLine(track, line('x0', 42, { kind: 'user', content: 'Review.' }), 'fresh');
  expect(viewOf(track, running, 'Fix', null, start + 43_000).agents.find((agent) => agent.id === 'fresh')?.name).toBe('Subagent');
  describe(track, 'fresh', { toolUseId: 't-new' });
  expect(viewOf(track, running, 'Fix', null, start + 43_000).agents.find((agent) => agent.id === 'fresh')).toMatchObject({ name: 'Review', type: 'reviewer', parent: 's1' });
});

test('each agent shows its model and effort: a subagent from its own replies, else from the inputs of its Agent call; the main agent from the Session context', () => {
  const track = buildTrack('s1', { lines: main, subagents: [] });
  applyLine(track, reply('a5', 13, [use('t-asked', 'Agent', { description: 'Asked', subagent_type: 'Plan', model: 'opus', effort: 'high' }), use('t-plain', 'Agent', { description: 'Plain', model: 'inherit' })]));
  applyLine(track, line('q0', 14, { kind: 'user', content: 'Go.' }), 'asked');
  applyLine(track, line('q1', 14, { kind: 'user', content: 'Go.' }), 'plain');
  describe(track, 'asked', { toolUseId: 't-asked' });
  describe(track, 'plain', { toolUseId: 't-plain' });
  const kinds = (look?: { model: string | null; effort: string | null }) => viewOf(track, running, 'Fix', null, start + 20_000, look).agents.map((agent) => [agent.id, agent.model, agent.effort]);
  expect(kinds()).toEqual([
    ['s1', null, null],
    ['asked', 'Opus', 'high'],
    ['plain', null, null],
  ]);
  applyLine(track, line('q2', 15, { type: 'assistant', kind: 'reply', model: 'claude-opus-5-5', effort: 'xhigh', content: [use('t-q', 'Read', { file_path: 'a.ts' })] }), 'asked');
  applyLine(track, line('q3', 15, { type: 'assistant', kind: 'reply', model: 'claude-haiku-4-5-20251001', content: [use('t-r', 'Read', { file_path: 'a.ts' })] }), 'plain');
  applyLine(track, line('q4', 16, { type: 'assistant', kind: 'reply', model: '<synthetic>', content: [{ type: 'text', text: 'x' }] }), 'plain');
  expect(kinds({ model: 'claude-fable-5-2[1m]', effort: 'max' })).toEqual([
    ['s1', 'Fable 5.2', 'max'],
    ['asked', 'Opus 5.5', 'xhigh'],
    ['plain', 'Haiku 4.5', null],
  ]);
});

test('the Agent calls that the Engine refused at its subagent limit count until the next Prompt, and other failed calls do not count', () => {
  const limitText = 'Concurrent subagent limit reached. You can run 20 subagents at once. Do not retry. If the user wants more concurrent subagents, ask them to increase CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS.';
  const refuse = (uuid: string, id: string, text: string): Line => line(uuid, 20, { kind: 'tool-result', content: [{ type: 'tool_result', tool_use_id: id, content: text, is_error: true }] });
  const calls = ['c1', 'c2', 'c3', 'c4'].map((id) => use(id, 'Agent', { description: id, prompt: 'Go.' }));
  const track = buildTrack('s1', { lines: [...main, reply('a9', 19, [...calls, use('c5', 'Bash', { command: 'npm test' })])], subagents: [] });
  for (const id of ['c1', 'c2']) applyLine(track, refuse(`x-${id}`, id, limitText));
  applyLine(track, refuse('x-c3', 'c3', 'Agent type "nope" not found.'));
  applyLine(track, line('x-c4', 20, { kind: 'tool-result', content: [{ type: 'tool_result', tool_use_id: 'c4', content: [{ type: 'text', text: limitText }], is_error: true }] }));
  applyLine(track, refuse('x-c5', 'c5', limitText));
  expect(viewOf(track, running, 'Fix', null, start + 21_000).refused).toEqual({ calls: 3, limit: 20 });

  const other = buildTrack('s1', { lines: [...main, reply('a9', 19, calls.slice(0, 1))], subagents: [] });
  applyLine(other, refuse('y', 'c1', 'The request stopped.'));
  expect(viewOf(other, running, 'Fix', null, start + 21_000).refused).toBeUndefined();

  applyLine(track, line('p9', 30, { kind: 'prompt', content: 'Again.' }));
  expect(viewOf(track, running, 'Fix', null, start + 31_000).refused).toBeUndefined();
});

test('a Session that asks after a long Turn stands on the radar at the time of its question, not at the end of the Turn before', () => {
  const turnEnd = start;
  const lastActivity = start + 7_200_000;
  const now = lastActivity + 60_000;
  expect(workedAt({ ...idle, turnEnd, state: 'needs-you', needs: { kind: 'question', detail: null } }, lastActivity, now)).toBe(lastActivity);
  expect(workedAt({ ...idle, turnEnd }, lastActivity, now)).toBe(turnEnd);
  expect(workedAt(idle, null, now)).toBe(now);
  expect(workedAt(running, lastActivity, now)).toBe(0);
});

test('a task notification after the end of a Turn starts a new Turn, so the Subagents that ended before it leave the tree', () => {
  const track = buildTrack('s1', model);
  applyLine(track, reply('a3', 30, [{ type: 'text', text: 'Waiting.' }], 'end_turn'));
  applyLine(track, line('n1', 40, { kind: 'task-notification', content: '<task-notification>\n<task-id>other</task-id>\n<status>completed</status>\n</task-notification>' }));
  expect(viewOf(track, running, 'Fix', null, start + 41_000).agents.map((agent) => agent.id)).toEqual(['s1', 'writer', 'deep']);
});

test('a call that the end of its program cut does not last until the Turn goes on', () => {
  const track = buildTrack('s1', { lines: [], subagents: [] });
  for (const item of [line('p1', 0, { kind: 'prompt', content: 'Go' }), reply('a1', 3, [use('t1', 'Bash', { command: 'npm test' })]), line('g1', 3600, { kind: 'meta', isMeta: true, goesOn: true, content: 'Continue from where you left off.' })]) applyLine(track, item);

  expect(track.main.calls).toMatchObject([{ id: 't1', status: 'err', took: 0 }]);
  expect(track.turnStart).toBe(start + 3_600_000);
});

test('the main agent of a cut Turn does nothing now, while its Session waits for Continue', () => {
  const track = buildTrack('s1', model);
  expect(viewOf(track, { ...idle, state: 'needs-you', needs: { kind: 'permission', detail: null } }, 'Fix', 'demo', start).agents[0]?.now).toMatchObject({ status: 'run' });
  expect(viewOf(track, { ...idle, state: 'needs-you', needs: { kind: 'cut-off', detail: null } }, 'Fix', 'demo', start).agents[0]?.now).toBeNull();
});
