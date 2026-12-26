import { z } from 'zod';
import { AppIcon } from './app-icons.ts';
import type { BuildsView } from './builds.ts';
import type { ChatUpdate, FindHit, ToolDetail } from './chat.ts';
import { AddedParts, Draft, DraftBy, DraftPart, draftText, type FilePart } from './draft.ts';
import type { DeletePlan, DeleteResult, Elsewhere, KeepGoingView, AdminView, ListedSession, MarksView, ProjectGroup, ProjectView, RewindTarget, RegistryProcess, SessionListEvent, SessionState, SessionStateEvent } from './sessions.ts';
import { pageKeys, TranscriptView, ZoomStep, type PageSettings, type Zoom } from './settings.ts';
import { effortLevels, ForkStart, LaunchChange, ProjectSettings, type AccountStatus, type Ask, type EngineDefaults, type EngineFacts, type ModelList, type SessionFacts, type WorktreeRow } from './launch.ts';
import { TabPage, type TabsState, type WindowInfo, type WindowPreset } from './tabs.ts';
import { NewTabId, TabPlace } from './tab-groups.ts';
import type { CommandFile, SlashCommand } from './slash.ts';
import type { KeepWarmView, WarmCandidate } from './keep-warm.ts';
import type { RemoteControlView } from './remote-control.ts';
import { CompactWindow, type CompactView } from './compact.ts';
import type { SideChatView } from './side-chat.ts';
import type { HistoryEntry, SearchEntry } from './history.ts';
import type { MentionItem } from './mentions.ts';
import { PathAction, PathPlace, type Networks, type PathMoves } from './network-paths.ts';
import { WaitAnswer, type PendingWait } from './waits.ts';
import type { SystemSample } from './system.ts';
import type { TrayState } from './tray.ts';
import type { ExplorerRequest } from './programs.ts';
import type { WordCounts } from './usage.ts';
import { DialogKind, type TerminalsState } from './terminals.ts';
import { railColumnLimit, Shell } from './settings.ts';
import { deviceClientMessages, DeviceId, PeerSessionId, RemoteFolder, type DeviceServerMessage, type RemoteWindowView } from './devices.ts';
import type { ProjectJoin } from './project-join.ts';
import { settingsCopyClientMessages, type SettingsCopyServerMessage } from './settings-copy.ts';
import { phoneFilesClientMessages, type PhoneFilesServerMessage } from './phone-files.ts';

export type RailState = { hidden: boolean; collapsed: string[]; width: number | null; sidebarWidth: number | null; sidebarHidden: boolean; statusHidden: boolean; pageHidden: boolean; parts: string[]; partsInLayout: boolean; columns: Array<number | null>; overlayWidth: number | null; heights: Record<string, number> };

export type PaneState = { pane: string | null; width: number | null; fill: boolean; states: Record<string, unknown> };

export type FallbackState = { sessionId: string; status: RegistryProcess['status'] };

export type WindowFacts = { shutdown: ShutdownState | null; system: SystemSample | null; waits?: string[] | null };

export type ShutdownState = { kind: 'quit' | 'restart'; busy: Array<{ sessionId: string; hold: 'turn' | 'task' | 'queue' | 'incognito' }>; commands?: Array<{ id: string; sessionId: string; name: string; kind?: 'git' }> };

export type TurnView = { prompt: string; reply: string; done: boolean };

export type SessionView = {
  state: 'new' | 'running' | 'idle' | 'stopped';
  stopReason: string | null;
  turns: TurnView[];
  waits: PendingWait[];
  mode?: string;
};

export type QueueRow = { uuid: string; text: string; later: boolean; files?: string };

export type ShellRow = { id: string; command: string; folder: string; time: string; output: string; error: boolean };

export type EngineState = Pick<SessionView, 'state' | 'stopReason' | 'waits' | 'mode'>;

export type LimitView = {
  limit: string;
  name: string;
  percent: number;
  resetsAt: number | null;
  asOf: number;
  source: 'usage-run' | 'rate-limit-event' | 'app-history';
  forecast: { percentAtReset: number; reachesAt: number | null } | null;
  applies?: boolean;
};

export type LimitHitView = { sessionId: string; limit: string; resetsAt: number | null; time: number | null };

export type LimitHitEvent = { type: 'limit-hit'; hit: LimitHitView } | { type: 'limit-reset'; sessionId: string };

export type ServerMessage =
  | {
      type: 'snapshot';
      engines: Record<string, EngineState>;
      cuts: Record<string, number>;
      queues: Record<string, QueueRow[]>;
      shells?: Record<string, ShellRow[]>;
      commands: SlashCommand[];
      folderCommands?: Record<string, SlashCommand[]>;
      engineDefaults: EngineDefaults;
      models?: ModelList;
      asks: Record<string, Ask>;
      elsewhere: Record<string, Elsewhere>;
      shutdown: ShutdownState | null;
      quietRestart?: ShutdownState | null;
      tabs: TabsState;
      spellCheck: boolean;
      projectViews: Record<string, ProjectView>;
      projectGroups?: ProjectGroup[];
      projectJoins?: ProjectJoin[];
      marks: MarksView;
      settingsNotice: string | null;
      extensionsOff: string[];
      zoom: Zoom;
      sessions: ListedSession[];
      sessionsReady?: boolean;
      incognitoOff?: string;
      registry: RegistryProcess[];
      states: Record<string, SessionState>;
      limits: LimitView[];
      statusLine: string[];
      settings: PageSettings;
      settingsPicked?: string[];
      builds: BuildsView;
      terminals: TerminalsState;
      engineFacts: EngineFacts | null;
      fallbacks: FallbackState[];
      riderFound: string | null;
      rail: RailState;
      panes?: Record<string, PaneState>;
      keepGoing?: Record<string, KeepGoingView>;
      adminMode?: Record<string, AdminView>;
      keepWarm?: Record<string, KeepWarmView>;
      remoteControl?: Record<string, RemoteControlView>;
      windows?: WindowInfo[];
      presets?: WindowPreset[];
      remote?: RemoteWindowView;
    }
  | { type: 'windows'; windows: WindowInfo[] }
  | { type: 'window-front'; window: string }
  | { type: 'presets'; presets: WindowPreset[] }
  | { type: 'preset-saved'; id: number; preset: { id: string; name: string } | null }
  | { type: 'keep-going'; sessions: Record<string, KeepGoingView> }
  | { type: 'admin-mode'; sessions: Record<string, AdminView> }
  | { type: 'keep-warm'; sessions: Record<string, KeepWarmView> }
  | { type: 'remote-control'; sessions: Record<string, RemoteControlView> }
  | { type: 'compact-window'; sessionId: string; view: CompactView }
  | { type: 'side-chat'; sessionId: string; chat: SideChatView }
  | { type: 'keep-warm-list'; sessions: WarmCandidate[] }
  | { type: 'cuts'; cuts: Record<string, number> }
  | { type: 'sessions-ready' }
  | { type: 'queue'; sessionId: string; rows: QueueRow[] }
  | { type: 'shells'; sessionId: string; rows: ShellRow[] }
  | { type: 'commands'; commands: SlashCommand[]; folder?: string }
  | { type: 'command-definition'; id: number; file: CommandFile | null }
  | { type: 'models'; models: ModelList }
  | { type: 'prompt-history'; sessionId: string | null; project: string | null; entries: HistoryEntry[]; more?: boolean }
  | { type: 'mentions'; sessionId: string | null; folder: string | null; items: MentionItem[] }
  | { type: 'prompt-search'; sessionId: string | null; project: string | null; entries: SearchEntry[]; more?: true }
  | { type: 'stash'; owner: string; parts: DraftPart[] | null }
  | ({ type: 'session-facts'; sessionId: string } & SessionFacts)
  | { type: 'session-launch'; sessionId: string; launch: SessionFacts['launch'] }
  | { type: 'engine'; sessionId: string; engine: EngineState | null }
  | { type: 'tabs'; tabs: TabsState }
  | { type: 'open-at'; sessionId: string; at: string }
  | { type: 'ask'; tab: string; ask: Ask | null }
  | { type: 'elsewhere'; sessionId: string; info: Elsewhere | null }
  | { type: 'shutdown'; state: ShutdownState | null; quiet?: ShutdownState | null }
  | { type: 'folder-facts'; folder: string; git: boolean; unity: boolean; worktrees: WorktreeRow[] | null; project: string; start: ProjectSettings; defaults: EngineDefaults }
  | { type: 'project-settings'; project: string; settings: ProjectSettings }
  | { type: 'start-command-result'; id: number; ok: boolean; text: string }
  | { type: 'project-views'; views: Record<string, ProjectView> }
  | { type: 'project-groups'; groups: ProjectGroup[] }
  | { type: 'project-joins'; joins: ProjectJoin[] }
  | { type: 'project-repos'; repos: Record<string, string | null> }
  | { type: 'marks'; marks: MarksView }
  | { type: 'session-words'; sessionId: string; words: WordCounts }
  | { type: 'rewind-targets'; sessionId: string; targets: RewindTarget[] }
  | { type: 'notice'; sessionId: string; text: string }
  | { type: 'delete-plan'; id: number; plan: DeletePlan }
  | { type: 'delete-result'; id: number; result: DeleteResult }
  | { type: 'rewind-result'; sessionId: string; error: string | null; edit?: boolean }
  | { type: 'fork-result'; id: number; sessionId: string | null; error: string | null; ask?: 'unity' }
  | { type: 'session-action-result'; id: number; error: string | null; note?: string }
  | { type: 'explorer-show'; request: ExplorerRequest }
  | { type: 'path-kind'; id: number; folder: boolean; there?: boolean }
  | ({ type: 'path-moves'; id: number } & PathMoves)
  | ({ type: 'networks' } & Networks)
  | { type: 'attached'; id: number; part: FilePart | null; error: string | null }
  | { type: 'session-rename-result'; sessionId: string; error: string | null }
  | { type: 'settings-notice'; notice: string | null }
  | { type: 'settings'; settings: PageSettings; settingsPicked?: string[] }
  | { type: 'builds'; builds: BuildsView }
  | { type: 'terminals'; terminals: TerminalsState }
  | { type: 'engine-facts'; facts: EngineFacts }
  | { type: 'account'; account: AccountStatus }
  | { type: 'terminal-show'; id: string }
  | { type: 'sign-in-end'; ok: boolean }
  | { type: 'fallbacks'; fallbacks: FallbackState[] }
  | { type: 'rail'; rail: RailState }
  | { type: 'pane'; sessionId: string; state: PaneState }
  | { type: 'pong'; now?: number }
  | { type: 'got'; held: string }
  | { type: 'terminal-output'; id: string; data: string; replay: boolean }
  | { type: 'terminal-busy'; id: number; busy: boolean }
  | { type: 'recent-commands'; folder: string; commands: string[] }
  | { type: 'zoom'; zoom: Zoom }
  | { type: 'status-line'; layout: string[] }
  | { type: 'draft'; owner: string; draft: Draft; load?: true; n?: number; typed?: true }
  | { type: 'tab-activated' }
  | { type: 'spell-check'; on: boolean }
  | { type: 'hits'; id: number; hits: FindHit[] }
  | { type: 'ext-data'; watch: number; value?: unknown; patch?: unknown; error?: string }
  | { type: 'ext-result'; call: number; output?: unknown; error?: string }
  | ({ type: 'chat'; chat: number } & ChatUpdate)
  | { type: 'tool-output'; id: number; text: string | null }
  | { type: 'tool-detail'; id: number; detail: ToolDetail | null }
  | { type: 'registry'; processes: RegistryProcess[] }
  | { type: 'states'; states: Record<string, SessionState> }
  | { type: 'limit'; limit: LimitView }
  | LimitHitEvent
  | SessionStateEvent
  | SessionListEvent
  | DeviceServerMessage
  | PhoneFilesServerMessage
  | SettingsCopyServerMessage;

export const ClientMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('send-prompt'), tab: z.string().min(1), id: z.uuid().optional(), admin: z.literal(true).optional(), draft: Draft.refine((draft) => draftText(draft.parts).trim() !== '' || draft.parts.some((part) => part.kind === 'file')) }),
  z.object({ type: z.literal('save-draft'), owner: z.string().min(1), draft: Draft, mark: z.string().min(1).max(80).optional(), age: z.number().min(0).optional(), by: DraftBy.optional() }),
  z.object({ type: z.literal('draft-add'), id: z.number().int(), sessionId: z.string().min(1).max(100), parts: AddedParts }),
  z.object({ type: z.literal('draft-load'), owner: z.string().min(1), n: z.number().int().optional() }),
  z.object({ type: z.literal('stop'), sessionId: z.string().min(1) }),
  z.object({ type: z.literal('shell-stop'), sessionId: z.string().min(1) }),
  z.object({ type: z.literal('continue'), sessionId: z.string().min(1) }),
  z.object({ type: z.literal('open-anyway'), sessionId: z.string().min(1) }),
  z.object({ type: z.literal('shutdown-now') }),
  z.object({ type: z.literal('shutdown-cancel') }),
  z.object({ type: z.literal('send-now'), tab: z.string().min(1), draft: Draft }),
  z.object({ type: z.literal('session-send'), id: z.number().int(), sessionId: z.string().min(1), text: z.string().min(1) }),
  z.object({ type: z.literal('session-resend'), id: z.number().int(), sessionId: z.string().min(1) }),
  z.object({ type: z.literal('account-read') }),
  z.object({ type: z.literal('queue-remove'), uuid: z.string().min(1) }),
  z.object({ type: z.literal('queue-edit'), sessionId: z.string().min(1), uuid: z.string().min(1) }),
  z.object({ type: z.literal('queue-move'), sessionId: z.string().min(1), order: z.array(z.string().min(1)) }),
  z.object({ type: z.literal('queue-send-now'), sessionId: z.string().min(1), uuid: z.string().min(1) }),
  z.object({ type: z.literal('queue-take'), sessionId: z.string().min(1) }),
  z.object({ type: z.literal('answer'), sessionId: z.string().min(1), id: z.string().min(1), answer: WaitAnswer }),
  z.object({ type: z.literal('tab-new') }),
  z.object({ type: z.literal('engine-stop'), sessionId: z.string().min(1) }),
  z.object({ type: z.literal('fork'), id: z.number().int().optional(), source: z.string().min(1), start: ForkStart, tab: z.enum(['here', 'new', 'none']), title: z.string().min(1).optional(), prompt: z.string().min(1).optional(), worktree: z.boolean().optional(), unity: z.boolean().optional() }),
  z.object({ type: z.literal('ask-answer'), tab: z.string().min(1), yes: z.boolean(), wait: z.boolean().optional() }),
  z.object({ type: z.literal('project-settings-load'), project: z.string().min(1) }),
  z.object({ type: z.literal('project-settings-save'), project: z.string().min(1), settings: ProjectSettings }),
  z.object({ type: z.literal('start-command-run'), id: z.number().int(), project: z.string().min(1).optional(), sessionId: z.string().min(1).optional() }),
  z.object({ type: z.literal('folder-facts'), folder: z.string().min(1), ahead: z.boolean().optional() }),
  z.object({ type: z.literal('launch-change'), sessionId: z.string().min(1), change: LaunchChange }),
  z.object({ type: z.literal('session-facts'), sessionId: z.string().min(1), ahead: z.boolean().optional() }),
  z.object({ type: z.literal('prompt-history'), sessionId: z.string().min(1).nullable(), project: z.string().min(1).nullable(), newest: z.number().int().positive().optional() }),
  z.object({ type: z.literal('unsent'), sessionId: z.string().min(1).nullable(), project: z.string().min(1).nullable(), draft: Draft, owner: z.string().min(1).optional() }),
  z.object({ type: z.literal('prompt-search'), sessionId: z.string().min(1).nullable(), project: z.string().min(1).nullable() }),
  z.object({ type: z.literal('stash-load'), owner: z.string().min(1) }),
  z.object({ type: z.literal('mentions'), sessionId: z.string().min(1).nullable(), folder: z.string().min(1).nullable() }),
  z.object({ type: z.literal('attach-mention'), sessionId: z.string().min(1), path: z.string().min(1) }),
  z.object({ type: z.literal('stash'), owner: z.string().min(1), sessionId: z.string().min(1).nullable(), project: z.string().min(1).nullable(), parts: z.array(DraftPart).nullable() }),
  z.object({ type: z.literal('session-rename'), sessionId: z.string().min(1), name: z.string().trim().min(1) }),
  z.object({ type: z.literal('add-dir'), sessionId: z.string().min(1), folder: z.string().min(1) }),
  z.object({ type: z.literal('tab-new-session'), newTab: z.boolean().optional(), folder: z.string().min(1).optional(), worktreeFolder: z.string().min(1).optional(), worktree: z.boolean().optional(), text: z.string().optional(), mode: z.enum(['claude', 'terminal']).optional(), incognito: z.boolean().optional() }),
  z.object({ type: z.literal('incognito-end'), sessionId: z.string().min(1) }),
  z.object({ type: z.literal('tab-page'), page: TabPage, newTab: z.boolean().optional(), newId: NewTabId.optional(), front: z.boolean().optional(), text: z.string().optional() }),
  z.object({ type: z.literal('tab-page-state'), tab: z.string().min(1), page: z.string().min(1).optional(), state: z.unknown() }),
  z.object({ type: z.literal('history'), to: z.enum(['back', 'forward', 'session']), tab: z.string().min(1).optional() }),
  z.object({ type: z.literal('project-order'), projects: z.array(z.string().min(1)) }),
  z.object({ type: z.literal('project-view'), project: z.string(), collapsed: z.boolean().optional(), more: z.boolean().optional(), fold: z.boolean().optional(), opened: z.boolean().optional() }),
  z.object({ type: z.literal('project-join'), device: DeviceId, project: RemoteFolder, to: z.enum(['rule', 'alone', 'with']), path: z.string().min(1).max(1000).optional() }),
  z.object({
    type: z.literal('project-group'),
    action: z.discriminatedUnion('do', [
      z.object({ do: z.literal('new'), id: z.string().min(1), name: z.string().trim().min(1), project: z.string().min(1).optional() }),
      z.object({ do: z.literal('rename'), id: z.string().min(1), name: z.string().trim().min(1) }),
      z.object({ do: z.literal('delete'), id: z.string().min(1) }),
      z.object({ do: z.literal('fold'), id: z.string().min(1), folded: z.boolean() }),
      z.object({ do: z.literal('order'), ids: z.array(z.string().min(1)) }),
      z.object({ do: z.literal('place'), project: z.string().min(1), group: z.string().min(1).nullable(), order: z.array(z.string().min(1)) }),
    ]),
  }),
  z.object({ type: z.literal('session-words'), sessionId: z.string().min(1) }),
  z.object({ type: z.literal('rewind-targets'), sessionId: z.string().min(1) }),
  z.object({ type: z.literal('up-to-edit'), sessionId: z.string().min(1) }),
  z.object({ type: z.literal('delete-plan'), id: z.number().int(), sessionIds: z.array(z.string().min(1)) }),
  z.object({ type: z.literal('delete-run'), id: z.number().int(), sessionIds: z.array(z.string().min(1)) }),
  z.object({ type: z.literal('move-check'), id: z.number().int(), sessionId: z.string().min(1), folder: z.string().min(1).nullable() }),
  z.object({ type: z.literal('move-run'), id: z.number().int(), sessionId: z.string().min(1), folder: z.string().min(1) }),
  z.object({ type: z.literal('import-retry'), sessionId: z.string().min(1) }),
  z.object({ type: z.literal('rewind'), sessionId: z.string().min(1), prompt: z.string().min(1), restore: z.enum(['both', 'conversation', 'code']) }),
  z.object({ type: z.literal('pin-order'), sessions: z.array(z.string().min(1)) }),
  z.object({ type: z.literal('project-action'), id: z.number().int(), action: z.literal('show-in-explorer'), project: z.string().min(1) }),
  z.object({ type: z.literal('tab-close'), tab: z.string().min(1), next: z.string().min(1).optional() }),
  z.object({ type: z.literal('tab-close-others'), tab: z.string().min(1) }),
  z.object({ type: z.literal('session-action'), id: z.number().int(), action: z.enum(['open-in-app', 'show-in-explorer']), sessionId: z.string().min(1) }),
  z.object({ type: z.literal('path-action'), id: z.number().int(), action: PathAction, path: z.string().min(1), line: z.number().int().min(1).nullable(), device: DeviceId.optional(), session: PeerSessionId.optional() }),
  z.object({ type: z.literal('path-kind'), id: z.number().int(), path: z.string().min(1) }),
  z.object({ type: z.literal('path-moves'), id: z.number().int(), text: z.string().min(1).max(200_000), from: PathPlace, to: PathPlace }),
  z.object({ type: z.literal('command-definition'), id: z.number().int(), name: z.string().min(1).max(300), sessionId: z.string().min(1).nullable(), folder: z.string().min(1).nullable() }),
  z.object({ type: z.literal('attach-data'), id: z.number().int(), owner: z.string().min(1), name: z.string().min(1), mime: z.string(), data: z.string() }),
  z.object({ type: z.literal('attach-path'), id: z.number().int(), owner: z.string().min(1), path: z.string().min(1) }),
  z.object({ type: z.literal('tab-activate'), tab: z.string().min(1) }),
  z.object({ type: z.literal('tab-move'), tab: z.string().min(1), index: z.number().int().min(0) }),
  z.object({ type: z.literal('tab-place'), tab: z.string().min(1), next: z.string().min(1).optional(), ...TabPlace.shape }),
  z.object({ type: z.literal('tab-resize'), split: z.string().min(1), ratio: z.number().min(0).max(1) }),
  z.object({ type: z.literal('tab-reopen'), tab: z.string().min(1) }),
  z.object({ type: z.literal('tab-reopen-last') }),
  z.object({ type: z.literal('tab-lock'), tab: z.string().min(1), locked: z.boolean() }),
  z.object({ type: z.literal('open-session'), sessionId: z.string().min(1), newTab: z.boolean().optional(), newId: NewTabId.optional(), target: TabPlace.optional(), at: z.string().min(1).optional(), front: z.boolean().optional(), draftFrom: z.string().min(1).optional() }),
  z.object({ type: z.literal('tab-window'), tab: z.string().min(1), next: z.string().min(1).optional(), place: z.object({ x: z.number().int(), y: z.number().int(), width: z.number().int().positive(), height: z.number().int().positive() }).optional() }),
  z.object({ type: z.literal('window-new') }),
  z.object({ type: z.literal('window-close'), window: z.string().min(1).optional() }),
  z.object({ type: z.literal('window-preset'), preset: z.string().min(1) }),
  z.object({ type: z.literal('preset-save'), id: z.number().int(), name: z.string().trim().min(1).max(120), replace: z.string().min(1).optional(), icon: AppIcon.optional() }),
  z.object({ type: z.literal('preset-icon'), preset: z.string().min(1), icon: AppIcon }),
  z.object({ type: z.literal('preset-rename'), preset: z.string().min(1), name: z.string().trim().min(1).max(120) }),
  z.object({ type: z.literal('preset-delete'), preset: z.string().min(1) }),
  z.object({ type: z.literal('find-hits'), id: z.number().int(), chat: z.number().int(), query: z.string() }),
  z.object({ type: z.literal('ext-call'), call: z.number().int(), extension: z.string(), action: z.string(), input: z.unknown() }),
  z.object({ type: z.literal('ext-watch'), watch: z.number().int(), extension: z.string(), data: z.string(), sessionId: z.string().optional(), patches: z.boolean().optional() }),
  z.object({ type: z.literal('ext-unwatch'), watch: z.number().int() }),
  z.object({ type: z.literal('zoom'), step: ZoomStep }),
  z.object({ type: z.literal('build-apply'), build: z.number().int().positive() }),
  z.object({ type: z.literal('build-update') }),
  z.object({ type: z.literal('build-update-check') }),
  z.object({ type: z.literal('whats-new-seen') }),
  z.object({ type: z.literal('build-roll-back') }),
  z.object({ type: z.literal('restart'), parts: z.array(z.enum(['window', 'server'])) }),
  z.object({ type: z.literal('search-rebuild') }),
  z.object({ type: z.literal('settings-change'), key: z.enum(pageKeys), value: z.unknown().optional() }),
  z.object({ type: z.literal('ping') }),
  z.object({ type: z.literal('window-shown'), shown: z.boolean() }),
  z.object({ type: z.literal('window-view'), focused: z.boolean(), away: z.boolean(), input: z.number().optional() }),
  z.object({ type: z.literal('session-seen'), sessionId: z.string().min(1), action: z.enum(['read', 'unread', 'completed']) }),
  z.object({ type: z.literal('keep-going'), sessionId: z.string().min(1), on: z.boolean() }),
  z.object({ type: z.literal('admin-mode'), sessionId: z.string().min(1).nullable(), tab: z.string().min(1).optional(), on: z.boolean() }),
  z.object({ type: z.literal('admin-log'), id: z.number().int() }),
  z.object({ type: z.literal('keep-warm'), sessionId: z.string().min(1), on: z.boolean(), hours: z.number().min(1 / 60).max(168).optional(), minutes: z.number().int().min(1).max(59).optional(), all: z.literal(true).optional() }),
  z.object({ type: z.literal('remote-control'), sessionId: z.string().min(1), on: z.boolean(), name: z.string().trim().min(1).max(200).optional() }),
  z.object({ type: z.literal('compact-window'), sessionId: z.string().min(1), value: CompactWindow.nullable() }),
  z.object({ type: z.literal('side-load'), sessionId: z.string().min(1) }),
  z.object({ type: z.literal('side-ask'), sessionId: z.string().min(1), question: z.string().trim().min(1).max(20_000) }),
  z.object({ type: z.literal('side-stop'), sessionId: z.string().min(1) }),
  z.object({ type: z.literal('side-clear'), sessionId: z.string().min(1) }),
  z.object({ type: z.literal('side-pick'), sessionId: z.string().min(1), model: z.string().trim().min(1).max(200).nullable(), effort: z.enum(effortLevels).nullable() }),
  z.object({ type: z.literal('keep-warm-list') }),
  z.object({ type: z.literal('set-mark'), target: z.union([z.object({ session: z.string().min(1) }), z.object({ project: z.string().min(1) })]), mark: z.enum(['pinned', 'unimportant', 'archived', 'muted']), on: z.boolean() }),
  z.object({ type: z.literal('chat-open'), chat: z.number().int(), sessionId: z.string().min(1), own: z.literal(true).optional(), view: TranscriptView.optional(), ahead: z.literal(true).optional(), newSteps: z.literal(true).optional() }),
  z.object({ type: z.literal('chat-close'), chat: z.number().int() }),
  z.object({ type: z.literal('chat-load'), chat: z.number().int(), part: z.number().int().min(0) }),
  z.object({ type: z.literal('chat-jump'), chat: z.number().int(), target: z.string().min(1) }),
  z.object({ type: z.literal('chat-scroll'), sessionId: z.string().min(1), row: z.string().min(1).nullable(), offset: z.number() }),
  z.object({ type: z.literal('chat-ask-close'), sessionId: z.string().min(1), target: z.string().min(1).max(200) }),
  z.object({ type: z.literal('chat-view'), sessionId: z.string().min(1), view: TranscriptView, own: z.literal(true).optional() }),
  z.object({ type: z.literal('tool-output'), id: z.number().int(), sessionId: z.string().min(1), toolUseId: z.string().min(1) }),
  z.object({ type: z.literal('tool-detail'), id: z.number().int(), sessionId: z.string().min(1), toolUseId: z.string().min(1) }),
  z.object({ type: z.literal('terminal-new'), sessionId: z.string().min(1), shell: Shell.optional(), cols: z.number().int().positive(), rows: z.number().int().positive() }),
  z.object({ type: z.literal('rail'), hidden: z.boolean().optional(), collapsed: z.array(z.string()).optional(), width: z.number().int().positive().nullable().optional(), sidebarWidth: z.number().int().positive().nullable().optional(), sidebarHidden: z.boolean().optional(), statusHidden: z.boolean().optional(), pageHidden: z.boolean().optional(), parts: z.array(z.string()).optional(), columns: z.array(z.number().positive().nullable()).optional(), overlayWidth: z.number().int().positive().nullable().optional(), heights: z.record(z.string(), z.number().int().positive()).optional() }),
  z.object({ type: z.literal('rail-convert'), layout: z.array(z.array(z.string())).max(railColumnLimit), columns: z.array(z.number().positive().nullable()) }),
  z.object({ type: z.literal('pane'), sessionId: z.string().min(1), pane: z.string().min(1).nullable().optional(), width: z.number().int().positive().nullable().optional(), fill: z.boolean().optional(), state: z.object({ pane: z.string().min(1), value: z.unknown() }).optional() }),
  z.object({ type: z.literal('fallback-move'), id: z.number().int(), sessionId: z.string().min(1) }),
  z.object({ type: z.literal('fallback-back'), id: z.number().int(), sessionId: z.string().min(1) }),
  z.object({ type: z.literal('dialog-run'), kind: DialogKind, sessionId: z.string().min(1).nullable(), server: z.string().min(1).optional() }),
  z.object({ type: z.literal('terminal-wake'), id: z.string().min(1), cols: z.number().int().positive(), rows: z.number().int().positive() }),
  z.object({ type: z.literal('terminal-input'), id: z.string().min(1), data: z.string() }),
  z.object({ type: z.literal('terminal-ack'), id: z.string().min(1), bytes: z.number().int().nonnegative() }),
  z.object({ type: z.literal('terminal-resize'), id: z.string().min(1), cols: z.number().int().positive(), rows: z.number().int().positive() }),
  z.object({ type: z.literal('terminal-close'), id: z.string().min(1) }),
  z.object({ type: z.literal('terminal-title'), id: z.string().min(1), name: z.string().trim().min(1).max(200) }),
  z.object({ type: z.literal('terminal-pane'), sessionId: z.string().min(1), open: z.boolean() }),
  z.object({ type: z.literal('terminal-layout'), height: z.number().int().positive().nullable().optional(), fill: z.boolean().optional() }),
  z.object({ type: z.literal('terminal-run'), tab: z.string().min(1), command: z.string().max(8000) }),
  z.object({ type: z.literal('terminal-tab'), tab: z.string().min(1), run: z.boolean() }),
  z.object({ type: z.literal('terminal-open'), folder: z.string().min(1), newTab: z.boolean().optional() }),
  z.object({ type: z.literal('terminal-busy'), id: z.number().int(), owners: z.array(z.string().min(1)) }),
  z.object({ type: z.literal('recent-commands'), folder: z.string().min(1) }),
  z.object({ type: z.literal('recent-command-remove'), folder: z.string().min(1), command: z.string().min(1) }),
  ...deviceClientMessages,
  ...phoneFilesClientMessages,
  ...settingsCopyClientMessages,
]);

export type ClientMessage = z.infer<typeof ClientMessage>;

export type ProjectGroupAction = Extract<ClientMessage, { type: 'project-group' }>['action'];

export type AutostartState = 'on' | 'off' | 'off-in-task-manager';

export type SaveFileOptions = { defaultPath: string; filters: Array<{ name: string; extensions: string[] }> };

export type OpenFileOptions = { filters: Array<{ name: string; extensions: string[] }> };

export type Bridge = {
  autostart?(): Promise<AutostartState>;
  setAutostart?(on: boolean): Promise<AutostartState>;
  setZoom(factor: number): void;
  copy(text: string): void;
  pickFolder(start?: string | null): Promise<string | null>;
  pickFiles(start?: string | null): Promise<string[]>;
  saveFile?(options: SaveFileOptions): Promise<string | null>;
  openFile?(options: OpenFileOptions): Promise<string | null>;
  pathOf(file: File): string | null;
  copyImage?(file: string, png?: string): Promise<boolean>;
  copyFile?(file: string): Promise<string | null>;
  saveImage?(file: string): Promise<string | null>;
  setTray(state: TrayState): void;
  onOpenSession(listener: (sessionId: string) => void): () => void;
  onAway(listener: (away: boolean) => void): () => void;
  onShown?(listener: (shown: boolean) => void): () => void;
  showWindow(): void;
  playSound?(file: string, volume: number): Promise<boolean>;
  notify?(notice: { id: string; title: string; body: string }): void;
  closeNotification?(id: string): void;
  onNotificationClick?(listener: (id: string) => void): () => void;
  onMuteToggle?(listener: () => void): () => void;
  onTitleBarPress?(listener: () => void): () => void;
  windows?(list: WindowInfo[]): void;
  frontWindow?(window: string): void;
  onCloseWindow?(listener: (window: string | null) => void): () => void;
  onNewPage?(listener: () => void): () => void;
  leaves?(): boolean;
  onOpenPreset?(listener: (preset: string) => void): () => void;
  onNewWindow?(listener: () => void): () => void;
  pointer?(): Promise<{ x: number; y: number; inside: boolean }>;
  tabDrag?(on: boolean): void;
  onTabDrag?(listener: (on: boolean) => void): () => void;
  shortcutFolder?(): Promise<string>;
  writeShortcut?(shortcut: { preset: string; name: string; folder: string; icon?: AppIcon }): Promise<{ file: string } | { error: string }>;
  showInExplorer?(request: ExplorerRequest): void;
  setWindowIcon?(icon: AppIcon): void;
  presetIcons?(icons: Record<string, AppIcon>): void;
};

export const emptySession: SessionView = { state: 'new', stopReason: null, turns: [], waits: [] };

function updateLast(turns: TurnView[], change: (turn: TurnView) => TurnView): TurnView[] {
  const last = turns.at(-1);
  return last === undefined ? turns : [...turns.slice(0, -1), change(last)];
}

export type SessionEvent = { type: 'ready' } | { type: 'prompt'; text: string } | { type: 'reply-delta'; text: string } | { type: 'reply-end' } | { type: 'stopped'; reason: string } | { type: 'waits'; waits: PendingWait[] } | { type: 'mode'; mode: string };

export function applySessionEvent(view: SessionView, event: SessionEvent): SessionView {
  switch (event.type) {
    case 'ready':
      return view;
    case 'prompt':
      return { ...view, state: 'running', turns: [...view.turns, { prompt: event.text, reply: '', done: false }] };
    case 'reply-delta':
      return { ...view, turns: updateLast(view.turns, (turn) => ({ ...turn, reply: turn.reply + event.text })) };
    case 'reply-end':
      return { ...view, state: 'idle', turns: updateLast(view.turns, (turn) => ({ ...turn, done: true })) };
    case 'stopped':
      return { ...view, state: 'stopped', stopReason: event.reason, waits: [] };
    case 'waits':
      return { ...view, waits: event.waits };
    case 'mode':
      return { ...view, mode: event.mode };
  }
}
