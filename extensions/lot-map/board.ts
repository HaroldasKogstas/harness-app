import { inSlices, type LinesEvent, type QueueOperation, type SessionModel, type TranscriptLine } from '@harness/extension-api';
import { shortModel, type Board, type Entry, type StationId } from './shared.ts';

type Line = Omit<TranscriptLine, 'sidePath'>;
type Classified = { station: StationId; label: string };

const keep = 80;
const crew = 12;
const lateMs = 1000;
const shortestStepMs = 100;

const str = (value: unknown): string => (typeof value === 'string' ? value : '');
const parts = (path: string): string[] => path.split(/[\\/]/).filter(Boolean);
const lastTwo = (path: string): string => parts(path).slice(-2).join('/');
const memoryPath = /[\\/]\.claude[\\/]projects[\\/][^\\/]+[\\/]memory[\\/]/;
const words = (name: string): string => name.replace(/_/g, ' ');

function hostOf(url: string): string {
  const [, scheme = '', rest = ''] = /^(?:([a-z][a-z0-9+.-]*):\/\/)?(.*)$/is.exec(url) ?? [];
  return ((rest.split(/[/?#]/)[0] ?? '').split('@').pop() ?? '').slice(0, 40) || scheme;
}

const fileWords = new Set(['cat', 'head', 'tail', 'sed', 'grep', 'rg', 'find', 'ls', 'wc', 'cp', 'mv', 'mkdir', 'touch', 'diff', 'cmp', 'sort', 'uniq', 'cut', 'tr', 'awk', 'tee', 'stat', 'file', 'du', 'tree', 'ln', 'basename', 'dirname', 'realpath', 'jq']);
const neutralWords = new Set(['echo', 'printf', 'cd', 'export', 'true', 'set', 'pwd', 'sleep', 'which', 'test', '[']);
const netWords = new Set(['curl', 'wget', 'gh', 'ssh', 'scp', 'ping', 'dig', 'nslookup']);
const netGit = new Set(['push', 'pull', 'fetch', 'clone', 'ls-remote']);

function segments(command: string): string[][] {
  return command
    .split(/&&|\|\||;|\||\n/)
    .map((part) => part.trim().split(/\s+/).filter(Boolean))
    .map((list) => {
      let at = 0;
      while (at < list.length && /^[A-Za-z_]\w*=/.test(list[at] ?? '')) at++;
      return list.slice(at);
    })
    .filter((list) => list.length > 0);
}

const base = (word = ''): string => parts(word.replace(/["']/g, '')).pop() ?? word;

function classifyBash(command: string, description: string): Classified {
  const lines = segments(command);
  const label = description.trim() || base(lines[0]?.[0] ?? 'shell');
  if (lines.some((list) => netWords.has(base(list[0])) || (base(list[0]) === 'git' && netGit.has(list[1] ?? '')))) return { station: 'web', label };
  const real = lines.filter((list) => !neutralWords.has(base(list[0])));
  if (real.length > 0 && real.every((list) => fileWords.has(base(list[0])))) return { station: memoryPath.test(command) ? 'memory' : 'files', label };
  return { station: 'shell', label };
}

export function classify(tool: string, input: Record<string, unknown>): Classified {
  switch (tool) {
    case 'Read':
    case 'Write':
    case 'Edit':
    case 'NotebookEdit': {
      const path = str(input.file_path) || str(input.notebook_path);
      return { station: memoryPath.test(path) ? 'memory' : 'files', label: lastTwo(path) || tool };
    }
    case 'Grep':
    case 'Glob':
      return { station: 'files', label: tool };
    case 'Bash':
    case 'PowerShell':
      return classifyBash(str(input.command), str(input.description));
    case 'WebFetch':
      return { station: 'web', label: hostOf(str(input.url)) };
    case 'WebSearch':
      return { station: 'web', label: 'web search' };
    case 'Artifact':
      return { station: 'web', label: 'artifact' };
    case 'Agent':
    case 'Task':
      return { station: 'agents', label: str(input.description) || 'subagent' };
    case 'Workflow':
      return { station: 'agents', label: 'workflow' };
    case 'SendMessage':
    case 'TaskStop':
      return { station: 'agents', label: tool };
    case 'Skill':
      return { station: 'skills', label: str(input.skill) || 'skill' };
    case 'ToolSearch':
      return { station: 'skills', label: 'loading tools' };
    case 'TodoWrite':
    case 'TaskCreate':
    case 'TaskUpdate':
    case 'TaskGet':
    case 'TaskList':
      return { station: 'model', label: 'task list' };
    case 'EnterPlanMode':
      return { station: 'model', label: 'plan mode' };
    case 'ExitPlanMode':
      return { station: 'you', label: 'plan for you' };
    case 'AskUserQuestion':
      return { station: 'you', label: 'question for you' };
    case 'SendUserFile':
      return { station: 'you', label: 'file for you' };
  }
  const mcp = /^mcp__([^_].*?)__(.+)$/.exec(tool);
  if (mcp === null) return { station: 'shell', label: tool };
  const [, server = '', name = ''] = mcp;
  if (server === 'memory') {
    const id = typeof input.id === 'number' || typeof input.id === 'string' ? ` #${input.id}` : '';
    return { station: 'memory', label: words(name) + id };
  }
  if (server === 'Claude_Browser' || server === 'claude-in-chrome') {
    const url = str(input.url);
    return { station: 'browser', label: url !== '' && /^[a-z]+:/i.test(url) ? hostOf(url) : words(name) };
  }
  if (server === 'terminal') return { station: 'shell', label: words(name) };
  if (server === 'visualize' || server.startsWith('ccd_')) return { station: 'you', label: words(name) };
  if (server === 'plugin-authoring') return { station: 'skills', label: words(name) };
  return { station: 'web', label: `${server}: ${words(name)}` };
}

type Stream = { step: number; model: string | null; message: string | null; open: Entry | null; answered: string | null };

export type BoardState = { board: Board; calls: Map<string, { entry: Entry; tool: string }>; streams: Map<string, Stream>; stops: Map<string, number>; seen: Map<string, number>; time: number };

export function newBoard(): BoardState {
  return { board: { entries: [], counts: {}, faults: {}, agents: [] }, calls: new Map(), streams: new Map(), stops: new Map(), seen: new Map(), time: 0 };
}

const isFault = (status: Entry['status']): boolean => status === 'err' || status === 'block';
const denied = /doesn't want to proceed|was rejected|denied|blocked/i;
const hookTypes: Record<string, { label: string; status: Entry['status'] }> = {
  hook_additional_context: { label: 'added context', status: 'ok' },
  hook_blocking_error: { label: 'hook refused', status: 'block' },
  hook_stopped_continuation: { label: 'hook stopped the turn', status: 'block' },
  hook_non_blocking_error: { label: 'hook error', status: 'err' },
  hook_error_during_execution: { label: 'hook error', status: 'err' },
  hook_cancelled: { label: 'hook cancelled', status: 'err' },
};

function fault(board: Board, station: StationId): void {
  if (station !== 'you') board.faults[station] = (board.faults[station] ?? 0) + 1;
}

function add(state: BoardState, entry: Entry, counted = true): Entry {
  const { board } = state;
  board.entries.push(entry);
  if (board.entries.length > keep) board.entries.splice(0, board.entries.length - keep);
  if (counted) board.counts[entry.station] = (board.counts[entry.station] ?? 0) + 1;
  if (isFault(entry.status)) fault(board, entry.station);
  return entry;
}

function finish(state: BoardState, entry: Entry, status: Entry['status'], time: number): void {
  if (entry.status !== 'run') return;
  entry.status = status;
  entry.endedAt = Math.max(time, entry.startedAt);
  if (isFault(status)) fault(state.board, entry.station);
}

function settle(state: BoardState, time: number, match: (entry: Entry) => boolean): void {
  for (const entry of state.board.entries) if (entry.status === 'run' && match(entry)) finish(state, entry, 'ok', time);
  for (const call of state.calls.values()) if (call.entry.status === 'run' && match(call.entry)) finish(state, call.entry, 'ok', time);
  for (const [id, call] of state.calls) if (call.entry.status !== 'run') state.calls.delete(id);
  for (const stream of state.streams.values()) if (stream.open?.status !== 'run') stream.open = null;
}

export function settleAll(state: BoardState, tasks = false): void {
  settle(state, state.time, (entry) => !tasks || entry.agentId === undefined);
  if (!tasks) state.board.agents = [];
}

function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  return Array.isArray(content) ? content.map((block: { text?: unknown }) => str(block?.text)).join('\n') : '';
}

const tagOf = (text: string, tag: string): string | null => new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(text)?.[1]?.trim() ?? null;

function stop(state: BoardState, agent: string, time: number): void {
  state.stops.set(agent, Math.max(state.stops.get(agent) ?? -Infinity, time));
  if ((state.seen.get(agent) ?? -Infinity) > time) return;
  state.board.agents = state.board.agents.filter((item) => item !== agent);
  settle(state, time, (entry) => entry.agentId === agent);
}

function noteStop(state: BoardState, text: string, time: number): void {
  const id = tagOf(text, 'task-id');
  const status = tagOf(text, 'status');
  if (id !== null && status !== null && status !== 'running') stop(state, id, time);
}

function applyQueue(state: BoardState, queue: readonly QueueOperation[] | undefined): void {
  for (const item of queue ?? []) {
    const time = item.timestamp === undefined ? Number.NaN : Date.parse(item.timestamp);
    if (item.operation === 'enqueue' && item.content !== undefined && !Number.isNaN(time)) noteStop(state, item.content, time);
  }
}

const stepLabel = (model: string | null, step: number, agent: string | undefined): string => [model === null ? null : shortModel(model), `step ${step}`, agent === undefined ? null : 'subagent'].filter((part) => part !== null).join(' · ');

export function applyLine(state: BoardState, line: Line, agent?: string): void {
  const { board } = state;
  const parsed = line.timestamp === undefined ? Number.NaN : Date.parse(line.timestamp);
  const before = state.time;
  const time = Number.isNaN(parsed) ? before : parsed;
  if (line.type === 'assistant' && line.kind === 'meta') return;
  state.time = time;
  const key = agent ?? '';
  const stream = state.streams.get(key) ?? { step: 0, model: null, message: null, open: null, answered: null };
  state.streams.set(key, stream);
  const from = agent === undefined ? 'core' : 'agents';
  const who = agent === undefined ? {} : { agentId: agent };
  const mine = (entry: Entry): boolean => entry.agentId === agent;
  const blocks = Array.isArray(line.content) ? line.content : [];
  if (agent !== undefined) state.seen.set(agent, Math.max(state.seen.get(agent) ?? -Infinity, time));
  if (agent !== undefined && !board.agents.includes(agent)) board.agents = [...board.agents, agent].slice(-crew);
  const startModel = (): void => {
    if (stream.open !== null) return;
    const label = stepLabel(agent === undefined ? null : stream.model, stream.step + 1, agent);
    stream.open = add(state, { id: `${line.uuid}:model`, station: 'model', label, from, startedAt: time, status: 'run', ...who }, false);
  };

  const cut = (at: number): void => {
    if (stream.open !== null) {
      const { open } = stream;
      if (at - open.startedAt < shortestStepMs) board.entries = board.entries.filter((entry) => entry !== open);
      else open.label = `${open.label} · interrupted`;
      stream.open = null;
    }
    settle(state, at, mine);
  };

  if (agent === undefined && (line.goesOn === true || (line.kind === 'prompt' && stream.open !== null))) cut(before);
  if (line.goesOn === true) startModel();
  if (line.kind === 'prompt' || line.kind === 'queued-prompt' || (line.kind === 'user' && agent !== undefined)) {
    if (agent === undefined) {
      board.faults = {};
      add(state, { id: `${line.uuid}:you`, station: 'you', label: 'new message', from: 'inbound', startedAt: time, endedAt: time, status: 'ok' });
    }
    startModel();
  } else if (line.kind === 'interrupt' && agent === undefined) {
    add(state, { id: `${line.uuid}:you`, station: 'you', label: 'turn interrupted', from: 'core', startedAt: time, endedAt: time, status: 'err' });
    cut(time);
  } else if (line.kind === 'reply') {
    const model = line.model !== undefined && line.model !== '<synthetic>' ? line.model : undefined;
    if (model !== undefined) stream.model = model;
    if (agent === undefined && model !== undefined && model !== board.model) {
      if (board.model !== undefined) {
        add(state, { id: `${line.uuid}:switch`, station: 'model', label: `${shortModel(board.model)} → ${shortModel(model)}`, from: 'core', startedAt: time, endedAt: time, status: 'ok', mark: 'switch' }, false);
        board.switchedAt = time;
      }
      board.model = model;
    }
    if (line.messageId !== undefined && line.messageId !== stream.message) {
      stream.message = line.messageId;
      stream.step++;
      const label = stepLabel(stream.model, stream.step, agent);
      if (stream.open === null) stream.open = add(state, { id: `${line.uuid}:model`, station: 'model', label, from, startedAt: time, status: 'run', ...who });
      else {
        stream.open.label = label;
        board.counts.model = (board.counts.model ?? 0) + 1;
      }
    }
    if (stream.open !== null && (line.stopReason != null || blocks.some((block) => block.type === 'tool_use'))) {
      finish(state, stream.open, 'ok', time);
      stream.open = null;
    }
    for (const block of blocks) {
      if (block.type !== 'tool_use' || typeof block.id !== 'string') continue;
      const tool = str(block.name);
      const input = typeof block.input === 'object' && block.input !== null ? (block.input as Record<string, unknown>) : {};
      const place = classify(tool, input);
      const entry = add(state, { id: block.id, ...place, from, startedAt: time, status: 'run', ...who }, place.station !== 'model');
      state.calls.set(block.id, { entry, tool });
    }
    const answered = line.messageId !== undefined && line.messageId === stream.answered;
    if ((line.stopReason === 'end_turn' || line.stopReason === 'stop_sequence') && !answered) {
      stream.answered = line.messageId ?? null;
      if (agent === undefined) add(state, { id: `${line.uuid}:done`, station: 'you', label: 'answer ready', from: 'core', startedAt: time, endedAt: time, status: 'ok', mark: 'done' });
      else board.agents = board.agents.filter((item) => item !== agent);
      settle(state, time, mine);
    }
  } else if (line.kind === 'api-error') {
    if (stream.open !== null) {
      stream.open.label = `${stream.open.label} · API error`;
      finish(state, stream.open, 'err', time);
    }
    stream.open = null;
  } else if (line.kind === 'tool-result') {
    for (const block of blocks) {
      const id = str(block.tool_use_id);
      const call = state.calls.get(id);
      if (block.type !== 'tool_result' || call === undefined) continue;
      state.calls.delete(id);
      const text = textOf(block.content);
      const status = block.is_error !== true ? 'ok' : line.refusedByUser === true || denied.test(text) ? 'block' : 'err';
      finish(state, call.entry, status, time);
      if (status === 'block' && /hook/i.test(text)) add(state, { id: `${id}:hook`, station: 'hooks', label: `stopped ${call.tool}`, from: 'core', startedAt: time, endedAt: time, status: 'block' });
    }
    if (![...state.calls.values()].some((call) => call.entry.status === 'run' && mine(call.entry))) startModel();
    const outcome = typeof line.toolUseResult === 'object' && line.toolUseResult !== null ? (line.toolUseResult as Record<string, unknown>) : {};
    if (typeof outcome.agentId === 'string' && outcome.status !== 'async_launched') stop(state, outcome.agentId, time);
  } else if (line.kind === 'task-notification' && agent === undefined) {
    noteStop(state, textOf(line.content), time);
  } else if (line.kind === 'compaction') {
    const took = line.compactMetadata?.durationMs;
    add(state, { id: `${line.uuid}:compact`, station: 'model', label: 'compacting context', from: 'core', startedAt: time - (typeof took === 'number' ? took : 0), endedAt: time, status: 'ok' });
  } else if (line.type === 'attachment' && line.attachmentType?.startsWith('hook_') === true) {
    const hook = hookTypes[line.attachmentType] ?? { label: 'hook ran', status: 'ok' };
    add(state, { id: `${line.uuid}:hook`, station: 'hooks', label: hook.label, from: 'core', startedAt: time, endedAt: time, status: hook.status, ...who });
  } else if (line.type === 'system' && line.subtype === 'stop_hook_summary') {
    add(state, { id: `${line.uuid}:hook`, station: 'hooks', label: 'stop hooks', from: 'core', startedAt: time, endedAt: time, status: 'ok' });
  }
  const stopped = agent === undefined ? undefined : state.stops.get(agent);
  if (agent !== undefined && stopped !== undefined && stopped + lateMs >= time) stop(state, agent, Math.max(stopped, time));
}

export function applyEvent(state: BoardState, event: LinesEvent): void {
  if (event.file.kind === 'transcript') applyQueue(state, event.queue);
  for (const line of event.lines) applyLine(state, line, event.file.kind === 'subagent' ? event.file.agentId : line.isSidechain === true ? line.agentId : undefined);
}

type BoardModel = Pick<SessionModel, 'lines' | 'subagents'> & { queue?: SessionModel['queue'] };

function* stepsOf(state: BoardState, model: BoardModel): Generator<void> {
  const timed = (lines: readonly Line[], agent: (line: Line) => string | undefined) => {
    let last = 0;
    return lines.map((line) => {
      const parsed = line.timestamp === undefined ? Number.NaN : Date.parse(line.timestamp);
      last = Number.isNaN(parsed) ? last : parsed;
      return { line, agent: agent(line), time: last };
    });
  };
  const all = [timed(model.lines, (line) => (line.isSidechain === true ? line.agentId : undefined)), ...model.subagents.map((sub) => timed(sub.lines, () => sub.agentId))].flat();
  applyQueue(state, model.queue);
  for (const item of all.sort((a, b) => a.time - b.time)) {
    applyLine(state, item.line, item.agent);
    yield;
  }
}

export function buildBoard(model: BoardModel): BoardState {
  const state = newBoard();
  for (const _step of stepsOf(state, model)) continue;
  return state;
}

export async function readBoard(model: BoardModel): Promise<BoardState> {
  const state = newBoard();
  await inSlices(stepsOf(state, model));
  return state;
}

export function boardOf(state: BoardState, context: number | null, model: string | null = null): Board {
  const { board } = state;
  return {
    ...board,
    entries: board.entries.map((entry) => (model !== null && entry.station === 'model' && entry.status === 'run' && entry.agentId === undefined && entry.label.startsWith('step ') ? { ...entry, label: `${shortModel(model)} · ${entry.label}` } : { ...entry })),
    counts: { ...board.counts },
    faults: { ...board.faults },
    agents: [...board.agents],
    ...(context === null ? {} : { context }),
  };
}
