import type { ContentBlock, Subagent } from '@harness/extension-api';
import type { SubagentLane } from '@harness/protocol/chat';
import { perLines } from '../transcript/per-lines.ts';
import { callsOf } from '../transcript/rules.ts';
import { activityOf } from './activity.ts';

export type LaneCall = { input: Readonly<Record<string, unknown>>; meta: Readonly<Record<string, unknown>> | null; running: boolean; tokens: number | null; context: number | null; ended?: 'failed' | 'stopped' };

const num = (value: unknown): number | null => (typeof value === 'number' ? value : null);

const str = (value: unknown): string => (typeof value === 'string' ? value : '');

const usesOf = perLines((lines): ContentBlock[] => lines.flatMap((line) => (line.kind === 'reply' && Array.isArray(line.content) ? line.content.filter((block) => block.type === 'tool_use') : [])));

const openUseOf = perLines((lines) => {
  const answered = new Set(lines.flatMap((line) => callsOf(line, 'tool_result')));
  return usesOf(lines).findLast((use) => !answered.has(str(use.id)));
});

const spanOf = perLines((lines) => {
  const times = lines.flatMap((line) => (line.timestamp === undefined ? [] : [Date.parse(line.timestamp)])).filter((time) => !Number.isNaN(time));
  if (times.length === 0) return null;
  const since = times.reduce((a, b) => Math.min(a, b));
  return { since, ms: times.reduce((a, b) => Math.max(a, b)) - since };
});

export function laneOf(subagent: Subagent, call: LaneCall): SubagentLane {
  const uses = usesOf(subagent.lines);
  const open = openUseOf(subagent.lines);
  const span = spanOf(subagent.lines);
  return {
    agentId: subagent.agentId,
    type: subagent.agentType ?? (str(call.input.subagent_type) || null),
    name: str(call.input.description) || subagent.description || subagent.agentType || 'Subagent',
    uses: num(call.meta?.totalToolUseCount) ?? uses.length,
    tokens: call.tokens,
    context: call.context,
    ms: num(call.meta?.totalDurationMs) ?? span?.ms ?? null,
    running: call.running,
    now: !call.running ? null : open === undefined ? 'Thinking' : activityOf(str(open.name), open.input, subagent.lines.at(-1)?.cwd),
    ...(call.running && span !== null ? { since: span.since } : {}),
    ...(call.ended === undefined ? {} : { ended: call.ended }),
  };
}
