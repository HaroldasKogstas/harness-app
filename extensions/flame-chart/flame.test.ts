import { expect, test } from 'vitest';
import type { TranscriptLine } from '@harness/extension-api';
import { applyEvent, buildFlame, linkAgent, nextDoing, turnView } from './flame.ts';

type Line = Omit<TranscriptLine, 'sidePath'>;

const at = (second: number): string => new Date(Date.UTC(2026, 10, 1, 10, 0, second)).toISOString();
const t = (second: number): number => Date.parse(at(second));
const line = (uuid: string, second: number, fields: Partial<Line>): Line => ({ uuid, parent: null, type: 'user', kind: 'user', timestamp: at(second), ...fields });
const prompt = (uuid: string, second: number): Line => line(uuid, second, { kind: 'prompt', content: 'Fix the login.' });
const reply = (uuid: string, second: number, message: string, content: Line['content'], stopReason: string | null = 'tool_use'): Line => line(uuid, second, { type: 'assistant', kind: 'reply', messageId: message, content, stopReason });
const use = (id: string, name: string, input: Record<string, unknown>) => ({ type: 'tool_use', id, name, input });
const result = (uuid: string, second: number, id: string, fields: Partial<Line> = {}, error = false): Line => line(uuid, second, { kind: 'tool-result', content: [{ type: 'tool_result', tool_use_id: id, content: 'x', is_error: error }], ...fields });

const main: Line[] = [
  prompt('p1', 0),
  reply('a1', 3, 'm1', [{ type: 'thinking', thinking: '…' }]),
  reply('a2', 4, 'm1', [use('t-read', 'Read', { file_path: 'C:\\work\\src\\auth\\tokens.ts' })]),
  reply('a3', 4, 'm1', [use('t-bash', 'Bash', { command: 'npm test', description: 'Run the tests' })]),
  result('r1', 5, 't-read'),
  result('r2', 8, 't-bash', {}, true),
  reply('a4', 10, 'm2', [use('t-agent', 'Agent', { description: 'Find the bug', subagent_type: 'Explore' })]),
  result('r3', 30, 't-agent', { toolUseResult: { agentId: 'k1' } }),
  reply('a5', 33, 'm3', [{ type: 'text', text: 'Done.' }], 'end_turn'),
  prompt('p2', 40),
  reply('a6', 41, 'm4', [use('t-edit', 'Edit', { file_path: 'C:\\work\\src\\login.ts' })]),
];

const agent: Line[] = [
  line('k0', 11, { kind: 'user', content: 'Look for the bug.' }),
  reply('k1', 12, 'km1', [use('t-grep', 'Grep', { pattern: 'login' })]),
  result('k2', 14, 't-grep'),
  reply('k3', 28, 'km2', [{ type: 'text', text: 'Found it.' }], 'end_turn'),
];

const model = { lines: main.map((item) => ({ ...item, sidePath: false })), subagents: [{ agentId: 'k1', file: 'k1.jsonl', toolUseId: 't-agent', callLine: 'a4', parentAgentId: null, lines: agent.map((item) => ({ ...item, sidePath: false })) }] };

test('a Turn runs from its Prompt to its end, with model spans, one bar for each tool call, and the Subagent calls on their own row under Agents', () => {
  const state = buildFlame(model);
  expect(state.turns.map((turn) => turn.index)).toEqual([1, 2]);
  const turn = turnView(state, 1, true);
  expect(turn).toMatchObject({ index: 1, startedAt: t(0), endedAt: t(33), running: false });
  expect(turn?.rows.map((row) => [row.id, row.depth])).toEqual([
    ['model', 0],
    ['files', 0],
    ['shell', 0],
    ['agents', 0],
    ['agent:k1', 1],
  ]);
  expect(turn?.bars.map((bar) => [bar.row, bar.label, bar.startedAt - t(0), (bar.endedAt ?? 0) - t(0), bar.status, bar.jump ?? null])).toEqual([
    ['model', 'thinking', 0, 4000, 'ok', null],
    ['files', 'auth/tokens.ts', 4000, 5000, 'ok', 't-read'],
    ['shell', 'Run the tests', 4000, 8000, 'err', 't-bash'],
    ['model', 'step 2', 8000, 10000, 'ok', null],
    ['agents', 'Find the bug', 10000, 30000, 'ok', 't-agent'],
    ['model', 'answer', 30000, 33000, 'ok', null],
    ['agent:k1', 'Find the bug · 1 tool', 10000, 30000, 'ok', 't-agent'],
    ['agent:k1', 'Grep', 12000, 14000, 'ok', 't-agent'],
  ]);
});

test('the current Turn runs while the Session is live, and settles at its last line when the Session is idle', () => {
  const state = buildFlame(model);
  const live = turnView(state, null, true);
  expect(live).toMatchObject({ index: 2, running: true });
  expect(live?.endedAt).toBeUndefined();
  expect(live?.bars.find((bar) => bar.id === 't-edit')).toMatchObject({ status: 'run' });
  const idle = turnView(state, null, false);
  expect(idle).toMatchObject({ index: 2, running: false, endedAt: t(41) });
  expect(idle?.bars.find((bar) => bar.id === 't-edit')).toMatchObject({ status: 'ok', endedAt: t(41) });
});

test('live lines grow the current Turn, and a live Subagent joins the running Agent call before its result names it', () => {
  const state = buildFlame({ lines: [], subagents: [] });
  const file = (kind: 'transcript' | 'subagent', agentId?: string) => ({ path: 'x', kind, projectFolder: 'p', sessionId: 's1', ...(agentId === undefined ? {} : { agentId }) });
  expect(applyEvent(state, { file: file('transcript'), lines: main.slice(0, 7) })).toEqual(new Set([1]));
  applyEvent(state, { file: file('subagent', 'k1'), lines: agent.slice(0, 2) });
  const running = turnView(state, null, true);
  expect(running?.rows.at(-1)).toMatchObject({ id: 'agent:k1', title: 'Find the bug' });
  expect(running?.bars.filter((bar) => bar.row === 'agent:k1').map((bar) => [bar.label, bar.status])).toEqual([
    ['Find the bug · 1 tool', 'run'],
    ['Grep', 'run'],
  ]);
  applyEvent(state, { file: file('subagent', 'k1'), lines: agent.slice(2) });
  applyEvent(state, { file: file('transcript'), lines: main.slice(7, 9) });
  expect(turnView(state, null, true)).toMatchObject({ index: 1, running: false, endedAt: t(33) });
});

test('a background Subagent with no end reply in its file stops running at its task notification', () => {
  const state = buildFlame({ lines: [], subagents: [] });
  const file = (kind: 'transcript' | 'subagent', agentId?: string) => ({ path: 'x', kind, projectFolder: 'p', sessionId: 's1', ...(agentId === undefined ? {} : { agentId }) });
  applyEvent(state, { file: file('transcript'), lines: [prompt('p1', 0), reply('a1', 1, 'm1', [use('t-bg', 'Agent', { description: 'Build it' })]), result('r1', 2, 't-bg', { toolUseResult: { status: 'async_launched', agentId: 'bg' } })] });
  applyEvent(state, { file: file('subagent', 'bg'), lines: [line('b0', 2, { kind: 'user', content: 'Build.' }), reply('b1', 3, 'bm1', [use('t-r', 'Read', { file_path: 'a.ts' })]), result('b2', 4, 't-r')] });
  const span = () => turnView(state, null, true)?.bars.find((bar) => bar.id === 'bg:span');
  expect(span()).toMatchObject({ status: 'run' });
  applyEvent(state, { file: file('transcript'), lines: [reply('a2', 5, 'm2', [{ type: 'text', text: 'It builds in the background.' }], 'end_turn')] });
  expect(turnView(state, null, true)).toMatchObject({ running: true });
  expect(turnView(state, null, true)?.bars.filter((bar) => bar.status === 'run').map((bar) => bar.id)).toEqual(['bg:span']);
  expect(turnView(state, null, false)).toMatchObject({ running: false, endedAt: t(5) });
  const before = structuredClone(state);
  applyEvent(state, { file: file('transcript'), lines: [line('n1', 9, { kind: 'task-notification', content: '<task-notification>\n<task-id>bg</task-id>\n<status>completed</status>\n</task-notification>' })] });
  expect(span()).toMatchObject({ status: 'ok', endedAt: t(4) });
  expect(turnView(state, 1, true)).toMatchObject({ running: false });
  applyEvent(before, { file: file('transcript'), lines: [], queue: [{ operation: 'enqueue', timestamp: at(9), content: '<task-notification>\n<task-id>bg</task-id>\n<status>completed</status>\n</task-notification>' }] });
  expect(turnView(before, null, true)?.bars.find((bar) => bar.id === 'bg:span')).toMatchObject({ status: 'ok', endedAt: t(4) });
});

test('a Turn that a task notification or a command starts runs from that line, as the Turns of the chat view do', () => {
  const state = buildFlame({
    lines: [
      line('n1', 0, { kind: 'task-notification', content: '<task-notification>' }),
      line('n2', 1, { kind: 'task-notification', content: '<task-notification>' }),
      reply('a1', 4, 'm1', [{ type: 'text', text: 'Noted.' }], 'end_turn'),
      line('c1', 10, { kind: 'command', content: '/context' }),
      line('c2', 10, { kind: 'command-output', content: 'out' }),
      line('c3', 20, { kind: 'command', content: '/compact' }),
      reply('a2', 25, 'm2', [{ type: 'text', text: 'Summary.' }], 'end_turn'),
    ].map((item) => ({ ...item, sidePath: false })),
    subagents: [],
  });
  expect(state.turns.map((turn) => [turn.startedAt - t(0), (turn.endedAt ?? 0) - t(0)])).toEqual([
    [0, 4000],
    [20000, 25000],
  ]);
  expect(turnView(state, 1, false)?.bars.map((bar) => [bar.label, bar.startedAt - t(0), (bar.endedAt ?? 0) - t(0)])).toEqual([['answer', 0, 4000]]);
});

test('a new Prompt cuts an open Turn, an interrupt ends one, and a late line of the last answer extends it', () => {
  const state = buildFlame({
    lines: [prompt('p1', 0), reply('a1', 2, 'm1', [use('t1', 'Bash', { command: 'ls' })]), prompt('p2', 5), reply('a2', 6, 'm2', [{ type: 'text', text: 'ok' }], 'end_turn'), reply('a3', 7, 'm2', [{ type: 'text', text: 'more' }], 'end_turn'), prompt('p3', 9), line('i1', 11, { kind: 'interrupt' })].map((item) => ({ ...item, sidePath: false })),
    subagents: [],
  });
  expect(state.turns.map((turn) => [turn.index, (turn.endedAt ?? 0) - t(0)])).toEqual([
    [1, 2000],
    [2, 7000],
    [3, 11000],
  ]);
  expect(turnView(state, 1, true)?.bars.find((bar) => bar.id === 't1')).toMatchObject({ status: 'ok', label: 'ls' });
});

test('a model step splits into the wait before its first token and the output after it, a live step of a Harness Session waits until its first token, and a step with no record keeps one bar', () => {
  const state = buildFlame({ lines: [prompt('p1', 0), reply('a1', 6, 'm1', [use('t1', 'Bash', { command: 'ls' })]), result('r1', 8, 't1'), reply('a2', 12, 'm2', [{ type: 'text', text: 'ok' }], 'end_turn'), prompt('p2', 20)].map((item) => ({ ...item, sidePath: false })), subagents: [] });
  const model = (view: ReturnType<typeof turnView>) => view?.bars.filter((bar) => bar.row === 'model').map((bar) => [bar.lane, bar.label, bar.startedAt - t(0), bar.endedAt === undefined ? null : bar.endedAt - t(0), bar.status]);
  expect(model(turnView(state, 1, false, [t(2), t(9)]))).toEqual([
    ['wait', 'waiting', 0, 2000, 'ok'],
    ['model', 'step 1', 2000, 6000, 'ok'],
    ['wait', 'waiting', 8000, 9000, 'ok'],
    ['model', 'answer', 9000, 12000, 'ok'],
  ]);
  expect(model(turnView(state, 1, false, [t(2)]))?.map((bar) => bar[0])).toEqual(['wait', 'model', 'model']);
  expect(model(turnView(state, 2, true, [t(2), t(9)], true))).toEqual([['wait', 'waiting', 20000, null, 'run']]);
  expect(model(turnView(state, 2, true, [t(2), t(9)], false))).toEqual([['model', 'working', 20000, null, 'run']]);
  expect(model(turnView(state, 2, true, [t(23)], true))).toEqual([
    ['wait', 'waiting', 20000, 23000, 'ok'],
    ['model', 'working', 23000, null, 'run'],
  ]);
});

test('Subagents that start at once and whose files come in another order take their names from their own Agent calls', () => {
  const state = buildFlame({ lines: [{ ...prompt('q1', 0), sidePath: false }], subagents: [] });
  const file = (agentId: string) => ({ path: 'x', kind: 'subagent' as const, projectFolder: 'p', sessionId: 's1', agentId });
  const first = (agentId: string) => applyEvent(state, { file: file(agentId), lines: [line(`${agentId}0`, 3, { content: 'Go.' })] });
  first('late');
  linkAgent(state, 'late', 'c2');
  applyEvent(state, { file: { path: 'x', kind: 'transcript', projectFolder: 'p', sessionId: 's1' }, lines: [reply('q2', 2, 'n1', [use('c1', 'Agent', { description: 'One' }), use('c2', 'Agent', { description: 'Two' }), use('c3', 'Agent', { description: 'Three' })])] });
  first('third');
  first('one');
  linkAgent(state, 'third', 'c3');
  linkAgent(state, 'one', 'c1');

  const titles = turnView(state, null, true)?.rows.filter((row) => row.depth === 1).map((row) => [row.id, row.title]);
  expect(Object.fromEntries(titles ?? [])).toEqual({ 'agent:late': 'Two', 'agent:third': 'Three', 'agent:one': 'One' });
});

test('the running model bar says what the model does now', () => {
  const state = buildFlame({ lines: [{ ...prompt('q1', 0), sidePath: false }], subagents: [] });
  const events = [{ kind: 'message' }, { kind: 'thinking', open: true }, { kind: 'estimate', tokens: 50 }, { kind: 'thinking', open: false }, { kind: 'chars', chars: 9 }, { kind: 'end' }] as const;
  let doing: ReturnType<typeof nextDoing> = { thinking: false, label: null };
  const labels = events.map((event) => {
    doing = nextDoing(doing, { ...event, sessionId: 's1', at: t(1) });
    return turnView(state, null, true, [t(1)], true, doing.label)?.bars.at(-1)?.label;
  });
  expect(labels).toEqual(['working', 'working', 'thinking', 'thinking', 'writing', 'working']);
});

test('a compaction in a Turn has its own block, and an interrupt just after a tool result leaves no sliver of a step', () => {
  const lines = [
    prompt('q1', 0),
    reply('q2', 2, 'n1', [use('c1', 'Bash', { command: 'npm test' })]),
    result('q3', 4, 'c1'),
    line('q4', 14, { type: 'system', kind: 'compaction', compactMetadata: { durationMs: 9000 } }),
    reply('q5', 16, 'n2', [use('c2', 'Bash', { command: 'npm test' })]),
    result('q6', 20, 'c2', {}, true),
    line('q7', 20, { kind: 'interrupt' }),
  ];
  const turn = turnView(buildFlame({ lines: lines.map((item) => ({ ...item, sidePath: false })), subagents: [] }), 1, false);
  expect(turn?.bars.filter((bar) => bar.row === 'model').map((bar) => [bar.label, bar.startedAt - t(0), (bar.endedAt ?? 0) - t(0)])).toEqual([
    ['step 1', 0, 2000],
    ['waiting', 4000, 5000],
    ['compacting', 5000, 14000],
    ['step 2', 14000, 16000],
  ]);
});

test('a Turn that the end of its program cut ends at its last line, not at the line that the Engine writes for itself when the Session goes on', () => {
  const lines = [prompt('p1', 0), reply('a1', 3, 'm1', [use('t-test', 'Bash', { command: 'npm test' })]), result('r1', 5, 't-test'), line('n1', 50, { type: 'assistant', kind: 'meta', messageId: 'm2' }), prompt('p2', 52)];
  const state = buildFlame({ lines: lines.map((item) => ({ ...item, sidePath: false })), subagents: [] });
  expect(turnView(state, 1, true)).toMatchObject({ startedAt: t(0), endedAt: t(5), running: false });
});

test('a cut Turn that goes on later ends at its last line, and the rest of it is a Turn of its own that starts when it goes on', () => {
  const state = buildFlame({ lines: [], subagents: [] });
  const file = { path: 'x.jsonl', kind: 'transcript', projectFolder: 'C--work', sessionId: 's1' } as const;
  const lines = [prompt('p1', 0), reply('a1', 3, 'm1', [use('t-test', 'Bash', { command: 'npm test' })]), line('g1', 3600, { kind: 'meta', isMeta: true, goesOn: true, content: 'Continue from where you left off.' }), reply('a2', 3604, 'm2', [{ type: 'text', text: 'Done.' }], 'end_turn')];
  applyEvent(state, { file, lines: lines.map((item) => ({ ...item, sidePath: false })) });
  expect(turnView(state, 1, true)).toMatchObject({ startedAt: t(0), endedAt: t(3), running: false });
  expect(turnView(state, 1, true)?.bars.map((bar) => [bar.row, (bar.endedAt ?? 0) - bar.startedAt])).toEqual([['model', 3000], ['shell', 0]]);
  expect(turnView(state, 2, true)).toMatchObject({ startedAt: t(3600), endedAt: t(3604), running: false });
});
