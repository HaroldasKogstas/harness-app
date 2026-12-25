import type { Origin, Project } from './sessions.ts';
import type { ProseWidth, TranscriptView } from './settings.ts';
import type { PendingWait } from './waits.ts';
import { draftText, isCommand, type DraftPart, type FilePart } from './draft.ts';
import type { DiffCounts } from './diffs.ts';
import type { WarmSwitch } from './keep-warm.ts';

export const endTarget = ':end';

export const startTarget = ':start';

export const finalReplyTarget = (direction: 'next' | 'previous', row: string): string => `:${direction}-final-reply:${row}`;

export const promptOfTarget = (row: string): string => `:prompt-of:${row}`;

export type ChatThinking = { kind: 'thinking'; id: string; text: string; ms: number | null };

export type ChatNote = { kind: 'note'; id: string; text: string; forYou?: true };

export type SubagentLane = { agentId: string; type: string | null; name: string; uses: number; tokens: number | null; context: number | null; ms: number | null; running: boolean; now: string | null; since?: number; ended?: 'failed' | 'stopped' };

export type ChatToolCall = {
  kind: 'tool';
  id: string;
  name: string;
  label: string;
  argument: string;
  result: string | null;
  error: boolean;
  errorText: string | null;
  refused?: string;
  quiet: boolean;
  subagent: SubagentLane | null;
  details: string | null;
  time: string | null;
  outputFile: string | null;
  tail: string[] | null;
  images?: number;
  activity?: string;
  description?: string;
};

export type BackgroundKind = 'shell' | 'agent' | 'workflow' | 'monitor' | 'loop' | 'task';

export type ChatBackgroundTask = { id: string; kind: BackgroundKind; title: string; startedAt: number | null; line: string | null; toolUseId: string | null; stoppable: boolean };

export type ChatTask = { subject: string; active: string; status: string };

export type ChatTasks = { kind: 'tasks'; id: string; done: number; total: number; now: string | null };

export type ChatNotice = { kind: 'notice'; id: string; tone: 'info' | 'warn' | 'error'; text: string; resetsAt: number | null; signIn?: true };

export type ChatInterrupt = { kind: 'interrupt'; id: string; time: string | null };

export type ChatMessage = { kind: 'message'; id: string; from: string; text: string; session?: string; device?: string };

export type ChatReport = { kind: 'report'; id: string; title: string; text: string; time: string | null; from?: 'agent' | 'command' | 'monitor'; failed?: true };

export type ChatChild = { kind: 'child'; id: string; sessionId: string; name: string };

export type ChatHooks = { kind: 'hooks'; id: string; text: string; said?: true };

export type ChatCompaction = { kind: 'compaction'; id: string; preTokens: number | null; postTokens: number | null; ms: number | null; trigger: string | null; summary: string };

export type ChatLine = { kind: 'line'; id: string; line: string };

export type ChatSidePath = { kind: 'side-path'; id: string; count: number; time: string | null; rows: ChatRow[] };

export type ChatGap = { kind: 'gap'; id: string; part: number; text: string };

export type ChatForkMark = { kind: 'fork-mark'; id: string; source: string; name: string; time: string | null; at: string | null };

export type ChatForks = { kind: 'forks'; id: string; forks: Array<{ sessionId: string; name: string }> };

export type ChatKeepWarm = { kind: 'keep-warm'; id: string; time: string | null; cacheRead: number | null; cacheWrite: number | null };

export type ChatWarmSwitch = { kind: 'warm-switch'; id: string } & Omit<WarmSwitch, 'id'>;

export type ChatSideQuestion = { kind: 'side-question'; id: string; question: string; answer: string | null; error: string | null; running: boolean; at: number; model: string | null; effort: string | null; turn: string | null };

export type ChatAnswer = { picked: string[]; text: string | null; note: string | null };

export type ChatAsked = { header: string; question: string; multiSelect: boolean; options: Array<{ label: string; description: string }>; answer: ChatAnswer | null };

export type ChatQuestion = { kind: 'question'; id: string; time: string | null; state: 'waits' | 'answered' | 'not-answered'; questions: ChatAsked[]; note: string | null };

export type ChatFocus = { id: number; row: string; offset: number | null; open: boolean; folds?: string[]; mark?: string };

export type FindHit = { target: string; row: string; mark: string; you?: true };

export type WorkItem =
  | ChatThinking
  | ChatNote
  | ChatToolCall
  | ChatTasks
  | ChatNotice
  | ChatInterrupt
  | ChatMessage
  | ChatReport
  | ChatChild
  | ChatHooks
  | ChatCompaction
  | ChatLine
  | ChatQuestion;

export type WorkCounts = { tools: number; subagents: number; thinking: number; thinkingMs: number; errors: number; refused?: number };

export type TurnAgentState = 'done' | 'failed' | 'stopped' | 'running';

export type TurnAgent = { id: string; name: string; type: string | null; model: string | null; started: string | null; ms: number | null; tokens: number | null; context: number | null; uses: number | null; state: TurnAgentState };

export type WorkTokens = { total: number | null; main: number | null; subagents: number | null; cacheReads: number | null };

export type ChatFile = { path: string; name: string; image: boolean; caption: string | null; size: number | null; mtime: number | null; exists: boolean; width?: number; height?: number };

export type ChatLinkTarget = { path: string; exists: boolean; folder?: boolean; line?: number };

export type ChatTurn = {
  kind: 'turn';
  id: string;
  work: WorkItem[];
  counts: WorkCounts;
  reply: string;
  end: 'reply' | 'api-error' | 'interrupt' | null;
  ms: number | null;
  started: string | null;
  model: string | null;
  effort?: string;
  fast?: true;
  finished: string | null;
  outputTokens: number | null;
  cut?: true;
  workTokens?: WorkTokens;
  agents?: TurnAgent[];
  replyKind?: 'final' | 'only' | 'interim';
  endLine?: string;
  changes?: DiffCounts;
  diff?: string;
  files?: ChatFile[];
  links?: Record<string, ChatLinkTarget>;
};

export const diffOfTurn = (turn: ChatTurn): string => turn.diff ?? turn.id.replace(/^turn-/, '');

export type ChatPrompt = { kind: 'prompt'; id: string; text: string; time: string | null; pastes: string[]; files?: FilePart[]; images?: number; copied?: true; sending?: true };

export type SendingPrompt = { id: string; parts: readonly DraftPart[]; at: number; steer?: true };

export function sendingRow({ id, parts, at }: SendingPrompt): ChatPrompt | ChatCommand {
  const time = new Date(at).toISOString();
  if (isCommand(parts)) return { kind: 'command', id, command: draftText(parts).trim(), output: '', time, sending: true };
  const files = parts.flatMap((part) => (part.kind === 'file' ? [part] : []));
  return { kind: 'prompt', id, text: draftText(parts), time, pastes: parts.flatMap((part) => (part.kind === 'paste' ? [part.text] : [])), ...(files.length === 0 ? {} : { files }), sending: true };
}

export type ChatCommand = { kind: 'command'; id: string; command: string; output: string; time: string | null; sending?: true };

export type ChatShell = { kind: 'shell'; id: string; command: string; output: string; error: boolean; time: string | null; folder: string | null };

export type ChatRow =
  | ChatPrompt
  | ChatTurn
  | ChatCommand
  | ChatShell
  | ChatReport
  | ChatMessage
  | ChatChild
  | ChatNotice
  | ChatInterrupt
  | ChatHooks
  | ChatCompaction
  | ChatGap
  | ChatSidePath
  | ChatForkMark
  | ChatForks
  | ChatKeepWarm
  | ChatWarmSwitch
  | ChatSideQuestion
  | ChatLine;

export type ChatModel = { start: string | null; version: string | null; branch: string | null; rows: ChatRow[]; tasks: ChatTask[] };

export type ChatChildSession = { sessionId: string; name: string; created: number | null };

export type ChatHeader = { project: Project | null; branch: string | null; origin: Origin; start: string | null; version: string | null };

export type OpenQuestion = { target: string; lines: string[] };

export type ChatUpdate = { header: ChatHeader | null; tasks?: ChatTask[]; background?: ChatBackgroundTask[]; rows: ChatRow[]; stays?: Record<string, number>; order: string[]; live: ChatLive | null; focus: ChatFocus | null; view: TranscriptView; width: ProseWidth; asked?: OpenQuestion; atRest?: true };

export type ChatWaiting = { kind: PendingWait['kind']; text: string };

export type ChatActivity = { text: string; since: number | null };

export type ChatLive = { startedAt: number; outputTokens: number; now: string | null; reply: string; said?: true; joined?: true; partial?: true; toolSeconds: number | null; waiting: ChatWaiting | null; activity: ChatActivity | null; hook?: ChatActivity; compacting?: true };

export type OpenAt =
  | { kind: 'message' | 'prompt' | 'notice' | 'turn'; uuid: string }
  | { kind: 'tool'; toolUseId: string }
  | { kind: 'card' }
  | { kind: 'hit'; query: string; uuid?: string };

export function jumpOf(at: string | OpenAt): { target: string; find?: string } | { target?: undefined; find: string } {
  if (typeof at === 'string') return { target: at };
  switch (at.kind) {
    case 'hit':
      return at.uuid === undefined ? { find: at.query } : { find: at.query, target: at.uuid };
    case 'card':
      return { target: ':end' };
    case 'tool':
      return { target: `item:${at.toolUseId}` };
    case 'turn':
      return { target: `turn:${at.uuid}` };
    default:
      return { target: at.uuid };
  }
}

export type ToolResultPart = { kind: 'text'; text: string } | { kind: 'image'; mime: string; src: string };

export type ToolFile = { path: string; name: string; size: number | null; mime: string; src: string };

export type ToolDetail = { input: Record<string, unknown>; result: ToolResultPart[] | null; error: boolean; meta: Record<string, unknown> | null; files: ToolFile[]; tools?: ChatToolCall[] };
