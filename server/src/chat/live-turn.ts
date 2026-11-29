import type { ChatActivity, ChatLive } from '@harness/protocol/chat';
import { toolSummary } from '@harness/protocol/tools';
import { deltaText } from '../output.ts';
import { activityOf } from './activity.ts';
import { listReads, listTools } from './task-list.ts';

const charsPerToken = 4;

type Call = { id: string; text: string; since: number };

export type LiveState = ChatLive & { doneTokens: number; messageTokens: number; messageChars: number; estimated: number; wait: number | null; calls: Call[]; block: ChatActivity | null };

type Raw = Readonly<Record<string, unknown>>;

const record = (value: unknown): Raw => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : {});
const num = (value: unknown): number | undefined => (typeof value === 'number' ? value : undefined);
const list = (value: unknown): Raw[] => (Array.isArray(value) ? value.map(record) : []);
const quiet = (name: string): boolean => listTools.has(name) || listReads.has(name);

export function startLive(now: number): LiveState {
  return { startedAt: now, outputTokens: 0, now: null, reply: '', toolSeconds: null, waiting: null, activity: null, doneTokens: 0, messageTokens: 0, messageChars: 0, estimated: 0, wait: now, calls: [], block: null };
}

export function liveOf(state: LiveState): ChatLive {
  const { doneTokens: _done, messageTokens: _message, messageChars: _chars, estimated: _estimated, wait: _wait, calls: _calls, block: _block, ...live } = state;
  return live;
}

function withActivity(state: LiveState, calls: Call[], block: ChatActivity | null): LiveState {
  const newest = calls.at(-1);
  const activity = newest === undefined ? (block === null || state.wait === null ? block : { text: 'Waiting', since: state.wait }) : { text: calls.length > 1 ? `${newest.text} +${calls.length - 1}` : newest.text, since: newest.since };
  return { ...state, calls, block, activity };
}

function withTokens(state: LiveState, doneTokens: number, messageTokens: number): LiveState {
  return { ...state, doneTokens, messageTokens, outputTokens: doneTokens + messageTokens };
}

function blockOf(block: Raw, at: number): ChatActivity | null {
  if (block.type === 'thinking' || block.type === 'redacted_thinking') return { text: 'Thinking', since: at };
  if (block.type === 'text') return { text: 'Writing', since: at };
  if (block.type === 'tool_use' && !quiet(String(block.name ?? ''))) return { text: String(block.name ?? ''), since: at };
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
  if (event.type === 'message_start') return withTokens({ ...state, messageChars: 0, estimated: 0 }, state.doneTokens, num(record(record(event.message).usage).output_tokens) ?? 0);
  if (event.type === 'message_delta') return withTokens(state, state.doneTokens, num(record(event.usage).output_tokens) ?? state.messageTokens);
  if (event.type === 'message_stop') return withActivity(withTokens({ ...state, messageChars: 0, estimated: 0 }, state.outputTokens, 0), state.calls, null);
  if (event.type === 'content_block_stop') return withActivity(state, state.calls, null);
  const block = record(event.content_block);
  if (event.type === 'content_block_start') {
    const next = withActivity(state, state.calls, blockOf(block, at));
    return block.type === 'tool_use' ? { ...next, reply: '', now: toolSummary(String(block.name ?? ''), {}) } : next;
  }
  if (event.type !== 'content_block_delta') return state;
  const text = deltaText(event.delta);
  if (text.length === 0) return state;
  const next = counted({ ...state, messageChars: state.messageChars + text.length });
  return working(record(event.delta).type === 'text_delta' ? { ...next, reply: state.reply + text } : next, at);
}

export function nextLive(state: LiveState | null, message: unknown, cwd?: string, at = Date.now()): LiveState | null {
  const raw = record(message);
  if (state === null) return null;
  if (raw.type === 'result') return null;
  if (raw.parent_tool_use_id !== null && raw.parent_tool_use_id !== undefined) return state;
  if (raw.type === 'stream_event') return nextStream(state, record(raw.event), at);
  if (raw.type === 'system' && raw.subtype === 'thinking_tokens') {
    const tokens = num(raw.estimated_tokens_delta) ?? 0;
    return tokens > 0 ? working(counted({ ...state, estimated: state.estimated + tokens }), at) : state;
  }
  if (raw.type === 'tool_progress') return { ...state, toolSeconds: num(raw.elapsed_time_seconds) ?? state.toolSeconds };
  if (raw.type === 'system' && raw.subtype === 'status') {
    const { compacting: _compacting, ...rest } = state;
    return raw.status === 'compacting' ? { ...rest, compacting: true } : rest;
  }
  const blocks = list(record(raw.message).content);
  const call = blocks.findLast((block) => block.type === 'tool_use');
  if (raw.type === 'assistant' && call !== undefined) {
    const known = new Set(state.calls.map((item) => item.id));
    const added = blocks.flatMap((block) => (block.type === 'tool_use' && !quiet(String(block.name ?? '')) && !known.has(String(block.id ?? '')) ? [{ id: String(block.id ?? ''), text: activityOf(String(block.name ?? ''), block.input, cwd), since: at }] : []));
    return withActivity({ ...state, reply: '', now: toolSummary(String(call.name ?? ''), call.input, cwd), toolSeconds: 0 }, [...state.calls, ...added], null);
  }
  if (raw.type === 'user' && blocks.some((block) => block.type === 'tool_result')) {
    const done = new Set(blocks.map((block) => String(block.tool_use_id ?? '')));
    return withActivity({ ...state, now: null, toolSeconds: null, wait: at }, state.calls.filter((item) => !done.has(item.id)), state.block);
  }
  return state;
}
