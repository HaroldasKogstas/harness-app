import { expect, test } from 'vitest';
import type { TranscriptFile, TranscriptLine } from '@harness/extension-api';
import { applyEvent, applyLine, boardOf, buildBoard, classify, newBoard, settleAll } from './board.ts';
import { agentLines, laterLines, mainLines, start } from './fixture.ts';
import { shortModel } from './shared.ts';

const model = { lines: mainLines.map((line) => ({ ...line, sidePath: false })), subagents: [{ agentId: 'k1', file: 'agent-k1.jsonl', toolUseId: 't-agent', callLine: 'a2', parentAgentId: null, lines: agentLines.map((line) => ({ ...line, sidePath: false })) }] };

test('classify puts each tool on its station, and a label holds a name, never content', () => {
  expect(classify('Read', { file_path: 'C:\\work\\demo\\src\\auth\\tokens.ts' })).toEqual({ station: 'files', label: 'auth/tokens.ts' });
  expect(classify('Edit', { file_path: 'C:\\Users\\me\\.claude\\projects\\C--work\\memory\\notes.md' })).toEqual({ station: 'memory', label: 'memory/notes.md' });
  expect(classify('Grep', { pattern: 'password=hunter2' })).toEqual({ station: 'files', label: 'Grep' });
  expect(classify('Bash', { command: 'npm test -- --token=secret', description: 'Run the tests' })).toEqual({ station: 'shell', label: 'Run the tests' });
  expect(classify('Bash', { command: 'API_KEY=x ./deploy.sh --prod' })).toEqual({ station: 'shell', label: 'deploy.sh' });
  expect(classify('Bash', { command: 'ls src && cat a.txt | grep x' })).toEqual({ station: 'files', label: 'ls' });
  expect(classify('Bash', { command: 'git push origin main' })).toEqual({ station: 'web', label: 'git' });
  expect(classify('WebFetch', { url: 'https://user:pw@example.com/path?q=secret' })).toEqual({ station: 'web', label: 'example.com' });
  expect(classify('WebSearch', { query: 'my secret' })).toEqual({ station: 'web', label: 'web search' });
  expect(classify('mcp__Claude_Browser__navigate', { url: 'https://docs.example.org/a?b=c' })).toEqual({ station: 'browser', label: 'docs.example.org' });
  expect(classify('Agent', { description: 'Find the bug', prompt: 'long text' })).toEqual({ station: 'agents', label: 'Find the bug' });
  expect(classify('Skill', { skill: 'tdd', args: 'x' })).toEqual({ station: 'skills', label: 'tdd' });
  expect(classify('ToolSearch', { query: 'x' })).toEqual({ station: 'skills', label: 'loading tools' });
  expect(classify('AskUserQuestion', { questions: [] })).toEqual({ station: 'you', label: 'question for you' });
  expect(classify('mcp__memory__read_record', { id: 12, query: 'x' })).toEqual({ station: 'memory', label: 'read record #12' });
  expect(classify('mcp__github__get_me', {})).toEqual({ station: 'web', label: 'github: get me' });
  expect(classify('PowerShell', { command: 'git push origin main' })).toEqual({ station: 'web', label: 'git' });
  expect(classify('TodoWrite', { todos: [] })).toEqual({ station: 'model', label: 'task list' });
  expect(classify('ExitPlanMode', { plan: 'x' })).toEqual({ station: 'you', label: 'plan for you' });
  expect(classify('SomeTool', {})).toEqual({ station: 'shell', label: 'SomeTool' });
  expect(shortModel('claude-opus-4-5-20251101')).toBe('Opus 4.5');
  expect(shortModel('claude-sonnet-4-20250514')).toBe('Sonnet 4');
});

test('the board of a transcript counts each station, marks errors and refusals, the model switch, the subagent, and the answer', () => {
  const board = boardOf(buildBoard(model), 42);

  expect(board.counts).toEqual({ you: 2, model: 5, files: 2, shell: 1, web: 1, agents: 1, hooks: 2 });
  expect(board.faults).toEqual({ shell: 1, web: 1, hooks: 1 });
  expect(board.model).toBe('claude-sonnet-4-5');
  expect(board.switchedAt).toBe(start + 7000);
  expect(board.context).toBe(42);
  expect(board.agents).toEqual([]);
  const byId = (id: string) => board.entries.find((entry) => entry.id === id);
  expect(byId('t-read')).toMatchObject({ status: 'ok', startedAt: start + 2000, endedAt: start + 3000 });
  expect(byId('t-bash')?.status).toBe('err');
  expect(byId('t-web')?.status).toBe('block');
  expect(byId('t-grep')).toMatchObject({ station: 'files', from: 'agents', agentId: 'k1', status: 'ok' });
  expect(byId('a2:switch')).toMatchObject({ station: 'model', mark: 'switch', label: 'Opus 4.5 → Sonnet 4.5' });
  expect(byId('a3:done')).toMatchObject({ station: 'you', mark: 'done', label: 'answer ready' });
  expect(byId('r4:model')).toMatchObject({ station: 'model', status: 'ok', label: 'Sonnet 4.5 · step 3', startedAt: start + 20000, endedAt: start + 22000 });
  expect(board.entries.filter((entry) => entry.status === 'run')).toEqual([]);
});

test('a change of the task list is work of the model in the feed, and it counts as no step', () => {
  const state = newBoard();
  applyLine(state, mainLines[0]!);
  applyLine(state, { ...mainLines[1]!, content: [{ type: 'tool_use', id: 't-list', name: 'TodoWrite', input: { todos: [] } }] });
  const board = boardOf(state, null);
  expect(board.counts).toEqual({ you: 1, model: 1 });
  expect(board.entries.at(-1)).toMatchObject({ id: 't-list', station: 'model', label: 'task list' });
});

test('a Prompt resets the faults, and a running call and the subagent dot show until the call ends', () => {
  const state = buildBoard(model);
  for (const line of laterLines) applyLine(state, line);
  let board = boardOf(state, null);
  expect(board.faults).toEqual({});
  expect(board.entries.at(-1)).toMatchObject({ id: 't-edit', station: 'files', label: 'src/login.ts', status: 'run' });

  const working = newBoard();
  for (const line of [mainLines[0], mainLines[1], ...mainLines.slice(2, 6), agentLines[0], agentLines[1]]) applyLine(working, line!, line!.agentId);
  expect(boardOf(working, null).agents).toEqual(['k1']);

  settleAll(state);
  board = boardOf(state, null);
  expect(board.entries.filter((entry) => entry.status === 'run')).toEqual([]);
});

test('a final reply that the transcript splits into a thinking line and a text line gives one answer ready and counts You once', () => {
  const state = newBoard();
  const [first, , , , , , , last] = mainLines;
  applyLine(state, first!);
  applyLine(state, { ...last!, uuid: 'a3-thinking', content: [{ type: 'thinking', thinking: '' }] });
  applyLine(state, last!);

  const board = boardOf(state, null);
  expect(board.entries.filter((entry) => entry.label === 'answer ready').map((entry) => entry.id)).toEqual(['a3-thinking:done']);
  expect(board.counts.you).toBe(2);
});

test('line events in time order give the same board as a fresh build', () => {
  const file = (agentId?: string): TranscriptFile => ({ path: 'x.jsonl', kind: agentId === undefined ? 'transcript' : 'subagent', projectFolder: 'C--work', sessionId: 's1', ...(agentId === undefined ? {} : { agentId }) });
  const timed = [...mainLines.map((line) => ({ line, agent: undefined })), ...agentLines.map((line) => ({ line, agent: 'k1' }))].sort((a, b) => Date.parse(a.line.timestamp!) - Date.parse(b.line.timestamp!));
  const live = newBoard();
  for (const { line, agent } of timed) applyEvent(live, { type: 'lines', file: file(agent), from: 0, to: 1, lines: [{ ...line, ...(agent === undefined ? {} : { agentId: undefined }) }], customTitles: [], aiTitles: [], queue: [] });

  expect(boardOf(live, null)).toEqual(boardOf(buildBoard(model), null));
});

test('a background subagent with no end reply in its file leaves the crew and stops running at its task notification, also one that waits in the queue, and comes back when its file grows', () => {
  const at = (second: number): string => new Date(start + second * 1000).toISOString();
  const file = (kind: 'transcript' | 'subagent', agentId?: string): TranscriptFile => ({ path: 'x', kind, projectFolder: 'p', sessionId: 's1', ...(agentId === undefined ? {} : { agentId }) });
  const sub = (uuid: string, second: number, fields: Partial<Omit<TranscriptLine, 'sidePath'>>): Omit<TranscriptLine, 'sidePath'> => ({ uuid, parent: null, type: 'user', kind: 'user', timestamp: at(second), ...fields });
  const notice = '<task-notification>\n<task-id>bg</task-id>\n<status>completed</status>\n</task-notification>';
  const work = [sub('b0', 1, { content: 'Build.' }), sub('b1', 2, { type: 'assistant', kind: 'reply', messageId: 'bm1', content: [{ type: 'tool_use', id: 't-r', name: 'Read', input: { file_path: 'a.ts' } }], stopReason: 'tool_use' }), sub('b2', 3, { kind: 'tool-result', content: [{ type: 'tool_result', tool_use_id: 't-r', content: 'x' }] })];
  const running = (state: ReturnType<typeof newBoard>) => boardOf(state, null).entries.filter((entry) => entry.status === 'run' && entry.agentId === 'bg').length;

  const live = newBoard();
  applyEvent(live, { type: 'lines', file: file('subagent', 'bg'), from: 0, to: 0, lines: work, customTitles: [], aiTitles: [], queue: [] });
  expect(boardOf(live, null).agents).toEqual(['bg']);
  expect(running(live)).toBe(1);
  applyEvent(live, { type: 'lines', file: file('transcript'), from: 0, to: 0, lines: [sub('n1', 5, { kind: 'task-notification', content: notice })], customTitles: [], aiTitles: [], queue: [] });
  expect(boardOf(live, null).agents).toEqual([]);
  expect(running(live)).toBe(0);
  applyEvent(live, { type: 'lines', file: file('subagent', 'bg'), from: 0, to: 0, lines: [sub('b3', 7, { type: 'assistant', kind: 'reply', messageId: 'bm2', content: [{ type: 'tool_use', id: 't-r2', name: 'Read', input: { file_path: 'b.ts' } }], stopReason: 'tool_use' })], customTitles: [], aiTitles: [], queue: [] });
  expect(boardOf(live, null).agents).toEqual(['bg']);

  const built = buildBoard({ lines: [], subagents: [{ agentId: 'bg', file: 'b', toolUseId: null, callLine: null, parentAgentId: null, lines: work.map((line) => ({ ...line, sidePath: false })) }], queue: [{ operation: 'enqueue', timestamp: at(5), content: notice }] });
  expect(boardOf(built, null).agents).toEqual([]);
  expect(running(built)).toBe(0);
});

test('a subagent that ends with a tool call, whose last tool result lands a few ms after the result of its Agent call and comes in late, keeps no running model step', () => {
  const at = (ms: number): string => new Date(start + ms).toISOString();
  const file = (kind: 'transcript' | 'subagent', agentId?: string): TranscriptFile => ({ path: 'x', kind, projectFolder: 'p', sessionId: 's1', ...(agentId === undefined ? {} : { agentId }) });
  const line = (uuid: string, ms: number, fields: Partial<Omit<TranscriptLine, 'sidePath'>>): Omit<TranscriptLine, 'sidePath'> => ({ uuid, parent: null, type: 'user', kind: 'user', timestamp: at(ms), ...fields });
  const event = (kind: 'transcript' | 'subagent', lines: Omit<TranscriptLine, 'sidePath'>[]) => ({ type: 'lines' as const, file: file(kind, kind === 'subagent' ? 'h' : undefined), from: 0, to: 0, lines, customTitles: [], aiTitles: [], queue: [] });
  const live = newBoard();
  applyEvent(live, event('subagent', [line('h0', 0, { content: 'Work.' }), line('h1', 9000, { type: 'assistant', kind: 'reply', messageId: 'hm1', content: [{ type: 'tool_use', id: 't-back', name: 'SubagentHandback', input: {} }], stopReason: 'tool_use' })]));
  applyEvent(live, event('transcript', [line('m1', 10_030, { kind: 'tool-result', content: [{ type: 'tool_result', tool_use_id: 't-agent', content: 'done' }], toolUseResult: { agentId: 'h', status: 'completed' } })]));
  applyEvent(live, event('subagent', [line('h2', 10_040, { kind: 'tool-result', content: [{ type: 'tool_result', tool_use_id: 't-back', content: 'ok' }] })]));
  const board = boardOf(live, null);
  expect(board.entries.filter((entry) => entry.status === 'run' && entry.agentId === 'h')).toEqual([]);
  expect(board.agents).toEqual([]);
});

test('a running step names the model that the Session uses now, not the model of the last reply, and a step of a subagent names the model of that subagent', () => {
  const at = (second: number): string => new Date(start + second * 1000).toISOString();
  const state = newBoard();
  applyLine(state, { uuid: 'm1', parent: null, type: 'assistant', kind: 'reply', timestamp: at(1), messageId: 'x1', model: 'claude-opus-4-5', content: [], stopReason: 'end_turn' });
  applyLine(state, { uuid: 'm2', parent: null, type: 'user', kind: 'prompt', timestamp: at(2), content: 'Go on' });
  applyLine(state, { uuid: 's1', parent: null, type: 'assistant', kind: 'reply', timestamp: at(3), messageId: 'y1', model: 'claude-haiku-4-5', content: [{ type: 'tool_use', id: 'r', name: 'Read', input: {} }], stopReason: 'tool_use' }, 'k1');
  applyLine(state, { uuid: 's2', parent: null, type: 'user', kind: 'tool-result', timestamp: at(4), content: [{ type: 'tool_result', tool_use_id: 'r', content: 'x' }] }, 'k1');
  const running = (name: string | null): string[] => boardOf(state, null, name).entries.filter((entry) => entry.status === 'run').map((entry) => entry.label);

  expect(running('Sonnet 4.5')).toEqual(['Sonnet 4.5 · step 2', 'Haiku 4.5 · step 2 · subagent']);
  expect(running(null)).toEqual(['step 2', 'Haiku 4.5 · step 2 · subagent']);
});

test('a step runs until its message ends, so the Map does not say that nothing runs while the model writes after its thinking', () => {
  const at = (second: number): string => new Date(start + second * 1000).toISOString();
  const state = newBoard();
  const part = { parent: null, type: 'assistant', kind: 'reply', messageId: 'x1', model: 'claude-opus-4-5' } as const;
  applyLine(state, { uuid: 'p1', parent: null, type: 'user', kind: 'prompt', timestamp: at(1), content: 'Go' });
  applyLine(state, { ...part, uuid: 'm1', timestamp: at(5), content: [{ type: 'thinking', thinking: '' }], stopReason: null });
  const steps = () => boardOf(state, null, 'Opus 4.5').entries.filter((entry) => entry.station === 'model').map((entry) => [entry.label, entry.status, (entry.endedAt ?? 0) - entry.startedAt]);
  expect(steps()).toEqual([['Opus 4.5 · step 1', 'run', -start - 1000]]);
  applyLine(state, { ...part, uuid: 'm2', timestamp: at(30), content: [{ type: 'text', text: 'Done.' }], stopReason: 'end_turn' });
  expect(steps()).toEqual([['Opus 4.5 · step 1', 'ok', 29_000]]);
  expect(state.board.counts.model).toBe(1);
});

test('a cut Turn leaves no step and no call that lasts until the Session goes on', () => {
  const at = (second: number): string => new Date(start + second * 1000).toISOString();
  const user = { parent: null, type: 'user' } as const;
  const lines: Array<Parameters<typeof applyLine>[1]> = [
    { ...user, uuid: 'p1', kind: 'prompt', timestamp: at(0), content: 'Go' },
    { uuid: 'a1', parent: null, type: 'assistant', kind: 'reply', timestamp: at(3), messageId: 'x1', model: 'claude-opus-4-5', content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'npm test' } }], stopReason: 'tool_use' },
  ];
  const longest = (rest: typeof lines): number => {
    const state = newBoard();
    for (const line of [...lines, ...rest]) applyLine(state, line);
    settleAll(state);
    return Math.max(...boardOf(state, null).entries.map((entry) => (entry.endedAt ?? 0) - entry.startedAt));
  };
  const answer = { uuid: 'a2', parent: null, type: 'assistant', kind: 'reply', timestamp: at(3604), messageId: 'x2', model: 'claude-opus-4-5', content: [{ type: 'text', text: 'Done.' }], stopReason: 'end_turn' } as const;

  expect(longest([{ ...user, uuid: 'g1', kind: 'meta', isMeta: true, goesOn: true, timestamp: at(3600), content: 'Continue from where you left off.' }, answer])).toBe(4000);
  expect(
    longest([
      { ...user, uuid: 'r1', kind: 'tool-result', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'cut', is_error: true }] },
      { uuid: 'n1', parent: null, type: 'assistant', kind: 'meta', timestamp: at(3600) },
      { ...user, uuid: 'p2', kind: 'prompt', timestamp: at(3600), content: 'Go on' },
      answer,
    ]),
  ).toBe(4000);
});
