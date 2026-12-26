import type { ButtonHTMLAttributes, ComponentType, MouseEvent, ReactNode } from 'react';
import { z } from 'zod';
import type { AppIcon } from '@harness/protocol/app-icons';
import type { Key, KeyContext } from '@harness/protocol/keys';
import type { ListSort } from '@harness/protocol/list-sort';
import type { DialogKind } from '@harness/protocol/terminals';
import type {
  GuardAnswer,
  GuardedAction,
  ListedSession,
  LiveEvent,
  MarkName,
  TurnStart,
  MarksView,
  MarkTarget,
  NeedsKind,
  Origin,
  Project,
  RegistryProcess,
  RegistryStatus,
  RegistryWait,
  SeenAction,
  SessionFiles,
  DeletePlan,
  DeleteResult,
  ImportPlan,
  Elsewhere,
  SessionLink,
  SessionLinks,
  SessionListEvent,
  SessionState,
  SessionStateEvent,
} from '@harness/protocol/sessions';
import type { LimitHitEvent, LimitHitView, LimitView, OpenFileOptions, SaveFileOptions } from '@harness/protocol';
export type { OpenFileOptions, SaveFileOptions };
import type { FillProgress, Per, SessionTotals, StackBy, SumsQuery, UsageRanks, UsageStats, UsageSums, WordSums, WordsQuery, WordTally } from '@harness/protocol/usage';
import type { AgentSearch } from '@harness/protocol/agent-search';
import type { DateRange, SearchFilters, SearchKind, SearchList, SearchListRequest, SearchQuery, SearchResult, SearchSort, Snippet } from '@harness/protocol/search';
export { sentFiles, toolSummary } from '@harness/protocol/tools';
export { colorsVersion, onColors } from '@harness/protocol/color-scheme';
export { drawSoon, onFrame } from '@harness/protocol/frames';
export { AgentSearchHit as AgentSearchHitSchema, AgentSearchRun as AgentSearchRunSchema, idleAgentSearch, type AgentSearch, type AgentSearchHit, type AgentSearchRun } from '@harness/protocol/agent-search';
export { allSearchFilters, allTime, dateRanges, DateRange as DateRangeSchema, formSpans, keyTerms, markParts, rangeBounds, parseQuery, queryTerms, searchKinds, withoutTerms, searchPartSize, searchSorts, SearchFilters as SearchFiltersSchema, SearchListRequest as SearchListRequestSchema, SearchQuery as SearchQuerySchema } from '@harness/protocol/search';
export type { DateRange, SearchFilters, SearchKind, SearchList, SearchListRequest, SearchQuery, SearchResult, SearchSort, Snippet };
import type { ChatTask, OpenAt, SubagentLane, ToolDetail, ToolFile, ToolResultPart } from '@harness/protocol/chat';
import type { DiffCounts, DiffHunk, DiffLine, FileChange, SessionChanges, TurnChange } from '@harness/protocol/diffs';
export type { DiffLine } from '@harness/protocol/diffs';
export { countsOf, linesOfHunks, parseGitDiff } from '@harness/protocol/diffs';
export { limitName, modelLabel, resetTime, wholeMinute } from '@harness/protocol/usage';
export { ago, clock, clockSeconds, day, dayWithYear, fullTime, sameDay, stamp, weekday } from '@harness/protocol/when';
export { plainMarkdown } from '@harness/protocol/plain';
export { alertText, noText } from '@harness/protocol/alert-text';
export { incognitoAlert, incognitoName } from '@harness/protocol/incognito';
export { elapsed, took } from '@harness/protocol/took';
export { sortRows, ListSort, compareText, compareTextLoose, compareTextNatural, type SortValue } from '@harness/protocol/list-sort';
export { showsInExplorer } from '@harness/protocol/executables';
export { skippedFolders } from '@harness/protocol/file-events';
export { inSlices } from '@harness/protocol/slices';
export { commentsPrompt, isOutdated, parseCommentsPrompt, type DiffComment, type DiffSide } from '@harness/protocol/diff-comments';
export type { DiffCounts, DiffHunk, FileChange, SessionChanges, TurnChange };
export { seriesOf, shownNetworks, SystemHistory as SystemHistorySchema, SystemSample as SystemSampleSchema, SystemState as SystemStateSchema } from '@harness/protocol/system';
import type { SystemHistory, SystemState } from '@harness/protocol/system';
export type { SystemDisk, SystemGpu, SystemHistory, SystemNetwork, SystemSample, SystemState } from '@harness/protocol/system';
import type { LastAnswer, Pc, PcBase, PcChoice, PcPick, PcPickProps } from './pcs.ts';
import type { TranscriptReader } from './transcript.ts';

export type * from './transcript.ts';
export { linesAfter } from './lines-after.ts';
export { turnRuns } from '@harness/protocol/sessions';
export { createClocks, everyPc, knownAnswers, pcsValue, pickedPcs, sessionPc, sessionValue, togglePc, type ClockGap, type KnownAnswer, type LastAnswer, type Pc, type PcBase, type PcChoice, type PcPick, type PcPickProps, type PcPlace } from './pcs.ts';
export { colorEntry, colorName, colorPalette, ColorSchema, cssColor, hexOf, type ColorEntryOptions } from './colors.ts';
export type { Key, KeyContext };
export type { ImportPlan };
export type { ListedSession, LiveEvent, TurnStart, MarkName, MarksView, MarkTarget, NeedsKind, Origin, Project, RegistryProcess, RegistryStatus, RegistryWait, SeenAction, SessionLink, SessionLinks, SessionListEvent, SessionState, SessionStateEvent };
export type { FillProgress, LimitHitEvent, LimitHitView, LimitView, Per, SessionTotals, StackBy, SumsQuery, UsageStats, UsageSums, WordSums, WordsQuery, WordTally };
export type { ChatTask, OpenAt, SubagentLane, ToolDetail, ToolFile, ToolResultPart };
export { z };

export type SessionList = {
  ready?: Promise<void>;
  list(): readonly ListedSession[];
  get(sessionId: string): ListedSession | undefined;
  links(sessionId: string): SessionLinks;
  subscribe(listener: (event: SessionListEvent) => void): () => void;
};

export type SessionRegistry = {
  processes(): readonly RegistryProcess[];
  subscribe(listener: (processes: readonly RegistryProcess[]) => void): () => void;
};

export type SessionStates = {
  ready?: Promise<void>;
  state(sessionId: string): SessionState;
  all(): Readonly<Record<string, SessionState>>;
  subscribe(listener: (event: SessionStateEvent) => void): () => void;
};

export type LiveEvents = {
  subscribe(listener: (event: LiveEvent) => void): () => void;
  past(since: number): Promise<LiveEvent[]>;
};

export type OutputEvent = { sessionId: string; at: number } & (
  | { kind: 'running' }
  | { kind: 'message' }
  | { kind: 'chars'; chars: number }
  | { kind: 'estimate'; tokens: number }
  | { kind: 'tokens'; tokens: number; thinking?: number }
  | { kind: 'tool'; name: string | null; id?: string }
  | { kind: 'thinking'; open: boolean }
  | { kind: 'compacting'; open: boolean }
  | { kind: 'end' }
);

export type OutputEvents = {
  subscribe(listener: (event: OutputEvent) => void): () => void;
};

export type Away = {
  get(): boolean;
  focused?(): boolean;
  lastInput?(): number;
  subscribe(listener: (away: boolean) => void): () => void;
};

export type Marks = {
  all(): MarksView;
  guard(target: MarkTarget, mark: MarkName): GuardAnswer;
  set(target: MarkTarget, mark: MarkName, on: boolean): void;
  seen(sessionId: string, action: SeenAction): () => void;
  subscribe(listener: (marks: MarksView) => void): () => void;
};

export type SearchProgress = { building: boolean; done: number; total: number; down?: boolean };

export type DeviceSearchList = { results: SearchResult[]; total: number; weak: number; near: number; top: number | null; resultProjects: number };

export type DeviceSearch = { state: 'ok'; list: DeviceSearchList } | { state: 'refused' | 'silent' | 'off' };

export type PeerDevice = { deviceId: string; name: string; online: boolean };

export type OnDevice = { device?: string | null };

export type PeerAnswer<T> = { device: string; name: string } & ({ state: 'asking'; last?: LastAnswer<T> | null } | { state: 'ok'; value: T; late: boolean; at?: number } | { state: 'missing'; off: boolean; text: string; last?: LastAnswer<T> | null });

export type LastCall = { as: string; fits(was: unknown, now: unknown, at: number): boolean };

export type PeerProjects = { home(device: string, project: { path: string; name: string }): { path: string; name: string; here: boolean }; folders(device: string, paths: readonly string[]): string[]; list(device: string): Array<{ path: string; name: string; sessions: number }> };

export type DeviceChoice = { value: string; here: boolean; peers: readonly PeerDevice[] };

export function deviceChoice(peers: readonly PeerDevice[], value: string | undefined, own: 'all' | 'this'): DeviceChoice {
  const one = peers.find((peer) => peer.deviceId === value);
  if (one !== undefined) return { value: one.deviceId, here: false, peers: [one] };
  const all = value === 'all' || (value !== 'this' && own === 'all');
  return all ? { value: 'all', here: true, peers } : { value: 'this', here: true, peers: [] };
}

export const peerWaitMs = 400;

export const okAnswers = <T>(answers: readonly PeerAnswer<T>[]): Array<{ device: string; name: string; value: T; late: boolean }> => answers.flatMap((answer) => (answer.state === 'ok' ? [answer] : []));

export type Search = {
  list(request: SearchListRequest): Promise<SearchList>;
  device?(deviceId: string, request: SearchListRequest): Promise<DeviceSearch>;
  progress(): SearchProgress;
  subscribe(listener: (progress: SearchProgress) => void): () => void;
  onChange(listener: (sessions: readonly string[]) => void): () => void;
};

export type PromptPlace = 'sent' | 'tab' | 'closed-tab' | 'session' | 'stash' | 'kept';

export type PromptRecord = { key: string; place: PromptPlace; text: string; sessionId: string | null; uuid: string | null; project: string | null; time: number | null; first: boolean };

export type PromptRecords = {
  list(): Promise<PromptRecord[]>;
  subscribe(listener: () => void): () => void;
};

export type HarnessEvent = (
  | { kind: 'format-changed'; format: string; detail: string }
  | { kind: 'version'; product: 'Agent SDK' | 'Electron' | 'Node'; version: string; url: string }
  | { kind: 'rolled-back'; build: number; detail: string }
  | { kind: 'updated'; ok: boolean; detail: string }
  | { kind: 'crashed'; part: string; detail: string }
  | { kind: 'settings'; detail: string }
  | { kind: 'disk'; detail: string }
  | { kind: 'keep-going'; sessionId: string; detail: string }
  | { kind: 'keep-warm'; sessionId: string; detail: string }
) & { at: number; place?: string };

export type HarnessEvents = {
  list(): readonly HarnessEvent[];
  subscribe(listener: (event: HarnessEvent) => void): () => void;
};

export type Usage = {
  totals(sessionId: string): Promise<SessionTotals>;
  sums(query: SumsQuery): Promise<UsageSums>;
  wordSums(query: WordsQuery): Promise<WordSums>;
  stats(range: { from: number; to: number }): Promise<UsageStats>;
  heatmap(): Promise<UsageStats['heatmap']>;
  ranks(): Promise<UsageRanks>;
  partialBefore(): Promise<number | null>;
  progress(): Promise<FillProgress>;
  subscribe(listener: () => void): () => void;
};

export type Limits = {
  latest(): Promise<LimitView[]>;
  subscribe(listener: (limit: LimitView) => void): () => void;
  failedAt(): Promise<number | null>;
  subscribeRun(listener: () => void): () => void;
  hits(): Promise<LimitHitView[]>;
  subscribeHits(listener: (event: LimitHitEvent) => void): () => void;
};

export type GitFacts = { branch: string | null; commit: string | null; worktree: string | null; added: number; removed: number };

export type GitDiffKind = 'uncommitted' | 'branch';

export type Git = {
  facts(folder: string): Promise<GitFacts | null>;
  watch(folder: string, listener: () => void): () => void;
  diff(folder: string, kind: GitDiffKind): Promise<FileChange[] | null>;
};

export type SessionPlace = {
  of(sessionId: string): Promise<{ extraFolders: string[]; engine: string | null }>;
  subscribe(listener: (sessionId: string) => void): () => void;
};

export type PageStates = {
  get(page: string): Promise<unknown>;
  set(page: string, state: unknown): Promise<void>;
};

export type ContextView = {
  model: string | null;
  modelName: string | null;
  effort: string | null;
  fast: boolean;
  length: number | null;
  window: number;
  point: number | null;
  percent: number | null;
  usable: number | null;
};

export type ContextDetail = {
  categories: Array<{ id: string | null; name: string; tokens: number; kind: 'used' | 'free' | 'buffer' | 'deferred' }>;
  totalTokens: number;
  maxTokens: number;
  rawMaxTokens: number;
  memoryFiles: Array<{ path: string; tokens: number }>;
  mcpTools: Array<{ name: string; serverName: string; tokens: number }>;
  skills: Array<{ name: string; tokens: number }>;
  agents: Array<{ name: string; tokens: number }>;
};
export type McpServerView = { name: string; status: 'connected' | 'failed' | 'needs-auth' | 'pending' | 'disabled'; tools: number; error: string | null };
export type TaskKind = 'shell' | 'agent' | 'workflow' | 'monitor' | 'loop' | 'task';
export type RunningTask = { id: string; kind: TaskKind; name: string; startedAt: number; lastTool: string | null; summary: string | null; toolUseId?: string };
export type FinishedTask = { id: string; name: string; status: 'completed' | 'failed' | 'stopped'; summary: string; durationMs: number | null; outputFile: string };
export type TaskList = { running: RunningTask[]; finished: FinishedTask[] };
export type BackgroundTasks = {
  list(sessionId: string): Promise<TaskList | null>;
  stop(sessionId: string, taskId: string): Promise<void>;
  output(sessionId: string, taskId: string): Promise<string>;
  subscribe(listener: (sessionId: string) => void): () => void;
};
export type McpServers = {
  status(sessionId: string): Promise<McpServerView[] | null>;
  reconnect(sessionId: string, name: string): Promise<void>;
  toggle(sessionId: string, name: string, enabled: boolean): Promise<void>;
  subscribe(listener: (sessionId: string) => void): () => void;
};
export type SessionContext = {
  get(sessionId: string): Promise<ContextView | null>;
  detail(sessionId: string): Promise<ContextDetail | null>;
  subscribe(listener: (sessionId: string, pointMoved: boolean) => void): () => void;
};

export type WorktreeFolder = { path: string; branch: string | null; main: boolean };
export type MadeWorktree = { path: string; branch: string; sessionId: string | null; created: number };
export type Worktrees = {
  folders(project: string): Promise<WorktreeFolder[]>;
  made(): Promise<MadeWorktree[]>;
};

export type FolderWalk = { walks: string[]; skips: string[]; folders: string[]; background: boolean };
export type FolderSize = { path: string; size: number };
export type FolderWatch = { folders: string[]; skips: string[]; most: number };
export type FolderChanges = { take(): Promise<string[] | null>; stop(): void };
export type FolderSizes = { walk(walk: FolderWalk): Promise<FolderSize[]>; watch(watch: FolderWatch): FolderChanges };

export type HarnessDataPart = 'side-store' | 'search-index' | 'builds' | 'copies' | 'terminal-output' | 'attachments' | 'logs';
export type HarnessData = { sizes(): Promise<Array<{ part: HarnessDataPart; size: number }>> };

export type SqlValue = string | number | bigint | null | Uint8Array;
export type ExtensionStore = {
  run(sql: string, params?: readonly SqlValue[]): Promise<void>;
  all<T = Record<string, SqlValue>>(sql: string, params?: readonly SqlValue[]): Promise<T[]>;
};

export type Changes = {
  of(sessionId: string): Promise<SessionChanges | null>;
  rewind(sessionId: string, prompt: string): Promise<FileChange[] | null>;
  openInRider(sessionId: string, diff: string, file: string): Promise<string | null>;
};

export type GitReadKind = 'meta' | 'status' | 'refs' | 'log' | 'diff' | 'blob' | 'history' | 'search';
export type GitRead = { folder: string; args: string[]; kind: GitReadKind; key?: string; input?: string; cutAt?: number; wait?: 'user' | 'background' };
export type GitReadResult = { ok: true; stdout: string; cut: boolean } | { ok: false; reason: 'failed' | 'timeout' | 'canceled' | 'busy' | 'no-git' | 'not-a-repo'; code: number | null; stderr: string };
export type RepoChange = { tree: boolean; index: boolean; head: boolean; refs: boolean; state: boolean; forced: boolean };
export type RepoWatch = { stop(): void; now(): Promise<void>; show(visible: boolean): void };
export type GitOperationStart = {
  folder: string;
  kind: string;
  title: string;
  steps: Array<{ args: string[]; input?: string; program?: string; stash?: 'save' | 'restore' }>;
  network: boolean;
  automatic?: boolean;
  expect?: { head?: string | null; branch?: string | null };
  plan?: { todo?: string; messages?: string[]; bySha?: Record<string, string>; doneFile?: string; keep?: boolean };
};
export type GitOperationView = {
  id: string;
  folder: string;
  kind: string;
  title: string;
  command: string;
  state: 'waiting' | 'running' | 'done' | 'failed' | 'canceled' | 'unknown';
  waitsFor: string | null;
  failure: null | 'locked' | 'conflict' | 'auth' | 'rejected' | 'moved' | 'timeout' | 'other';
  startedAt: number;
  endedAt: number | null;
  code: number | null;
  progress: { phase: string; percent: number | null } | null;
  output: string;
  automatic: boolean;
  survives: boolean;
};
export type MuteRequest = 'toggle' | 'off' | { minutes: number | null };

export type GitPrompt = { id: string; operation: string; kind: 'askpass' | 'editor'; text: string; secret: boolean };
export type GitBlob = { folder: string; rev: string; path: string } | { folder: string; lfs: string } | { folder: string; file: string };
export type Repos = {
  read(read: GitRead): Promise<GitReadResult>;
  readBytes(read: GitRead): Promise<{ ok: true; bytes: Buffer } | Extract<GitReadResult, { ok: false }>>;
  stream(read: GitRead, onText: (text: string) => void): { done: Promise<GitReadResult>; cancel(): void };
  watch(folder: string, refresh: (change: RepoChange) => Promise<{ changed: boolean }>): RepoWatch;
  run(start: GitOperationStart): Promise<GitOperationView>;
  cancel(id: string): Promise<void>;
  operations(): readonly GitOperationView[];
  subscribeOperations(listener: (operations: readonly GitOperationView[]) => void): () => void;
  prompts(): readonly GitPrompt[];
  subscribePrompts(listener: (prompts: readonly GitPrompt[]) => void): () => void;
  answer(id: string, answer: { text: string } | { cancel: true }): Promise<void>;
  blobUrl(blob: GitBlob): string;
};

export type RecycleBin = { move(paths: readonly string[]): Promise<{ moved: string[]; refused: Array<{ path: string; reason: string }> }> };
export type RepoLock = { path: string; age: number; gitRuns: boolean; older: number[] };
export type RepoLocks = { check(folder: string): Promise<RepoLock | null>; remove(folder: string, sure?: boolean): Promise<{ error: string | null }> };

export type ProgramStart = { command: string; args: string[]; cwd?: string; wait?: boolean };
export type ProgramRead = { program: 'gh'; args: string[]; folder: string | null; input?: string };
export type Programs = { start(start: ProgramStart): Promise<{ error: string | null; code: number | null }>; read(read: ProgramRead): Promise<GitReadResult> };
export type SystemStats = {
  state(): SystemState;
  history(request: { keys: readonly string[]; range: number; points: number }): Promise<SystemHistory>;
  subscribe(listener: () => void): () => void;
};
export type ClaudeAskRequest = { folder: string; prompt: string; input: string };
export type ClaudeAsk = { ask(request: ClaudeAskRequest): { done: Promise<{ text: string } | { error: string }>; cancel(): void } };

export type PeerAlert = { device: string; deviceName: string; id: number; sessionId: string | null; name: string; project: string | null; kind: 'permission' | 'question' | 'plan' | 'finished' | 'error' | 'limit'; at: number; seen: boolean; text?: string | undefined };
export type PeerAlertEnd = { device: string; sessionId: string };
export type PeerAlerts = { subscribe(listener: (alert: PeerAlert) => void): () => void; subscribeEnds(listener: (end: PeerAlertEnd) => void): () => void };

export type CoreServices = {
  transcripts: TranscriptReader;
  changes: Changes;
  sessions: SessionList;
  harnessEvents: HarnessEvents;
  registry: SessionRegistry;
  states: SessionStates;
  liveEvents: LiveEvents;
  output: OutputEvents;
  elsewhere: { get(sessionId: string): Elsewhere | null };
  claudeFolder: string;
  builtInSounds: string;
  away: Away;
  marks: Marks;
  search: Search;
  prompts: PromptRecords;
  sessionFiles: { list(sessionId: string): Promise<SessionFiles>; copiedPart(sessionId: string): Promise<Array<{ from: string; name: string }>> };
  deletes: { plan(sessionIds: readonly string[], options?: { storage?: boolean }): Promise<DeletePlan>; run(sessionIds: readonly string[], options?: { storage?: boolean }): Promise<DeleteResult> };
  usage: Usage;
  limits: Limits;
  pageStates: PageStates;
  git: Git;
  repos: Repos;
  context: SessionContext;
  place: SessionPlace;
  mcp: McpServers;
  tasks: BackgroundTasks;
  worktrees: Worktrees;
  harnessData: HarnessData;
  folderSizes: FolderSizes;
  imports: { inspect(file: string): Promise<ImportPlan>; write(input: { file: string; folder: string; copy: boolean }): Promise<{ sessionId: string }> };
  recycleBin: RecycleBin;
  repoLocks: RepoLocks;
  programs: Programs;
  claude: ClaudeAsk;
  agentSearch: AgentSearch;
  system: SystemStats;
  peerAlerts: PeerAlerts;
};

export type DataSpec = { scope: 'session' | 'key' | 'all'; schema: z.ZodType; live?: true };
export type ActionSpec = { input: z.ZodType; output: z.ZodType; read?: true };
export type ExtensionAbout = { title: string; adds: string };

export type Shared = { about?: ExtensionAbout; data?: Record<string, DataSpec>; actions?: Record<string, ActionSpec>; settings?: Record<string, z.ZodType> };

type Data<S> = S extends { data: infer D extends Record<string, DataSpec> } ? D : Record<never, DataSpec>;
type Actions<S> = S extends { actions: infer A extends Record<string, ActionSpec> } ? A : Record<never, ActionSpec>;
type Settings<S> = S extends { settings: infer T extends Record<string, z.ZodType> } ? T : Record<never, z.ZodType>;
type Awaitable<T> = T | Promise<T>;

export type DataName<S> = keyof Data<S> & string;
export type ActionName<S> = keyof Actions<S> & string;
export type SettingName<S> = keyof Settings<S> & string;
export type SettingValue<S, N extends SettingName<S>> = Settings<S>[N] extends z.ZodType ? z.output<Settings<S>[N]> : never;
type DataSpecOf<S, D extends DataName<S>> = Data<S>[D] extends DataSpec ? Data<S>[D] : never;
type ActionSpecOf<S, A extends ActionName<S>> = Actions<S>[A] extends ActionSpec ? Actions<S>[A] : never;
export type DataValue<S, D extends DataName<S>> = z.output<DataSpecOf<S, D>['schema']>;
export type ActionInput<S, A extends ActionName<S>> = z.input<ActionSpecOf<S, A>['input']>;
export type ActionOutput<S, A extends ActionName<S>> = z.output<ActionSpecOf<S, A>['output']>;
type SessionArgs<S, D extends DataName<S>> = DataSpecOf<S, D>['scope'] extends 'session' ? [sessionId: string | null] : DataSpecOf<S, D>['scope'] extends 'key' ? [key: string | null] : [];
type CountData<S> = { [D in DataName<S>]: DataSpecOf<S, D>['scope'] extends 'all' ? (DataValue<S, D> extends number ? D : never) : never }[DataName<S>];

export function defineShared<const S extends Shared>(shared: S): S {
  return shared;
}

export type ModulePlace = 'sidebar' | 'rail' | 'status-line' | 'new-session';
export type ModuleSize = { width: 1 | 2; height: 1 | 2; low?: true };
export type ModuleProps = { sessionId: string | null; options?: Readonly<Record<string, string>>; size?: ModuleSize; open?: boolean };
export type ModuleOption = { id: string; title: string; values: ReadonlyArray<{ id: string; title: string }>; multi?: boolean; default?: string };
export type ModuleSpec = { id: string; place: ModulePlace; title: string; component: ComponentType<ModuleProps>; header?: ComponentType<ModuleProps>; ofPc?: true; everywhere?: true; slots?: 1 | 2; options?: readonly ModuleOption[]; pcs?: PcChoice; menu?(props: ModuleProps): MenuEntry[] };
export type RailPartHeight = { min: number; max: number; initial?: number };
export type RailPartSpec = { id: string; title: string; component: ComponentType<ModuleProps>; header?: ComponentType<ModuleProps>; height?: RailPartHeight; pcs?: PcChoice; menu?(props: ModuleProps): MenuEntry[] };
export type PageProps = { state: unknown; setState(state: unknown): void };
export type PageSpec<S = Shared> = { id: string; title: string; component: ComponentType<PageProps>; label?(state: unknown): string | null; button?: { count?: CountData<S>; peerCount?(state: SessionState): boolean; preview?: ComponentType<{ onClose(): void }> }; keyContext?: Exclude<KeyContext, 'Whole window'>; icon?: AppIcon };
export type OpenPageOptions = { state?: unknown; newTab?: boolean };
export type CommandInput = { sessionId?: string; device?: string; args?: string };
export type CommandKeys =
  | { keys: readonly Key[]; context: 'Whole window'; terminal?: 'kept' | 'program' }
  | { keys: readonly Key[]; context: Exclude<KeyContext, 'Whole window'>; alone?: true };
export type CommandSpec = {
  name: string;
  title: string;
  slash?: string;
  sessionMenu?: boolean;
  submenu?: string;
  keys?: CommandKeys | readonly CommandKeys[];
  when?(): boolean;
  run(input: CommandInput): Awaitable<void>;
};
export type NoticeAction = { label: string; brief?: true; run(): unknown };
export type MenuEntry = { id: string; label: string; value?: string; off?: string; checked?: boolean; toggle?: boolean; danger?: boolean; hint?: string; items?: MenuEntry[]; groups?: MenuEntry[][]; heading?: boolean; icon?: ReactNode; icons?: MenuEntry[]; run?(): unknown };
export type MenuSpec = { groups: MenuEntry[][]; at: { x: number; y: number }; label: string };
export type PathMenuOptions = { line?: number; sessionId?: string | null; at?: { x: number; y: number }; extra?: MenuEntry[][] };
export type OpenSessionOptions = OnDevice & { newTab?: boolean; at?: string | OpenAt };
export type ForkOptions = { start?: { kind: 'end' } | { kind: 'prompt' | 'turn' | 'message'; uuid: string }; tab?: 'here' | 'new' | 'none'; title?: string; prompt?: string };
export type SettingsSectionSpec = { title: string; line?: string; phoneLine?: string; group?: 'work' | 'panels' | 'pages' | 'app'; names: readonly string[]; words?: Readonly<Record<string, string>>; deskNames?: readonly string[]; component: ComponentType };
export type ChatToolView = { id: string; name: string; label: string; argument: string; result: string | null; error: boolean; images: number; subagent: SubagentLane | null };
export type ChatRendererProps = { sessionId: string; call: ChatToolView; detail: ToolDetail; open: boolean; onToggle(): void };
export type ChatRendererSpec = { id: string; tools: readonly string[]; when?: (call: ChatToolView) => boolean; line?: boolean; detail?: false; component: ComponentType<ChatRendererProps> };
export type PaneProps = { sessionId: string; state: unknown; setState(state: unknown): void; fill: boolean; onFill(fill: boolean): void; onClose(): void };
export type PaneSpec = { id: string; title: string; component: ComponentType<PaneProps> };
export type ChatHeaderItemProps = { sessionId: string };
export type ChatHeaderItemSpec = { id: string; component: ComponentType<ChatHeaderItemProps> };
export type ChatStripProps = { sessionId: string; tasks: readonly ChatTask[] };
export type ChatStripItemSpec = { id: string; component: ComponentType<ChatStripProps> };
export type TurnEndProps = { sessionId: string; turn: string; changes: DiffCounts | null };
export type TurnEndItemSpec = { id: string; component: ComponentType<TurnEndProps> };
export type NewSessionActionSpec = { id: string; title: string; run(): void; drop?: { extensions: readonly string[]; run(file: string): void } };
export type OpenPaneOptions = { state?: unknown; focus?: boolean };
export type UiHalf<S = Shared> = {
  modules?: readonly ModuleSpec[];
  railParts?: readonly RailPartSpec[];
  pages?: readonly PageSpec<S>[];
  commands?: readonly CommandSpec[];
  settings?: SettingsSectionSpec;
  chatRenderers?: readonly ChatRendererSpec[];
  panes?: readonly PaneSpec[];
  chatHeaderItems?: readonly ChatHeaderItemSpec[];
  chatStripItems?: readonly ChatStripItemSpec[];
  turnEndItems?: readonly TurnEndItemSpec[];
  background?: ComponentType;
  windowBackground?: ComponentType;
  newSessionActions?: readonly NewSessionActionSpec[];
};

export type SortHeaderProps = { list: string; column: string; first?: 'asc' | 'desc'; className?: string; children: ReactNode };

export type SortMenuProps = { list: string; own: ListSort; columns: ReadonlyArray<{ id: string; name: string; first?: 'asc' | 'desc'; ways?: readonly [asc: string, desc: string] }>; icon?: boolean; className?: string };

export type WaitProps = { text: string; delay?: number; className?: string };

export type FitRowProps = { label: ReactNode; forms: readonly string[]; labelClassName?: string; valueClassName?: string; labelLeast?: number; start?: boolean };

export type FitTextProps = { forms: readonly string[]; className?: string };

export type FitPcsProps = { label?: ReactNode; items: ReadonlyArray<{ pc: Pc; forms: readonly string[]; color?: string | undefined }>; labelClassName?: string; valueClassName?: string; labelLeast?: number };

export type GlyphWaterProps = { still?: boolean; ring?: boolean; className?: string };

export type BusyButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> & { busy?: boolean; busyText?: string; onClick?(event: MouseEvent<HTMLButtonElement>): unknown };

export type CopyButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> & { text: string };

export type ProjectFilterProps = { projects: ReadonlyArray<{ path: string; name: string; sessions: number }>; off: readonly string[]; none: boolean; onChange(off: string[], none: boolean): void };

export type FilterItem = { id: string; label: string; hint?: string; on: boolean; set(on: boolean): void };
export type FilterMenuProps = { groups: ReadonlyArray<{ name?: string; items: readonly FilterItem[] }>; count: number; onReset?(): void; className?: string; children?: ReactNode };

export type SelectValue = string | number | boolean | null;
export type SelectOption<V extends SelectValue = string> = { value: V; label: string; detail?: string; off?: string | null; title?: string; line?: boolean; icon?: ReactNode; pickedIcon?: ReactNode; section?: { id: string; name: string; icon?: ReactNode; note?: ReactNode } };
export type SelectProps<V extends SelectValue = string> = { label: string; value: V; options: ReadonlyArray<SelectOption<V>>; onChange(value: V): void; findHint?: string; disabled?: boolean; title?: string; shown?: ReactNode; listLabel?: string; id?: string; className?: string };
export type SegmentsProps<V extends SelectValue = string> = { label: string; value: V; options: ReadonlyArray<{ value: V; label: string; title?: string }>; onChange(value: V): void; className?: string };
export type CheckProps = { checked: boolean; onChange(checked: boolean): void; label?: string; disabled?: boolean; name?: string; title?: string; className?: string; children?: ReactNode };
export type SettingRowProps = { name: string; label?: string; setting?: string; desk?: boolean; changed?: boolean; onReset?(): void; note?: ReactNode; below?: ReactNode; children?: ReactNode };
export type IconName = 'alert' | 'ask' | 'bot' | 'check' | 'checkAll' | 'copy' | 'diff' | 'dots' | 'down' | 'edit' | 'external' | 'file' | 'folder' | 'funnel' | 'gear' | 'hour' | 'info' | 'mail' | 'mailOpen' | 'message' | 'minus' | 'nest' | 'plus' | 'reply' | 'right' | 'search' | 'shield' | 'skill' | 'sliders' | 'sort' | 'speaker' | 'speakerOff' | 'stop' | 'sync' | 'tasks' | 'term' | 'whip' | 'x' | 'zap';
export type LineListProps = { label: string; value: readonly string[]; onChange(value: string[]): void };
export type ColorPickerProps = { title: string; value: string; fallback: string; onChange(value: string): void };
export type RangeProps = { label: string; value: number; min: number; max: number; step?: number; onChange(value: number): void; slow?: boolean; disabled?: boolean; className?: string };
export type DateFieldProps = { label: string; value: string; onChange(value: string): void; disabled?: boolean; className?: string };
export type DialogProps = { title: string; onClose(): void; footer?: ReactNode; wide?: boolean; children: ReactNode };
export type SheetProps = { label: string; title?: ReactNode; onClose(): void; full?: boolean; footer?: ReactNode; children: ReactNode };
export type SheetRowProps = { icon?: ReactNode; label: ReactNode; detail?: ReactNode; value?: ReactNode; checked?: boolean; toggle?: boolean; danger?: boolean; off?: string | boolean | null; stay?: boolean; role?: 'menuitem' | 'menuitemcheckbox' | 'option'; onSelect?(): void; children?: ReactNode };
export type PhoneMenuProps = { items: ReadonlyArray<MenuEntry | readonly MenuEntry[]> };
export type BoundaryProps = { fallback(error: Error, retry: () => void): ReactNode; children: ReactNode };

export type PhoneTitleProps = { title: string; sub?: string | null; back?: (() => void) | undefined; first?: boolean; onPress?: (() => void) | undefined };
export type ResizeLimits = { min: number; max: number; initial: number };
export type ResizeEdgeProps = { label: string; side: 'left' | 'right' | 'top' | 'bottom'; size: number; limits: ResizeLimits; room?(): number; onDrag(size: number | null): void; onSize(size: number | null): void; className?: string; testId?: string };
export type DiffFile = { path: string; oldPath?: string; hunks: DiffHunk[]; binary: boolean; language?: string };
export type DiffHunkAction = { id: string; label(hasSelection: boolean): string; off?: string; run(hunk: number, lines: number[] | null): void };
export type DiffControls = { step(by: 1 | -1): boolean; find(): void };
export type DiffViewProps = {
  file: DiffFile;
  layout: 'unified' | 'side-by-side';
  wrap?: boolean;
  showWhitespace?: boolean;
  changeMarks?: boolean;
  wordMarks?: boolean;
  syntax?: boolean;
  fontSize?: number;
  tabWidth?: number;
  controls?(controls: DiffControls | null): void;
  query?: string;
  selection?: { lines: ReadonlySet<number>; onChange(lines: ReadonlySet<number>): void };
  hunkActions?: readonly DiffHunkAction[];
  hunkHead?(hunk: number): ReactNode;
  oneNumber?: boolean;
  lineSlot?(line: DiffLine, index: number): ReactNode;
  gutter?(line: DiffLine, index: number): ReactNode;
  onLineMenu?(line: DiffLine, at: { x: number; y: number }): void;
};

export type DeviceFilterProps = { value: string; all?: boolean; onChange(value: string): void };

export type DeviceLinesProps = { answers: readonly PeerAnswer<unknown>[]; missing: string; className?: string };

export type ModelChipsProps = { setting: 'agentSearch' };

export type AutoCompactProps = { sessionId: string; look: 'chip' | 'row' };

export type AdminRightsProps = { part: 'list' | 'count' };

export type UiApi<S = Shared> = {
  readonly name: string;
  call<A extends ActionName<S>>(action: A, input: ActionInput<S, A>, on?: OnDevice): Promise<ActionOutput<S, A>>;
  useData<D extends DataName<S>>(data: D, ...session: SessionArgs<S, D>): DataValue<S, D> | undefined;
  usePeerData<D extends DataName<S>>(data: D, peers: readonly PeerDevice[], key?: string | ((device: string) => string), last?: boolean): ReadonlyArray<PeerAnswer<DataValue<S, D>>>;
  usePeerCall<A extends ActionName<S>>(action: A, peers: readonly PeerDevice[], input: (device: string) => ActionInput<S, A> | null, round?: (device: string) => number | null, last?: LastCall): ReadonlyArray<PeerAnswer<ActionOutput<S, A>>>;
  usePeerHold(asking: boolean): boolean;
  runCommand(name: string, input?: CommandInput): Promise<boolean>;
  hasCommand(name: string): boolean;
  playSound(file: string, volume: number): Promise<boolean>;
  notify(notice: { id: string; title: string; body: string }): void;
  closeNotification(id: string): void;
  onNotificationClick(listener: (id: string) => void): () => void;
  setMuted(until: number | null): void;
  setVolume(volume: number): void;
  soundVolume(): number;
  onMuteToggle(listener: (request: MuteRequest) => void): () => void;
  openPage(id: string, options?: OpenPageOptions): void;
  openTerminalTab(folder: string, options?: { newTab?: boolean }): void;
  openMenu(menu: MenuSpec): void;
  openSession(sessionId: string, options?: OpenSessionOptions): void;
  openSessionMenu(sessionId: string, at: { x: number; y: number }, on?: OnDevice): void;
  openRemote(device: string, sessionId: string | null): void;
  openRemoteSession(device: string, sessionId: string): void;
  openRemotePage(device: string, page: string, folder: string, options?: { newTab?: boolean }): void;
  usePeerDevices(): readonly PeerDevice[];
  usePcs(): readonly Pc[];
  usePcPick(value: readonly string[] | undefined, base?: PcBase): PcPick;
  useThisPc(): string;
  usePeerProjects(): PeerProjects;
  DeviceIcon: ComponentType<{ device: string; className?: string; color?: string; off?: boolean }>;
  PcFilter: ComponentType<PcPickProps>;
  StartedMark: ComponentType<{ sessionId: string; device?: string | null }>;
  DeviceFilter: ComponentType<DeviceFilterProps>;
  DeviceLines: ComponentType<DeviceLinesProps>;
  openNewSessionPage(options?: { folder?: string; text?: string; newTab?: boolean }): void;
  fork(sessionId: string, options?: ForkOptions): void;
  renameSession(sessionId: string, name: string): Promise<string | null>;
  attachMention(sessionId: string, path: string): void;
  openPathMenu(path: string, options?: PathMenuOptions): void;
  openImages(images: ReadonlyArray<{ src: string; name: string }>, index: number): void;
  Picture: ComponentType<{ src: string; name: string; height: number; path?: string }>;
  AudioPlayer: ComponentType<{ src: string; name: string }>;
  useGuard(sessionId: string | null): (action: GuardedAction) => GuardAnswer;
  useSearchBox(): (box: { focus(): void; select?(): void } | null) => void;
  useSpellCheck(): boolean;
  usePopup(close: (() => void) | null, inside?: () => ReadonlyArray<{ contains(other: never): boolean } | null | undefined>): void;
  KeyHint: ComponentType<{ action: string; index?: number }>;
  useKeys(): (action: string) => readonly Key[];
  pathOf(file: File): string | null;
  StateDot: ComponentType<{ state: SessionState | undefined }>;
  Spinner: ComponentType<{ className?: string }>;
  Wait: ComponentType<WaitProps>;
  FitRow: ComponentType<FitRowProps>;
  FitText: ComponentType<FitTextProps>;
  FitPcs: ComponentType<FitPcsProps>;
  BusyButton: ComponentType<BusyButtonProps>;
  CopyButton: ComponentType<CopyButtonProps>;
  GlyphWater: ComponentType<GlyphWaterProps>;
  DeleteConfirm: ComponentType<{ plan: DeletePlan | null; count?: number; device?: string | null; onConfirm(): void; onClose(): void }>;
  ProjectFilter: ComponentType<ProjectFilterProps>;
  FilterMenu: ComponentType<FilterMenuProps>;
  DateFilter: ComponentType<{ value: DateRange; onChange(value: DateRange): void }>;
  Select<V extends SelectValue>(props: SelectProps<V>): ReactNode;
  Segments<V extends SelectValue>(props: SegmentsProps<V>): ReactNode;
  Checkbox: ComponentType<CheckProps>;
  Icon: ComponentType<{ name: IconName; className?: string }>;
  ColorPicker: ComponentType<ColorPickerProps>;
  SettingRow: ComponentType<SettingRowProps>;
  LineList: ComponentType<LineListProps>;
  Radio: ComponentType<CheckProps>;
  Switch: ComponentType<CheckProps>;
  Range: ComponentType<RangeProps>;
  DateField: ComponentType<DateFieldProps>;
  SortHeader: ComponentType<SortHeaderProps>;
  SortMenu: ComponentType<SortMenuProps>;
  useListSort(list: string): ListSort | null;
  useSortEntries(sort: SortMenuProps): MenuEntry[][];
  Dialog: ComponentType<DialogProps>;
  Boundary: ComponentType<BoundaryProps>;
  usePhone(): boolean;
  useHandheld(): boolean;
  Sheet: ComponentType<SheetProps>;
  SheetRow: ComponentType<SheetRowProps>;
  PhoneActions: ComponentType<{ children: ReactNode }>;
  PhoneMenu: ComponentType<PhoneMenuProps>;
  PhoneTitle: ComponentType<PhoneTitleProps>;
  ResizeEdge: ComponentType<ResizeEdgeProps>;
  DiffView: ComponentType<DiffViewProps>;
  ModelChips: ComponentType<ModelChipsProps>;
  AutoCompact: ComponentType<AutoCompactProps>;
  AdminRights: ComponentType<AdminRightsProps>;
  adminMenu(): MenuEntry[];
  notice(text: string, actions?: readonly NoticeAction[], until?: Promise<unknown>): void;
  copy(text: string): void;
  saveDialog(options: SaveFileOptions): Promise<string | null>;
  openDialog(options: OpenFileOptions): Promise<string | null>;
  pickFolder(start?: string | null): Promise<string | null>;
  useSetting<N extends SettingName<S>>(name: N): SettingValue<S, N>;
  getSetting<N extends SettingName<S>>(name: N): SettingValue<S, N>;
  setSetting<N extends SettingName<S>>(name: N, value: SettingValue<S, N> | undefined): void;
  openSettings(section: string): void;
  runDialog(kind: DialogKind, options?: { sessionId?: string | null; server?: string }): void;
  showRail(moduleId: string): void;
  send(sessionId: string, text: string): Promise<string | null>;
  openRewind(sessionId: string, prompt: string): void;
  openPane(sessionId: string, pane: string, options?: OpenPaneOptions): void;
  closePane(sessionId: string): void;
  paneOf(sessionId: string): string | null;
  openPath(path: string, options?: { editor?: boolean; line?: number }): void;
  showInExplorer(path: string): void;
  opensPaths(): boolean;
  useOpensFiles(): boolean;
  canCall(action: ActionName<S>): boolean;
};

export type UiDefinition<S extends Shared = Shared> = { shared: S; setup(api: UiApi<S>): UiHalf<S> };

export function defineUi<const S extends Shared>(shared: S, setup: (api: UiApi<S>) => UiHalf<S>): UiDefinition<S> {
  return { shared, setup };
}

type Reader<S, D extends DataName<S>> = DataSpecOf<S, D>['scope'] extends 'session'
  ? (sessionId: string) => Awaitable<z.input<DataSpecOf<S, D>['schema']>>
  : DataSpecOf<S, D>['scope'] extends 'key'
    ? (key: string) => Awaitable<z.input<DataSpecOf<S, D>['schema']>>
    : () => Awaitable<z.input<DataSpecOf<S, D>['schema']>>;
type Handler<S, A extends ActionName<S>> = (input: z.output<ActionSpecOf<S, A>['input']>) => Awaitable<z.input<ActionSpecOf<S, A>['output']>>;

export type ServerHalf<S = Shared> = {
  data: { [D in DataName<S>]: Reader<S, D> };
  actions: { [A in ActionName<S>]: Handler<S, A> };
};

export type ServerApi<S = Shared> = {
  readonly name: string;
  readonly core: CoreServices;
  readonly store: ExtensionStore;
  readonly settings: { get<N extends SettingName<S>>(name: N): SettingValue<S, N>; subscribe(listener: () => void): () => void };
  changed(data: DataName<S>, key?: string): void;
  log?(event: string, data?: Record<string, unknown>): void;
};

export type SessionTable = { table: string; column: string; keptAfterDelete?: boolean };

export type ServerOptions = { tables?: readonly string[]; sessionTables?: readonly SessionTable[] };

export type ServerDefinition<S extends Shared = Shared> = { shared: S; setup(api: ServerApi<S>): Awaitable<ServerHalf<S>>; tables?: readonly string[]; sessionTables?: readonly SessionTable[] };

export function defineServer<const S extends Shared>(shared: S, setup: (api: ServerApi<S>) => Awaitable<ServerHalf<S>>, options: ServerOptions = {}): ServerDefinition<S> {
  return { shared, setup, ...options };
}
