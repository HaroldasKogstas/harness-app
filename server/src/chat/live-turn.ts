import type { ChatActivity, ChatLive, ChatRow, ChatToolCall, ChatTurn } from '@harness/protocol/chat';
import { toolSummary } from '@harness/protocol/tools';
import { deltaText } from '../output.ts';
import { activityOf } from './activity.ts';
import { retryOf, retryText } from './retry.ts';
import { listReads, listTools } from './task-list.ts';

const charsPerToken = 4;

const waitsForHook = new Set(['SessionStart', 'Setup', 'UserPromptSubmit', 'UserPromptExpansion', 'PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'PostToolBatch', 'PreCompact', 'Stop']);

type Call = { id: string; text: string; since: number };

export type LiveState = ChatLive & { doneTokens: number; messageTokens: number; messageChars: number; estimated: number; wait: number | null; calls: Call[]; block: ChatActivity | null; retries?: true; hooks?: Call[] };

type Raw = Readonly<Record<string, unknown>>;

const record = (value: unknown): Raw => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : {});
const num = (value: unknown): number | undefined => (typeof value === 'number' ? value : undefined);
const list = (value: unknown): Raw[] => (Array.isArray(value) ? value.map(record) : []);
const quiet = (name: string): boolean => listTools.has(name) || listReads.has(name);
const waitFrom = (since: number): ChatActivity => ({ text: 'Waiting for Claude', since });

export function startLive(now: number): LiveState {
  return { startedAt: now, outputTokens: 0, now: null, reply: '', toolSeconds: null, waiting: null, activity: waitFrom(now), doneTokens: 0, messageTokens: 0, messageChars: 0, estimated: 0, wait: now, calls: [], block: null };
}

export const joinLive = (now: number): LiveState => ({ ...startLive(now), activity: null, wait: null, joined: true });

export function liveOf(state: LiveState): ChatLive {
  const { doneTokens: _done, messageTokens: _message, messageChars: _chars, estimated: _estimated, wait: _wait, calls: _calls, block: _block, retries: _retries, hooks: _hooks, ...live } = state;
  return live;
}

const textsOf = (turn: ChatTurn): string => [...turn.work.flatMap((item) => (item.kind === 'note' ? [item.text] : [])), turn.reply].flatMap((text) => (text.trim() === '' ? [] : [text.trim()])).join('\n\n');

const shownFrom = ({ reply, partial }: ChatLive): string => `${partial === true ? '' : '\n\n'}${reply.trim()}`;

const holds = (texts: string, live: ChatLive): boolean => `\n\n${texts}\n\n`.includes(`${shownFrom(live)}\n\n`);

export function hasReply(rows: readonly ChatRow[], live: ChatLive): boolean {
  const turn = rows.findLast((row): row is ChatTurn => row.kind === 'turn' && textsOf(row) !== '');
  return live.reply.trim() === '' || (turn !== undefined && holds(textsOf(turn), live));
}

function sinceStart(rows: readonly ChatRow[], live: ChatLive): ChatLive {
  const last = rows.findLast((row) => row.kind === 'turn' || row.kind === 'prompt' || row.kind === 'command');
  if (last === undefined) return live;
  if (last.kind !== 'turn') return last.time === null ? live : { ...live, startedAt: Date.parse(last.time) };
  if (last.end !== null) return live;
  const call = last.work.findLast((item): item is ChatToolCall => item.kind === 'tool' && item.result === null && !item.error && !item.quiet);
  return {
    ...live,
    startedAt: last.started === null ? live.startedAt : Date.parse(last.started),
    outputTokens: Math.max(live.outputTokens, last.outputTokens ?? 0),
    activity: live.activity ?? (call?.activity === undefined ? null : { text: call.activity, since: call.time === null ? null : Date.parse(call.time) }),
  };
}

export function liveIn(rows: readonly ChatRow[], live: ChatLive): ChatLive {
  const { said, joined, partial, ...shown } = live;
  const reply = partial === true ? `…${live.reply}` : live.reply;
  const rest = { ...(joined === true ? sinceStart(rows, shown) : shown), reply };
  if (said === true) return hasReply(rows, live) ? { ...rest, reply: '' } : rest;
  const turn = rows.findLast((row) => row.kind === 'turn');
  const before = turn?.end === null ? turn.reply.trim() : '';
  if (before === '' || reply === '' || reply.startsWith(before)) return rest;
  return { ...rest, reply: `\n\n${before}`.endsWith(shownFrom(live)) ? before : `${before}\n\n${reply}` };
}

const ended = ({ said: _said, ...state }: LiveState): LiveState => (state.reply === '' ? state : { ...state, said: true });

function nextMessage(state: LiveState): LiveState {
  return { ...(state.said === true ? withText(state, '') : ended(state)), messageChars: 0, estimated: 0 };
}

function withText(state: LiveState, text: string): LiveState {
  if (state.said !== true) return { ...state, reply: state.reply + text };
  const { said: _said, partial: _partial, ...rest } = state;
  return { ...rest, reply: text };
}

function withActivity(state: LiveState, calls: Call[], block: ChatActivity | null): LiveState {
  const newest = calls.at(-1);
  const activity = newest === undefined ? (state.wait === null ? block : waitFrom(state.wait)) : { text: calls.length > 1 ? `${newest.text} +${calls.length - 1}` : newest.text, since: newest.since };
  return { ...state, calls, block, activity };
}

function cameIn(state: LiveState, type: string, at: number): LiveState {
  if (state.joined !== true || state.block !== null || state.calls.length > 0) return state;
  const next = withActivity(state, [], blockOf({ type }, at));
  return type === 'text' && state.reply === '' ? { ...next, partial: true } : next;
}

function goesOn({ retries, ...state }: LiveState): LiveState {
  return retries === true ? withActivity(state, state.calls, state.block) : state;
}

function withHooks({ hook: _hook, hooks: _hooks, ...state }: LiveState, hooks: Call[]): LiveState {
  const [first] = hooks;
  return first === undefined ? state : { ...state, hooks, hook: { text: first.text, since: first.since } };
}

const pastHooks = (state: LiveState): LiveState => (state.hooks === undefined ? state : withHooks(state, []));

function withTokens(state: LiveState, doneTokens: number, messageTokens: number): LiveState {
  return { ...state, doneTokens, messageTokens, outputTokens: doneTokens + messageTokens };
}

function blockOf(block: Raw, at: number): ChatActivity | null {
  if (block.type === 'thinking' || block.type === 'redacted_thinking') return { text: 'Thinking', since: at };
  if (block.type === 'text') return { text: 'Writing', since: at };
  if (block.type === 'tool_use' && !quiet(String(block.name ?? ''))) return { text: activityOf(String(block.name ?? ''), {}), since: at };
  return null;
}

function counted(state: LiveState): LiveState {
  return withTokens(state, state.doneTokens, Math.max(state.messageTokens, state.estimated + Math.round(state.messageChars / charsPerToken)));
}

function working(state: LiveState, at: number): LiveState {
  if (state.wait === null) return state;
  return withActivity({ ...state, wait: null }, state.calls, state.block === null ? null : { ...state.block, since: at });
}

function nextStream(state: LiveState, event: Raw, at: number): LiveState {
  if (event.type === 'message_start') return withTokens(nextMessage(pastHooks(state)), state.doneTokens, num(record(record(event.message).usage).output_tokens) ?? 0);
  if (event.type === 'message_delta') return withTokens(state, state.doneTokens, num(record(event.usage).output_tokens) ?? state.messageTokens);
  if (event.type === 'message_stop') return withActivity(withTokens({ ...state, messageChars: 0, estimated: 0 }, state.outputTokens, 0), state.calls, null);
  const block = record(event.content_block);
  if (event.type === 'content_block_start') {
    const next = withActivity(state, state.calls, blockOf(block, at) ?? state.block);
    if (block.type === 'tool_use') return { ...ended(next), now: toolSummary(String(block.name ?? ''), {}) };
    return block.type === 'text' && state.said !== true && state.reply !== '' ? withText(next, '\n\n') : next;
  }
  if (event.type !== 'content_block_delta') return state;
  const text = deltaText(event.delta);
  if (text.length === 0) return state;
  const type = record(event.delta).type;
  const next = counted({ ...cameIn(state, type === 'text_delta' ? 'text' : type === 'thinking_delta' ? 'thinking' : '', at), messageChars: state.messageChars + text.length });
  return working(type === 'text_delta' ? withText(next, text) : next, at);
}

export function nextLive(before: LiveState | null, message: unknown, cwd?: string, at = Date.now()): LiveState | null {
  const raw = record(message);
  if (before === null) return null;
  if (raw.type === 'result') return null;
  if (raw.type === 'system' && raw.subtype === 'api_retry') return { ...before, retries: true, activity: { text: retryText(retryOf(raw)), since: null } };
  if (raw.type === 'system' && raw.subtype === 'hook_started') {
    if (!waitsForHook.has(String(raw.hook_event))) return before;
    return withHooks(before, [...(before.hooks ?? []), { id: String(raw.hook_id), text: `Waiting for the hook ${String(raw.hook_name)}`, since: at }]);
  }
  if (raw.type === 'system' && raw.subtype === 'hook_response') return withHooks(before, (before.hooks ?? []).filter((hook) => hook.id !== raw.hook_id));
  const state = raw.type === 'stream_event' || raw.type === 'assistant' || raw.type === 'user' ? goesOn(before) : before;
  if (raw.parent_tool_use_id !== null && raw.parent_tool_use_id !== undefined) return state;
  if (raw.type === 'stream_event') return nextStream(state, record(raw.event), at);
  if (raw.type === 'system' && raw.subtype === 'thinking_tokens') {
    const tokens = num(raw.estimated_tokens_delta) ?? 0;
    return tokens > 0 ? working(counted({ ...cameIn(state, 'thinking', at), estimated: state.estimated + tokens }), at) : state;
  }
  if (raw.type === 'tool_progress') return { ...pastHooks(state), toolSeconds: num(raw.elapsed_time_seconds) ?? state.toolSeconds };
  if (raw.type === 'system' && raw.subtype === 'status') {
    const { compacting: _compacting, ...rest } = state;
    return raw.status === 'compacting' ? { ...rest, compacting: true } : rest;
  }
  const blocks = list(record(raw.message).content);
  const call = blocks.findLast((block) => block.type === 'tool_use');
  if (raw.type === 'assistant' && call !== undefined) {
    const known = new Set(state.calls.map((item) => item.id));
    const added = blocks.flatMap((block) => (block.type === 'tool_use' && !quiet(String(block.name ?? '')) && !known.has(String(block.id ?? '')) ? [{ id: String(block.id ?? ''), text: activityOf(String(block.name ?? ''), block.input, cwd), since: at }] : []));
    return withActivity({ ...ended(state), now: toolSummary(String(call.name ?? ''), call.input, cwd), toolSeconds: 0 }, [...state.calls, ...added], null);
  }
  if (raw.type === 'user' && blocks.some((block) => block.type === 'tool_result')) {
    const done = new Set(blocks.map((block) => String(block.tool_use_id ?? '')));
    return withActivity({ ...state, now: null, toolSeconds: null, wait: at }, state.calls.filter((item) => !done.has(item.id)), state.block);
  }
  return state;
}
