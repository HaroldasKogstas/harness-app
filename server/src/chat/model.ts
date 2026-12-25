import type { ContentBlock, LineKind, SessionModel, SidePath, Subagent, TranscriptLine, Turn } from '@harness/extension-api';
import type {
  ChatChild,
  ChatChildSession,
  ChatKeepWarm,
  ChatMessage,
  ChatModel,
  ChatPrompt,
  ChatRow,
  ChatSidePath,
  ChatTask,
  ChatTasks,
  ChatToolCall,
  ChatTurn,
  TurnAgent,
  WorkCounts,
  WorkItem,
} from '@harness/protocol/chat';
import { readAgentMessage, type AgentMessage } from '@harness/protocol/agent-message';
import type { DiffCounts } from '@harness/protocol/diffs';
import { atOnce } from '@harness/protocol/slices';
import { createTurnCounts } from '../diffs/changes.ts';
import { diskFile, diskStamp } from '../diffs/disk.ts';
import { toolLine, toolResult } from '@harness/protocol/tools';
import { limitName } from '@harness/protocol/usage';
import { laneOf } from './lanes.ts';
import { notifiedOf, outputTokensOf, turnAgentOf, workTokensOf, type Notified } from './turn-agents.ts';
import { activityOf } from './activity.ts';
import { isForYou } from './for-you.ts';
import { hookText, promptStopOf } from './hook-text.ts';
import { isNarration } from './narration.ts';
import { withoutCodes } from './plain-output.ts';
import { questionOf } from './questions.ts';
import { retryOf, retryText } from './retry.ts';
import { toolErrorOf } from './tool-errors.ts';
import { arrivalOf, reportOf, reportsOf, taskEnded, type Reports } from './reports.ts';
import { listReads, listTools, nextTasks } from './task-list.ts';
import { promptImages } from './tool-detail.ts';
import { touchedFilesOf, turnFilesOf, workFoldersOf, type NetworkPlaces, type Touched, type WorkFolder } from './turn-files.ts';
import { withoutReminders } from '../prompts/merge.ts';
import { needsSignIn } from '../sign-in.ts';
import { perLines } from '../transcript/per-lines.ts';
import { apiErrorText, isPingLine } from '../transcript/rules.ts';

type Entry = { line: TranscriptLine; block?: ContentBlock; index: number; gap: number | null };
type Part = { start: TranscriptLine; begin: number | null; lines: TranscriptLine[] };
type Result = { text: string; error: boolean; byUser: boolean; images: number; meta: Readonly<Record<string, unknown>> | null; block: ContentBlock };

export type ChatTarget = { row: string; open: boolean; folds?: string[]; mark?: string };

export type ChatView = ChatModel & { targets: ReadonlyMap<string, ChatTarget>; lanes: ReadonlyMap<string, ChatTarget> };

export type ChatTargets = { get(key: string): ChatTarget | undefined; has(key: string): boolean };

type Calls = { results: ReadonlyMap<string, Result>; finished: ReadonlyMap<string, Notified>; reports: Reports; live: boolean };

type Context = Calls & {
  targets: Map<string, ChatTarget>;
  lanes: Map<string, ChatTarget>;
  subagents: Map<string, Subagent>;
  tasks: Map<string, ChatTask>;
  children: ChatChildSession[];
  agents: Map<string, Subagent[]>;
  side: string | null;
  changes: ReadonlyMap<string, DiffCounts>;
  folder: string | null;
  extra: readonly string[];
  network: NetworkPlaces | undefined;
  tools: string[];
  touched: Touched;
  work: readonly WorkFolder[];
  order: ReadonlyMap<string, number>;
  lastTurn: string | null;
  lastCopied: string | null;
};

type Kept = {
  at: number;
  lines: ReadonlyArray<TranscriptLine | undefined>;
  starts: ReadonlyArray<string | null>;
  turns: ReadonlyMap<string, readonly unknown[]>;
  rows: readonly ChatRow[];
  targets: ReadonlyMap<string, ChatTarget>;
  lanes: ReadonlyMap<string, ChatTarget>;
  tasks: ReadonlyMap<string, ChatTask>;
  children: readonly ChatChildSession[];
  tools: readonly string[];
  facts: readonly unknown[];
};

const subagentTools = new Set(['Agent', 'Task', 'Workflow']);
const shellNames = new Set(['Bash', 'PowerShell', 'Monitor']);
const pasteTag = /<pasted_content id="([^"]*)">\r?\n?([\s\S]*?)\r?\n?<\/pasted_content(?: id="\1")?>/g;
const thinkingBlocks = new Set(['thinking', 'redacted_thinking']);
const hiddenKinds = new Set<LineKind>(['attachment', 'turn-duration', 'tool-result', 'reply']);
const errorTextLength = 2000;

const blocksOf = (line: TranscriptLine): readonly ContentBlock[] => (Array.isArray(line.content) ? line.content : []);

const str = (value: unknown): string => (typeof value === 'string' ? value : '');

const num = (value: unknown): number | null => (typeof value === 'number' ? value : null);

const record = (value: unknown): Readonly<Record<string, unknown>> => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

const textOf = (line: TranscriptLine): string =>
  typeof line.content === 'string'
    ? line.content
    : blocksOf(line)
        .flatMap((block) => (block.type === 'text' ? [str(block.text)] : []))
        .join('\n\n');

const timeOf = (line: TranscriptLine | undefined): number | null => {
  const time = line?.timestamp === undefined ? NaN : Date.parse(line.timestamp);
  return Number.isNaN(time) ? null : time;
};

const lastCopiedOf = perLines((lines) => lines.findLast((line) => line.forkedFrom !== undefined)?.uuid ?? null);

const tagOf = (text: string, name: string): string | undefined => new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`).exec(text)?.[1];

const attributeOf = (text: string, element: string, name: string): string | undefined => new RegExp(`<${element}\\s[^>]*?\\b${name}="([^"]*)"`).exec(text)?.[1];

const withoutTags = (text: string): string => text.replace(/<\/?[a-z][\w-]*(?:\s[^>]*)?>/gi, '').trim();

function resultTextOf(block: ContentBlock): string {
  const content = block.content;
  return withoutCodes(typeof content === 'string' ? content : Array.isArray(content) ? content.map((item) => str(record(item).text)).join('\n') : '');
}

const resultsOf = perLines((lines) => {
  const results = new Map<string, Result>();
  for (const line of lines) {
    for (const block of blocksOf(line)) {
      if (block.type === 'tool_result')
        results.set(str(block.tool_use_id), {
          text: resultTextOf(block),
          error: block.is_error === true,
          byUser: line.refusedByUser === true,
          images: Array.isArray(block.content) ? block.content.filter((item) => record(item).type === 'image').length : 0,
          meta: line.toolUseResult ?? null,
          block,
        });
    }
  }
  return results;
});

const finishedOf = perLines(
  (lines) =>
    new Map(
      lines.flatMap((line): Array<[string, Notified]> => {
        const arrival = arrivalOf(line);
        return arrival?.kind === 'task-notification' && taskEnded(arrival.text) ? [notifiedOf(line.uuid, arrival.text)].map(({ toolUseId, ...notified }) => [toolUseId, notified]) : [];
      }),
    ),
);

const uuidsOf = perLines((lines) => new Set(lines.map((line) => line.uuid)));

export function targetsOf(session: SessionModel, { targets, lanes }: Pick<ChatView, 'targets' | 'lanes'>): ChatTargets {
  const inLane = (key: string): ChatTarget | undefined => lanes.get(session.subagents.find((subagent) => lanes.has(subagent.agentId) && uuidsOf(subagent.lines).has(key))?.agentId ?? '');
  const get = (key: string): ChatTarget | undefined => targets.get(key) ?? inLane(key);
  return { get, has: (key) => get(key) !== undefined };
}

export function laneTools(session: SessionModel, toolUseId: string, live: boolean): ChatToolCall[] | null {
  const subagent = session.subagents.find((item) => item.toolUseId === toolUseId);
  if (subagent === undefined) return null;
  const calls: Calls = { results: resultsOf(subagent.lines), finished: finishedOf(session.lines), reports: reportsOf(session), live };
  return subagent.lines.flatMap((line) => (line.kind === 'reply' ? blocksOf(line).filter((block) => block.type === 'tool_use').map((block) => callOf(calls, block, line)) : []));
}

function contextOf(session: SessionModel, children: readonly ChatChildSession[], live: boolean, folder: string | null, extra: readonly string[], network: NetworkPlaces | undefined, changes: ReadonlyMap<string, DiffCounts>): Context {
  const subagents = new Map(session.subagents.flatMap((subagent): Array<[string, Subagent]> => (subagent.toolUseId === null ? [] : [[subagent.toolUseId, subagent]])));
  const sorted = [...children].sort((a, b) => (a.created ?? Infinity) - (b.created ?? Infinity));
  const byId = new Map(session.subagents.map((item) => [item.agentId, item]));
  const agents = Map.groupBy(session.subagents, (subagent) => rootOf(byId, subagent));
  const touched = touchedFilesOf(session.lines, folder);
  return { targets: new Map(), lanes: new Map(), results: resultsOf(session.lines), finished: finishedOf(session.lines), subagents, tasks: new Map(), children: sorted, agents, side: null, changes, live, folder, extra, network, tools: [], touched, work: workFoldersOf(touched), order: orderOf(session.lines), lastTurn: session.turns.findLast((turn) => !turn.sidePath)?.start ?? null, lastCopied: lastCopiedOf(session.lines), reports: reportsOf(session) };
}

const orderOf = perLines((lines): ReadonlyMap<string, number> => new Map(lines.map((line, at) => [line.uuid, at])));

function factsOf(context: Context, tools: readonly string[], children: string): unknown[] {
  const agentFacts = (subagent: Subagent): unknown[] => [subagent.agentId, subagent.lines.length, subagent.lines.at(-1), subagent.agentType, subagent.description];
  return [
    context.live,
    context.folder,
    context.extra.join('|'),
    context.network?.names(),
    [...context.reports.handedBack].join('|'),
    children,
    ...tools.flatMap((id) => {
      const subagent = context.subagents.get(id);
      return [id, context.results.get(id)?.block, context.finished.get(id)?.uuid ?? null, ...(subagent === undefined ? [null] : [...agentFacts(subagent), ...(context.agents.get(subagent.agentId) ?? []).flatMap(agentFacts)])];
    }),
  ];
}

function rootOf(byId: ReadonlyMap<string, Subagent>, subagent: Subagent): string {
  let at = subagent;
  for (let parent = byId.get(at.parentAgentId ?? ''); parent !== undefined && parent !== subagent; parent = byId.get(at.parentAgentId ?? '')) at = parent;
  return at.agentId;
}

function placeOf(context: Context, target: ChatTarget): ChatTarget {
  const side = context.side;
  const mark = target.mark ?? target.row;
  return side === null ? { ...target, mark } : { row: side, open: true, folds: [...(target.open ? [target.row] : []), ...(target.folds ?? [])], mark };
}

function aim(context: Context, key: string, target: ChatTarget): void {
  context.targets.set(key, placeOf(context, target));
}

function aimItems(context: Context, row: ChatTurn, lines: readonly TranscriptLine[], replyLines: ReadonlySet<string>): void {
  for (const item of row.work) {
    const target = (item.kind === 'note' && item.forYou === true) || item.kind === 'question' ? { row: row.id, open: false, mark: item.id } : { row: row.id, open: true, folds: [item.id], mark: item.id };
    aim(context, `item:${item.id}`, target);
    if (item.kind !== 'tool' || item.subagent === null) continue;
    for (const subagent of context.agents.get(item.subagent.agentId) ?? []) context.lanes.set(subagent.agentId, placeOf(context, target));
  }
  for (const line of lines) {
    blocksOf(line).forEach((block, index) => {
      const key = `${line.uuid}#${index}`;
      const id = block.type === 'tool_use' ? str(block.id) : block.type === 'tool_result' ? str(block.tool_use_id) : index === 0 ? line.uuid : `${line.uuid}-${index}`;
      const target = context.targets.get(`item:${id}`);
      if ((block.type === 'text' || isNarration(block)) && replyLines.has(line.uuid)) aim(context, key, { row: row.id, open: false, mark: `reply-${row.id}` });
      else if (target !== undefined) context.targets.set(key, target);
    });
  }
}

function childrenUntil(context: Context, time: number | null): ChatChild[] {
  const due: ChatChild[] = [];
  while (context.children.length > 0 && time !== null && (context.children[0]?.created ?? Infinity) <= time) {
    const child = context.children.shift();
    if (child !== undefined) due.push({ kind: 'child', id: `child-${child.sessionId}`, sessionId: child.sessionId, name: child.name });
  }
  return due;
}

function tasksOf(context: Context, name: string, input: Readonly<Record<string, unknown>>, id: string): ChatTasks {
  if (name === 'TaskCreate') context.tools.push(id);
  nextTasks(context.tasks, name, input, context.results.get(id));
  const tasks = [...context.tasks.values()];
  const now = tasks.find((task) => task.status === 'in_progress');
  return { kind: 'tasks', id, done: tasks.filter((task) => task.status === 'completed').length, total: tasks.length, now: now === undefined ? null : now.active };
}

function withNames(context: Calls, name: string, input: Readonly<Record<string, unknown>>, argument: string): string {
  const id = str(name === 'SendMessage' ? input.to : name === 'TaskStop' || name === 'TaskOutput' ? (input.task_id ?? input.shell_id) : '');
  if (shellNames.has(name)) return str(input.command).trim().includes('\n') ? `${argument}…` : argument;
  const known = id === '' ? undefined : (context.reports.names.get(id) ?? context.reports.tasks.get(id));
  return known === undefined ? argument : argument.replace(id, known);
}

function toolOf(context: Context, block: ContentBlock, line: TranscriptLine): ChatToolCall {
  const call = callOf(context, block, line);
  const { id, name, time } = call;
  context.tools.push(id);
  const subagent = subagentTools.has(name) ? context.subagents.get(id) : undefined;
  if (subagent === undefined) return call;
  const result = context.results.get(id);
  const input = record(block.input);
  const running = context.live && (result?.meta?.status === 'async_launched' ? !context.finished.has(id) : result === undefined);
  const agent = agentOf(context, { id, name, time }, input, familyOf(context, id));
  return { ...call, subagent: laneOf(subagent, { input, meta: result?.meta ?? null, running, ...tokensOf(agent), ...(agent.state === 'failed' || agent.state === 'stopped' ? { ended: agent.state } : {}) }) };
}

function callOf(context: Calls, block: ContentBlock, line: TranscriptLine): ChatToolCall {
  const cwd = line.cwd;
  const id = str(block.id);
  const name = str(block.name);
  const result = context.results.get(id);
  const { label, argument: asked, quiet } = toolLine(name, block.input, cwd);
  const argument = withNames(context, name, record(block.input), asked);
  const outputFile = record(block.input).run_in_background === true && context.live && !context.finished.has(id) ? (/Output is being written to:\s*(\S+)/.exec(result?.text ?? '')?.[1]?.replace(/\.$/, '') ?? null) : null;
  const description = str(record(block.input).description);
  const failed = result?.error === true ? toolErrorOf(result.text, result.byUser) : null;
  const refused = failed !== null && failed.kind !== 'error';
  return {
    kind: 'tool',
    id,
    name,
    label,
    argument,
    ...(result === undefined ? { activity: activityOf(name, block.input, cwd) } : {}),
    result: result === undefined ? null : name === 'Read' && result.images > 0 ? 'picture' : refused ? failed.kind : toolResult(name, block.input, result.text, result.error),
    error: failed?.kind === 'error',
    errorText: failed?.kind === 'error' ? failed.text.slice(0, errorTextLength) : null,
    ...(refused ? { refused: failed.text.slice(0, errorTextLength) } : {}),
    quiet,
    details: null,
    time: line.timestamp ?? null,
    outputFile,
    ...((outputFile !== null || shellNames.has(name)) && description !== '' ? { description } : {}),
    tail: null,
    ...((result?.images ?? 0) > 0 ? { images: result?.images } : {}),
    subagent: null,
  };
}

function noticeOf(line: TranscriptLine): WorkItem & ChatRow {
  if (line.kind === 'retry') return { kind: 'notice', id: line.uuid, tone: 'warn', text: retryText(retryOf(line)), resetsAt: null };
  const limit = record(line.quotaLimits);
  if (limit.status === 'rejected') {
    const kind = str(limit.rateLimitType);
    return { kind: 'notice', id: line.uuid, tone: 'warn', text: `${kind === '' ? 'Usage limit' : limitName(kind)} reached`, resetsAt: num(limit.resetsAt) };
  }
  const status = line.apiErrorStatus === undefined ? '' : ` ${line.apiErrorStatus}`;
  const said = apiErrorText(textOf(line).trim());
  const text = said.startsWith('[ede_diagnostic]') ? 'Claude Code stopped the Turn and gave no reason.' : said || `API error${status}`;
  return { kind: 'notice', id: line.uuid, tone: 'error', text, resetsAt: null, ...(needsSignIn(line.error, text) ? { signIn: true as const } : {}) };
}

const isNoResponse = (line: TranscriptLine): boolean => line.type === 'assistant' && line.kind === 'meta';

const senders: Readonly<Record<string, string>> = { 'claude-desktop': 'the Claude app', 'sdk-ts': 'the Harness' };

const senderOf = (line: TranscriptLine): string => senders[line.entrypoint ?? ''] ?? 'Claude Code';

const isWarning = (line: TranscriptLine): boolean => line.kind === 'system' && (line.subtype === 'model_refusal_fallback' || (line.level === 'warning' && line.subtype !== 'informational')) && textOf(line).trim() !== '';

const standsAfter = (line: TranscriptLine): boolean => line.hook?.kind === 'ended' || line.hook?.kind === 'again' || line.lostServers !== undefined || isWarning(line);

const ownReason = (reason: string): string => reason.replace(/[.\s]+$/, '').replace(/^MCP server \S+ (\w)/, (_, first: string) => first.toUpperCase());

const lostText = (servers: NonNullable<TranscriptLine['lostServers']>): string =>
  `${servers.map(({ name, reason }) => `The MCP server ${name} did not connect${reason === '' ? '.' : `: ${ownReason(reason)}.`}`).join('\n')}\nType /mcp to connect it again.`;

const messageOf = (id: string, agent: AgentMessage): ChatMessage => ({ kind: 'message', id, from: agent.from, text: agent.text, session: agent.sessionId, device: agent.device });

function entryOf(context: Context, line: TranscriptLine): (WorkItem & ChatRow) | null {
  const text = textOf(line);
  switch (line.kind) {
    case 'retry':
    case 'api-error':
      return noticeOf(line);
    case 'interrupt':
      return { kind: 'interrupt', id: line.uuid, time: line.timestamp ?? null };
    case 'cross-session': {
      const agent = readAgentMessage(text);
      if (agent !== null) return messageOf(line.uuid, agent);
      const from = attributeOf(text, 'cross-session-message', 'from-name') ?? attributeOf(text, 'cross-session-message', 'from') ?? 'another Session';
      return { kind: 'message', id: line.uuid, from, text: (tagOf(text, 'cross-session-message') ?? withoutTags(text)).trim() };
    }
    case 'peer':
    case 'task-notification':
    case 'attachment': {
      if (line.hook !== undefined) return { kind: 'hooks', id: line.uuid, text: hookText(line.hook), said: true };
      if (line.lostServers !== undefined) return { kind: 'notice', id: line.uuid, tone: 'warn', text: lostText(line.lostServers), resetsAt: null };
      const arrival = arrivalOf(line);
      const agent = arrival === null ? null : readAgentMessage(arrival.text);
      if (agent !== null) return messageOf(line.uuid, agent);
      return arrival === null || (line.kind === 'attachment' && !fromAgent(context, arrival)) ? null : reportOf(context.reports, arrival, line);
    }
    case 'user':
      if (withoutReminders(text).trim() === '') return null;
      return { kind: 'message', id: line.uuid, from: senderOf(line), text: withoutReminders(text).trim() };
    case 'compaction': {
      const meta = record(line.compactMetadata);
      return { kind: 'compaction', id: line.uuid, preTokens: num(meta.preTokens), postTokens: num(meta.postTokens), ms: num(meta.durationMs), trigger: str(meta.trigger) || null, summary: '' };
    }
    case 'system':
      if (line.subtype === 'stop_hook_summary') return { kind: 'hooks', id: line.uuid, text };
      if (line.subtype === 'informational' || isWarning(line)) {
        const stopped = promptStopOf(text);
        return { kind: 'notice', id: line.uuid, tone: line.subtype === 'informational' && stopped === null ? 'info' : 'warn', text: stopped ?? text.trim(), resetsAt: null };
      }
      return { kind: 'line', id: line.uuid, line: line.kind };
    default:
      return hiddenKinds.has(line.kind) ? null : { kind: 'line', id: line.uuid, line: line.kind };
  }
}

const fromAgent = (context: Context, arrival: { kind: string; text: string }): boolean => arrival.kind === 'peer' || context.reports.names.has(tagOf(arrival.text, 'task-id')?.trim() ?? '');

function commandRowOf(line: TranscriptLine): ChatRow {
  const text = textOf(line);
  const shell = tagOf(text, 'bash-input');
  if (shell !== undefined) return { kind: 'shell', id: line.uuid, command: shell.trim(), output: '', error: false, time: line.timestamp ?? null, folder: line.cwd ?? null };
  const name = tagOf(text, 'command-name')?.trim() ?? tagOf(text, 'command-message')?.trim() ?? text.trim();
  const args = tagOf(text, 'command-args')?.trim() ?? '';
  return { kind: 'command', id: line.uuid, command: [name.startsWith('/') || name === '' ? name : `/${name}`, args].filter((part) => part !== '').join(' '), output: '', time: line.timestamp ?? null };
}

const isCompact = (row: ChatRow | undefined): boolean => row?.kind === 'command' && row.command.startsWith('/compact');

const dividerAt = (rows: readonly ChatRow[]): number => {
  const at = rows.findLastIndex((row) => row.kind !== 'line');
  return rows[at]?.kind === 'compaction' ? at : rows.length;
};

function attachOutput(rows: ChatRow[], line: TranscriptLine): boolean {
  const divider = dividerAt(rows);
  const at = isCompact(rows[divider - 1]) ? divider - 1 : rows.length - 1;
  const last = rows[at];
  if (last === undefined || (last.kind !== 'command' && last.kind !== 'shell') || last.output !== '') return false;
  const text = withoutCodes(textOf(line));
  if (last.kind === 'shell') {
    const stderr = tagOf(text, 'bash-stderr')?.trim() ?? '';
    rows[at] = { ...last, output: [tagOf(text, 'bash-stdout')?.trim() ?? '', stderr].filter((part) => part !== '').join('\n'), error: stderr !== '' };
  } else {
    const output = (tagOf(text, 'local-command-stdout') ?? tagOf(text, 'local-command-stderr') ?? withoutTags(text)).trim();
    rows[at] = { ...last, output: isCompact(last) && /^Compacted\b/.test(output) ? '' : output };
  }
  return true;
}

function attachSummary(list: Array<WorkItem | ChatRow>, line: TranscriptLine): boolean {
  const last = list.findLast((item) => item.kind === 'compaction');
  if (last?.kind !== 'compaction' || last.summary !== '') return false;
  list[list.lastIndexOf(last)] = { ...last, summary: withoutReminders(textOf(line)).trim() };
  return true;
}

function rowOf(context: Context, line: TranscriptLine): ChatRow | null {
  if (line.kind === 'prompt' || line.kind === 'queued-prompt') return promptRow(line);
  if (line.kind === 'command') return commandRowOf(line);
  return entryOf(context, line);
}

function promptRow(line: TranscriptLine): ChatPrompt {
  const images = promptImages(line).length;
  const pasted: string[] = [];
  const text = withoutReminders(textOf(line)).replace(pasteTag, (_tag, _id: string, paste: string) => (pasted.push(paste), paste));
  return { kind: 'prompt', id: line.uuid, text: pasted.length === 0 ? text : text.trim(), time: line.timestamp ?? null, pastes: [...(line.pastes ?? []), ...pasted], ...(images > 0 ? { images } : {}), ...(line.forkedFrom === undefined ? {} : { copied: true }) };
}

function entriesOf(lines: readonly TranscriptLine[], begin: number | null): Entry[] {
  return lines.flatMap((line, at) => {
    const before = at === 0 ? begin : timeOf(lines[at - 1]);
    const now = timeOf(line);
    const gap = before !== null && now !== null && now > before ? now - before : null;
    return line.kind === 'reply' ? blocksOf(line).map((block, index) => ({ line, block, index, gap: index === 0 ? gap : null })) : [{ line, index: 0, gap }];
  });
}

function workOf(
  context: Context,
  entries: readonly Entry[],
  stop: TranscriptLine | undefined,
  last: boolean,
  waits: boolean,
): { work: WorkItem[]; counts: WorkCounts; reply: string[]; replyLines: Set<string>; agents: TurnAgent[]; families: Subagent[][] } {
  const lastCall = last ? entries.findLastIndex((entry) => entry.block?.type === 'tool_use') : entries.length;
  const work: WorkItem[] = [];
  const reply: string[] = [];
  const replyLines = new Set<string>();
  const counts: WorkCounts = { tools: 0, subagents: 0, thinking: 0, thinkingMs: 0, errors: 0 };
  const agents: TurnAgent[] = [];
  const families: Subagent[][] = [];
  let tries: WorkItem | null = null;
  entries.forEach(({ line, block, index, gap }, at) => {
    if (isNoResponse(line)) return;
    work.push(...childrenUntil(context, timeOf(line)));
    const id = index === 0 ? line.uuid : `${line.uuid}-${index}`;
    if (block === undefined) {
      if (line === stop || standsAfter(line) || (line.kind === 'compact-summary' && attachSummary(work, line))) return;
      const skill = work.at(-1);
      if (line.kind === 'meta' && skill?.kind === 'tool' && skill.name === 'Skill' && skill.details === null) {
        skill.details = textOf(line).trim();
        return;
      }
      const item = entryOf(context, line);
      if (item === null) return;
      const before = line.kind === 'retry' && tries !== null && work.at(-1) === tries ? work.pop() : undefined;
      const next = { ...item, id: before?.id ?? item.id };
      if (line.kind === 'retry') tries = next;
      work.push(next);
    } else if (block.type === 'text' || isNarration(block)) {
      const value = str(block.type === 'text' ? block.text : block.thinking);
      if (value.trim() === '') return;
      if (at > lastCall) {
        reply.push(value);
        replyLines.add(line.uuid);
      }
      else work.push({ kind: 'note', id, text: value, ...(isForYou(value) ? { forYou: true as const } : {}) });
    } else if (thinkingBlocks.has(block.type)) {
      work.push({ kind: 'thinking', id, text: str(block.thinking), ms: gap });
      counts.thinking++;
      counts.thinkingMs += gap ?? 0;
    } else if (block.type === 'tool_use') {
      const name = str(block.name);
      if (listTools.has(name)) {
        work.push(tasksOf(context, name, record(block.input), str(block.id) || id));
      } else if (name === 'EndConversation') {
        work.push({ kind: 'notice', id: str(block.id) || id, tone: 'info', text: 'Claude ended the conversation', resetsAt: null });
      } else if (name === 'AskUserQuestion') {
        const ask = str(block.id) || id;
        context.tools.push(ask);
        work.push(questionOf(ask, line.timestamp ?? null, block.input, context.results.get(ask), waits));
      } else {
        const tool = toolOf(context, block, line);
        if (listReads.has(name)) nextTasks(context.tasks, name, record(block.input), context.results.get(tool.id));
        work.push(tool);
        if (subagentTools.has(name)) {
          counts.subagents++;
          const family = familyOf(context, tool.id);
          families.push(family);
          agents.push(agentOf(context, tool, record(block.input), family));
        } else counts.tools++;
        if (tool.error) counts.errors++;
        if (tool.refused !== undefined) counts.refused = (counts.refused ?? 0) + 1;
      }
    }
  });
  return { work, counts, reply, replyLines, agents, families };
}

function familyOf(context: Context, id: string): Subagent[] {
  const own = context.subagents.get(id);
  return own === undefined ? [] : [own, ...(context.agents.get(own.agentId) ?? []).filter((agent) => agent !== own)];
}

const tokensOf = ({ tokens, context }: TurnAgent): { tokens: number | null; context: number | null } => ({ tokens, context });

function agentOf(context: Context, tool: Pick<ChatToolCall, 'id' | 'name' | 'time'>, input: Readonly<Record<string, unknown>>, family: readonly Subagent[]): TurnAgent {
  const result = context.results.get(tool.id);
  const notified = context.finished.get(tool.id);
  const running = context.live && (result?.meta?.status === 'async_launched' ? notified === undefined : result === undefined);
  return turnAgentOf({ id: tool.id, tool: tool.name, input, time: tool.time, result, notified, family, running });
}

function filesPart(context: Context, lines: readonly TranscriptLine[], replyLines: ReadonlySet<string>): Pick<ChatTurn, 'files' | 'links'> {
  const until = context.order.get(lines.at(-1)?.uuid ?? '') ?? -1;
  const touched = (name: string): string[] => (context.touched.get(name) ?? []).flatMap((item) => (item.at <= until ? [item.path] : []));
  const work = context.work.flatMap((item) => (item.at <= until ? [item.path] : []));
  const { files, links } = turnFilesOf(lines, replyLines, context.folder, context.extra, touched, work, context.network);
  return { ...(files.length === 0 ? {} : { files }), ...(Object.keys(links).length === 0 ? {} : { links }) };
}

function pauseOf(part: Part): number {
  return part.lines.reduce((sum, line, at) => (line.goesOn === true ? sum + Math.max(0, (timeOf(line) ?? 0) - ((at === 0 ? part.begin : timeOf(part.lines[at - 1])) ?? Infinity)) : sum), 0);
}

function turnRow(context: Context, turn: Turn, part: Part, last: boolean, whole: boolean): ChatTurn & { replyLines: Set<string> } {
  const end = last ? part.lines.find((line) => line.uuid === turn.end) : undefined;
  const stop = end?.kind === 'api-error' ? end : undefined;
  const waits = last && context.live && turn.endedBy === null && turn.start === context.lastTurn;
  const { work, counts, reply, replyLines, agents, families } = workOf(context, entriesOf(part.lines, part.begin), stop, last, waits);
  const workTokens = workTokensOf(part.lines, agents, families);
  const { begin } = part;
  const closing = end ?? part.lines.at(-1);
  const cut = part.lines.some(isNoResponse);
  const hasForkTime = closing !== undefined && closing.uuid === context.lastCopied;
  const finish = timeOf(closing !== undefined && (hasForkTime || isNoResponse(closing)) ? part.lines.slice(0, part.lines.indexOf(closing)).findLast((line) => timeOf(line) !== null) : closing);
  const real = (line: TranscriptLine | undefined): boolean => line?.model !== undefined && line.model !== '<synthetic>';
  const modelLine = real(end) ? end : end === undefined ? undefined : part.lines.findLast((line) => line.kind === 'reply' && real(line));
  return {
    kind: 'turn',
    id: `turn-${part.start.uuid}`,
    work,
    counts,
    reply: reply.join('\n\n'),
    end: last && !cut ? turn.endedBy : null,
    ...(cut ? { cut: true as const } : {}),
    ms: whole && turn.durationMs !== undefined ? turn.durationMs : begin !== null && finish !== null ? Math.max(0, finish - begin - pauseOf(part)) : null,
    started: begin === null ? null : new Date(begin).toISOString(),
    model: modelLine?.model ?? null,
    ...(modelLine?.effort === undefined ? {} : { effort: modelLine.effort }),
    ...(modelLine?.usage?.speed === 'fast' ? { fast: true as const } : {}),
    finished: hasForkTime || cut ? null : (end?.timestamp ?? null),
    outputTokens: outputTokensOf(part.lines),
    ...(workTokens.total === null ? {} : { workTokens }),
    ...(agents.length === 0 ? {} : { agents }),
    ...(end === undefined || cut ? {} : { endLine: end.uuid }),
    ...filesPart(context, part.lines, replyLines),
    replyLines,
  };
}

const splitsTurn = (line: TranscriptLine): boolean => line.kind === 'prompt' || line.kind === 'queued-prompt' || (line.arrival !== undefined && readAgentMessage(line.arrival.text) !== null);

function partsOf(start: TranscriptLine, lines: readonly TranscriptLine[]): Part[] {
  const parts: Part[] = [{ start, begin: timeOf(start), lines: [] }];
  let latest = timeOf(start);
  for (const line of lines) {
    const time = timeOf(line);
    if (time !== null) latest = Math.max(latest ?? time, time);
    if (splitsTurn(line)) parts.push({ start: line, begin: latest, lines: [] });
    else parts.at(-1)?.lines.push(line);
  }
  return parts;
}

function turnRows(context: Context, turn: Turn, lines: readonly TranscriptLine[]): ChatRow[] {
  const [first, ...rest] = lines;
  if (first === undefined) return [];
  if (isPingLine(first) && !rest.some(splitsTurn)) {
    const usage = rest.findLast((line) => line.kind === 'reply' && line.usage !== undefined && line.model !== '<synthetic>')?.usage;
    const count = (value: unknown): number | null => (typeof value === 'number' ? value : null);
    const row: ChatKeepWarm = { kind: 'keep-warm', id: first.uuid, time: first.timestamp ?? null, cacheRead: count(usage?.cache_read_input_tokens), cacheWrite: count(usage?.cache_creation_input_tokens) };
    for (const line of lines) aim(context, line.uuid, { row: row.id, open: false });
    return [row];
  }
  const opened = first.kind !== 'reply' && first.kind !== 'api-error';
  const opener = opened ? rowOf(context, first) : null;
  const rows: ChatRow[] = opener === null ? [] : [opener];
  if (opener !== null) aimRow(context, first.uuid, opener);
  const parts = partsOf(first, opened ? rest : lines);
  const diffEnds = new Map<string, ChatTurn>();
  let diff = first.uuid;
  parts.forEach((part, index) => {
    if (part.start.kind === 'prompt') diff = part.start.uuid;
    if (index > 0) {
      rows.push(rowOf(context, part.start) ?? promptRow(part.start));
      aim(context, part.start.uuid, { row: part.start.uuid, open: false });
    }
    const { replyLines, ...row } = turnRow(context, turn, part, index === parts.length - 1, parts.length === 1);
    for (const line of part.lines) aim(context, line.uuid, { row: row.id, open: line.uuid !== turn.end && !replyLines.has(line.uuid) });
    aimItems(context, row, part.lines, replyLines);
    if (index < parts.length - 1 && row.reply === '' && row.work.every((item) => item.kind === 'report')) rows.push(...row.work.flatMap((item) => (item.kind === 'report' ? [item] : [])));
    else if (row.work.length > 0 || row.reply !== '' || row.end !== null || row.cut === true) {
      rows.push(row);
      diffEnds.set(diff, row);
    }
  });
  for (const [id, row] of diffEnds) {
    const changes = context.changes.get(id);
    if (changes !== undefined) Object.assign(row, { changes, ...(row.id === `turn-${id}` ? {} : { diff: id }) });
  }
  const stop = turn.endedBy === 'api-error' ? lines.find((line) => line.uuid === turn.end) : undefined;
  rows.push(...lines.filter(standsAfter).flatMap((line) => entryOf(context, line) ?? []));
  return stop === undefined ? rows : [...rows, noticeOf(stop)];
}

function aimRow(context: Context, uuid: string, row: ChatRow): void {
  aim(context, uuid, { row: row.id, open: false });
  aim(context, `item:${row.id}`, { row: row.id, open: false, folds: [row.id] });
}

function* walk(context: Context, uuids: readonly string[], byUuid: ReadonlyMap<string, TranscriptLine>, turnOf: ReadonlyMap<string, Turn>, withChildren: boolean, rows: ChatRow[] = [], placed = new Set<string>()): Generator<void, ChatRow[]> {
  for (const uuid of uuids) {
    yield;
    const line = byUuid.get(uuid);
    const turn = turnOf.get(uuid);
    if (line === undefined || (turn === undefined ? isNoResponse(line) : placed.has(turn.start))) continue;
    if (withChildren) rows.push(...childrenUntil(context, timeOf(line)));
    if (turn !== undefined) {
      placed.add(turn.start);
      rows.push(...turnRows(context, turn, turn.lines.flatMap((id) => byUuid.get(id) ?? [])));
    } else if (line.kind === 'command-output' && attachOutput(rows, line)) {
      continue;
    } else if (line.kind === 'compact-summary' && attachSummary(rows, line)) {
      continue;
    } else {
      const row = rowOf(context, line);
      if (row !== null) rows.splice(isCompact(row) ? dividerAt(rows) : rows.length, 0, row);
      if (row !== null) aimRow(context, line.uuid, row);
    }
  }
  return rows;
}

function sidePathRow(context: Context, path: SidePath, byUuid: ReadonlyMap<string, TranscriptLine>, turnOf: ReadonlyMap<string, Turn>): ChatSidePath | null {
  const lines = path.lines.flatMap((uuid) => byUuid.get(uuid) ?? []);
  const replies = new Set(lines.flatMap((line) => (line.kind === 'reply' && line.messageId !== undefined ? [line.messageId] : [])));
  const count = lines.filter((line) => line.kind === 'prompt').length + replies.size;
  if (count === 0) return null;
  const id = `side-${path.lines[0] ?? ''}`;
  context.side = id;
  const rows = atOnce(walk(context, path.lines, byUuid, turnOf, false));
  context.side = null;
  for (const uuid of path.lines) if (!context.targets.has(uuid)) context.targets.set(uuid, { row: id, open: true, mark: id });
  return { kind: 'side-path', id, count, time: lines.at(-1)?.timestamp ?? null, rows };
}

function tailStart(mainLine: readonly string[], turnOf: ReadonlyMap<string, Turn>): number {
  let at = mainLine.length;
  while (at > 0 && !turnOf.has(mainLine[at - 1] ?? '')) at--;
  const last = turnOf.get(mainLine[at - 1] ?? '');
  while (at > 0 && turnOf.get(mainLine[at - 1] ?? '') === last) at--;
  return at;
}

const shapeOf = (turn: Turn | undefined): unknown[] => [turn?.lines.length, turn?.end, turn?.endedBy, turn?.durationMs];

function reusable(kept: Kept, mainLine: readonly string[], byUuid: ReadonlyMap<string, TranscriptLine>, turnOf: ReadonlyMap<string, Turn>, facts: readonly unknown[]): boolean {
  if (mainLine.length < kept.at || facts.length !== kept.facts.length || facts.some((fact, index) => fact !== kept.facts[index])) return false;
  for (let index = 0; index < kept.at; index++) {
    const uuid = mainLine[index] ?? '';
    const turn = turnOf.get(uuid);
    const start = turn?.start ?? null;
    if (byUuid.get(uuid) !== kept.lines[index] || start !== kept.starts[index]) return false;
    if (start !== null && start !== kept.starts[index - 1] && shapeOf(turn).some((value, at) => value !== kept.turns.get(start)?.[at])) return false;
  }
  return true;
}

const linesOf = perLines((lines): ReadonlyMap<string, TranscriptLine> => new Map(lines.map((line) => [line.uuid, line])));

export function chatBuilder(network?: NetworkPlaces): (session: SessionModel, children?: readonly ChatChildSession[], live?: boolean, folder?: string | null, extra?: readonly string[]) => Generator<void, ChatView> {
  let kept: Kept | null = null;
  const countsOf = createTurnCounts(diskFile, diskStamp);
  return function* (session, children = [], live = true, folder = session.relocatedCwd ?? session.cwd ?? null, extra = []) {
    const byUuid = linesOf(session.lines);
    const counts = countsOf(session);
    yield;
    const context = contextOf(session, children, live, folder, extra, network, counts);
    const turnOf = new Map<string, Turn>();
    for (const turn of session.turns) for (const uuid of turn.lines) turnOf.set(uuid, turn);
    const childrenKey = JSON.stringify(context.children);
    const base = kept !== null && reusable(kept, session.mainLine, byUuid, turnOf, factsOf(context, kept.tools, childrenKey)) ? kept : null;
    if (base !== null) Object.assign(context, { targets: new Map(base.targets), lanes: new Map(base.lanes), tasks: new Map(base.tasks), children: [...base.children], tools: [...base.tools] });
    const rows = [...(base?.rows ?? [])];
    const placed = new Set(base?.turns.keys());
    const from = base?.at ?? 0;
    const tail = Math.max(from, tailStart(session.mainLine, turnOf));
    yield* walk(context, session.mainLine.slice(from, tail), byUuid, turnOf, true, rows, placed);
    if (base === null || tail > from) {
      const prefix = session.mainLine.slice(0, tail);
      const turns = new Map<string, unknown[]>();
      for (const uuid of prefix) {
        const turn = turnOf.get(uuid);
        if (turn !== undefined && !turns.has(turn.start)) turns.set(turn.start, shapeOf(turn));
      }
      kept = {
        at: tail,
        lines: prefix.map((uuid) => byUuid.get(uuid)),
        starts: prefix.map((uuid) => turnOf.get(uuid)?.start ?? null),
        turns,
        rows: [...rows],
        targets: new Map(context.targets),
        lanes: new Map(context.lanes),
        tasks: new Map(context.tasks),
        children: [...context.children],
        tools: [...context.tools],
        facts: factsOf(context, context.tools, childrenKey),
      };
    }
    yield* walk(context, session.mainLine.slice(tail), byUuid, turnOf, true, rows, placed);
    return finish(session, context, rows, byUuid, turnOf);
  };
}

export function chatOf(session: SessionModel, children: readonly ChatChildSession[] = [], live = true, folder: string | null = session.relocatedCwd ?? session.cwd ?? null): ChatView {
  return atOnce(chatBuilder()(session, children, live, folder));
}

const promptRows = new Set<ChatRow['kind']>(['prompt', 'command', 'shell']);

export function markReplyKinds(rows: readonly ChatRow[], live: boolean): void {
  let turns: ChatTurn[] = [];
  const close = (rest: boolean): void => {
    const last = turns.at(-1);
    const final = rest && last?.end === 'reply' && last.reply !== '' ? last : undefined;
    const interim = new Set(turns.filter((turn) => turn !== final && turn.reply !== '' && (turn.end === 'reply' || (turn === last && turn.end === null && !rest))));
    for (const turn of turns) {
      const kind = turn === final ? (interim.size > 0 ? 'final' : 'only') : interim.has(turn) ? 'interim' : undefined;
      if (kind === undefined) delete turn.replyKind;
      else turn.replyKind = kind;
    }
    turns = [];
  };
  for (const row of rows) {
    if (promptRows.has(row.kind)) close(true);
    else if (row.kind === 'turn') turns.push(row);
  }
  close(!live);
}

export function shownBefore(targets: Pick<ChatTargets, 'has'>, uuid: string | null, byUuid: ReadonlyMap<string, TranscriptLine>): string | null {
  const seen = new Set<string>();
  for (let at = uuid; at !== null && !seen.has(at); at = byUuid.get(at)?.parent ?? null) {
    if (targets.has(at)) return at;
    seen.add(at);
  }
  return null;
}

function finish(session: SessionModel, context: Context, rows: ChatRow[], byUuid: ReadonlyMap<string, TranscriptLine>, turnOf: ReadonlyMap<string, Turn>): ChatView {
  markReplyKinds(rows, context.live);
  const tasks = [...context.tasks.values()];
  rows.push(...childrenUntil(context, Infinity));
  for (const path of session.sidePaths) {
    const leaves = context.targets.get(shownBefore(context.targets, path.leavesAt, byUuid) ?? '')?.row;
    const row = sidePathRow(context, path, byUuid, turnOf);
    if (row === null) continue;
    const at = leaves === undefined ? -1 : rows.findIndex((item) => item.id === leaves);
    rows.splice(at + 1, 0, row);
  }
  return {
    start: session.lines[0]?.timestamp ?? null,
    version: session.lines.find((line) => line.version !== undefined)?.version ?? null,
    branch: session.mainLine.flatMap((uuid) => byUuid.get(uuid)?.gitBranch || []).at(-1) ?? null,
    rows,
    tasks,
    targets: context.targets,
    lanes: context.lanes,
  };
}
