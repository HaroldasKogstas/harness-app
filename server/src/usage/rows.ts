import { createHash } from 'node:crypto';
import fs from 'node:fs';
import type { LinesEvent, TranscriptFile } from '@harness/extension-api';
import { isPingLine } from '../transcript/rules.ts';

type Raw = Readonly<Record<string, unknown>>;
type Line = LinesEvent['lines'][number];

export type ReplyRow = {
  messageId: string;
  sessionId: string;
  agentId: string | null;
  agentType: string | null;
  time: number | null;
  model: string | null;
  effort: string | null;
  speed: string | null;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite5m: number;
  cacheWrite1h: number;
  webSearches: number;
};

export type TurnOp =
  | { type: 'start'; uuid: string; sessionId: string; time: number }
  | { type: 'end' | 'touch'; sessionId: string; time: number }
  | { type: 'duration'; uuid: string; sessionId: string; start: number; end: number };

export type LineRows = {
  replies: ReplyRow[];
  toolCalls: Array<{ toolUseId: string; messageId: string; name: string }>;
  changedLines: Array<{ toolUseId: string; added: number; removed: number }>;
  prompts: Array<{ uuid: string; sessionId: string; time: number | null; words: number; chars: number }>;
  texts: Array<{ messageId: string; key: string; sessionId: string; time: number | null; words: number; chars: number }>;
  compactions: Array<{ uuid: string; sessionId: string; time: number | null; trigger: string | null }>;
  apiErrors: Array<{ uuid: string; sessionId: string; time: number | null; error: string | null; limitHit: boolean; limit: string | null; resetsAt: number | null }>;
  turns: TurnOp[];
};

const turnStarts = new Set(['prompt', 'command', 'task-notification', 'peer', 'cross-session', 'scheduled', 'auto-continuation', 'coordinator', 'user']);

function turnOp(line: Line, sessionId: string, time: number, command: boolean): TurnOp | null {
  if (line.kind === 'turn-duration') return line.durationMs === undefined ? null : { type: 'duration', uuid: line.uuid, sessionId, start: time - line.durationMs, end: time };
  if (line.entrypoint === 'cli') return null;
  if (turnStarts.has(line.kind)) return { type: 'start', uuid: line.uuid, sessionId, time };
  const end =
    (line.kind === 'reply' && (line.stopReason === 'end_turn' || line.stopReason === 'stop_sequence')) || line.kind === 'api-error' || line.kind === 'interrupt' || (command && line.kind === 'command-output');
  return { type: end ? 'end' : 'touch', sessionId, time };
}

export const idleGapMs = 2 * 60 * 60 * 1000;

function addTurnOp(turns: TurnOp[], op: TurnOp): void {
  const last = turns.at(-1);
  if (op.type === 'touch' && last?.type === 'touch' && op.time - last.time < idleGapMs) turns[turns.length - 1] = op;
  else turns.push(op);
}

export const obj = (value: unknown): Raw | undefined => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : undefined);
const count = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
export const textOrNull = (value: unknown): string | null => (typeof value === 'string' ? value : null);

export function countText(text: string): { words: number; chars: number } {
  return { words: text.match(/\S+/g)?.length ?? 0, chars: [...text].length };
}

export function textsOf(content: unknown): string[] {
  if (typeof content === 'string') return [content];
  if (!Array.isArray(content)) return [];
  return content.flatMap((block: unknown) => {
    const text = obj(block);
    return text?.type === 'text' && typeof text.text === 'string' ? [text.text] : [];
  });
}

export const wordsRule = 3;

const systemText = /\s*<system-reminder>[\s\S]*?<\/system-reminder>\s*/g;

export function promptWords(content: unknown): { words: number; chars: number } {
  const counts = textsOf(content).flatMap((text) => text.split(systemText).map(countText));
  return { words: counts.reduce((sum, item) => sum + item.words, 0), chars: counts.reduce((sum, item) => sum + item.chars, 0) };
}

const commandName = /<command-name>([\s\S]*?)<\/command-name>/;
const commandArgs = /<command-args>([\s\S]*?)<\/command-args>/;

export function commandWords(content: unknown): { words: number; chars: number } {
  const text = textsOf(content).join('\n');
  const name = commandName.exec(text)?.[1]?.trim() ?? '';
  const args = commandArgs.exec(text)?.[1]?.trim() ?? '';
  return countText(args === '' ? name : `${name} ${args}`);
}

function timeOf(line: Line): number | null {
  const time = Date.parse(line.timestamp ?? '');
  return Number.isFinite(time) ? time : null;
}

export function readAgentType(subagentFile: string): string | null {
  try {
    return textOrNull(obj(JSON.parse(fs.readFileSync(subagentFile.replace(/\.jsonl$/, '.meta.json'), 'utf8')))?.agentType);
  } catch {
    return null;
  }
}

function lineCount(content: unknown): number {
  if (typeof content !== 'string' || content === '') return 0;
  return content.split('\n').length - (content.endsWith('\n') ? 1 : 0);
}

export function changedLines(result: Raw): [number, number] {
  if (result.type === 'create') return [lineCount(result.content), 0];
  let added = 0;
  let removed = 0;
  for (const hunk of Array.isArray(result.structuredPatch) ? result.structuredPatch : []) {
    const lines: unknown = obj(hunk)?.lines;
    for (const text of Array.isArray(lines) ? lines : []) {
      if (typeof text !== 'string') continue;
      if (text.startsWith('+')) added++;
      else if (text.startsWith('-')) removed++;
    }
  }
  return [added, removed];
}

function cacheWrites(usage: Raw): [number, number] {
  const split = obj(usage.cache_creation);
  if (split === undefined) return [count(usage.cache_creation_input_tokens), 0];
  return [count(split.ephemeral_5m_input_tokens), count(split.ephemeral_1h_input_tokens)];
}

const pingLines = new Set<string>();

function pingLine(line: Line): boolean {
  if (line.isSidechain === true) return false;
  if (line.kind === 'prompt' || line.kind === 'user' || line.kind === 'queued-prompt' || line.kind === 'command') {
    if (!isPingLine(line)) return false;
  } else if (line.parent == null || !pingLines.has(line.parent)) return false;
  if (pingLines.size > 10_000) pingLines.clear();
  pingLines.add(line.uuid);
  return true;
}

export function rowsOf(lines: readonly Line[], file: TranscriptFile, agentType: string | null): LineRows {
  const rows: LineRows = { replies: [], toolCalls: [], changedLines: [], prompts: [], texts: [], compactions: [], apiErrors: [], turns: [] };
  const { sessionId } = file;
  let command = false;
  let output: { time: number } | undefined;
  for (const line of lines) {
    if (line.forkedFrom !== undefined) continue;
    const ping = pingLine(line);
    const time = timeOf(line);
    const op = file.kind === 'transcript' && time !== null ? turnOp(line, sessionId, time, command) : null;
    if (op !== null && output !== undefined && time !== null && line.kind === 'command-output') {
      output.time = time;
    } else if (op !== null) {
      addTurnOp(rows.turns, op);
      if (op.type === 'start') {
        command = line.kind === 'command';
        output = undefined;
      } else if (op.type === 'end') {
        output = command && line.kind === 'command-output' ? op : undefined;
        command = false;
      }
    }
    if (line.kind === 'reply' && line.messageId !== undefined && line.model !== '<synthetic>') {
      const messageId = line.messageId;
      for (const block of Array.isArray(line.content) ? line.content : []) {
        if (block.type === 'tool_use' && typeof block.id === 'string') rows.toolCalls.push({ toolUseId: block.id, messageId, name: textOrNull(block.name) ?? '' });
      }
      if (file.kind === 'transcript' && line.isSidechain !== true && !ping) {
        for (const value of textsOf(line.content)) rows.texts.push({ messageId, key: createHash('sha1').update(value).digest('hex').slice(0, 16), sessionId, time: timeOf(line), ...countText(value) });
      }
      const usage = line.usage ?? {};
      const [cacheWrite5m, cacheWrite1h] = cacheWrites(usage);
      const subagent = file.kind === 'subagent';
      rows.replies.push({
        messageId,
        sessionId,
        agentId: subagent ? (file.agentId ?? null) : null,
        agentType: subagent ? agentType : null,
        time: timeOf(line),
        model: line.model ?? null,
        effort: line.effort ?? null,
        speed: textOrNull(usage.speed),
        input: count(usage.input_tokens),
        output: count(usage.output_tokens),
        cacheRead: count(usage.cache_read_input_tokens),
        cacheWrite5m,
        cacheWrite1h,
        webSearches: count(obj(usage.server_tool_use)?.web_search_requests),
      });
    } else if (line.kind === 'tool-result' && line.toolUseResult !== undefined && (line.toolName === 'Edit' || line.toolName === 'Write')) {
      const toolUseId = Array.isArray(line.content) ? line.content.find((block) => block.type === 'tool_result')?.tool_use_id : undefined;
      const [added, removed] = changedLines(line.toolUseResult);
      if (typeof toolUseId === 'string') rows.changedLines.push({ toolUseId, added, removed });
    } else if ((line.kind === 'prompt' || line.kind === 'queued-prompt') && file.kind === 'transcript' && !ping) {
      rows.prompts.push({ uuid: line.uuid, sessionId, time: timeOf(line), ...promptWords(line.content) });
    } else if (line.kind === 'command' && file.kind === 'transcript' && !ping) {
      rows.prompts.push({ uuid: `command:${line.uuid}`, sessionId, time: timeOf(line), ...commandWords(line.content) });
    } else if (line.kind === 'compaction') {
      rows.compactions.push({ uuid: line.uuid, sessionId, time: timeOf(line), trigger: textOrNull(line.compactMetadata?.trigger) });
    } else if (line.kind === 'api-error') {
      const resetsAt = line.quotaLimits?.resetsAt;
      rows.apiErrors.push({
        uuid: line.uuid,
        sessionId,
        time: timeOf(line),
        error: textOrNull(line.error),
        limitHit: line.quotaLimits?.status === 'rejected',
        limit: textOrNull(line.quotaLimits?.rateLimitType),
        resetsAt: typeof resetsAt === 'number' ? resetsAt * 1000 : null,
      });
    }
  }
  return rows;
}
