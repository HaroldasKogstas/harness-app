import { toolSummary, turnRuns, type LinesEvent, type QueueOperation, type SessionModel, type SessionState, type Subagent, type TranscriptLine } from '@harness/extension-api';
import { modelName, tickSpan, type Agent, type AgentState, type Call, type FlowSession, type Tick } from './shared.ts';

type Line = Omit<TranscriptLine, 'sidePath'>;
type Spawn = { description: string; type: string | null; model: string | null; effort: string | null };
type Open = { call: Call; tick: Tick };

export type Meta = { toolUseId?: string | null; parentAgentId?: string | null; agentType?: string; description?: string };

export type AgentTrack = {
  id: string;
  parent: string | null;
  toolUseId: string | null;
  name: string | null;
  type: string | null;
  model: string | null;
  effort: string | null;
  described: boolean;
  calls: Call[];
  open: Map<string, Open>;
  spawns: Map<string, Spawn>;
  tokens: number | null;
  uses: number;
  startedAt: number;
  lastAt: number;
  ended: boolean;
  failed: boolean;
};

export type SessionTrack = { sessionId: string; main: AgentTrack; agents: Map<string, AgentTrack>; stops: Map<string, number>; turnStart: number; closed: boolean; ticks: Tick[]; time: number; refused: number; limit: number | null };

const turnOpeners = new Set<string>(['prompt', 'task-notification', 'command', 'reply', 'api-error', 'peer', 'cross-session', 'scheduled', 'auto-continuation', 'coordinator', 'user']);
const keepCalls = 6;
const keepTicks = 300;
const tailLines = 3000;
const synthetic = '<synthetic>';
const usageKeys =['input_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens', 'output_tokens'];

const str = (value: unknown): string => (typeof value === 'string' ? value : '');
const num = (value: unknown): number => (typeof value === 'number' ? value : 0);

function timeOf(line: Line, fallback: number): number {
  const parsed = line.timestamp === undefined ? Number.NaN : Date.parse(line.timestamp);
  return Number.isNaN(parsed) ? fallback : parsed;
}

function newAgent(id: string, time: number): AgentTrack {
  return { id, parent: null, toolUseId: null, name: null, type: null, model: null, effort: null, described: false, calls: [], open: new Map(), spawns: new Map(), tokens: null, uses: 0, startedAt: time, lastAt: time, ended: false, failed: false };
}

export function newTrack(sessionId: string): SessionTrack {
  return { sessionId, main: newAgent(sessionId, 0), agents: new Map(), stops: new Map(), turnStart: 0, closed: false, ticks: [], time: 0, refused: 0, limit: null };
}

const refusedStart = /^\s*(?:<tool_use_error>)?(?:Error: )?Concurrent subagent limit reached/;

const shortTools: Readonly<Record<string, string>> = { AskUserQuestion: 'Question', ExitPlanMode: 'Plan', WebSearch: 'Web search', WebFetch: 'Web page' };

export function callOf(id: string, name: string, input: unknown, at: number, cwd?: string): Call {
  const summary = toolSummary(name, input, cwd);
  const split = /^([^(]*)\((.*)\)$/s.exec(summary);
  const label = (split?.[2] ?? '').replace(/\s+/g, ' ').trim();
  return { id, tool: shortTools[name] ?? split?.[1] ?? summary, label: label.length > 120 ? `${label.slice(0, 119)}…` : label, at, took: null, status: 'run' };
}

function agentOf(track: SessionTrack, id: string | undefined, time: number): AgentTrack {
  if (id === undefined) return track.main;
  const known = track.agents.get(id);
  if (known !== undefined) return known;
  const agent = newAgent(id, time);
  track.agents.set(id, agent);
  return agent;
}

export function describe(track: SessionTrack, agentId: string, meta: Meta): void {
  const agent = agentOf(track, agentId, track.time);
  agent.described = true;
  if (typeof meta.toolUseId === 'string') agent.toolUseId = meta.toolUseId;
  if (typeof meta.parentAgentId === 'string') agent.parent = meta.parentAgentId;
  if (typeof meta.agentType === 'string') agent.type = meta.agentType;
  if (typeof meta.description === 'string' && meta.description !== '') agent.name = meta.description;
}

const over = (track: SessionTrack, agent: AgentTrack): boolean => agent.ended || (track.stops.get(agent.id) ?? -Infinity) >= agent.lastAt;

const tagOf = (text: string, tag: string): string | null => new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(text)?.[1]?.trim() ?? null;

function textOf(content: Line['content']): string {
  if (typeof content === 'string') return content;
  return Array.isArray(content) ? content.map((block) => str(block.text)).join('\n') : '';
}

function noteStop(track: SessionTrack, text: string, time: number): void {
  const id = tagOf(text, 'task-id');
  const status = tagOf(text, 'status');
  if (id !== null && status !== null && status !== 'running') track.stops.set(id, Math.max(track.stops.get(id) ?? -Infinity, time));
}

function applyQueue(track: SessionTrack, queue: readonly QueueOperation[] | undefined): void {
  for (const item of queue ?? []) {
    const time = item.timestamp === undefined ? Number.NaN : Date.parse(item.timestamp);
    if (item.operation === 'enqueue' && item.content !== undefined && !Number.isNaN(time)) noteStop(track, item.content, time);
  }
}

function settle(track: SessionTrack, agent: AgentTrack, time: number, status: Call['status']): void {
  for (const { call, tick } of agent.open.values()) {
    call.status = status;
    call.took = Math.max(0, time - call.at);
    tick.status = status;
    tick.took = call.took;
  }
  agent.open.clear();
  track.time = Math.max(track.time, time);
}

export function applyLine(track: SessionTrack, line: Line, agentId?: string): void {
  const time = timeOf(line, track.time);
  const agent = agentOf(track, agentId, time);
  if (line.goesOn === true) settle(track, agent, track.time, 'err');
  track.time = Math.max(track.time, time);
  if (agentId !== undefined) agent.lastAt = Math.max(agent.lastAt, time);
  const blocks = Array.isArray(line.content) ? line.content : [];
  if (agentId === undefined && (line.kind === 'prompt' || line.goesOn === true || (track.closed && turnOpeners.has(line.kind)))) {
    track.turnStart = time;
    track.closed = false;
    track.main.failed = false;
    for (const [id, item] of track.agents) if (over(track, item)) track.agents.delete(id);
  }
  if (agentId === undefined && line.type === 'user' && (line.kind === 'prompt' || line.kind === 'command')) {
    track.refused = 0;
    track.limit = null;
  }
  if (agentId === undefined && line.kind === 'task-notification') {
    noteStop(track, textOf(line.content), time);
  } else if (line.kind === 'reply') {
    if (line.usage !== undefined) agent.tokens = usageKeys.reduce((sum, key) => sum + num(line.usage?.[key]), 0);
    if (line.model !== undefined && line.model !== '' && line.model !== synthetic) {
      agent.model = line.model;
      agent.effort = line.effort ?? null;
    }
    for (const block of blocks) {
      if (block.type !== 'tool_use' || typeof block.id !== 'string') continue;
      const name = str(block.name);
      const call = callOf(block.id, name, block.input, time, line.cwd);
      const tick: Tick = { at: time, took: null, agent: agent.id, status: 'run' };
      agent.calls.push(call);
      if (agent.calls.length > keepCalls) agent.calls.splice(0, agent.calls.length - keepCalls);
      agent.open.set(block.id, { call, tick });
      agent.uses++;
      track.ticks.push(tick);
      if (track.ticks.length > keepTicks) track.ticks.splice(Math.max(0, track.ticks.findIndex((item) => item.status !== 'run')), 1);
      if (name === 'Agent' || name === 'Task') {
        const input = (typeof block.input === 'object' && block.input !== null ? block.input : {}) as Record<string, unknown>;
        const asked = str(input.model);
        agent.spawns.set(block.id, { description: str(input.description), type: str(input.subagent_type) || null, model: asked === '' || asked === 'inherit' ? null : asked, effort: str(input.effort) || null });
      }
    }
    if (line.stopReason === 'end_turn' || line.stopReason === 'stop_sequence') {
      if (agentId === undefined) track.closed = true;
      else {
        agent.ended = true;
        settle(track, agent, time, 'ok');
      }
    }
  } else if (line.kind === 'tool-result') {
    for (const block of blocks) {
      const id = str(block.tool_use_id);
      const open = agent.open.get(id);
      if (block.type !== 'tool_result' || open === undefined) continue;
      const refused = block.is_error === true && agent.spawns.has(id) ? refusedStart.exec(textOf(block.content as Line['content'])) : null;
      if (refused !== null) {
        track.refused++;
        const limit = /You can run (\d+) subagents? at once/.exec(refused.input)?.[1];
        if (limit !== undefined) track.limit = Number(limit);
      }
      agent.open.delete(id);
      open.call.status = block.is_error === true ? 'err' : 'ok';
      open.call.took = Math.max(0, time - open.call.at);
      open.tick.status = open.call.status;
      open.tick.took = open.call.took;
    }
    const outcome = (typeof line.toolUseResult === 'object' && line.toolUseResult !== null ? line.toolUseResult : {}) as Record<string, unknown>;
    if (typeof outcome.agentId === 'string' && outcome.status !== 'async_launched') track.stops.set(outcome.agentId, time);
  } else if (line.kind === 'interrupt') {
    settle(track, agent, time, 'err');
    if (agentId !== undefined) agent.ended = true;
  } else if (line.kind === 'api-error') {
    agent.failed = true;
    if (agentId !== undefined) {
      agent.ended = true;
      settle(track, agent, time, 'err');
    }
  }
}

export function applyEvent(track: SessionTrack, event: LinesEvent): void {
  if (event.file.kind === 'transcript') applyQueue(track, event.queue);
  for (const line of event.lines) applyLine(track, line, event.file.kind === 'subagent' ? event.file.agentId : line.isSidechain === true ? line.agentId : undefined);
}

const lastTime = (lines: readonly Line[]): number => {
  for (let index = lines.length - 1; index >= 0; index--) {
    const time = timeOf(lines[index] as Line, Number.NaN);
    if (!Number.isNaN(time)) return time;
  }
  return 0;
};

export function buildTrack(sessionId: string, model: Pick<SessionModel, 'lines' | 'subagents'> & { queue?: SessionModel['queue'] }): SessionTrack {
  const track = newTrack(sessionId);
  applyQueue(track, model.queue);
  const { lines } = model;
  let from = lines.findLastIndex((line) => line.kind === 'prompt' && line.isSidechain !== true);
  from = Math.max(0, from, lines.length - tailLines);
  const tail = lines.slice(from);
  const tailStart = tail.length === 0 ? 0 : timeOf(tail[0] as Line, 0);
  for (const line of tail) applyLine(track, line, line.isSidechain === true ? line.agentId : undefined);
  const subagents = model.subagents.filter((sub: Subagent) => sub.lines.length > 0 && lastTime(sub.lines) >= tailStart);
  for (const sub of subagents) {
    for (const line of sub.lines.slice(-tailLines)) applyLine(track, line, sub.agentId);
    const agent = track.agents.get(sub.agentId);
    if (agent !== undefined) agent.startedAt = timeOf(sub.lines[0] as Line, agent.startedAt);
    describe(track, sub.agentId, sub);
  }
  return track;
}

const waits = new Set(['permission', 'question', 'plan']);

export const isLive = (state: SessionState, process: boolean): boolean => process || state.state === 'running' || state.busy || (state.state === 'needs-you' && waits.has(state.needs?.kind ?? ''));

export function workedAt(state: SessionState, lastActivity: number | null, now: number): number {
  if (state.state === 'running') return 0;
  return (state.state === 'needs-you' ? (lastActivity ?? state.turnEnd) : (state.turnEnd ?? lastActivity)) ?? now;
}

function mainState(state: SessionState): AgentState {
  if (state.state === 'running') return 'running';
  if (state.state === 'needs-you') return 'needs-you';
  return state.unread === true ? 'unread' : 'idle';
}

const needsWords: Record<string, string> = { permission: 'Waits for permission', question: 'Asks you a question', plan: 'Waits for plan approval', error: 'An error stopped the Turn', 'cut-off': 'The Turn was cut off' };

function spawnOf(track: SessionTrack, toolUseId: string | null): { owner: string; spawn: Spawn } | null {
  if (toolUseId === null) return null;
  for (const agent of [track.main, ...track.agents.values()]) {
    const spawn = agent.spawns.get(toolUseId);
    if (spawn !== undefined) return { owner: agent.id, spawn };
  }
  return null;
}

const copy = <T extends { status: Call['status'] }>(item: T, live: boolean): T => (live || item.status !== 'run' ? { ...item } : { ...item, status: 'ok' });

const latestOpen = (agent: AgentTrack): Call | null => [...agent.open.values()].map((open) => open.call).at(-1) ?? null;

export type Look = { model: string | null; effort: string | null };

export function viewOf(track: SessionTrack, state: SessionState, name: string, project: string | null, now: number, look: Look | null = null): FlowSession {
  const open = turnRuns(state);
  const working = open || state.busy;
  const runs = (agent: AgentTrack): boolean => !over(track, agent) && working;
  const shown = [...track.agents.values()].filter((agent) => runs(agent) || (open && agent.startedAt >= track.turnStart));
  const ids = new Set([track.sessionId, ...shown.map((agent) => agent.id)]);
  const top = mainState(state);
  const needs = state.needs === null ? (top === 'running' || !state.busy ? null : 'Background work runs') : `${needsWords[state.needs.kind] ?? state.needs.kind}${state.needs.detail === null ? '' : `: ${state.needs.detail}`}`;
  const main: Agent = {
    id: track.sessionId,
    parent: null,
    name,
    type: null,
    model: modelName(look?.model ?? track.main.model),
    effort: look?.effort ?? track.main.effort,
    state: top,
    detail: needs,
    now: open ? latestOpen(track.main) : null,
    tokens: track.main.tokens,
    uses: track.main.uses,
    calls: track.main.calls.map((call) => copy(call, working)),
    startedAt: track.turnStart,
  };
  const subs = shown
    .sort((a, b) => a.startedAt - b.startedAt)
    .map((agent): Agent => {
      const found = spawnOf(track, agent.toolUseId);
      const parent = agent.parent ?? found?.owner ?? track.sessionId;
      const running = runs(agent);
      return {
        id: agent.id,
        parent: ids.has(parent) && parent !== agent.id ? parent : track.sessionId,
        name: agent.name ?? (found?.spawn.description || null) ?? agent.type ?? found?.spawn.type ?? 'Subagent',
        type: agent.type ?? found?.spawn.type ?? null,
        model: modelName(agent.model ?? found?.spawn.model ?? null),
        effort: agent.effort ?? found?.spawn.effort ?? null,
        state: running ? 'running' : agent.failed ? 'error' : 'done',
        detail: null,
        now: running ? latestOpen(agent) : null,
        tokens: agent.tokens,
        uses: agent.uses,
        calls: agent.calls.map((call) => copy(call, running)),
        startedAt: agent.startedAt,
      };
    });
  const endOf = (tick: Tick): number => (tick.status === 'run' && working ? now : tick.at + (tick.took ?? 0));
  const ticks = track.ticks.filter((tick) => endOf(tick) >= now - tickSpan).map((tick) => copy(tick, working));
  return { sessionId: track.sessionId, name, project, state: top, agents: [main, ...subs], ticks, ...(track.refused === 0 ? {} : { refused: { calls: track.refused, limit: track.limit } }) };
}
