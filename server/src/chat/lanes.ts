import type { ContentBlock, Subagent, TranscriptLine } from '@harness/extension-api';
import type { SubagentLane } from '@harness/protocol/chat';
import { toolLine } from '@harness/protocol/tools';

export type LaneCall = { input: Readonly<Record<string, unknown>>; meta: Readonly<Record<string, unknown>> | null; running: boolean; tokens: number | null; context: number | null };

const num = (value: unknown): number | null => (typeof value === 'number' ? value : null);

const str = (value: unknown): string => (typeof value === 'string' ? value : '');

const usesOf = (lines: readonly TranscriptLine[]): ContentBlock[] =>
  lines.flatMap((line) => (line.kind === 'reply' && Array.isArray(line.content) ? line.content.filter((block) => block.type === 'tool_use') : []));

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
    tokens: call.tokens,
    context: call.context,
    ms: num(call.meta?.totalDurationMs) ?? msOf(subagent.lines),
    running: call.running,
    now: now === null ? null : `${now.label} ${now.argument}`.trim(),
  };
}
