export type ContentBlock = Readonly<{ type: string } & Record<string, unknown>>;

export type DataPlace = Readonly<{ file: string; from: number; length: number }>;

export type LineKind =
  | 'prompt'
  | 'queued-prompt'
  | 'command'
  | 'command-output'
  | 'tool-result'
  | 'interrupt'
  | 'task-notification'
  | 'peer'
  | 'cross-session'
  | 'scheduled'
  | 'auto-continuation'
  | 'coordinator'
  | 'compact-summary'
  | 'meta'
  | 'user'
  | 'reply'
  | 'api-error'
  | 'compaction'
  | 'turn-duration'
  | 'retry'
  | 'system'
  | 'attachment';

export type HookWords = Readonly<{ kind: 'says' | 'failed' | 'late' | 'objected' | 'again' | 'ended'; name: string; text: string; call: string }>;

export type TranscriptLine = {
  uuid: string;
  parent: string | null;
  type: 'user' | 'assistant' | 'attachment' | 'system';
  kind: LineKind;
  sidePath: boolean;
  timestamp?: string;
  sessionId?: string;
  forkedFrom?: Readonly<{ sessionId: string; messageUuid?: string }>;
  cwd?: string;
  entrypoint?: string;
  version?: string;
  gitBranch?: string;
  isSidechain?: boolean;
  agentId?: string;
  promptId?: string;
  promptSource?: string;
  turnOrigin?: string;
  origin?: Readonly<Record<string, unknown>>;
  isMeta?: boolean;
  subtype?: string;
  level?: string;
  attachmentType?: string;
  hook?: HookWords;
  lostServers?: ReadonlyArray<Readonly<{ name: string; reason: string }>>;
  arrival?: Readonly<{ kind: 'peer' | 'task-notification'; text: string }>;
  content?: string | readonly ContentBlock[];
  messageId?: string;
  model?: string;
  effort?: string;
  stopReason?: string | null;
  usage?: Readonly<Record<string, unknown>>;
  requestId?: string;
  error?: unknown;
  apiErrorStatus?: number;
  quotaLimits?: Readonly<Record<string, unknown>>;
  compactMetadata?: Readonly<Record<string, unknown>>;
  durationMs?: number;
  retryAttempt?: number;
  maxRetries?: number;
  toolName?: string;
  toolUseResult?: Readonly<Record<string, unknown>>;
  refusedByUser?: true;
  goesOn?: true;
  pastes?: readonly string[];
};

export type Turn = {
  start: string;
  end: string | null;
  endedBy: 'reply' | 'api-error' | 'interrupt' | null;
  lines: readonly string[];
  sidePath: boolean;
  durationMs?: number;
};

export type SidePath = {
  leavesAt: string | null;
  lines: readonly string[];
};

export type ToolCall = {
  id: string;
  name: string;
  input: unknown;
  line: string;
  answered: boolean;
};

export type QueueOperation = {
  operation: string;
  timestamp?: string;
  content?: string;
};

export type Subagent = {
  agentId: string;
  file: string;
  toolUseId: string | null;
  callLine: string | null;
  parentAgentId: string | null;
  agentType?: string;
  description?: string;
  lines: readonly TranscriptLine[];
};

export type SessionModel = {
  sessionId: string;
  file: string;
  lines: readonly TranscriptLine[];
  mainLine: readonly string[];
  sidePaths: readonly SidePath[];
  turns: readonly Turn[];
  subagents: readonly Subagent[];
  lastToolCall: ToolCall | null;
  entrypoint?: string;
  cwd?: string;
  relocatedCwd?: string;
  customTitles: readonly string[];
  aiTitles: readonly string[];
  queue: readonly QueueOperation[];
};

export type ReadOptions = {
  rewindPoint?: string;
  sentPrompts?: ReadonlySet<string>;
  olderFiles?: readonly string[];
  subagentFolders?: readonly string[];
  onMain?: (session: SessionModel) => void;
};

export type TranscriptFileKind = 'transcript' | 'subagent' | 'tool-output' | 'session-file';

export type TranscriptFile = {
  path: string;
  kind: TranscriptFileKind;
  projectFolder: string;
  sessionId: string;
  agentId?: string;
};

export type FileEvent = {
  type: 'added' | 'changed' | 'gone';
  file: TranscriptFile;
};

export type LinesEvent = {
  type: 'lines';
  file: TranscriptFile;
  from: number;
  to: number;
  lines: readonly Omit<TranscriptLine, 'sidePath'>[];
  leaf?: string;
  relocatedCwd?: string;
  customTitles: readonly string[];
  aiTitles: readonly string[];
  queue: readonly QueueOperation[];
};

export type TranscriptEvent = FileEvent | LinesEvent;

export type TranscriptReader = {
  readSession(file: string, options?: ReadOptions): Promise<SessionModel>;
  subscribe(listener: (event: TranscriptEvent) => void): () => void;
};
