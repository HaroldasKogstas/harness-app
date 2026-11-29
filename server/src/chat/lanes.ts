import type { ContentBlock, Subagent, TranscriptLine } from '@harness/extension-api';
import type { SubagentLane } from '@harness/protocol/chat';
import { toolLine } from '@harness/protocol/tools';

export type LaneCall = { input: Readonly<Record<string, unknown>>; meta: Readonly<Record<string, unknown>> | null; running: boolean };

const num = (value: unknown): number | null => (typeof value === 'number' ? value : null);

const str = (value: unknown): string => (typeof value === 'string' ? value : '');

const usesOf = (lines: readonly TranscriptLine[]): ContentBlock[] =>
  lines.flatMap((line) => (line.kind === 'reply' && Array.isArray(line.content) ? line.content.filter((block) => block.type === 'tool_use') : []));

function tokensOf(lines: readonly TranscriptLine[]): number | null {
  const usage = lines.findLast((line) => line.kind === 'reply' && line.usage !== undefined)?.usage;
  if (usage === undefined) return null;
  return ['input_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens', 'output_tokens'].reduce((sum, key) => sum + (num(usage[key]) ?? 0), 0);
}

function msOf(lines: readonly TranscriptLine[]): number | null {
  const times = lines.flatMap((line) => (line.timestamp === undefined ? [] : [Date.parse(line.timestamp)])).filter((time) => !Number.isNaN(time));
  return times.length === 0 ? null : times.reduce((a, b) => Math.max(a, b)) - times.reduce((a, b) => Math.min(a, b));
}

export function laneOf(subagent: Subagent, call: LaneCall): SubagentLane {
  const uses = usesOf(subagent.lines);
  const last = uses.at(-1);
  const now = call.running && last !== undefined ? toolLine(str(last.name), last.input, subagent.lines.at(-1)?.cwd) : null;
  return {
    agentId: subagent.agentId,
    type: subagent.agentType ?? (str(call.input.subagent_type) || null),
    name: str(call.input.description) || subagent.description || subagent.agentType || 'Subagent',
    uses: num(call.meta?.totalToolUseCount) ?? uses.length,
    tokens: num(call.meta?.totalTokens) ?? tokensOf(subagent.lines),
    ms: num(call.meta?.totalDurationMs) ?? msOf(subagent.lines),
    running: call.running,
    now: now === null ? null : `${now.label} ${now.argument}`.trim(),
  };
}
