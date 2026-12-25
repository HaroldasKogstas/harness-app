import type { ContentBlock, Subagent, TranscriptLine } from '@harness/extension-api';
import type { TurnAgent, TurnAgentState, WorkTokens } from '@harness/protocol/chat';
import { perLines } from '../transcript/per-lines.ts';
import { toolErrorOf } from './tool-errors.ts';

export type Notified = { uuid: string; status: string | null; tokens: number | null; uses: number | null; ms: number | null };

export type AgentCall = {
  id: string;
  tool: string;
  input: Readonly<Record<string, unknown>>;
  time: string | null;
  result: { error: boolean; text: string; meta: Readonly<Record<string, unknown>> | null } | undefined;
  notified: Notified | undefined;
  family: readonly Subagent[];
  running: boolean;
};

const num = (value: unknown): number | null => (typeof value === 'number' ? value : null);

const str = (value: unknown): string => (typeof value === 'string' ? value : '');

const tagOf = (text: string, name: string): string | undefined => new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(text)?.[1]?.trim();

const intOf = (text: string | undefined): number | null => (text === undefined || !/^\d+$/.test(text) ? null : Number(text));

export function notifiedOf(uuid: string, text: string): Notified & { toolUseId: string } {
  const usage = tagOf(text, 'usage') ?? '';
  return {
    uuid,
    toolUseId: tagOf(text, 'tool-use-id') ?? '',
    status: tagOf(text, 'status') ?? null,
    tokens: intOf(tagOf(usage, 'subagent_tokens') ?? tagOf(usage, 'total_tokens')),
    uses: intOf(tagOf(usage, 'tool_uses')),
    ms: intOf(tagOf(usage, 'duration_ms')),
  };
}

function perMessage(lines: readonly TranscriptLine[], key: string): number | null {
  const counts = new Map<string, number>();
  for (const line of lines) {
    const count = line.usage?.[key];
    if (line.kind === 'reply' && line.messageId !== undefined && typeof count === 'number') counts.set(line.messageId, Math.max(count, counts.get(line.messageId) ?? 0));
  }
  return counts.size === 0 ? null : [...counts.values()].reduce((sum, count) => sum + count, 0);
}

export const outputTokensOf = perLines((lines) => perMessage(lines.filter((line) => line.stopReason !== null && line.model !== '<synthetic>'), 'output_tokens'));

export const cacheReadsOf = perLines((lines) => perMessage(lines, 'cache_read_input_tokens'));

const sumOf = (counts: ReadonlyArray<number | null>): number | null => (counts.every((count) => count === null) ? null : counts.reduce<number>((sum, count) => sum + (count ?? 0), 0));

const msOf = perLines((lines) => {
  const times = lines.flatMap((line) => (line.timestamp === undefined ? [] : [Date.parse(line.timestamp)])).filter((time) => !Number.isNaN(time));
  return times.length < 2 ? null : times.reduce((a, b) => Math.max(a, b)) - times.reduce((a, b) => Math.min(a, b));
});

function contextOf(lines: readonly TranscriptLine[]): number | null {
  const usage = lines.findLast((line) => line.kind === 'reply' && line.usage !== undefined)?.usage;
  if (usage === undefined) return null;
  return ['input_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens', 'output_tokens'].reduce((sum, key) => sum + (num(usage[key]) ?? 0), 0);
}

const usesOf = perLines((lines) => lines.reduce((sum, line) => sum + (line.kind === 'reply' && Array.isArray(line.content) ? line.content.filter((block: ContentBlock) => block.type === 'tool_use').length : 0), 0));

function stateOf(call: AgentCall): TurnAgentState {
  if (call.running) return 'running';
  const status = call.notified?.status ?? null;
  if (call.result?.meta?.status === 'async_launched' || status !== null) return status === 'completed' ? 'done' : status === 'failed' ? 'failed' : 'stopped';
  if (call.result === undefined) return 'stopped';
  if (call.result.error) return /interrupt/i.test(call.result.text) || toolErrorOf(call.result.text).kind !== 'error' ? 'stopped' : 'failed';
  return 'done';
}

export function turnAgentOf(call: AgentCall): TurnAgent {
  const meta = call.result?.meta ?? null;
  const own = call.family[0];
  const lines = own?.lines ?? [];
  const model = lines.findLast((line) => line.kind === 'reply' && line.model !== undefined && line.model !== '' && line.model !== '<synthetic>')?.model;
  const asked = str(call.input.model);
  return {
    id: call.id,
    name: str(call.input.description) || own?.description || str(meta?.description) || own?.agentType || call.tool,
    type: str(call.input.subagent_type) || own?.agentType || str(meta?.agentType) || null,
    model: model ?? (str(meta?.resolvedModel) || (asked === '' || asked === 'inherit' ? null : asked)),
    started: call.time,
    ms: num(meta?.totalDurationMs) ?? call.notified?.ms ?? msOf(lines),
    tokens: own === undefined ? null : sumOf(call.family.map((agent) => outputTokensOf(agent.lines))),
    context: num(meta?.totalTokens) ?? call.notified?.tokens ?? contextOf(lines),
    uses: num(meta?.totalToolUseCount) ?? call.notified?.uses ?? (own === undefined ? null : usesOf(lines)),
    state: stateOf(call),
  };
}

export function workTokensOf(main: readonly TranscriptLine[], agents: readonly TurnAgent[], families: ReadonlyArray<readonly Subagent[]>): WorkTokens {
  const mainTokens = outputTokensOf(main);
  const subagents = sumOf(agents.map((agent) => agent.tokens));
  return {
    total: sumOf([mainTokens, subagents]),
    main: mainTokens,
    subagents,
    cacheReads: sumOf([cacheReadsOf(main), ...families.flatMap((family) => family.map((agent) => cacheReadsOf(agent.lines)))]),
  };
}
