import fs from 'node:fs';
import path from 'node:path';
import type { LineKind, ReadOptions, SessionModel, SidePath, Subagent, ToolCall, TranscriptLine, Turn } from '@harness/extension-api';
import { readFile, type FileRead } from './lines.ts';
import { callsOf, createTurnStepper, newestUnder, replyGroupOf, type GroupLine, type GroupLookup } from './rules.ts';

type Lookup = Map<string, TranscriptLine>;
type OpenTurn = { start: string; lines: string[] };

function newestDescendant(starts: readonly string[], lines: readonly TranscriptLine[]): string {
  const children = new Map<string, string[]>();
  for (const line of lines) {
    if (line.parent === null) continue;
    const siblings = children.get(line.parent);
    if (siblings === undefined) children.set(line.parent, [line.uuid]);
    else siblings.push(line.uuid);
  }
  const order = new Map(lines.map((line, index) => [line.uuid, index]));
  return newestUnder(starts, (uuid) => children.get(uuid) ?? [], (uuid) => order.get(uuid) ?? -1);
}

function groupLookup(lines: readonly TranscriptLine[], byUuid: Lookup): GroupLookup {
  const blocks = new Map<string, string[]>();
  const messageOfCall = new Map<string, string>();
  for (const line of lines) {
    if (line.kind !== 'reply' || line.messageId === undefined) continue;
    blocks.set(line.messageId, [...(blocks.get(line.messageId) ?? []), line.uuid]);
    for (const id of callsOf(line, 'tool_use')) if (!messageOfCall.has(id)) messageOfCall.set(id, line.messageId);
  }
  return {
    line(uuid) {
      const line = byUuid.get(uuid);
      if (line === undefined) return undefined;
      const item: GroupLine = { aside: line.kind === 'attachment' || line.kind === 'queued-prompt' || line.kind === 'meta', parent: line.parent, results: line.kind === 'tool-result' ? callsOf(line, 'tool_result') : [] };
      if (line.kind === 'reply' && line.messageId !== undefined) item.messageId = line.messageId;
      return item;
    },
    messageOfCall: (id) => messageOfCall.get(id),
    blocks: (message) => blocks.get(message) ?? [],
    results(message) {
      const calls = new Set(
        (blocks.get(message) ?? []).flatMap((uuid) => {
          const line = byUuid.get(uuid);
          return line === undefined ? [] : callsOf(line, 'tool_use');
        }),
      );
      return lines.filter((line) => line.kind === 'tool-result' && callsOf(line, 'tool_result').some((id) => calls.has(id))).map((line) => line.uuid);
    },
  };
}

function mainLineOf(read: FileRead, byUuid: Lookup, rewindPoint: string | undefined): string[] {
  let tip: string | undefined;
  if (rewindPoint !== undefined && byUuid.has(rewindPoint)) tip = rewindPoint;
  else if (read.leaf !== undefined && byUuid.has(read.leaf)) tip = newestDescendant(replyGroupOf(read.leaf, groupLookup(read.lines, byUuid)), read.lines);
  else tip = read.lines.findLast((line) => line.isSidechain !== true)?.uuid;
  const chain = new Set<string>();
  for (let at = tip; at !== undefined && byUuid.has(at) && !chain.has(at); at = byUuid.get(at)?.parent ?? undefined) chain.add(at);
  return withParallelLines(chain, read.lines, droppedBlocksOf(read.lines, read.answered));
}

function droppedBlocksOf(lines: readonly TranscriptLine[], answered: ReadonlySet<string>): Set<string> {
  const messageOfLine = new Map<string, string>();
  const messageOfCall = new Map<string, string>();
  for (const line of lines) {
    if (line.kind !== 'reply' || line.messageId === undefined) continue;
    messageOfLine.set(line.uuid, line.messageId);
    for (const id of callsOf(line, 'tool_use')) messageOfCall.set(id, line.messageId);
  }
  const wentOn = new Map<string, number>();
  lines.forEach((line, index) => {
    const message = line.parent === null ? undefined : messageOfLine.get(line.parent);
    if (message === undefined || line.messageId === message) return;
    const results = callsOf(line, 'tool_result');
    if (results.length === 0 || results.some((id) => messageOfCall.get(id) !== message)) wentOn.set(message, index);
  });
  const dropped = new Set<string>();
  lines.forEach((line, index) => {
    const message = messageOfLine.get(line.uuid);
    if (message !== undefined && (wentOn.get(message) ?? -1) > index && callsOf(line, 'tool_use').some((id) => !answered.has(id))) dropped.add(line.uuid);
  });
  return dropped;
}

function withParallelLines(chain: ReadonlySet<string>, lines: readonly TranscriptLine[], dropped: ReadonlySet<string>): string[] {
  const main = new Set(chain);
  const messageIds = new Set<string>();
  const calls = new Set<string>();
  const take = (line: TranscriptLine): void => {
    main.add(line.uuid);
    if (line.messageId !== undefined) messageIds.add(line.messageId);
    for (const id of callsOf(line, 'tool_use')) calls.add(id);
  };
  const children = new Map<string, TranscriptLine[]>();
  for (const line of lines) {
    if (line.parent === null) continue;
    const siblings = children.get(line.parent);
    if (siblings === undefined) children.set(line.parent, [line]);
    else siblings.push(line);
  }
  const summaryOnly = (line: TranscriptLine): boolean => (children.get(line.uuid) ?? []).every((child) => child.kind === 'compact-summary' && !children.has(child.uuid));
  for (const line of lines) if (chain.has(line.uuid)) take(line);
  for (let grew = true; grew; ) {
    grew = false;
    for (const line of lines) {
      if (main.has(line.uuid) || line.parent === null || !main.has(line.parent)) continue;
      const results = callsOf(line, 'tool_result');
      const parallel =
        (line.kind === 'reply' && line.messageId !== undefined && messageIds.has(line.messageId) && !dropped.has(line.uuid)) ||
        (line.kind === 'tool-result' && results.length > 0 && results.every((id) => calls.has(id))) ||
        ((line.kind === 'attachment' || line.kind === 'queued-prompt' || line.kind === 'meta') && !chain.has(line.parent)) ||
        (line.hook !== undefined && calls.has(line.hook.call)) ||
        ((line.kind === 'compaction' || line.kind === 'compact-summary') && summaryOnly(line));
      if (parallel) {
        take(line);
        grew = true;
      }
    }
  }
  return lines.filter((line) => main.has(line.uuid)).map((line) => line.uuid);
}

function sidePathsOf(lines: readonly TranscriptLine[], byUuid: Lookup, onMain: ReadonlySet<string>, dropped: ReadonlySet<string>): SidePath[] {
  const parents = new Set(lines.map((line) => line.parent));
  const placed = new Set<string>();
  const paths: SidePath[] = [];
  const climb = (from: TranscriptLine): void => {
    const chain = new Set<string>();
    let at: TranscriptLine | undefined = from;
    while (at !== undefined && !onMain.has(at.uuid) && !placed.has(at.uuid) && !chain.has(at.uuid)) {
      chain.add(at.uuid);
      at = at.parent === null ? undefined : byUuid.get(at.parent);
    }
    const grown = withParallelLines(
      chain,
      lines.filter((line) => !onMain.has(line.uuid) && !placed.has(line.uuid)),
      dropped,
    );
    for (const uuid of grown) placed.add(uuid);
    paths.push({ leavesAt: at?.uuid ?? null, lines: grown });
  };
  for (const line of lines.toReversed()) if (!onMain.has(line.uuid) && !parents.has(line.uuid) && !placed.has(line.uuid)) climb(line);
  for (const line of lines) if (!onMain.has(line.uuid) && !placed.has(line.uuid)) climb(line);
  return paths;
}

function olderPathOf(own: readonly string[], byUuid: Lookup): SidePath {
  const parent = byUuid.get(own[0] ?? '')?.parent ?? null;
  return { leavesAt: parent !== null && byUuid.has(parent) ? parent : null, lines: [...own] };
}

function answeredEndOf(lines: readonly string[], byUuid: Lookup): string | null {
  const calls = new Set<string>();
  const results = new Set<string>();
  let last: TranscriptLine | undefined;
  for (const uuid of lines) {
    const line = byUuid.get(uuid);
    if (line === undefined) continue;
    for (const id of callsOf(line, 'tool_use')) calls.add(id);
    for (const id of callsOf(line, 'tool_result')) results.add(id);
    if (line.kind === 'reply' || line.kind === 'tool-result') last = line;
  }
  return last?.kind === 'tool-result' && [...calls].every((id) => results.has(id)) ? (lines.at(-1) ?? null) : null;
}

function turnsOf(chain: readonly string[], byUuid: Lookup, sidePath: boolean): Turn[] {
  const turns: Turn[] = [];
  const stepper = createTurnStepper();
  let open: OpenTurn | null = null;
  for (const uuid of chain) {
    const line = byUuid.get(uuid);
    if (line === undefined) continue;
    const moves = stepper.step(line);
    const last = turns.at(-1);
    if (moves.length === 0 && line.kind === 'turn-duration' && last !== undefined && last.durationMs === undefined && line.durationMs !== undefined) {
      turns[turns.length - 1] = { ...last, durationMs: line.durationMs };
    }
    for (const step of moves) {
      if (step.move === 'cut' && open !== null) {
        const end = answeredEndOf(open.lines, byUuid);
        turns.push({ ...open, end, endedBy: end === null ? null : 'reply', sidePath });
        open = null;
      } else if (step.move === 'open') {
        open = { start: step.lines[0] ?? uuid, lines: step.lines };
      } else if (step.move === 'join') {
        open?.lines.push(uuid);
      } else if (step.move === 'extend' && last !== undefined) {
        turns[turns.length - 1] = { ...last, end: uuid, lines: [...last.lines, uuid] };
      } else if (step.move === 'end' && open !== null) {
        turns.push({ ...open, end: uuid, endedBy: step.endedBy, sidePath });
        open = null;
      }
    }
  }
  if (open !== null) turns.push({ ...open, end: null, endedBy: null, sidePath });
  return turns;
}

function lastToolCallOf(mainLine: readonly string[], byUuid: Lookup, answered: ReadonlySet<string>): ToolCall | null {
  const calls = mainLine.flatMap((uuid) => {
    const line = byUuid.get(uuid);
    if (line?.kind !== 'reply' || !Array.isArray(line.content)) return [];
    return line.content.flatMap((block) => (block.type === 'tool_use' && typeof block.id === 'string' ? [{ id: block.id, block, line }] : []));
  });
  const last = calls.at(-1);
  if (last === undefined) return null;
  const ofLastMessage = (line: TranscriptLine): boolean => line === last.line || (line.messageId !== undefined && line.messageId === last.line.messageId);
  const { id, block, line } = calls.findLast((call) => ofLastMessage(call.line) && !answered.has(call.id)) ?? last;
  return { id, name: typeof block.name === 'string' ? block.name : '', input: block.input, line: line.uuid, answered: answered.has(id) };
}

export type AgentFile = { agentId: string; file: string; metaFile: string };

export type AgentRead = { agentId: string; file: string; meta: Record<string, unknown>; read: FileRead };

export function metaOf(text: string): Record<string, unknown> {
  try {
    const meta: unknown = JSON.parse(text);
    return meta !== null && typeof meta === 'object' && !Array.isArray(meta) ? (meta as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function readMeta(file: string): Record<string, unknown> {
  try {
    return metaOf(fs.readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

export const subagentFolders = (file: string, options: ReadOptions): string[] => [path.join(path.dirname(file), path.basename(file, '.jsonl'), 'subagents'), ...(options.subagentFolders ?? [])];

export function agentFilesOf(folders: ReadonlyArray<{ folder: string; names: readonly string[] }>): AgentFile[] {
  const found = new Map<string, string>();
  for (const { folder, names } of folders) for (const name of names.filter((item) => /^agent-.+\.jsonl$/.test(item)).sort()) if (!found.has(name)) found.set(name, folder);
  return [...found].map(([name, folder]) => {
    const agentId = name.slice('agent-'.length, -'.jsonl'.length);
    return { agentId, file: path.join(folder, name), metaFile: path.join(folder, `agent-${agentId}.meta.json`) };
  });
}

function folderNames(folder: string): string[] {
  try {
    return fs.readdirSync(folder);
  } catch {
    return [];
  }
}

function subagentsOf(reads: readonly AgentRead[], main: FileRead): Subagent[] {
  const owners: Array<{ agentId: string | null; read: FileRead }> = [{ agentId: null, read: main }, ...reads];
  return reads.map(({ agentId, file, meta, read }) => {
    const owner = owners.find((candidate) => candidate.read.agentCalls.has(agentId));
    const toolUseId = (typeof meta.toolUseId === 'string' ? meta.toolUseId : undefined) ?? owner?.read.agentCalls.get(agentId) ?? null;
    const parentAgentId = typeof meta.parentAgentId === 'string' ? meta.parentAgentId : (owner?.agentId ?? null);
    const parentRead = owners.find((candidate) => candidate.agentId === parentAgentId)?.read;
    const subagent: Subagent = {
      agentId,
      file,
      toolUseId,
      callLine: toolUseId === null ? null : (parentRead?.toolUseLines.get(toolUseId) ?? null),
      parentAgentId,
      lines: read.lines,
    };
    if (typeof meta.agentType === 'string') subagent.agentType = meta.agentType;
    if (typeof meta.description === 'string') subagent.description = meta.description;
    return subagent;
  });
}

export function buildSession(file: string, options: ReadOptions = {}): SessionModel {
  const agents = agentFilesOf(subagentFolders(file, options).map((folder) => ({ folder, names: folderNames(folder) })));
  return sessionOf(
    file,
    readFile(file, options),
    (options.olderFiles ?? []).map((older) => readFile(older, options)),
    agents.map(({ agentId, file: agentFile, metaFile }) => ({ agentId, file: agentFile, meta: readMeta(metaFile), read: readFile(agentFile, { ...options, sentPrompts: undefined }) })),
    options.rewindPoint,
  );
}

export type MainPart = Omit<SessionModel, 'subagents'>;

export const withSubagents = (main: MainPart, read: FileRead, agents: readonly AgentRead[]): SessionModel => ({ ...main, subagents: subagentsOf(agents, read) });

export const sessionOf = (file: string, read: FileRead, olderReads: readonly FileRead[], agents: readonly AgentRead[], rewindPoint: string | undefined): SessionModel =>
  withSubagents(mainOf(file, read, olderReads, rewindPoint), read, agents);

export function mainOf(file: string, read: FileRead, olderReads: readonly FileRead[], rewindPoint: string | undefined): MainPart {
  const sessionId = path.basename(file, '.jsonl');
  const byUuid: Lookup = new Map(read.lines.map((line) => [line.uuid, line]));
  const mainLine = mainLineOf(read, byUuid, rewindPoint);
  const lines = [...read.lines];
  const olderPaths: SidePath[] = [];
  for (const older of olderReads) {
    const own: string[] = [];
    for (const line of older.lines) {
      if (byUuid.has(line.uuid)) continue;
      byUuid.set(line.uuid, line);
      lines.push(line);
      own.push(line.uuid);
    }
    if (own.length > 0) olderPaths.push(olderPathOf(own, byUuid));
  }
  const onMain = new Set(mainLine);
  lines.forEach((line, index) => {
    const sidePath = !onMain.has(line.uuid);
    if (line.sidePath !== sidePath) lines[index] = { ...line, sidePath };
  });
  const order = new Map(lines.map((line, index) => [line.uuid, index]));
  const sidePaths = [...sidePathsOf(read.lines, byUuid, onMain, droppedBlocksOf(read.lines, read.answered)), ...olderPaths].sort(
    (a, b) => (order.get(a.lines[0] ?? '') ?? 0) - (order.get(b.lines[0] ?? '') ?? 0),
  );
  const model: MainPart = {
    sessionId,
    file,
    lines,
    mainLine,
    sidePaths,
    turns: [...turnsOf(mainLine, byUuid, false), ...sidePaths.flatMap((sidePath) => turnsOf(sidePath.lines, byUuid, true))],
    lastToolCall: lastToolCallOf(mainLine, byUuid, read.answered),
    customTitles: read.customTitles,
    aiTitles: read.aiTitles,
    queue: read.queue,
  };
  if (read.entrypoint !== undefined) model.entrypoint = read.entrypoint;
  if (read.cwd !== undefined) model.cwd = read.cwd;
  if (read.relocatedCwd !== undefined) model.relocatedCwd = read.relocatedCwd;
  return model;
}
