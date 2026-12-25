import fs from 'node:fs';
import type { ContentBlock, DataPlace, LineKind, QueueOperation, ReadOptions, TranscriptLine } from '@harness/extension-api';
import { hookWordsOf } from './hook-words.ts';
import { lostParent } from './rules.ts';
import { readAgentMessage } from '@harness/protocol/agent-message';
import { noteTag, withoutNote } from '@harness/protocol/directives';

type Raw = Record<string, unknown>;

export type FileRead = {
  lines: TranscriptLine[];
  leaf?: string;
  entrypoint?: string;
  cwd?: string;
  relocatedCwd?: string;
  customTitles: string[];
  aiTitles: string[];
  queue: QueueOperation[];
  toolUseLines: Map<string, string>;
  agentCalls: Map<string, string>;
  answered: Set<string>;
};

const messageTypes = new Set(['user', 'assistant', 'attachment', 'system']);
const interrupts = new Set(['[Request interrupted by user]', '[Request interrupted by user for tool use]']);
const commandStart = /^\s*<(command-name|command-message|bash-input)>/;
const plainCommand = /^\/\S/;
const commandOutputStart = /^\s*<(local-command-stdout|local-command-stderr|bash-stdout|bash-stderr)>/;
const keptResults = new Set(['Edit', 'Write', 'Agent', 'Task', 'AskUserQuestion']);
const quote = 34;
const dataSource = Buffer.from('"source":{"type":"base64","');
const dataStart = Buffer.from('"data":"');
const emptyThought = Buffer.from('"thinking":"","signature":"');
const mostToData = 128;

const str = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);
const num = (value: unknown): number | undefined => (typeof value === 'number' ? value : undefined);
const obj = (value: unknown): Raw | undefined =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : undefined;
const blocks = (content: unknown): Raw[] => (Array.isArray(content) ? content.map(obj).filter((block) => block !== undefined) : []);
const isContentBlock = (block: Raw): block is ContentBlock => typeof block.type === 'string';

export type ReadPlace = { file: string; from: number };

function textOfLine(line: Buffer, place: ReadPlace | undefined): string {
  let text = '';
  let done = 0;
  const cut = (from: number, kept: (length: number) => string): void => {
    const end = line.indexOf(quote, from);
    if (from < done || end < 0) return;
    text += line.toString('utf8', done, from) + kept(end - from);
    done = end + 1;
  };
  for (let at = line.indexOf(dataSource); at >= 0; at = line.indexOf(dataSource, at + dataSource.length)) {
    const data = line.indexOf(dataStart, at);
    if (data < 0 || data - at > mostToData) continue;
    const from = data + dataStart.length;
    cut(from, (length) => (place === undefined ? '"' : `","at":${JSON.stringify({ file: place.file, from: place.from + from, length } satisfies DataPlace)}`));
  }
  for (let at = line.indexOf(emptyThought); at >= 0; at = line.indexOf(emptyThought, at + emptyThought.length)) cut(at + emptyThought.length, () => '"');
  return done === 0 ? line.toString('utf8') : text + line.toString('utf8', done);
}

function* splitLines(buffer: Buffer, place: ReadPlace | undefined): Generator<string> {
  let start = 0;
  while (start < buffer.length) {
    let end = buffer.indexOf(10, start);
    if (end < 0) end = buffer.length;
    const stop = end > start && buffer[end - 1] === 13 ? end - 1 : end;
    if (stop > start) yield textOfLine(buffer.subarray(start, stop), place === undefined ? undefined : { file: place.file, from: place.from + start });
    start = end + 1;
  }
}

function parse(text: string): Raw | undefined {
  try {
    return obj(JSON.parse(text));
  } catch {
    return undefined;
  }
}

function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  return str(blocks(content).find((block) => block.type === 'text')?.text) ?? '';
}

function noteless(content: unknown): unknown {
  if (typeof content === 'string') return withoutNote(content);
  const noted = (block: unknown): boolean => str(obj(block)?.text)?.includes(`<${noteTag}>`) === true;
  if (!Array.isArray(content) || !content.some(noted)) return content;
  return content.map((block) => (noted(block) ? { ...obj(block), text: withoutNote(str(obj(block)?.text) ?? '') } : block));
}

function userKind(raw: Raw, content: unknown, uuid: string, sentPrompts: ReadonlySet<string> | undefined): LineKind {
  if (blocks(content).some((block) => block.type === 'tool_result')) return 'tool-result';
  const text = textOf(content);
  if (interrupts.has(text.trim())) return 'interrupt';
  if (raw.isCompactSummary === true) return 'compact-summary';
  if (commandStart.test(text)) return 'command';
  if (commandOutputStart.test(text)) return 'command-output';
  const origin = str(obj(raw.origin)?.kind);
  if (origin === 'human' || sentPrompts?.has(uuid) === true || sentPrompts?.has(forkedFromOf(raw.forkedFrom)?.messageUuid ?? '') === true) return raw.isMeta === true ? 'meta' : 'prompt';
  if (origin === 'peer' && readAgentMessage(text) !== null) return 'cross-session';
  if (origin === 'task-notification' || origin === 'peer' || origin === 'auto-continuation' || origin === 'coordinator') return origin;
  if (text.includes('<cross-session-message')) return 'cross-session';
  if (raw.turnOrigin === 'scheduled') return 'scheduled';
  if (raw.isMeta === true && origin === undefined) return 'meta';
  return 'user';
}

export function queuedPrompt(raw: Raw, sentPrompts: ReadonlySet<string> | undefined): Raw | undefined {
  const attachment = obj(raw.attachment);
  if (attachment?.type !== 'queued_command' || attachment.commandMode !== 'prompt' || attachment.isMeta === true) return undefined;
  const source = str(attachment.source_uuid);
  return str(obj(attachment.origin)?.kind) === 'human' || (source !== undefined && sentPrompts?.has(source) === true) ? attachment : undefined;
}

function arrivalIn(raw: Raw): TranscriptLine['arrival'] {
  const attachment = obj(raw.attachment);
  if (attachment?.type !== 'queued_command') return undefined;
  const text = textOf(attachment.prompt);
  if (readAgentMessage(text) !== null) return { kind: 'peer', text };
  const kind = str(obj(attachment.origin)?.kind) ?? str(attachment.commandMode);
  return kind === 'peer' || kind === 'task-notification' ? { kind, text: textOf(attachment.prompt) } : undefined;
}

function lostServersIn(attachment: Raw | undefined): TranscriptLine['lostServers'] {
  if (attachment?.type !== 'deferred_tools_delta') return undefined;
  const lost = blocks(attachment.failedMcpServers).flatMap((server) => (str(server.name) === undefined ? [] : [{ name: str(server.name) ?? '', reason: str(server.error) ?? '' }]));
  return lost.length === 0 ? undefined : lost;
}

const isNoResponse = (raw: Raw, content: unknown): boolean => obj(raw.message)?.model === '<synthetic>' && textOf(content).trim() === 'No response requested.';

function kindOf(raw: Raw, type: string, content: unknown, uuid: string, sentPrompts: ReadonlySet<string> | undefined): LineKind {
  if (type === 'user') return userKind(raw, content, uuid, sentPrompts);
  if (type === 'assistant') return raw.isApiErrorMessage === true ? 'api-error' : isNoResponse(raw, content) ? 'meta' : 'reply';
  if (type === 'attachment') return queuedPrompt(raw, sentPrompts) === undefined ? 'attachment' : 'queued-prompt';
  if (raw.subtype === 'compact_boundary') return 'compaction';
  if (raw.subtype === 'turn_duration') return 'turn-duration';
  if (raw.subtype === 'api_error') return 'retry';
  if (raw.subtype === 'local_command' && (commandStart.test(textOf(content)) || plainCommand.test(textOf(content)))) return 'command';
  if (raw.subtype === 'local_command' && commandOutputStart.test(textOf(content))) return 'command-output';
  return 'system';
}

function pastesOf(raw: Raw, message: Raw | undefined): string[] | undefined {
  const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []);
  const pastes = [...strings(raw.inline_pastes ?? message?.inline_pastes), ...strings(raw.pasted_content ?? message?.pasted_content)];
  return pastes.length === 0 ? undefined : pastes;
}

const refusedByUser = (decision: Raw | undefined): true | undefined => (decision?.source === 'user_reject' && decision.reasonType !== 'rule' ? true : undefined);

const goesOn = (raw: Raw, content: unknown): true | undefined => (raw.type === 'user' && raw.isMeta === true && textOf(content).trim() === 'Continue from where you left off.' ? true : undefined);

function definedOnly<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as T;
}

function forkedFromOf(value: unknown): TranscriptLine['forkedFrom'] {
  const raw = obj(value);
  const sessionId = str(raw?.sessionId);
  return sessionId === undefined ? undefined : definedOnly({ sessionId, messageUuid: str(raw?.messageUuid) });
}

function toLine(raw: Raw, uuid: string, read: Reading, sentPrompts: ReadonlySet<string> | undefined): TranscriptLine {
  const type = raw.type as TranscriptLine['type'];
  const message = obj(raw.message);
  const queued = type === 'attachment' ? queuedPrompt(raw, sentPrompts) : undefined;
  const whole = queued !== undefined ? queued.prompt : message === undefined ? raw.content : message.content;
  const content = type === 'assistant' ? whole : noteless(whole);
  const kind = kindOf(raw, type, content, uuid, sentPrompts);
  const result = blocks(content).find((block) => block.type === 'tool_result');
  const toolName = result === undefined ? undefined : read.toolNames.get(str(result.tool_use_id) ?? '');
  return definedOnly<TranscriptLine>({
    uuid,
    parent: str(raw.parentUuid) ?? str(raw.logicalParentUuid) ?? null,
    type,
    kind,
    sidePath: false,
    timestamp: raw.toolCallEnded === 'end_unknown' ? undefined : str(raw.timestamp),
    sessionId: str(raw.sessionId),
    forkedFrom: forkedFromOf(raw.forkedFrom),
    cwd: str(raw.cwd),
    entrypoint: str(raw.entrypoint),
    version: str(raw.version),
    gitBranch: str(raw.gitBranch),
    isSidechain: typeof raw.isSidechain === 'boolean' ? raw.isSidechain : undefined,
    agentId: str(raw.agentId),
    promptId: str(raw.promptId),
    promptSource: str(raw.promptSource),
    turnOrigin: str(raw.turnOrigin),
    origin: obj(raw.origin),
    isMeta: typeof raw.isMeta === 'boolean' ? raw.isMeta : undefined,
    subtype: str(raw.subtype),
    level: str(raw.level),
    attachmentType: str(obj(raw.attachment)?.type),
    hook: type === 'attachment' ? hookWordsOf(obj(raw.attachment) ?? {}) : undefined,
    lostServers: type === 'attachment' ? lostServersIn(obj(raw.attachment)) : undefined,
    arrival: type === 'attachment' ? arrivalIn(raw) : undefined,
    content: typeof content === 'string' ? content : Array.isArray(content) ? blocks(content).filter(isContentBlock) : undefined,
    messageId: str(message?.id),
    model: str(message?.model),
    effort: str(raw.effort),
    stopReason: message === undefined ? undefined : (str(message.stop_reason) ?? (message.stop_reason === null ? null : undefined)),
    usage: obj(message?.usage),
    requestId: str(raw.requestId),
    error: raw.error,
    apiErrorStatus: num(raw.apiErrorStatus),
    quotaLimits: obj(raw.quotaLimits),
    compactMetadata: obj(raw.compactMetadata),
    durationMs: num(raw.durationMs),
    retryAttempt: num(raw.retryAttempt),
    maxRetries: num(raw.maxRetries),
    toolName,
    toolUseResult: toolName !== undefined && keptResults.has(toolName) ? obj(raw.toolUseResult) : undefined,
    refusedByUser: refusedByUser(obj(raw.permissionDecision)),
    goesOn: goesOn(raw, content),
    pastes: pastesOf(raw, message),
  });
}

export type Reading = FileRead & { toolNames: Map<string, string>; seen: Set<string>; sources: Set<string> };

function readLine(raw: Raw, read: Reading, sentPrompts: ReadonlySet<string> | undefined): void {
  const type = str(raw.type) ?? '';
  if (type === 'last-prompt') {
    read.leaf = str(raw.leafUuid) ?? read.leaf;
  } else if (type === 'custom-title' || type === 'ai-title') {
    const title = str(type === 'custom-title' ? raw.customTitle : raw.aiTitle);
    if (title !== undefined) (type === 'custom-title' ? read.customTitles : read.aiTitles).push(title);
  } else if (type === 'queue-operation') {
    const operation = str(raw.operation);
    if (operation !== undefined) read.queue.push(definedOnly({ operation, timestamp: str(raw.timestamp), content: str(raw.content) }));
  } else if (type === 'relocated') {
    read.relocatedCwd = str(raw.relocatedCwd) ?? read.relocatedCwd;
  } else if (messageTypes.has(type)) {
    const uuid = str(raw.uuid);
    if (uuid === undefined || read.seen.has(uuid)) return;
    read.seen.add(uuid);
    const source = str(obj(raw.attachment)?.source_uuid);
    if (source !== undefined) read.sources.add(source);
    for (const block of blocks(obj(raw.message)?.content)) {
      const id = str(block.id);
      if (block.type === 'tool_use' && id !== undefined) {
        read.toolNames.set(id, str(block.name) ?? '');
        read.toolUseLines.set(id, uuid);
      }
      const answered = str(block.tool_use_id);
      if (block.type === 'tool_result' && answered !== undefined) {
        read.answered.add(answered);
        const agentId = str(obj(raw.toolUseResult)?.agentId);
        if (agentId !== undefined) read.agentCalls.set(agentId, answered);
      }
    }
    const line = toLine(raw, uuid, read, sentPrompts);
    read.entrypoint ??= line.entrypoint;
    read.cwd ??= line.cwd;
    read.lines.push(line);
  }
}

export function createReading(toolNames = new Map<string, string>()): Reading {
  return {
    lines: [],
    customTitles: [],
    aiTitles: [],
    queue: [],
    toolUseLines: new Map(),
    agentCalls: new Map(),
    answered: new Set(),
    toolNames,
    seen: new Set(),
    sources: new Set(),
  };
}

export function readBuffer(buffer: Buffer, read: Reading, sentPrompts?: ReadonlySet<string>, place?: ReadPlace): void {
  for (const text of splitLines(buffer, place)) {
    const raw = parse(text);
    if (raw !== undefined) readLine(raw, read, sentPrompts);
  }
}

export function fileReadOf(read: Reading): FileRead {
  let last: string | null = null;
  const lines = read.lines.map((line) => {
    const kept = lostParent(line, (uuid) => read.seen.has(uuid)) ? { ...line, parent: last } : line;
    if (line.isSidechain !== true) last = line.uuid;
    return kept;
  });
  const { toolNames: _toolNames, seen: _seen, sources: _sources, ...fileRead } = read;
  return { ...fileRead, lines, customTitles: [...read.customTitles], aiTitles: [...read.aiTitles], queue: [...read.queue] };
}

export function readFile(file: string, options: ReadOptions): FileRead {
  const read = createReading();
  readBuffer(fs.readFileSync(file), read, options.sentPrompts, { file, from: 0 });
  return fileReadOf(read);
}
