import { inSlices, type LineKind, type LinesEvent, type OutputEvent, type QueueOperation, type SessionModel, type TranscriptLine } from '@harness/extension-api';
import { laneIds, type Bar, type LaneId, type Row, type Turn } from './shared.ts';

type Line = Omit<TranscriptLine, 'sidePath'>;

type TurnState = { index: number; startedAt: number; endedAt?: number; lastAt: number; open: boolean; bars: Bar[]; agents: string[] };
type AgentState = { id: string; call: string | null; parent: string | null; title: string; turn: number; firstAt: number; lastAt: number; done: boolean; bars: Bar[] };
type CallState = { bar: Bar; turn: number; agent: string | null; child: string | null; spawns: boolean };
type ModelState = { bar: Bar | null; message: string | null; step: number; thinking: boolean; text: boolean };

export type FlameState = {
  turns: TurnState[];
  open: boolean;
  pending: number | null;
  early: number | null;
  lastEnd: string | undefined;
  time: number;
  calls: Map<string, CallState>;
  agents: Map<string, AgentState>;
  stops: Map<string, number>;
  known: Map<string, string>;
  model: ModelState;
};

const turnStarts = new Set<LineKind>(['prompt', 'peer', 'cross-session', 'scheduled', 'auto-continuation', 'coordinator', 'user']);
const shortestStepMs = 100;
const spawnTools = new Set(['Agent', 'Task']);

const str = (value: unknown): string => (typeof value === 'string' ? value : '');
const parts = (path: string): string[] => path.split(/[\\/]/).filter(Boolean);
const lastTwo = (path: string): string => parts(path).slice(-2).join('/');
const words = (name: string): string => name.replace(/_/g, ' ');

function hostOf(url: string): string {
  const [, scheme = '', rest = ''] = /^(?:([a-z][a-z0-9+.-]*):\/\/)?(.*)$/is.exec(url) ?? [];
  return ((rest.split(/[/?#]/)[0] ?? '').split('@').pop() ?? '').slice(0, 40) || scheme;
}

export function classify(tool: string, input: Record<string, unknown>): { lane: LaneId; label: string } {
  switch (tool) {
    case 'Read':
    case 'Write':
    case 'Edit':
    case 'MultiEdit':
    case 'NotebookEdit':
      return { lane: 'files', label: lastTwo(str(input.file_path) || str(input.notebook_path)) || tool };
    case 'Grep':
    case 'Glob':
    case 'LS':
      return { lane: 'files', label: tool };
    case 'Bash':
    case 'PowerShell': {
      const first = str(input.command).trim().split(/\s+/)[0] ?? '';
      return { lane: 'shell', label: str(input.description).trim() || parts(first.replace(/["']/g, '')).pop() || tool };
    }
    case 'BashOutput':
    case 'KillShell':
    case 'Monitor':
      return { lane: 'shell', label: tool };
    case 'WebFetch':
      return { lane: 'web', label: hostOf(str(input.url)) || tool };
    case 'WebSearch':
      return { lane: 'web', label: 'web search' };
    case 'Agent':
    case 'Task':
      return { lane: 'agents', label: str(input.description) || str(input.subagent_type) || 'subagent' };
    case 'Workflow':
    case 'SendMessage':
    case 'TaskStop':
      return { lane: 'agents', label: tool };
    case 'Skill':
      return { lane: 'other', label: str(input.skill) || tool };
    case 'AskUserQuestion':
      return { lane: 'you', label: 'question for you' };
    case 'ExitPlanMode':
      return { lane: 'you', label: 'plan for you' };
  }
  const mcp = /^mcp__([^_].*?)__(.+)$/.exec(tool);
  if (mcp === null) return { lane: 'other', label: tool };
  const [, server = '', name = ''] = mcp;
  if (server === 'Claude_Browser' || server === 'claude-in-chrome' || server === 'playwright') {
    const url = str(input.url);
    return { lane: 'web', label: url !== '' && /^[a-z]+:/i.test(url) ? hostOf(url) : words(name) };
  }
  return { lane: 'other', label: `${server}: ${words(name)}` };
}

export function newFlame(): FlameState {
  return { turns: [], open: false, pending: null, early: null, lastEnd: undefined, time: 0, calls: new Map(), agents: new Map(), stops: new Map(), known: new Map(), model: { bar: null, message: null, step: 0, thinking: false, text: false } };
}

const blocksOf = (line: Line) => (Array.isArray(line.content) ? line.content : []);
const inputOf = (value: unknown): Record<string, unknown> => (typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {});
const ends = (line: Line): boolean => line.kind === 'reply' && (line.stopReason === 'end_turn' || line.stopReason === 'stop_sequence');

function finish(bar: Bar, status: Bar['status'], time: number): void {
  if (bar.status !== 'run') return;
  bar.status = status;
  bar.endedAt = Math.max(bar.startedAt, time);
}

function modelLabel(model: ModelState): string {
  return model.thinking && !model.text ? 'thinking' : `step ${Math.max(1, model.step)}`;
}

function openModel(state: FlameState, turn: TurnState, id: string, time: number): void {
  if (state.model.bar !== null) return;
  const bar: Bar = { lane: 'model', id: `${id}:model`, row: 'model', tool: 'Model', label: 'step', startedAt: time, status: 'run' };
  state.model = { ...state.model, bar, thinking: false, text: false };
  turn.bars.push(bar);
}

function closeModel(state: FlameState, time: number, status: Bar['status'] = 'ok'): void {
  const { bar } = state.model;
  if (bar !== null) finish(bar, status, time);
  state.model.bar = null;
}

function dropShortModel(state: FlameState, turn: TurnState, time: number): void {
  const { bar } = state.model;
  if (bar === null || time - bar.startedAt >= shortestStepMs) return;
  turn.bars = turn.bars.filter((each) => each !== bar);
  state.model.bar = null;
}

function closeTurn(state: FlameState, time: number, status: Bar['status'] = 'ok'): void {
  const turn = state.turns.at(-1);
  state.open = false;
  closeModel(state, time, status);
  if (turn === undefined) return;
  turn.open = false;
  turn.endedAt = Math.max(turn.startedAt, time);
  for (const bar of turn.bars) if (bar.status === 'run') finish(bar, status, time);
  for (const [id, call] of state.calls) if (call.agent === null && call.turn === turn.index && !call.spawns) state.calls.delete(id);
}

function addCalls(state: FlameState, line: Line, time: number, turn: number, agent: AgentState | null): void {
  for (const block of blocksOf(line)) {
    if (block.type !== 'tool_use' || typeof block.id !== 'string') continue;
    const tool = str(block.name);
    const { lane, label } = classify(tool, inputOf(block.input));
    const bar: Bar = { lane, id: block.id, row: agent === null ? lane : `agent:${agent.id}`, tool, label, startedAt: time, status: 'run' };
    const owner = agent === null ? state.turns[turn - 1] : agent;
    owner?.bars.push(bar);
    state.calls.set(block.id, { bar, turn, agent: agent?.id ?? null, child: null, spawns: spawnTools.has(tool) });
    for (const [id, callId] of state.known) if (callId === block.id) linkAgent(state, id, callId);
  }
}

function attach(state: FlameState, agent: AgentState, callId: string): void {
  const call = state.calls.get(callId);
  if (call === undefined || !call.spawns) return;
  const before = agent.call === null ? undefined : state.calls.get(agent.call);
  if (before !== undefined && before.child === agent.id) before.child = null;
  const other = call.child === null ? undefined : state.agents.get(call.child);
  if (other !== undefined && other !== agent) Object.assign(other, { call: null, title: 'subagent' });
  const from = state.turns[agent.turn - 1];
  if (from !== undefined && agent.turn !== call.turn) from.agents = from.agents.filter((id) => id !== agent.id);
  const to = state.turns[call.turn - 1];
  if (to !== undefined && !to.agents.includes(agent.id)) to.agents.push(agent.id);
  call.child = agent.id;
  Object.assign(agent, { call: callId, parent: call.agent, turn: call.turn, title: call.bar.label });
}

export function linkAgent(state: FlameState, agentId: string, callId: string): void {
  state.known.set(agentId, callId);
  const agent = state.agents.get(agentId);
  if (agent !== undefined && agent.call !== callId) attach(state, agent, callId);
}

const tagOf = (text: string, tag: string): string | null => new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(text)?.[1]?.trim() ?? null;

function noteStop(state: FlameState, text: string, time: number): void {
  const id = tagOf(text, 'task-id');
  const status = tagOf(text, 'status');
  if (id !== null && status !== null && status !== 'running') state.stops.set(id, Math.max(state.stops.get(id) ?? -Infinity, time));
}

function applyQueue(state: FlameState, queue: readonly QueueOperation[] | undefined): void {
  for (const item of queue ?? []) {
    const time = item.timestamp === undefined ? Number.NaN : Date.parse(item.timestamp);
    if (item.operation === 'enqueue' && item.content !== undefined && !Number.isNaN(time)) noteStop(state, item.content, time);
  }
}

function noteStops(state: FlameState, line: Line, time: number): void {
  if (line.kind === 'task-notification') {
    noteStop(state, typeof line.content === 'string' ? line.content : blocksOf(line).map((block) => str(block.text)).join('\n'), time);
  } else if (line.kind === 'tool-result') {
    const outcome = inputOf(line.toolUseResult);
    if (typeof outcome.agentId === 'string' && outcome.status !== 'async_launched') state.stops.set(outcome.agentId, time);
  }
}

function finishCalls(state: FlameState, line: Line, time: number): void {
  for (const block of blocksOf(line)) {
    const id = str(block.tool_use_id);
    const call = state.calls.get(id);
    if (block.type !== 'tool_result' || call === undefined) continue;
    finish(call.bar, block.is_error === true ? 'err' : 'ok', time);
    if (!call.spawns) {
      state.calls.delete(id);
      continue;
    }
    const spawned = str(inputOf(line.toolUseResult).agentId);
    if (spawned === '') continue;
    state.known.set(spawned, id);
    const agent = state.agents.get(spawned);
    if (agent === undefined) call.child = spawned;
    else if (agent.call !== id) attach(state, agent, id);
  }
}

function agentOf(state: FlameState, id: string, time: number): AgentState | null {
  const known = state.agents.get(id);
  if (known !== undefined) return known;
  const meta = state.known.get(id);
  const callId =
    (meta !== undefined && state.calls.has(meta) ? meta : undefined) ??
    [...state.calls].find(([, call]) => call.spawns && call.child === null && call.bar.status === 'run')?.[0];
  const turn = callId === undefined ? state.turns.at(-1)?.index : undefined;
  if (callId === undefined && turn === undefined) return null;
  const agent: AgentState = { id, call: null, parent: null, title: 'subagent', turn: turn ?? 0, firstAt: time, lastAt: time, done: false, bars: [] };
  state.agents.set(id, agent);
  if (callId === undefined) state.turns[agent.turn - 1]?.agents.push(id);
  else attach(state, agent, callId);
  return agent;
}

function applyAgentLine(state: FlameState, line: Line, id: string, time: number): number | null {
  noteStops(state, line, time);
  const agent = agentOf(state, id, time);
  if (agent === null) return null;
  agent.lastAt = Math.max(agent.lastAt, time);
  if (line.kind === 'reply') {
    addCalls(state, line, time, agent.turn, agent);
    if (ends(line)) agent.done = true;
  } else if (line.kind === 'tool-result') finishCalls(state, line, time);
  return agent.turn;
}

export function applyLine(state: FlameState, line: Line, agent?: string): number | null {
  const parsed = line.timestamp === undefined ? Number.NaN : Date.parse(line.timestamp);
  const time = Number.isNaN(parsed) ? state.time : parsed;
  state.time = time;
  if (line.type === 'assistant' && line.kind === 'meta') return null;
  if (agent !== undefined) return applyAgentLine(state, line, agent, time);
  noteStops(state, line, time);
  const starts = turnStarts.has(line.kind) || line.goesOn === true;
  if (state.open && (line.kind === 'prompt' || line.goesOn === true)) closeTurn(state, state.turns.at(-1)?.lastAt ?? time);
  if (!state.open) {
    const last = state.turns.at(-1);
    if (line.kind === 'reply' && line.messageId !== undefined && line.messageId === state.lastEnd && last !== undefined) {
      last.lastAt = Math.max(last.lastAt, time);
      last.endedAt = last.lastAt;
      return last.index;
    }
    if (!starts && line.kind !== 'reply' && line.kind !== 'api-error' && !(line.kind === 'interrupt' && state.pending !== null)) {
      if (line.kind === 'command' || (line.kind === 'task-notification' && state.pending === null)) state.pending = time;
      else if (line.kind === 'command-output') state.pending = null;
      return null;
    }
    const startedAt = Math.min(starts ? time : (state.pending ?? time), state.early ?? Infinity);
    state.pending = null;
    state.early = null;
    state.turns.push({ index: state.turns.length + 1, startedAt, lastAt: time, open: true, bars: [], agents: [] });
    state.open = true;
    state.lastEnd = undefined;
    state.model = { bar: null, message: null, step: 0, thinking: false, text: false };
    if (starts || startedAt < time) openModel(state, state.turns.at(-1) as TurnState, line.uuid, startedAt);
  }
  const turn = state.turns.at(-1) as TurnState;
  turn.lastAt = Math.max(turn.lastAt, time);
  if (line.kind === 'reply') {
    if (line.messageId === undefined || line.messageId !== state.model.message) openModel(state, turn, line.uuid, time);
    const model = state.model;
    if (line.messageId !== undefined && line.messageId !== model.message) {
      model.message = line.messageId;
      model.step++;
    }
    const blocks = blocksOf(line);
    if (blocks.some((block) => block.type === 'thinking' || block.type === 'redacted_thinking')) model.thinking = true;
    if (blocks.some((block) => block.type === 'text' && str(block.text).trim() !== '')) model.text = true;
    if (model.bar !== null) {
      model.bar.label = modelLabel(model);
      model.bar.endedAt = Math.max(model.bar.startedAt, time);
    }
    if (blocks.some((block) => block.type === 'tool_use')) closeModel(state, time);
    addCalls(state, line, time, turn.index, null);
    if (ends(line)) {
      if (model.bar !== null) model.bar.label = 'answer';
      closeTurn(state, time);
      state.lastEnd = line.messageId;
    }
  } else if (line.kind === 'tool-result') {
    finishCalls(state, line, time);
    if (!turn.bars.some((bar) => bar.status === 'run' && bar.row !== 'model')) openModel(state, turn, line.uuid, time);
  } else if (line.kind === 'compaction') {
    const took = line.compactMetadata?.durationMs;
    const { bar } = state.model;
    const from = Math.max(bar?.startedAt ?? turn.startedAt, time - (typeof took === 'number' ? took : 0));
    dropShortModel(state, turn, from);
    if (state.model.bar?.label === 'step') Object.assign(state.model.bar, { lane: 'wait', tool: 'Waiting', label: 'waiting' });
    closeModel(state, from);
    turn.bars.push({ lane: 'model', id: `${line.uuid}:compact`, row: 'model', tool: 'Model', label: compactingLabel, startedAt: from, endedAt: time, status: 'ok' });
    openModel(state, turn, line.uuid, time);
  } else if (line.kind === 'api-error') {
    if (state.model.bar?.label === 'step') state.model.bar.label = 'API error';
    closeTurn(state, time, 'err');
  } else if (line.kind === 'interrupt') {
    dropShortModel(state, turn, time);
    if (state.model.bar?.label === 'step') state.model.bar.label = 'interrupted';
    closeTurn(state, time, 'err');
  }
  return turn.index;
}

export function applyEvent(state: FlameState, event: Pick<LinesEvent, 'file' | 'lines'> & { queue?: LinesEvent['queue'] }): Set<number> {
  const touched = new Set<number>();
  if (event.file.kind === 'transcript') applyQueue(state, event.queue);
  for (const line of event.lines) {
    const agent = event.file.kind === 'subagent' ? event.file.agentId : line.isSidechain === true ? line.agentId : undefined;
    const index = applyLine(state, line, agent);
    if (index !== null) touched.add(index);
  }
  return touched;
}

type FlameModel = Pick<SessionModel, 'lines' | 'subagents'> & { queue?: SessionModel['queue'] };

function* stepsOf(state: FlameState, model: FlameModel): Generator<void> {
  applyQueue(state, model.queue);
  for (const sub of model.subagents) if (sub.toolUseId !== null) state.known.set(sub.agentId, sub.toolUseId);
  const timed = (lines: readonly Line[], agent: (line: Line) => string | undefined) => {
    let last = 0;
    return lines.map((line) => {
      const parsed = line.timestamp === undefined ? Number.NaN : Date.parse(line.timestamp);
      last = Number.isNaN(parsed) ? last : parsed;
      return { line, agent: agent(line), time: last };
    });
  };
  const main = model.lines.filter((line) => line.sidePath !== true);
  const all = [timed(main, (line) => (line.isSidechain === true ? line.agentId : undefined)), ...model.subagents.map((sub) => timed(sub.lines, () => sub.agentId))].flat();
  for (const item of all.sort((a, b) => a.time - b.time)) {
    applyLine(state, item.line, item.agent);
    yield;
  }
}

export function buildFlame(model: FlameModel): FlameState {
  const state = newFlame();
  for (const _step of stepsOf(state, model)) continue;
  return state;
}

export async function readFlame(model: FlameModel): Promise<FlameState> {
  const state = newFlame();
  await inSlices(stepsOf(state, model));
  return state;
}

const laneTitles: Record<LaneId, string> = { wait: 'Waiting', model: 'Model', files: 'Files', shell: 'Shell', web: 'Web', other: 'Other', you: 'You', agents: 'Agents' };

export const laneTitle = (lane: LaneId): string => laneTitles[lane];

export function splitWait(bar: Bar, firsts: readonly number[], streams: boolean): Bar[] {
  const end = bar.endedAt ?? Infinity;
  const first = firsts.find((at) => at >= bar.startedAt && at <= end);
  const wait: Bar = { ...bar, lane: 'wait', id: `${bar.id}:wait`, tool: 'Waiting', label: 'waiting' };
  if (first !== undefined) return first > bar.startedAt ? [{ ...wait, endedAt: first, status: 'ok' }, { ...bar, startedAt: first }] : [bar];
  return bar.status === 'run' && streams ? [wait] : [bar];
}

export function noteWork(asking: Set<string>, event: OutputEvent): number | null {
  if (event.kind === 'message') asking.add(event.sessionId);
  if (event.kind === 'end') asking.delete(event.sessionId);
  return (event.kind === 'chars' || event.kind === 'estimate') && asking.delete(event.sessionId) ? event.at : null;
}

export function notePrompt(state: FlameState, time: number): boolean {
  if (state.open) return false;
  state.early = time;
  return true;
}

const compactingLabel = 'compacting';

export type Doing = { thinking: boolean; label: string | null };

export function nextDoing(old: Doing, event: OutputEvent): Doing {
  if (event.kind === 'message' || event.kind === 'running' || event.kind === 'end') return { thinking: false, label: null };
  if (event.kind === 'thinking') return { ...old, thinking: event.open };
  if (event.kind === 'compacting') return event.open ? { thinking: false, label: compactingLabel } : old.label === compactingLabel ? { ...old, label: null } : old;
  if (event.kind === 'estimate') return { ...old, label: 'thinking' };
  if (event.kind === 'chars') return { ...old, label: old.thinking ? 'thinking' : 'writing' };
  return old;
}

export const turnCount = (state: FlameState, live: boolean): number => state.turns.length + (live && state.early !== null && !state.open ? 1 : 0);

export function turnView(state: FlameState, index: number | null, live: boolean, firsts: readonly number[] = [], streams = false, doing: string | null = null): Turn | null {
  const split = (bar: Bar): Bar[] => bar.status === 'run' && doing === compactingLabel ? [{ ...bar, label: compactingLabel }] : splitWait(bar.status === 'run' ? { ...bar, label: doing ?? (bar.label === 'step' ? 'working' : bar.label) } : bar, firsts, streams);
  const count = turnCount(state, live);
  if (state.early !== null && count > state.turns.length && (index === null || index === count)) {
    const bar: Bar = { lane: 'model', id: 'prompt:model', row: 'model', tool: 'Model', label: 'step', startedAt: state.early, status: 'run' };
    return { index: count, startedAt: state.early, lastAt: state.early, running: true, rows: [{ id: 'model', lane: 'model', title: laneTitles.model, depth: 0 }], bars: split(bar) };
  }
  const turn = index === null ? state.turns.at(-1) : state.turns[index - 1];
  if (turn === undefined) return null;
  const open = live && turn.open;
  const agents = turn.agents.map((id) => state.agents.get(id)).filter((agent): agent is AgentState => agent !== undefined && agent.turn === turn.index);
  const works = (agent: AgentState): boolean => live && !agent.done && (state.stops.get(agent.id) ?? -Infinity) < agent.lastAt;
  const running = open || agents.some(works);
  const lastAt = Math.max(turn.lastAt, ...agents.map((agent) => agent.lastAt));
  const settle = (bar: Bar, until: number, keep: boolean): Bar => (bar.status === 'run' && !keep ? { ...bar, status: 'ok', endedAt: Math.max(bar.startedAt, until) } : { ...bar });
  const bars: Bar[] = turn.bars.flatMap((bar) => {
    const settled = settle(bar, turn.endedAt ?? turn.lastAt, open);
    return bar.row === 'model' ? split(settled) : [settled];
  });
  const rows: Row[] = laneIds.filter((lane) => bars.some((bar) => bar.row === lane)).map((lane) => ({ id: lane, lane, title: laneTitles[lane], depth: 0 }));
  const mine = new Set(agents.map((agent) => agent.id));
  const rootOf = (agent: AgentState): AgentState => {
    let at = agent;
    for (let step = 0; step < 16 && at.parent !== null && mine.has(at.parent); step++) at = state.agents.get(at.parent) as AgentState;
    return at;
  };
  const place = (agent: AgentState, depth: number): void => {
    const call = agent.call === null ? undefined : state.calls.get(agent.call);
    const keep = works(agent);
    const jump = rootOf(agent).call ?? undefined;
    const startedAt = Math.min(agent.firstAt, call?.bar.startedAt ?? agent.firstAt);
    const done = !keep && (call === undefined || call.bar.status !== 'run');
    const endedAt = Math.max(agent.lastAt, call?.bar.endedAt ?? agent.lastAt);
    rows.push({ id: `agent:${agent.id}`, lane: 'agents', title: agent.title, depth });
    bars.push({ lane: 'agents', id: `${agent.id}:span`, row: `agent:${agent.id}`, tool: 'Agent', label: `${agent.title} · ${agent.bars.length} ${agent.bars.length === 1 ? 'tool' : 'tools'}`, startedAt, ...(done ? { endedAt } : {}), status: done ? (call?.bar.status === 'err' ? 'err' : 'ok') : 'run', span: true, ...(jump === undefined ? {} : { jump }) });
    for (const bar of agent.bars) bars.push({ ...settle(bar, agent.lastAt, keep), ...(jump === undefined ? {} : { jump }) });
    for (const child of agents) if (child.parent === agent.id) place(child, depth + 1);
  };
  for (const agent of agents) if (agent.parent === null || !mine.has(agent.parent)) place(agent, 1);
  for (const bar of bars) if (bar.jump === undefined && bar.row !== 'model' && !bar.span) bar.jump = bar.id;
  return { index: turn.index, startedAt: turn.startedAt, ...(running ? {} : { endedAt: Math.max(turn.endedAt ?? turn.lastAt, lastAt) }), lastAt, running, rows, bars };
}
