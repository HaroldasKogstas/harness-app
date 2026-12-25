import type { ContentBlock, TranscriptLine } from '@harness/extension-api';
import type { SearchKind } from '@harness/protocol/search';
import { withoutReminders } from '../prompts/merge.ts';

export type IndexRow = { uuid: string | null; block: number; kind: SearchKind; text: string };

type Block = { block: number; text: string };

const commandName = /<command-name>([\s\S]*?)<\/command-name>/;
const commandArgs = /<command-args>([\s\S]*?)<\/command-args>/;
const toolCallKeys = ['command', 'file_path', 'path', 'pattern', 'url', 'query', 'description', 'prompt', 'skill', 'subject', 'title', 'name'];
const rowSize = 100_000;
const outputLimit = 2_000;
const outputHead = 1_500;
const outputTail = 500;

const str = (value: unknown): string => (typeof value === 'string' ? value : '');

const nonBlank = (text: string): boolean => text.trim() !== '';

function toolOutputText(content: unknown): string {
  const text = Array.isArray(content) ? content.filter((item) => item?.type === 'text').map((item) => str(item.text)).join('\n') : str(content);
  return text.length > outputLimit ? `${text.slice(0, outputHead)}\n${text.slice(-outputTail)}` : text;
}

function toolCallText(input: unknown): string {
  const values = input !== null && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  return toolCallKeys
    .map((key) => str(values[key]))
    .filter(nonBlank)
    .join('\n');
}

function contentBlocks(content: TranscriptLine['content']): readonly ContentBlock[] {
  return typeof content === 'string' ? [{ type: 'text', text: content }] : (content ?? []);
}

function textBlocks(content: TranscriptLine['content']): Block[] {
  return contentBlocks(content).flatMap((item, block) => (item.type === 'text' ? [{ block, text: str(item.text) }] : []));
}

function replyRows(line: TranscriptLine): IndexRow[] {
  return contentBlocks(line.content).flatMap((item, block): IndexRow[] => {
    if (item.type === 'text') return [{ uuid: line.uuid, block, kind: 'reply', text: str(item.text) }];
    if (item.type === 'thinking') return [{ uuid: line.uuid, block, kind: 'thinking', text: str(item.thinking) }];
    if (item.type === 'tool_use') return [{ uuid: line.uuid, block, kind: 'tool-call', text: toolCallText(item.input) }];
    return [];
  });
}

function command(line: TranscriptLine): { name: string; args: string } | undefined {
  if (line.kind !== 'command') return undefined;
  const text = textBlocks(line.content)[0]?.text ?? '';
  const name = commandName.exec(text)?.[1]?.trim();
  if (name === undefined || name === '') return undefined;
  return { name, args: commandArgs.exec(text)?.[1]?.trim() ?? '' };
}

const commandText = (typed: { name: string; args: string }): string => (typed.args === '' ? typed.name : `${typed.name} ${typed.args}`);

function promptText(line: TranscriptLine): string {
  return textBlocks(line.content)
    .map((item) => withoutReminders(item.text))
    .filter(nonBlank)
    .join('\n');
}

export type NameState = { custom: readonly string[]; ai: readonly string[]; prompt: string | null; command: string | null; made?: string | null };

export const noNames: NameState = { custom: [], ai: [], prompt: null, command: null };

export type LinesRead = { lines: readonly TranscriptLine[]; customTitles: readonly string[]; aiTitles: readonly string[] };

const distinct = (known: readonly string[], more: readonly string[]): string[] => [...new Set([...known, ...more])];

export function withNames(state: NameState, read: LinesRead): NameState {
  const prompt = read.lines.find((line) => line.kind === 'prompt' && promptText(line) !== '');
  const typed = read.lines.map(command).find((item) => item !== undefined);
  return {
    ...state,
    custom: distinct(state.custom, read.customTitles),
    ai: distinct(state.ai, read.aiTitles),
    prompt: state.prompt ?? (prompt === undefined ? null : promptText(prompt)),
    command: state.command ?? (typed === undefined ? null : commandText(typed)),
  };
}

function names(state: NameState): string[] {
  const titles = distinct(state.custom, state.ai).filter(nonBlank);
  if (titles.length > 0) return titles;
  const made = state.made == null ? [] : [state.made];
  if (state.prompt !== null) return [...made, state.prompt];
  return state.command === null ? made : [...made, state.command];
}

function lineRows(line: TranscriptLine, inSubagent: boolean): IndexRow[] {
  if (line.kind === 'prompt' || line.kind === 'queued-prompt' || (inSubagent && line.kind === 'user')) return textBlocks(line.content).map(({ block, text }) => ({ uuid: line.uuid, kind: 'prompt', block, text: withoutReminders(text) }));
  if (line.kind === 'command') {
    const typed = command(line);
    return typed === undefined || typed.args === '' ? [] : [{ uuid: line.uuid, block: 0, kind: 'prompt', text: commandText(typed) }];
  }
  if (line.kind === 'reply') return replyRows(line);
  if (line.kind === 'tool-result') {
    return contentBlocks(line.content).flatMap((item, block): IndexRow[] =>
      item.type === 'tool_result' ? [{ uuid: line.uuid, block, kind: 'tool-output', text: toolOutputText(item.content) }] : [],
    );
  }
  return [];
}

function split(row: IndexRow): IndexRow[] {
  const parts: IndexRow[] = [];
  for (let start = 0; start < row.text.length; start += rowSize) parts.push({ ...row, text: row.text.slice(start, start + rowSize) });
  return parts;
}

const kept = (rows: readonly IndexRow[]): IndexRow[] => rows.filter((row) => nonBlank(row.text)).flatMap(split);

export function nameRows(state: NameState): IndexRow[] {
  return kept(names(state).map((text, block): IndexRow => ({ uuid: null, block, kind: 'name', text })));
}

export function linesRows(lines: readonly TranscriptLine[], inSubagent: boolean): IndexRow[] {
  const rows = lines.flatMap((line) => lineRows(line, inSubagent));
  return kept(inSubagent ? rows.map((row): IndexRow => ({ ...row, kind: 'subagent' })) : rows);
}
