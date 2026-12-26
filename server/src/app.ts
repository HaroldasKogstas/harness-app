import { randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import type { SessionList, SessionRegistry, SessionStates } from '@harness/extension-api';
import { ClientMessage, type LimitHitEvent, type RailState, type ServerMessage, type WindowFacts } from '@harness/protocol';
import { askersTerminalWindow, closedFileText, filesText, isDeviceMessage, isRemoteWindow, PeerSessionId, RemoteWindowName, terminalWindow, type AgentCaller } from '@harness/protocol/devices';
import { isSettingsCopyMessage } from '@harness/protocol/settings-copy';
import { createDeviceMessages, noDevices } from './devices/messages.ts';
import { patchOf } from '@harness/protocol/patch';
import { channelFilter, isChannelWindow, travels } from '@harness/protocol/peer-channel';
import { allows, fromPc, givesAdmin, mayGiveAdmin, needsOf, routeAccess, type Access } from '@harness/protocol/remote-access';
import { agentHitsFor, outgoing, refusal, tabNamed, type RemoteSocket } from './devices/gate.ts';
import { createPathRule, namesPaths, pathForm, pathsOf, previewPaths } from './devices/paths.ts';
import { refuseUpgrade } from './devices/listener.ts';
import { openChannels, openWindowPeers, type Channels } from './devices/channel.ts';
import { filesProblem, formWindow, startAway, type AwayForm, type AwayFormOptions } from './devices/forms.ts';
import { createPacked, remoteDeflate, type Packed } from './devices/packed.ts';
import type { DiskWatch } from './disk-watch.ts';
import type { Devices } from './devices/devices.ts';
import type { PhoneFiles } from './devices/files/files.ts';
import { isPhoneFilesMessage } from '@harness/protocol/phone-files';
import type { SettingsCopy } from './settings-copy.ts';
import type { BuildRequest, BuildsList, BuildsView } from '@harness/protocol/builds';
import { draftAtEnd, draftOwner, draftText, emptyDraft, joinDrafts, type Draft, type DraftPart, type FilePart } from '@harness/protocol/draft';
import { HeldMark, isAnswer, isAsk } from '@harness/protocol/held';
import type { Log } from '@harness/protocol/log';
import type { ExplorerRequest } from '@harness/protocol/programs';
import { frameFileLimit, remoteTabStateOf } from '@harness/protocol/remote-frame';
import type { SentPrompts } from './sent-prompts.ts';
import { sameToken } from '@harness/protocol/pipe-client';
import { defaultRailLayout, offExtensions, pageSettings, Settings, stepZoom } from '@harness/protocol/settings';
import type { ChatHandle, Chats } from './chat/chats.ts';
import { isRemotePath } from '@harness/protocol/executables';
import { isPicturePath, picturePathOf, previewMax } from './path-preview.ts';
import { noMoves, noNetworks } from '@harness/protocol/network-paths';
import type { NetworkFiles } from './devices/network-files.ts';
import type { FileCopies } from './devices/file-copies.ts';
import type { NetworkView } from './devices/networks.ts';
import { pathMovesOf, type PathLooks } from './path-moves.ts';
import type { Drafts } from './drafts.ts';
import type { Engines } from './engines.ts';
import { groupOf, targetOf, type TabPlace } from '@harness/protocol/tab-groups';
import { mainWindow, remoteTabOf, runOwnerPrefix, sameRemoteTab, tabKind, tabOwnsDraft, terminalPage, terminalPageOf, type Tab, type TabPage, type TerminalPageState } from '@harness/protocol/tabs';
import type { RecentCommands } from './recent-commands.ts';
import { endLooseRuns } from './terminal-tabs.ts';
import type { Session } from './session.ts';
import { listedSoon, watchFirstStart } from './imports/imports.ts';
import type { ExtensionHost } from './extensions.ts';
import { allowedToolsOf, type Grants } from './grants.ts';
import type { Cuts } from './cuts.ts';
import type { CommandList } from './commands.ts';
import type { CommandFiles } from './command-files.ts';
import type { ModelLists } from './models.ts';
import { contextOf, type ContextSize } from './context-size.ts';
import { fileMemo } from './file-memo.ts';
import { createHeldMarks, type Outcome } from './held.ts';
import type { History } from './history/history.ts';
import type { PeerLink } from './devices/link/link.ts';
import type { Stashes } from './stashes.ts';
import { backIntoDraft, type Queues } from './queues.ts';
import { restoredText } from './rewind.ts';
import { cutOffRule, maxCutAgeMs, type TurnRecords } from './turn-records.ts';
import { sessionLaunch, type LaunchStore } from './launch-store.ts';
import type { Shells } from './shells.ts';
import type { SearchEntry } from '@harness/protocol/history';
import { attachError, mimeOf, type Attachments } from './attachments.ts';
import { sendBytes } from './byte-range.ts';
import type { Incognito } from './incognito/incognito.ts';
import { incognitoGuard, incognitoOff, incognitoRefusal } from '@harness/protocol/incognito';
import { attachMention, createMentions, mentionPath, type Mentions } from './mentions.ts';
import { mentionText } from '@harness/protocol/mentions';
import type { NewSessions } from './new-sessions.ts';
import type { ProjectViews } from './project-views.ts';
import type { ProjectGroups } from './project-groups.ts';
import type { ProjectJoins } from './project-joins.ts';
import type { PathAction, SessionActions, ShowExplorer } from './session-actions.ts';
import { atHome, defaultKeys, effortLevels, heldDefaults, keptHeld, modeName, modelName, newSessionStateOf, noModels, noProjectSettings, stateThere, type NewSessionState, type AccountStatus, type DefaultKey, type Ask, type EngineDefaults, type LaunchChange, type LaunchOptions, type SessionFacts } from '@harness/protocol/launch';
import type { SettingsWatcher } from './settings.ts';
import { foreignTab, type Tabs, type TabStore } from './tabs.ts';
import type { WindowPresets } from './window-presets.ts';
import type { Marks } from './marks.ts';
import type { AdminMode } from './admin.ts';
import type { KeepGoing } from './keep-going.ts';
import type { KeepWarm } from './keep-warm.ts';
import type { RemoteControl } from './remote-control.ts';
import type { CompactWindows } from './compact-windows.ts';
import { SideRefused, sideRefusal, type SideAnswer, type SideChat, type SideRun } from './side-chat.ts';
import type { SideRunRequest } from './side-run.ts';
import { followsSession } from '@harness/protocol/side-chat';
import { commandFolder } from '@harness/protocol/slash';
import type { Deletes } from './deletes.ts';
import { moveTargetOf, type Moves } from './moves.ts';
import { noWords, type WordCounts } from '@harness/protocol/usage';
import type { Seen } from './states/seen.ts';
import type { FolderTrust } from './trust.ts';
import type { Forks } from './fork.ts';
import type { Renames } from './rename.ts';
import { sessionGuard, type AdminView, type GuardAnswer, type GuardedAction, type ImportedRecord, type RewindRestore, type RewindTarget } from '@harness/protocol/sessions';
import type { OpenElsewhere } from './elsewhere.ts';
import type { Shutdown } from './shutdown.ts';
import { folderFacts, gitResult, makeWorktree, shortName, type WorktreeRecord } from './worktrees.ts';
import { withoutCommand } from './sessions/facts.ts';
import { cappedMode, startRefusal, trustRefusal, type NewSessionInput, type StartCaller, type Started, type ToolSessions } from './agent-tools.ts';
import { gitWorktrees } from './git/git-facts.ts';
import type { ProjectSettingsStore } from './project-settings.ts';
import type { LastUsedStore } from './last-used.ts';
import { resolveDefaults } from './session-defaults.ts';
import { runStartFlow, runStartOnce, startLimitMs, type StartChoice, type StartRunner } from './start-commands.ts';
import type { LimitReadings } from './usage/limits.ts';
import { callEach } from './listeners.ts';
import { flowMarks, type Terminals } from './terminals.ts';
import type { Dialogs } from './dialogs.ts';
import type { Fallbacks } from './fallbacks.ts';
import type { RailStore } from './rail.ts';
import type { Panes } from './panes.ts';
import type { EngineFactsStore } from './engine-facts.ts';
import { emptyTerminals } from '@harness/protocol/terminals';
import { serveGitBlob } from './git/blob.ts';
import type { GitHelper } from './git/helper.ts';

export type EngineServer = { port: number; continueCuts(attached: ReadonlySet<string>): void; resume(sessionId: string, text?: string, from?: 'harness'): void; notice(sessionId: string, text: string): void; startSession(input: NewSessionInput, caller: StartCaller): Promise<Started | { refused: string }>; promptSession(sessionId: string, text: string, id: string, refusal: () => string | null): Promise<{ state: 'working' | 'queued' } | { refused: string }>; close(): Promise<void> };

export type EngineServerOptions = {
  devices?: Devices;
  phoneFiles?: Pick<PhoneFiles, 'handle' | 'attach'>;
  settingsCopy?: SettingsCopy;
  port: number;
  token: string;
  gitHelper?: Pick<GitHelper, 'serve'>;
  uiDir: string | (() => string);
  olderUi?: () => string[];
  engines: Engines;
  tabs: TabStore;
  presets?: WindowPresets;
  projectViews: ProjectViews;
  projectGroups?: ProjectGroups;
  projectJoins?: ProjectJoins;
  onRepos?: (listener: (repos: Record<string, string | null>) => void) => () => void;
  sessionActions: SessionActions;
  newSessions: NewSessions;
  launches: LaunchStore;
  records: Pick<TurnRecords, 'open'>;
  cuts: Cuts;
  queues: Queues;
  commands?: CommandList;
  commandFiles?: Pick<CommandFiles, 'find'>;
  wantCommands?: (folder: string) => void;
  models?: ModelLists;
  history?: History;
  peers?: Pick<PeerLink, 'attach' | 'bind' | 'older' | 'sees' | 'admin'>;
  channels?: Channels;
  networkFiles?: NetworkFiles;
  networks?: NetworkView;
  fileCopies?: FileCopies;
  pathLooks?: (window: { viewer: string | null; sees(device: string): boolean; allowed?: (file: string) => Promise<boolean> }) => PathLooks;
  agentCall?: (call: { tool: string; input: unknown; caller: AgentCaller; deviceId: string }) => Promise<{ text: string; error: boolean }>;
  stashes?: Stashes;
  mentions?: Mentions;
  shells?: Shells;
  attachments?: Attachments;
  onCutOff: (sessionId: string, told: boolean) => void;
  grants: Pick<Grants, 'of'>;
  folderTrust: FolderTrust;
  forks: Forks;
  renames: Renames;
  worktrees: WorktreeRecord;
  sessionFolders: { record(sessionId: string, folder: string): void };
  elsewhere: OpenElsewhere;
  shutdown?: Shutdown;
  system?: () => WindowFacts['system'];
  drafts: Drafts;
  settings: SettingsWatcher;
  disk?: Pick<DiskWatch, 'notice' | 'subscribe'>;
  extensions: ExtensionHost;
  sessions: SessionList;
  incognito?: Pick<Incognito, 'refused' | 'setForm' | 'isForm' | 'holdsTab' | 'isHome' | 'begin' | 'undo' | 'isSession' | 'running' | 'end' | 'list'>;
  registry: SessionRegistry & { ready?: Promise<void> };
  states: SessionStates;
  seen?: Pick<Seen, 'view' | 'mark'>;
  marks?: Pick<Marks, 'all' | 'set' | 'order' | 'subscribe'>;
  words?: (sessionId: string) => WordCounts;
  rewinds?: { targets(sessionId: string): Promise<RewindTarget[]>; set(sessionId: string, point: string): void };
  sentPrompts?: Pick<SentPrompts, 'parts' | 'last'> & Partial<Pick<SentPrompts, 'all'>>;
  deleted?(sessionId: string): boolean;
  deletes?: Pick<Deletes, 'plan' | 'run'>;
  moves?: Pick<Moves, 'check' | 'run'> & Partial<Pick<Moves, 'moving'>>;
  chats: Chats;
  limits: Pick<LimitReadings, 'latest' | 'subscribe' | 'windowShown'>;
  limitHits: { subscribe(listener: (event: LimitHitEvent) => void): () => void };
  keepGoing?: Pick<KeepGoing, 'set' | 'views' | 'subscribe' | 'request'>;
  adminMode?: Pick<AdminMode, 'set' | 'move' | 'offAll' | 'again' | 'views' | 'recent' | 'subscribe' | 'logFile'>;
  keepWarm?: Pick<KeepWarm, 'set' | 'views' | 'subscribe' | 'candidates'>;
  remoteControl?: Pick<RemoteControl, 'views' | 'subscribe' | 'on' | 'off'>;
  compactWindows?: Pick<CompactWindows, 'of' | 'view' | 'set' | 'subscribe'>;
  sideChat?: SideChat;
  sideRun?: (request: SideRunRequest) => Promise<SideAnswer>;
  hasTranscript?: (sessionId: string) => boolean;
  terminals?: Terminals;
  dialogs?: Dialogs;
  fallbacks?: Fallbacks;
  imports?: { record(sessionId: string): ImportedRecord | null; resumeFailed(sessionId: string, reason: string | null): void; engineVersion: string };
  riderFound?: () => string | null;
  update?(): void;
  updateCheck?(): void;
  restart?(part: 'window' | 'server'): void;
  rebuildIndex?(): void;
  rail?: RailStore;
  panes?: Panes;
  engineFacts?: EngineFactsStore;
  account?: () => Promise<AccountStatus>;
  builds?: { list(): BuildsList; subscribe(listener: () => void): () => void; request(message: BuildRequest): Promise<void>; seen?(): void };
  log?: Log;
  projectSettings?: ProjectSettingsStore;
  recentCommands?: RecentCommands;
  lastUsed?: LastUsedStore;
  startCommands?: StartRunner;
  startCheck?: () => Promise<string | null>;
  startLimitMs?: number;
  testSlowMs?: number;
  sessionsReady?: Promise<void>;
  toolSessions?: ToolSessions;
};

const channelGapMs = 1000;

const chatFileMax = 50 * 1024 * 1024;

const savedAs = (query: URLSearchParams, file: string): Record<string, string> => (query.has('save') ? { 'Content-Disposition': `attachment; filename="${Buffer.from(path.basename(file), 'utf8').toString('latin1')}"` } : {});

const remotePayloadMax = 32 * 1024 * 1024;

const keepGoingBodyMax = 4096;

const noSettingsCopy = 'This engine server has no device link.';

const forkWaitMs = 300;
const draftRestMs = 1500;
const forkListedMs = 1000;

const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
};

function tokenOf(req: http.IncomingMessage): string | undefined {
  const header = req.headers['x-harness-token'];
  if (typeof header === 'string') return header;
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [name, value] = part.trim().split('=');
    if (name === 'harness_token') return value;
  }
  return undefined;
}

async function firstFile(files: readonly string[]): Promise<Buffer | null> {
  for (const file of files) {
    const body = await fs.promises.readFile(file).catch(() => null);
    if (body !== null) return body;
  }
  return null;
}

export async function startEngineServer(options: EngineServerOptions): Promise<EngineServer> {
  const contextMemo = fileMemo<ContextSize | null>(50, null);
  const { engines, tabs, projectViews, sessionActions, newSessions, launches, grants, folderTrust, forks, renames, worktrees, sessionFolders, elsewhere, token, drafts, settings, extensions, sessions, registry, states, chats, limits, limitHits } = options;
  const shownSockets = new Set<WebSocket>();
  let buildRunning: BuildsView['running'] = null;
  const buildWatchers = new Set<() => void>();
  const buildsView = (): BuildsView => ({ ...(options.builds?.list() ?? { builds: [], last: null }), running: buildRunning });
  const buildsChanged = (): void => {
    for (const watcher of buildWatchers) watcher();
  };
  const stopBuilds = options.builds?.subscribe(buildsChanged);
  const requestBuild = (message: BuildRequest): void => {
    if (options.builds === undefined || buildRunning !== null) return;
    buildRunning = message.__host === 'apply' ? message.build : 'roll-back';
    buildsChanged();
    const done = (): void => {
      buildRunning = null;
      buildsChanged();
    };
    options.builds.request(message).then(done, done);
  };
  const uiDirOf = (): string => path.resolve(typeof options.uiDir === 'string' ? options.uiDir : options.uiDir());
  const wss = new WebSocketServer({ noServer: true });
  const openAt = new Set<(message: ServerMessage) => void>();
  const launchOf = (sessionId: string): LaunchOptions => sessionLaunch(launches, newSessions, sessionId);
  const { incognito } = options;
  const isIncognito = (sessionId: string): boolean => incognito?.isSession(sessionId) === true;
  const isIncognitoOwner = (owner: string): boolean => (owner.startsWith('tab:') ? incognito?.isForm(owner.slice('tab:'.length)) === true : isIncognito(owner));
  const shownLaunch = (sessionId: string): SessionFacts['launch'] => {
    const { model, effort, permissionMode, fastMode } = launchOf(sessionId);
    return { model, effort, permissionMode, fastMode: fastMode === true };
  };
  const resumed = (sessionId: string, cut?: number) => {
    const running = engines.get(sessionId);
    if (running !== undefined && isIncognito(sessionId)) return running;
    if (running !== undefined && running.view().state !== 'stopped' && cut === undefined && options.cuts.at(sessionId) == null) return running;
    options.cuts.clear(sessionId);
    const session = engines.resume(sessionId, launchOf(sessionId), allowedToolsOf(grants.of(sessionId)), cut);
    if (running === session) return session;
    watchImported(sessionId, session);
    const kept = options.shells?.takeKept(sessionId) ?? [];
    if (kept.length > 0) session.append(kept);
    return session;
  };
  const watchImported = (sessionId: string, session: Session): void => {
    const imports = options.imports;
    const record = imports?.record(sessionId) ?? null;
    if (imports === undefined || record === null) return;
    watchFirstStart((listener) => session.subscribe(listener), record, imports.engineVersion, (reason) => imports.resumeFailed(sessionId, reason));
  };
  const changeLaunch = (sessionId: string, change: LaunchChange): void => {
    const before = launchOf(sessionId);
    launches.save(sessionId, { ...before, ...change });
    const used = defaultKeys.filter((key) => change[key] !== undefined);
    void (engines.get(sessionId)?.change(change) ?? Promise.resolve(null)).then((refused) => {
      if (refused !== null) {
        const now = launchOf(sessionId);
        if (now.model === change.model) launches.save(sessionId, { ...now, model: before.model });
        notice(sessionId, `Claude Code did not take the model ${change.model}: ${refused.replace(/\.$/, '')}. The Session stays on ${before.model === null ? 'the model that it had' : modelName(before.model, options.models?.get() ?? noModels)}.`);
      }
      if (!isIncognito(sessionId)) recordUsed(launchOf(sessionId), refused === null ? used : used.filter((key) => key !== 'model'));
    });
  };
  const guard = (sessionId: string, action: GuardedAction): GuardAnswer => isIncognito(sessionId) ? incognitoGuard(action, incognito?.running(sessionId) === true) : (action === 'engine' || action === 'rewind') && options.moves?.moving?.(sessionId) === true ? { on: false, reason: 'The Session moves to another Project now' } : sessionGuard(elsewhere.get(sessionId), options.fallbacks?.all().includes(sessionId) === true, options.imports?.record(sessionId)?.resumeFailed ?? null)(action);
  const windowNotice = (): string | null => options.disk?.notice() ?? settings.notice();
  const notices = new Set<(message: ServerMessage) => void>();
  const notice = (sessionId: string, text: string): void => callEach(notices, [{ type: 'notice', sessionId, text }]);
  const engineModes = new Map<string, string>();
  engines.subscribe((sessionId, engine) => {
    if (engine === null) engineModes.delete(sessionId);
    const mode = engine?.mode;
    if (mode === undefined || engineModes.get(sessionId) === mode) return;
    engineModes.set(sessionId, mode);
    const picked = launchOf(sessionId).permissionMode;
    if (picked !== null && picked !== mode) notice(sessionId, `Claude Code changed the permission mode from ${modeName(picked)} to ${modeName(mode)}.${mode === 'plan' ? '' : ` At your next Prompt, the Harness asks for ${modeName(picked)} again.`}`);
  });
  options.shells?.onDone((sessionId, messages) => {
    const answer = guard(sessionId, 'engine');
    if (!answer.on) return notice(sessionId, `The output of the command stays out of the Session: ${answer.reason}.`);
    if (options.cuts.at(sessionId) === null) return resumed(sessionId).append(messages);
    options.shells?.keep(sessionId, messages);
    notice(sessionId, 'The command ended. Its output goes to Claude when the Session continues.');
  });
  const mentions = options.mentions ?? createMentions();
  const draftListeners = new Set<(message: ServerMessage) => void>();
  engines.onUntaken((sessionId, parts) => {
    const draft = backIntoDraft(drafts, sessionId, parts);
    callEach(draftListeners, [{ type: 'draft', owner: sessionId, draft }]);
  });
  engines.subscribe((sessionId, engine) => {
    if (engine === null || engine.state === 'stopped') options.queues.ended(sessionId);
  });
  const onDraft = (listener: (message: ServerMessage) => void): (() => void) => {
    draftListeners.add(listener);
    return () => draftListeners.delete(listener);
  };
  const draftRests = new Map<string, NodeJS.Timeout>();
  function draftTyped(owner: string, draft: Draft, from: (message: ServerMessage) => void): void {
    clearTimeout(draftRests.get(owner));
    const tell = (): void => {
      draftRests.delete(owner);
      const others = [...draftListeners].filter((listener) => listener !== from);
      if (others.length > 0) callEach(others, [{ type: 'draft', owner, draft: drafts.load(owner), typed: true }]);
    };
    if (draftText(draft.parts).trim() === '') tell();
    else draftRests.set(owner, setTimeout(tell, draftRestMs).unref());
  }
  function promptIntoDraft(owner: string, parts: readonly DraftPart[], project: string | null, sessionId: string | null): Draft {
    const old = drafts.load(owner);
    if (draftText(old.parts).trim() !== '' && project !== null && !(sessionId === null && isIncognitoOwner(owner))) options.history?.unsent(project, sessionId, old.parts);
    const draft = draftAtEnd(parts);
    drafts.save(owner, draft);
    callEach(draftListeners, [{ type: 'draft', owner, draft }]);
    return draft;
  }

  function formFolder(page: TabPage | null): string {
    const state = page?.id === 'new-session' ? page.state : undefined;
    return newSessionStateOf(state).folder ?? newSessions.launchOf(state).cwd;
  }

  const projectFor = (sessionId: string | null, project: string | null): string | null => project ?? (sessionId === null ? formFolder(null) : (sessions.get(sessionId)?.project?.path ?? null));

  function keepLate(owner: string, draft: Draft, reply: (message: ServerMessage) => void): undefined {
    const sessionId = owner.startsWith('tab:') ? null : owner;
    const project = projectFor(sessionId, null);
    if (project === null || draftText(draft.parts).trim() === '' || (sessionId === null && isIncognitoOwner(owner))) return;
    options.history?.unsent(project, sessionId, draft.parts);
    reply({ type: 'notice', sessionId: owner, text: 'Another window has a newer text for this box. Your text is in the Prompt history.' });
  }

  function keepFormDraft(tabId: string, page: TabPage | null): void {
    if (incognito?.holdsTab({ id: tabId, sessionId: null }) === true) return;
    const owner = `tab:${tabId}`;
    for (const [parts, key] of [[drafts.load(owner).parts, owner], [options.stashes?.load(owner) ?? [], `stash:${owner}`]] as const) {
      if (draftText(parts).trim() !== '') options.history?.unsent(formFolder(page), null, parts, key);
    }
  }

  function keepClosedDraft(tab: Tab): void {
    if (tabKind(tab) === 'new-session') return keepFormDraft(tab.id, tab.page);
    const page = tabs.historyPages(tab.id).find((item) => item.id === 'new-session');
    if (page !== undefined) keepFormDraft(tab.id, page);
  }

  const formsNow = (): Map<string, TabPage | null> => new Map(tabs.all().flatMap((tab) => (tabKind(tab) === 'new-session' ? [[tab.id, tab.page] as const] : [])));
  let forms = formsNow();
  const stopNetworks = options.networks?.subscribe(() => {
    for (const { id, page } of tabs.all()) {
      const home = page === null ? null : homePage(page);
      if (home !== null && home !== page) tabs.setPageState(id, home.state);
    }
  });
  const stopForms = tabs.subscribe(() => {
    const open = new Set(tabs.all().map((tab) => tab.id));
    const next = formsNow();
    for (const [tabId, page] of forms) if (open.has(tabId) && !next.has(tabId)) keepFormDraft(tabId, page);
    forms = next;
  });

  const adminForms = new Map<string, { form: object; place: string | null; planned: boolean; by: string | null; since: number }>();
  const planWatchers = new Set<() => void>();
  const adminViews = (): { [id: string]: AdminView } => ({
    ...options.adminMode?.views(),
    ...Object.fromEntries([...adminForms].flatMap(([tabId, { planned, since }]) => (planned ? [[`tab:${tabId}`, { state: 'planned' as const, since }]] : []))),
  });
  const formPlace = (tabId: string): string | null | undefined => {
    const tab = tabs.all().find((item) => item.id === tabId);
    if (tab === undefined || tabKind(tab) !== 'new-session') return undefined;
    return newSessionStateOf(tab.page?.state).away?.device ?? null;
  };
  function setFormAdmin(tabId: string, on: boolean, by: string | null = null, atStart = false): void {
    const form = tabs.formOf(tabId);
    const place = formPlace(tabId);
    const held = adminForms.get(tabId);
    if (on && (form === null || place === undefined)) return;
    const planned = on ? atStart || place !== null : held?.planned === true;
    if (on && form !== null) adminForms.set(tabId, { form, place: place ?? null, planned, by, since: Date.now() });
    else adminForms.delete(tabId);
    if (planned) callEach(planWatchers, []);
    else options.adminMode?.set(`tab:${tabId}`, on, by);
  }
  for (const owner of Object.keys(options.adminMode?.views() ?? {}).filter((id) => id.startsWith('tab:'))) {
    const tabId = owner.slice(4);
    const form = tabs.formOf(tabId);
    if (form === null) options.adminMode?.set(owner, false);
    else adminForms.set(tabId, { form, place: formPlace(tabId) ?? null, planned: false, by: null, since: 0 });
  }
  const stopAdminForms = tabs.subscribe(() => {
    for (const [tabId, { form, place }] of adminForms) {
      const next = formPlace(tabId);
      if (tabs.formOf(tabId) !== form) setFormAdmin(tabId, false);
      else if (next !== undefined && next !== place) {
        setFormAdmin(tabId, false);
        notice(`tab:${tabId}`, `Admin mode is off, because this Session runs on ${next === null ? 'this PC now. Click the shield to turn it on here.' : `${options.devices?.trust.get(next)?.name ?? 'another PC'} now. Click the shield to turn it on there.`}`);
      }
    }
  });

  function withFiles(owner: string, draft: Draft): Draft {
    const parts = options.attachments?.follow(owner, draft.parts) ?? draft.parts;
    if (parts === draft.parts) return draft;
    const next = { ...draft, parts };
    callEach(draftListeners, [{ type: 'draft', owner, draft: next }]);
    return next;
  }

  function setIncognito(tabId: string, on: boolean): boolean {
    if (incognito === undefined || incognito.isForm(tabId) === on) return on;
    const owner = `tab:${tabId}`;
    const refused = on ? (incognito.refused() ?? (options.terminals?.state().terminals.some((terminal) => terminal.sessionId === owner) === true ? `${incognitoOff.terminal}. Close the Terminal of this Tab first.` : null)) : null;
    if (refused !== null) {
      notice(owner, refused);
      return false;
    }
    const before = drafts.load(owner);
    const stash = options.stashes?.load(owner) ?? null;
    const change = (): void => void incognito.setForm(tabId, tabs.windowOf(tabId) ?? mainWindow, on);
    let placed = (parts: readonly DraftPart[]): DraftPart[] => [...parts];
    if (options.attachments === undefined) change();
    else placed = options.attachments.carry(owner, change);
    const parts = placed(before.parts);
    if (JSON.stringify(parts) !== JSON.stringify(before.parts)) {
      const draft = { ...before, parts };
      drafts.save(owner, draft);
      callEach(draftListeners, [{ type: 'draft', owner, draft }]);
    }
    if (stash !== null) options.stashes?.put(owner, placed(stash), null, null);
    if (on && adminForms.has(tabId)) setFormAdmin(tabId, false);
    return on;
  }

  function asksToEnd(tabId: string): boolean {
    const sessionId = tabs.all().find((tab) => tab.id === tabId)?.sessionId ?? null;
    if (sessionId === null || incognito?.isHome(tabId) !== true) return false;
    tabs.window(tabs.windowOf(tabId) ?? mainWindow).activate(tabId);
    setAsk(tabId, {
      ask: { kind: 'end-incognito' },
      answered: [],
      run: () => {},
      answer: (choice) => {
        setAsk(tabId, null);
        if (choice === 'yes') void incognito.end(sessionId);
      },
    });
    return true;
  }

  function moveDraft(from: string, to: string): void {
    const moved = drafts.load(from);
    drafts.save(to, moved);
    drafts.save(from, emptyDraft);
    callEach(draftListeners, [{ type: 'draft', owner: to, draft: moved }]);
    callEach(draftListeners, [{ type: 'draft', owner: from, draft: emptyDraft }]);
  }

  function carryDraft(from: string, to: string): void {
    const carried = drafts.load(from);
    if (carried.parts.length === 0) return;
    addToDraft(to, carried);
    drafts.save(from, emptyDraft);
    callEach(draftListeners, [{ type: 'draft', owner: from, draft: emptyDraft }]);
  }

  function addToDraft(owner: string, added: Draft): void {
    const draft = joinDrafts(drafts.load(owner), added);
    drafts.save(owner, draft);
    callEach(draftListeners, [{ type: 'draft', owner, draft }]);
  }

  async function addFolder(sessionId: string, folder: string): Promise<void> {
    const found = await (isRemotePath(folder) ? options.networkFiles?.stat(folder) : fs.promises.stat(folder).then((stat) => ({ folder: stat.isDirectory() }), () => null));
    if (found?.folder !== true) return notice(sessionId, `There is no folder ${folder}.`);
    const { additionalDirectories } = launchOf(sessionId);
    if (!additionalDirectories.includes(folder)) changeLaunch(sessionId, { additionalDirectories: [...additionalDirectories, folder] });
    notice(sessionId, `Claude can work in ${folder} too, in this Session.`);
  }

  async function upToEdit(sessionId: string): Promise<string | null> {
    for (let tries = 0; tries < 30 && (engines.get(sessionId)?.busy() === true || states.state(sessionId).state === 'running'); tries++) await new Promise((resolve) => setTimeout(resolve, 100));
    const newest = (await options.rewinds?.targets(sessionId))?.[0];
    if (newest === undefined) return 'There is no Prompt to edit.';
    return rewind(sessionId, newest.uuid, 'conversation');
  }

  async function rewind(sessionId: string, prompt: string, restore: RewindRestore): Promise<string | null> {
    const answer = guard(sessionId, 'rewind');
    if (!answer.on) return `${answer.reason}.`;
    if (engines.get(sessionId)?.busy() === true || states.state(sessionId).state === 'running') return 'A Turn runs. Wait until it ends.';
    const target = (await options.rewinds?.targets(sessionId))?.find((item) => item.uuid === prompt);
    if (target === undefined) return 'This Prompt is not on the main line of the Session.';
    if (restore !== 'conversation') {
      const restored = await resumed(sessionId).rewindFiles(prompt);
      if (!restored.canRewind) return restored.error ?? 'The code of this Prompt cannot be restored.';
      notice(sessionId, restoredText(restored));
    }
    if (restore === 'code') return null;
    if (target.point === null) return 'Nothing comes before the first Prompt, so the conversation stays.';
    promptIntoDraft(sessionId, options.sentPrompts?.parts(sessionId, prompt) ?? [{ kind: 'text', text: target.text }], sessions.get(sessionId)?.project?.path ?? null, sessionId);
    options.rewinds?.set(sessionId, target.point);
    chats.reread(sessionId);
    await engines.stop(sessionId);
    resumed(sessionId);
    return null;
  }

  const queueIntoDraft = (sessionId: string): void => {
    const parts = options.queues.takeBack(sessionId);
    if (parts.length === 0) return;
    const draft = backIntoDraft(drafts, sessionId, parts);
    callEach(draftListeners, [{ type: 'draft', owner: sessionId, draft }]);
  };

  const letGo = (sessionId: string): void => {
    const session = engines.get(sessionId);
    if (session === undefined) return;
    queueIntoDraft(sessionId);
    if (!session.busy()) {
      void engines.stop(sessionId);
      return;
    }
    const off = session.subscribe(() => {
      if (session.busy()) return;
      off();
      void engines.stop(sessionId);
    });
  };
  elsewhere.subscribe((sessionId, info) => {
    if (info !== null) letGo(sessionId);
  });
  type Answered = Array<'trust' | 'unity'>;
  type Asked = { ask: Ask; answered: Answered; run(answered: Answered): void; answer?(choice: StartChoice): void };
  const asks = new Map<string, Asked>();
  const askListeners = new Set<(message: ServerMessage) => void>();
  const onAsk = (listener: (message: ServerMessage) => void): (() => void) => {
    askListeners.add(listener);
    return () => askListeners.delete(listener);
  };
  const markBusy = (tabId: string): void => tabs.busy(tabId, asks.has(tabId) || freshSends.has(tabId));
  const setAsk = (tabId: string, asked: Asked | null): void => {
    if (asked === null) asks.delete(tabId);
    else asks.set(tabId, asked);
    markBusy(tabId);
    callEach(askListeners, [{ type: 'ask', tab: tabId, ask: asked?.ask ?? null }]);
  };

  async function trustAsk(tabId: string, cwd: string, answered: Answered, retry: (answered: Answered) => void): Promise<boolean> {
    if (answered.includes('trust')) return true;
    const facts = await folderFacts(cwd);
    const project = facts.repo ?? cwd;
    if (!folderTrust.needsAsk(cwd, project)) return true;
    setAsk(tabId, { ask: { kind: 'trust', project }, answered, run: retry });
    return false;
  }

  const settingsOf = (project: string) => options.projectSettings?.get(project) ?? noProjectSettings;
  const defaultsFor = (project: string): EngineDefaults =>
    resolveDefaults({ project: settingsOf(project), global: settings.current(), lastInProject: options.lastUsed?.get(project) ?? null, lastGlobal: options.lastUsed?.get(null) ?? null, engine: newSessions.defaults(), models: options.models?.get() ?? noModels });
  const recordUsed = (launch: LaunchOptions, keys: readonly DefaultKey[], project?: string): void => {
    const used = options.lastUsed;
    if (used === undefined || keys.length === 0) return;
    const at = Date.now();
    const picked = Object.fromEntries(keys.map((key) => [key, launch[key]]));
    if (project !== undefined) used.record(project, picked, at);
    else void folderFacts(launch.cwd).then((facts) => used.record(facts.repo ?? launch.cwd, picked, at), () => {});
  };
  const starting = new Set<string>();

  async function startStep(tabId: string, command: string, folder: string, resumed: string | null): Promise<boolean> {
    const run = options.startCommands;
    if (run === undefined) return true;
    starting.add(tabId);
    try {
      const blocked = (await options.startCheck?.()) ?? null;
      if (blocked !== null && resumed !== null) {
        notice(resumed, blocked);
        return true;
      }
      if (blocked !== null) {
        return await new Promise<boolean>((resolve) =>
          setAsk(tabId, {
            ask: { kind: 'start', command, folder, phase: 'blocked', output: '', code: null, reason: blocked },
            answered: [],
            run: () => {},
            answer: (choice) => {
              if (choice === 'wait') return;
              setAsk(tabId, null);
              resolve(choice === 'yes');
            },
          }),
        );
      }
      return await runStartFlow({ run, command, folder, limitMs: options.startLimitMs ?? startLimitMs, show: (ask, answer) => setAsk(tabId, ask === null ? null : { ask, answered: [], run: () => {}, answer }) });
    } finally {
      starting.delete(tabId);
    }
  }

  async function runStartIn(folder: string): Promise<{ ok: boolean; text: string }> {
    const command = settingsOf((await folderFacts(folder)).repo ?? folder).startCommand;
    if (command === null) return { ok: false, text: 'The Project has no Start command.' };
    if (options.startCommands === undefined) return { ok: false, text: 'This engine server runs no Start commands.' };
    const blocked = (await options.startCheck?.()) ?? null;
    if (blocked !== null) return { ok: false, text: blocked };
    return runStartOnce(options.startCommands, command, folder, options.startLimitMs ?? startLimitMs);
  }

  async function folderView(folder: string) {
    const [facts, worktrees] = await Promise.all([folderFacts(folder), gitWorktrees(folder)]);
    const project = facts.repo ?? folder;
    return { git: facts.git, unity: facts.unity, worktrees: facts.git ? worktrees : null, project, start: settingsOf(project), defaults: defaultsFor(project) };
  }

  function hideCommandsIn(folder: string | null): void {
    if (incognito === undefined || folder === null) return;
    const here = (other: string | null | undefined): boolean => other != null && commandFolder(other) === commandFolder(folder);
    const hidden = incognito.list().some((session) => here(session.folder)) || tabs.all().some((tab) => incognito.isForm(tab.id) && here(newSessionStateOf(tab.page?.state).folder));
    if (hidden && !sessions.list().some((session) => !isIncognito(session.sessionId) && here(session.folder))) options.commands?.hide(folder);
  }

  function wantCommandsIn(folder: string): void {
    hideCommandsIn(folder);
    const wanted = options.wantCommands;
    if (wanted === undefined || options.commands?.has(folder) === true || !fs.existsSync(folder)) return;
    void folderFacts(folder).then((facts) => !folderTrust.needsAsk(folder, facts.repo ?? folder) && wanted(folder), () => {});
  }

  function whenTrusted(sessionId: string, run: () => void): void {
    const tabId = tabs.all().find((item) => item.sessionId === sessionId)?.id ?? tabs.state().active;
    const cwd = launchOf(sessionId).cwd;
    void trustAsk(tabId, cwd, [], () => run()).then((trustedNow) => {
      if (trustedNow) run();
    });
  }

  function showCut(sessionId: string, cutAt: number, told: boolean): void {
    options.cuts.add(sessionId, cutAt);
    options.onCutOff(sessionId, told);
  }

  function goOn(sessionId: string, text?: string, from?: 'harness'): void {
    if (options.deleted?.(sessionId) === true || !guard(sessionId, 'engine').on) return;
    whenTrusted(sessionId, () => {
      if (!guard(sessionId, 'engine').on) return;
      const session = resumed(sessionId);
      if (!options.queues.flush(sessionId) && text !== undefined) session.send([{ kind: 'text', text }], from);
    });
  }

  function sendQueues(skip: ReadonlySet<string>): void {
    for (const sessionId of Object.keys(options.queues.all())) {
      if (!skip.has(sessionId) && engines.get(sessionId)?.view().state !== 'running' && states.state(sessionId).limitWait === undefined) goOn(sessionId);
    }
  }

  const freshSends = new Map<string, { parts: string; done: Promise<boolean> }>();
  const heldMarks = createHeldMarks();

  const wentOut = (id: string): boolean => options.sentPrompts?.all?.().has(id) === true || Object.values(options.queues.all()).some((rows) => rows.some((row) => row.uuid === id));

  const failedStart = (tabId: string): Asked | null => {
    const open = starting.has(tabId) ? asks.get(tabId) : undefined;
    return open?.ask.kind === 'start' && (open.ask.phase === 'failed' || open.ask.phase === 'blocked') ? open : null;
  };

  async function sendPrompt(tabId: string, sent: Draft, answered: Answered, reply: (message: ServerMessage) => void, now = false, id?: string, from?: RemoteSocket): Promise<boolean> {
    const draft = draftAtEnd(sent.parts);
    const failed = failedStart(tabId);
    if (failed !== null) {
      failed.answer?.('no');
      await new Promise((resolve) => setImmediate(resolve));
    }
    const parts = JSON.stringify(draft.parts);
    const going = starting.has(tabId) ? undefined : freshSends.get(tabId);
    if (going !== undefined) {
      const out = await going.done;
      return going.parts === parts ? out : sendPrompt(tabId, draft, answered, reply, now, id, from);
    }
    const tab = tabs.all().find((item) => item.id === tabId);
    if (tab === undefined) return false;
    const done = deliver(tabId, draft, answered, reply, now, id, from).catch((error: unknown) => {
      options.log?.('send-failed', { tab: tabId, error: String(error) });
      const owner = draftOwner(tab);
      drafts.save(owner, draft);
      reply({ type: 'draft', owner, draft });
      notice(owner, `The Prompt did not go out: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    });
    if (!tabOwnsDraft(tab) || starting.has(tabId)) return done;
    freshSends.set(tabId, { parts, done });
    markBusy(tabId);
    const out = await done;
    freshSends.delete(tabId);
    markBusy(tabId);
    return out;
  }

  const awayForms = new Map<string, AwayForm>();
  const lostForms = new Map<string, { form: string; what: string }>();

  function startThere(tabId: string, state: NewSessionState, what: string, started: AwayFormOptions['run'], from: RemoteSocket | undefined, after: { held?(): void; failed(text: string | null): void }): { run: AwayForm; done: Promise<void> } | { refused: string } {
    const { away } = state;
    const device = away === undefined ? null : (options.devices?.trust.trusted(away.device) ?? null);
    if (away === undefined || device === null || options.channels === undefined) return { refused: 'Not sent: the other PC is not paired with this PC now. Pick another PC.' };
    const { name } = device;
    const viewer = from?.view().viewer ?? null;
    if (from !== undefined && (from.via !== null || options.peers?.sees(away.device, viewer) !== true)) return { refused: `Not sent: ${name} is off, or it does not share its Sessions with this Device.` };
    if ('draft' in started && started.admin === true && options.peers?.admin(away.device) !== true) return { refused: `Not sent: ${name} does not let this PC turn on Admin mode now. Turn it off for this Session, or share Terminal on ${name}.` };
    const problem = away.folder === null ? 'pick a Folder first.' : 'draft' in started ? filesProblem(started.draft.parts, name) : null;
    if (problem !== null) return { refused: `Not sent: ${problem}` };
    awayForms.get(tabId)?.stop();
    const lost = lostForms.get(tabId);
    const form = lost?.what === what ? lost.form : randomBytes(8).toString('hex');
    const terminal = 'command' in started;
    const run = startAway({
      channels: options.channels,
      device: device.deviceId,
      name,
      window: terminal ? terminalWindow(form) : formWindow(form),
      viewer,
      state: stateThere(state),
      run: started,
      show: (ask) => setAsk(tabId, ask === null ? null : { ask, answered: [], run: () => {}, answer: (choice) => run.answer(choice) }),
    });
    awayForms.set(tabId, run);
    const done = run.done.then((result) => {
      if (awayForms.get(tabId) !== run) return;
      awayForms.delete(tabId);
      lostForms.delete(tabId);
      if ('sessionId' in result) {
        after.held?.();
        tabs.holdRemote(tabId, terminal ? { device: device.deviceId, view: 'page', page: 'new-session', folder: away.folder ?? undefined, terminal: form } : { device: device.deviceId, view: 'session', sessionId: result.sessionId ?? undefined });
        return;
      }
      if (result.lost === true) lostForms.set(tabId, { form, what });
      after.failed(result.error === null || result.lost === true ? result.error : `Not sent${result.error.startsWith(name) ? '' : ` to ${name}`}: ${result.error}`);
    });
    return { run, done };
  }

  function typedAfter(owner: string, sent: Draft): Draft | null {
    const now = drafts.load(owner);
    return JSON.stringify(now.parts) === JSON.stringify(sent.parts) || now.parts.every((part) => part.kind === 'text' && part.text.trim() === '') ? null : now;
  }

  async function deliverAway(tabId: string, state: NewSessionState, draft: Draft, reply: (message: ServerMessage) => void, id?: string, from?: RemoteSocket): Promise<boolean> {
    const owner = `tab:${tabId}`;
    let out = false;
    const parts = JSON.stringify(draft.parts);
    const typed = (): Draft | null => typedAfter(owner, draft);
    const giveBack = (text: string | null): void => {
      const rest = typed();
      const back = rest === null ? draft : joinDrafts(draft, rest);
      drafts.save(owner, back);
      reply({ type: 'draft', owner, draft: back });
      if (text !== null) notice(owner, text);
    };
    const left = (): readonly DraftPart[] => {
      const stash = options.stashes?.load(owner) ?? null;
      return stash === null ? (typed()?.parts ?? []) : joinDrafts(typed() ?? emptyDraft, draftAtEnd(stash)).parts;
    };
    const held = (): void => {
      for (const key of [owner, `stash:${owner}`]) options.history?.drop(key);
      options.stashes?.take(owner);
      drafts.save(owner, emptyDraft);
      reply({ type: 'draft', owner, draft: emptyDraft });
      out = true;
    };
    const started = startThere(tabId, state, parts, { draft, id, left, admin: adminForms.get(tabId)?.planned === true }, from, { held, failed: giveBack });
    if ('refused' in started) {
      giveBack(started.refused);
      return false;
    }
    drafts.save(owner, draft);
    if (!(await started.run.asked)) await started.done;
    else if (awayForms.get(tabId) === started.run) reply({ type: 'draft', owner, draft });
    return out;
  }

  async function deliver(tabId: string, draft: Draft, answered: Answered, reply: (message: ServerMessage) => void, now: boolean, id?: string, from?: RemoteSocket): Promise<boolean> {
    const shown = (): Tab | undefined => tabs.all().find((item) => item.id === tabId);
    const tab = shown();
    if (tab === undefined) return false;
    const owner = draftOwner(tab);
    const retry = (next: Answered): void => {
      const current = shown();
      if (current !== undefined && draftOwner(current) === owner) void sendPrompt(tabId, typedAfter(owner, draft) ?? draft, next, reply, now, id, from);
    };
    const stored = (): string => JSON.stringify(drafts.load(owner));
    let old = stored();
    const typed = (): Draft | null => (stored() === old ? null : typedAfter(owner, draft));
    const keep = (): false => {
      const rest = typed();
      const back = rest === null ? draft : joinDrafts(draft, rest);
      drafts.save(owner, back);
      old = stored();
      reply({ type: 'draft', owner, draft: back });
      return false;
    };
    if (remoteTabOf(tab.page) !== null) return keep();
    const fresh = tabOwnsDraft(tab);
    const clear = (): void => {
      if (fresh || stored() === old) drafts.save(owner, emptyDraft);
    };
    const form = tabKind(tab) === 'new-session' ? tabs.formOf(tabId) : null;
    const state = homeForm(newSessionStateOf(tab.page?.id === 'new-session' ? tab.page.state : undefined));
    let usedProject: string | undefined;
    let launch = fresh ? newSessions.launchOf(tab.page?.id === 'new-session' ? tab.page.state : undefined) : tab.sessionId === null ? undefined : engines.get(tab.sessionId) === undefined ? launchOf(tab.sessionId) : undefined;
    const allowed = fresh || tab.sessionId === null ? null : guard(tab.sessionId, 'engine');
    if (allowed?.on === false || starting.has(tabId)) {
      keep();
      if (allowed?.on === false && tab.sessionId !== null) notice(tab.sessionId, `The Prompt was not sent: ${allowed.reason}. It is back in the Prompt box.`);
      return false;
    }
    if (options.shutdown?.holds() === true) {
      if (fresh || tab.sessionId === null) return keep();
      options.queues.add(tab.sessionId, draft.parts, id);
      clear();
      reply({ type: 'draft', owner, draft: drafts.load(owner) });
      return true;
    }
    const hidden = fresh && incognito?.isForm(tabId) === true;
    if (fresh && (state.incognito === true) !== hidden) {
      notice(owner, 'Not sent: the Harness lost the incognito choice of this form. Look at the toggle, and send the Prompt again.');
      return keep();
    }
    if (hidden && (state.away !== undefined || state.worktree)) {
      notice(owner, `Not sent: ${state.worktree ? incognitoOff.worktree : incognitoOff.away}.`);
      return keep();
    }
    if (form !== null && state.away !== undefined) return deliverAway(tabId, state, draft, reply, id, from);
    if (form !== null && adminForms.get(tabId)?.planned === true && !settings.current().harnessCommands) {
      notice(owner, 'Admin mode needs Settings > Chat > Harness commands for Claude there, and it is off.');
      return keep();
    }
    if (launch !== undefined && !fs.existsSync(launch.cwd) && (fresh ? state.folder !== null : tab.sessionId !== null && sessions.get(tab.sessionId)?.project?.folderGone === true)) {
      keep();
      notice(owner, fresh ? `Not sent: the folder ${launch.cwd} does not exist. Pick another folder.` : `Not sent: the folder of this Session does not exist: ${launch.cwd}. Bring it back, or move the Session to another Project with /move.`);
      return false;
    }
    if (launch !== undefined) {
      const facts = await folderFacts(launch.cwd);
      const project = facts.repo ?? launch.cwd;
      if (fresh) launch = newSessions.launchOf(tab.page?.id === 'new-session' ? tab.page.state : undefined, defaultsFor(project));
      usedProject = project;
      const ask: Ask | null = !answered.includes('trust') && folderTrust.needsAsk(launch.cwd, project) ? { kind: 'trust', project } : fresh && state.worktree && facts.unity && !answered.includes('unity') ? { kind: 'unity', project } : null;
      if (ask !== null) {
        keep();
        setAsk(tabId, { ask, answered, run: retry });
        return false;
      }
      if (fresh && state.worktree) {
        const slow = setTimeout(() => setAsk(tabId, { ask: { kind: 'wait', text: 'Making the worktree…' }, answered, run: () => {} }), forkWaitMs);
        try {
          const made = worktreeOf.get(tabId);
          const place = made !== undefined && made.from === launch.cwd && fs.existsSync(made.folder) ? made : { ...(await makeWorktree(launch.cwd, shortName(draftText(draft.parts), randomBytes(3).toString('hex')))), from: launch.cwd };
          launch = { ...launch, cwd: place.folder };
          worktreeOf.set(tabId, place);
        } catch (error) {
          keep();
          setAsk(tabId, { ask: { kind: 'error', text: error instanceof Error ? error.message : String(error) }, answered, run: retry });
          return false;
        } finally {
          clearTimeout(slow);
          if (asks.get(tabId)?.ask.kind === 'wait') setAsk(tabId, null);
        }
      }
      const start = settingsOf(project);
      if (start.startCommand !== null && (fresh ? state.runStart : start.startOnResume)) {
        keep();
        if (!(await startStep(tabId, start.startCommand, launch.cwd, fresh ? null : tab.sessionId))) return false;
        if (tabs.all().every((item) => item.id !== tabId)) return false;
        draft = typed() ?? draft;
        old = stored();
        reply({ type: 'draft', owner, draft: emptyDraft });
      }
    }
    if (fresh && (incognito?.isForm(tabId) === true) !== hidden) {
      notice(owner, 'Not sent: the incognito toggle changed while the Session started. Send the Prompt again.');
      return keep();
    }
    const session = fresh ? engines.start(launch, hidden && launch !== undefined ? incognito.begin(tabId, launch.cwd, launch.title) : undefined) : tab.sessionId === null ? undefined : resumed(tab.sessionId);
    if (!fresh && session !== undefined && !isIncognito(session.id)) recordUsed(launchOf(session.id), ['model', 'effort']);
    const queues = options.queues;
    if (now && !fresh && session !== undefined && queues !== undefined) {
      queues.sendNow(session.id, undefined, draft.parts);
      clear();
      return true;
    }
    const atLimit = !fresh && session !== undefined && states.state(session.id).limitWait !== undefined;
    if (!fresh && session !== undefined && queues !== undefined && (atLimit || session.view().state === 'running' || (queues.all()[session.id]?.length ?? 0) > 0)) {
      if (atLimit || session.view().state === 'running') queues.add(session.id, draft.parts, id);
      else queues.sendNow(session.id, undefined, draft.parts);
      clear();
      return true;
    }
    if (fresh && session !== undefined && options.attachments !== undefined) draft = { ...draft, parts: options.attachments.move(owner, session.id, draft.parts) };
    const page = tabs.all().find((item) => item.id === tabId)?.page;
    const choices = page?.id === 'new-session' && tabs.formOf(tabId) === form ? newSessionStateOf(page.state) : state;
    if (fresh && session !== undefined && choices.compactWindow !== undefined) options.compactWindows?.set(session.id, choices.compactWindow);
    const held = adminForms.get(tabId);
    const admin = form !== null && session !== undefined && held?.form === form ? held : null;
    if (admin !== null && session !== undefined) {
      adminForms.delete(tabId);
      if (admin.planned) options.adminMode?.set(session.id, true, admin.by);
      else options.adminMode?.move(owner, session.id);
    }
    if (session?.send(draft.parts, undefined, id) === true) {
      if (fresh && launch !== undefined) {
        launches.save(session.id, launch);
        if (!hidden) recordUsed(launch, defaultKeys, usedProject);
        if (hidden) options.log?.('incognito-started', {});
        else if (choices.keepGoing === true) options.keepGoing?.set(session.id, true);
        if (!hidden && choices.keepWarm !== undefined) options.keepWarm?.set(session.id, true, choices.keepWarm.hours, choices.keepWarm.minutes);
        if (!hidden && choices.remoteControl !== undefined) options.remoteControl?.on(session.id, session, choices.remoteControl.name ?? launch.title?.slice(0, 200) ?? null);
      }
      const described = withoutCommand(draftText(draft.parts));
      if (fresh && !hidden && launch?.title == null && described !== '') session.generateTitle(described);
      const place = worktreeOf.get(tabId);
      if (fresh && place !== undefined) worktrees.record(place.folder, place.branch, session.id);
      worktreeOf.delete(tabId);
      const rest = fresh ? typed() : null;
      clear();
      if (fresh) for (const key of [owner, `stash:${owner}`]) options.history?.drop(key);
      const stashed = fresh ? options.stashes?.take(owner) : null;
      const left = stashed == null ? rest : joinDrafts(rest ?? emptyDraft, draftAtEnd(stashed));
      if (left !== null) drafts.save(session.id, { ...left, parts: options.attachments?.relocate(owner, session.id, left.parts) ?? left.parts });
      if (fresh) options.terminals?.adopt(`tab:${tab.id}`, session.id);
      if (fresh) tabs.hold(tab.id, session.id);
      return true;
    }
    if (hidden && session !== undefined) {
      void engines.stop(session.id);
      incognito.undo(session.id);
    }
    keep();
    if (admin !== null && session !== undefined) {
      if (admin.planned) options.adminMode?.set(session.id, false);
      else options.adminMode?.move(session.id, owner);
      adminForms.set(tabId, admin);
    }
    if (session !== undefined && !fresh) notice(session.id, 'Not sent: Claude Code did not take the Prompt. It is back in the box.');
    return false;
  }
  const worktreeOf = new Map<string, { folder: string; branch: string; from: string }>();

  let toolStarts = 0;

  async function promptSession(sessionId: string, text: string, id: string, refusal: () => string | null): Promise<{ state: 'working' | 'queued' } | { refused: string }> {
    const answer = guard(sessionId, 'engine');
    if (!answer.on) return { refused: `${answer.reason}.` };
    const { cwd } = launchOf(sessionId);
    if (engines.get(sessionId) === undefined) {
      if (!fs.existsSync(cwd)) return { refused: `the folder of the Session does not exist: ${cwd}.` };
      const project = (await folderFacts(cwd)).repo ?? cwd;
      if (folderTrust.needsAsk(cwd, project)) return { refused: `the folder ${project} is not trusted yet. The user opens the Session one time in the Harness and trusts the folder.` };
      const again = guard(sessionId, 'engine');
      if (!again.on) return { refused: `${again.reason}.` };
    }
    const refused = refusal();
    if (refused !== null) return { refused };
    const { queues } = options;
    const parts = [{ kind: 'text' as const, text }];
    if (options.shutdown?.holds() === true) {
      queues.add(sessionId, parts, id);
      return { state: 'queued' };
    }
    const session = resumed(sessionId);
    if (states.state(sessionId).limitWait !== undefined || session.view().state === 'running' || (queues.all()[sessionId]?.length ?? 0) > 0) {
      queues.add(sessionId, parts, id);
      queues.flush(sessionId);
      return { state: 'queued' };
    }
    return session.send(parts, undefined, id) ? { state: 'working' } : { refused: 'Claude Code did not take it.' };
  }

  async function startSession(input: NewSessionInput, caller: StartCaller): Promise<Started | { refused: string }> {
    const toolSessions = options.toolSessions;
    if (toolSessions === undefined) return { refused: 'This engine server starts no Sessions for tools.' };
    const refusal = startRefusal({ fromTool: typeof caller === 'string' ? toolSessions.fromTool(caller) : caller.fromTool, working: toolStarts + toolSessions.all().filter((id) => engines.get(id)?.busy() === true).length });
    if (refusal !== null) return { refused: refusal };
    toolStarts += 1;
    try {
      return await startToolSession(toolSessions, input, caller);
    } finally {
      toolStarts -= 1;
    }
  }

  async function startToolSession(toolSessions: ToolSessions, input: NewSessionInput, caller: StartCaller): Promise<Started | { refused: string }> {
    const callerId = typeof caller === 'string' ? caller : caller.sessionId;
    const callerLaunch = typeof caller === 'string' ? launchOf(caller) : null;
    const callerMode = typeof caller === 'string' ? (engines.get(caller)?.view().mode ?? callerLaunch?.permissionMode) : caller.mode;
    const target = input.folder !== undefined && input.folder.trim() !== '' ? moveTargetOf(input.folder, sessions.list()) : callerLaunch === null ? { error: 'Give a folder, or the name of a Project of this PC.' } : { folder: callerLaunch.cwd, name: callerLaunch.cwd };
    if ('error' in target) return { refused: target.error };
    const folder = path.resolve(target.folder);
    if (!fs.statSync(folder, { throwIfNoEntry: false })?.isDirectory()) return { refused: `The folder ${folder} does not exist. Give a folder that exists, or the name of a Project of the Sidebar.` };
    const facts = await folderFacts(folder);
    const project = facts.repo ?? folder;
    if (folderTrust.needsAsk(folder, project)) return { refused: trustRefusal(project) };
    if (input.worktree === true && !facts.git) return { refused: `${folder} is not a git repo, so it cannot have a worktree. Call new_session without worktree.` };
    const state = { ...newSessionStateOf(undefined), folder, name: input.name ?? '', model: input.model === undefined ? null : (options.models?.newest(input.model) ?? input.model), effort: input.effort ?? null, permissionMode: input.permissionMode ?? null };
    const resolved = newSessions.launchOf(state, defaultsFor(project));
    let launch: LaunchOptions = { ...resolved, permissionMode: cappedMode(callerMode, resolved.permissionMode) };
    const notes: string[] = [];
    let place: { folder: string; branch: string } | null = null;
    if (input.worktree === true) {
      try {
        place = await makeWorktree(folder, shortName(input.name ?? input.prompt, randomBytes(3).toString('hex')));
      } catch (error) {
        return { refused: `The worktree failed: ${error instanceof Error ? error.message : String(error)}` };
      }
      launch = { ...launch, cwd: place.folder };
      if (facts.unity) notes.push('This is a Unity Project: the new worktree makes Unity import the full Library again.');
    }
    const session = engines.start(launch);
    toolSessions.mark(session.id, callerId, typeof caller === 'string' ? { name: sessions.get(caller)?.name } : { device: caller.device, name: caller.name });
    if (!session.send([{ kind: 'text', text: input.prompt }])) return { refused: 'Claude Code did not take the Prompt. Try again.' };
    launches.save(session.id, launch);
    if (launch.title == null) session.generateTitle(withoutCommand(input.prompt));
    if (place !== null) worktrees.record(place.folder, place.branch, session.id);
    if (settingsOf(project).startCommand !== null) {
      notes.push('The Start command of the Project runs now.');
      void runStartIn(launch.cwd).then((done) => notice(session.id, done.text));
    }
    if (input.openTab !== false && callerLaunch !== null) tabs.openBeside(session.id, callerId);
    return { sessionId: session.id, name: launch.title, folder: launch.cwd, worktree: place?.branch ?? null, notes };
  }

  const failFork = (tabs: Tabs, error: unknown): void => setAsk(tabs.state().active, { ask: { kind: 'error', text: `The Fork failed: ${error instanceof Error ? error.message : String(error)}` }, answered: [], run: () => {} });

  async function forkIntoWorktree(tabs: Tabs, message: Extract<ClientMessage, { type: 'fork' }>, answered: Array<'trust' | 'unity'>): Promise<void> {
    const tabId = tabs.state().active;
    const listed = sessions.get(message.source);
    const folder = listed?.folder ?? listed?.project?.path ?? null;
    const facts = folder === null ? null : await folderFacts(folder);
    if (folder === null || facts === null || !facts.git) {
      failFork(tabs, new Error('The Project is not a git repository.'));
      return;
    }
    if (facts.unity && !answered.includes('unity')) {
      setAsk(tabId, { ask: { kind: 'unity', project: facts.repo ?? folder }, answered, run: (next) => void forkIntoWorktree(tabs, message, next) });
      return;
    }
    try {
      setAsk(tabId, { ask: { kind: 'wait', text: 'Making the worktree for the Fork…' }, answered, run: () => {} });
      const made = await worktreeFork(message, folder);
      if (made !== null) await listedSoon(sessions, made.sessionId, forkListedMs, made.title);
      if (asks.get(tabId)?.ask.kind === 'wait') setAsk(tabId, null);
      if (made === null) return;
      tabs.openSession(made.sessionId, { newTab: message.tab === 'new' });
      if (settingsOf(facts.repo ?? folder).startCommand !== null) void runStartIn(made.folder).then((done) => notice(made.sessionId, done.text));
    } catch (error) {
      failFork(tabs, error);
    }
  }

  async function worktreeFork(message: Extract<ClientMessage, { type: 'fork' }>, folder: string): Promise<{ sessionId: string; folder: string; title: string | undefined } | null> {
    const listed = sessions.get(message.source);
    const name = message.title ?? (listed?.name == null ? 'fork' : `${listed.name} (fork)`);
    const place = await makeWorktree(folder, shortName(name, randomBytes(3).toString('hex')), { copyChanges: true });
    const result = await forks.fork(message.source, { kind: 'end' }, message.title);
    if (result.kind !== 'fork') return null;
    const launch = launchOf(result.sessionId);
    launches.save(result.sessionId, { ...launch, cwd: place.folder });
    worktrees.record(place.folder, place.branch, result.sessionId);
    sessionFolders.record(result.sessionId, place.folder);
    return { sessionId: result.sessionId, folder: place.folder, title: result.title };
  }

  async function answerFork(message: Extract<ClientMessage, { type: 'fork' }>, id: number, reply: (message: ServerMessage) => void, trusted: (sessionId: string, run: () => void, say: (text: string) => void) => void): Promise<void> {
    const done = (sessionId: string | null, error: string | null, ask?: 'unity'): void => reply({ type: 'fork-result', id, sessionId, error, ...(ask === undefined ? {} : { ask }) });
    try {
      if (message.worktree !== true) {
        const result = await forks.fork(message.source, message.start, message.title);
        if (result.kind !== 'fork') return done(null, 'This Prompt is the first one, so a Fork from it is a new Session.');
        if (message.tab !== 'none') await listedSoon(sessions, result.sessionId, forkListedMs, result.title);
        if (message.start.kind === 'latest') moveDraft(message.source, result.sessionId);
        if (result.draft !== null) promptIntoDraft(result.sessionId, result.draft, sessions.get(message.source)?.project?.path ?? null, result.sessionId);
        const prompt = message.tab === 'none' ? message.prompt : undefined;
        if (prompt !== undefined) {
          trusted(result.sessionId, () => void resumed(result.sessionId).send([{ kind: 'text', text: prompt }]), (text) => {
            addToDraft(result.sessionId, draftAtEnd([{ kind: 'text', text: prompt }]));
            notice(message.source, `${text} The Prompt is in the Draft of the Fork.`);
          });
        }
        return done(result.sessionId, null);
      }
      const listed = sessions.get(message.source);
      const folder = listed?.folder ?? listed?.project?.path ?? null;
      const facts = folder === null ? null : await folderFacts(folder);
      if (folder === null || facts === null || !facts.git) return done(null, 'The Fork failed: the Project is not a git repository.');
      if (facts.unity && message.unity !== true) return done(null, null, 'unity');
      const made = await worktreeFork(message, folder);
      if (made === null) return done(null, 'The Fork failed.');
      done(made.sessionId, null);
      if (settingsOf(facts.repo ?? folder).startCommand !== null) void runStartIn(made.folder).then((result) => notice(made.sessionId, result.text));
    } catch (error) {
      done(null, `The Fork failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async function forkFrom(tabs: Tabs, message: Extract<ClientMessage, { type: 'fork' }>): Promise<void> {
    if (message.worktree === true) {
      await forkIntoWorktree(tabs, message, []);
      return;
    }
    let result: Awaited<ReturnType<Forks['fork']>>;
    const tabId = tabs.state().active;
    const slow = setTimeout(() => setAsk(tabId, { ask: { kind: 'wait', text: 'Making the Fork…' }, answered: [], run: () => {} }), forkWaitMs);
    try {
      result = await forks.fork(message.source, message.start, message.title);
      if (result.kind === 'fork' && message.tab !== 'none') await listedSoon(sessions, result.sessionId, forkListedMs, result.title);
    } catch (error) {
      failFork(tabs, error);
      return;
    } finally {
      clearTimeout(slow);
      if (asks.get(tabId)?.ask.kind === 'wait') setAsk(tabId, null);
    }
    if (result.kind === 'first-prompt') {
      const page = newSessionPage(tabs, {}, result.folder);
      if (message.tab === 'new') tabs.newTab(page);
      else tabs.openPage(page);
      promptIntoDraft(`tab:${tabs.state().active}`, result.draft, result.folder, null);
      return;
    }
    if (message.start.kind === 'latest') moveDraft(message.source, result.sessionId);
    if (result.draft !== null) promptIntoDraft(result.sessionId, result.draft, sessions.get(message.source)?.project?.path ?? null, result.sessionId);
    if (message.tab === 'none') {
      const prompt = message.prompt;
      if (prompt !== undefined) whenTrusted(result.sessionId, () => void resumed(result.sessionId).send([{ kind: 'text', text: prompt }]));
    } else {
      tabs.openSession(result.sessionId, { newTab: message.tab === 'new' });
    }
  }

  async function holdNewSession(tabId: string): Promise<void> {
    const pageOf = () => {
      const page = tabs.all().find((item) => item.id === tabId)?.page;
      return page?.id === 'new-session' ? { raw: page.state, state: newSessionStateOf(page.state) } : null;
    };
    const before = pageOf();
    if (before === null || before.state.away !== undefined || heldDefaults(before.state) !== null) return;
    const folder = before.state.folder ?? newSessions.stateFor(null).folder;
    if (folder === null) return;
    const cwd = newSessions.launchOf({ ...before.state, folder }).cwd;
    const project = (await folderFacts(cwd).catch(() => null))?.repo ?? cwd;
    const now = pageOf();
    if (!server.listening || now === null || now.state.away !== undefined || heldDefaults(now.state) !== null || now.state.folder !== before.state.folder || now.state.worktreeFolder !== before.state.worktreeFolder) return;
    tabs.setPageState(tabId, { ...(now.raw as object), ...newSessions.held(now.state, folder, defaultsFor(project)) });
  }

  const homeForm = (state: NewSessionState): NewSessionState => {
    void options.networks?.refresh();
    return atHome(state, options.networks?.all() ?? noNetworks);
  };

  const homePage = (page: TabPage): TabPage => {
    const state = page.id === 'new-session' ? newSessionStateOf(page.state) : null;
    const home = state === null ? null : homeForm(state);
    return home === state ? page : { ...page, state: home };
  };

  const newSessionPage = (tabs: Tabs, change: Partial<NewSessionState> = {}, folder?: string, stays = false) => {
    const active = tabs.state().tabs.find((tab) => tab.id === tabs.state().active);
    const state = { ...newSessions.stateFor(active?.sessionId ?? null, folder), ...change };
    return { id: 'new-session', state: stays ? state : homeForm(state) };
  };
  const terminalSize = { cols: 80, rows: 24 };
  const recentKey = async (folder: string): Promise<string> => (await folderFacts(folder)).repo ?? folder;
  const noRecent = (folder: string): ServerMessage => ({ type: 'recent-commands', folder, commands: [] });
  const recentReply = async (folder: string): Promise<ServerMessage> => ({ type: 'recent-commands', folder, commands: options.recentCommands?.list(await recentKey(folder)) ?? [] });

  function runTerminal(tabId: string, command: string, reply: (message: ServerMessage) => void, from?: RemoteSocket): void {
    const tab = tabs.all().find((item) => item.id === tabId);
    if (tab?.page?.id !== 'new-session' || options.terminals === undefined) return;
    const away = homeForm(newSessionStateOf(tab.page.state));
    if (away.away !== undefined) {
      const failed = (text: string | null): void => void (text !== null && notice(`tab:${tabId}`, text));
      const started = startThere(tabId, { ...away, mode: 'terminal', command: '' }, `>${command}`, { command }, from, { failed });
      if ('refused' in started) failed(started.refused);
      return;
    }
    const project = newSessionStateOf(tab.page.state).folder;
    const folder = newSessions.launchOf(tab.page.state).cwd;
    const line = command.trim();
    const shell = settings.current().defaultShell;
    const owner = `${runOwnerPrefix}${randomUUID()}`;
    const id = options.terminals.start(owner, shell, terminalSize, folder, line);
    if (line !== '') options.terminals.rename(id, line);
    const page: TerminalPageState = { owner, folder, project: project ?? folder, command: line, shell };
    tabs.runPage(tabId, { id: terminalPage, state: page });
    if (line === '' || options.recentCommands === undefined || project === null) return;
    const recent = options.recentCommands;
    answer(
      'recent-commands',
      recentKey(project).then(async (key) => {
        recent.add(key, line);
        return recentReply(project);
      }),
      reply,
      () => noRecent(project),
    );
  }

  function openTerminalTab(tabId: string, run: boolean): void {
    const page = terminalPageOf(tabs.all().find((item) => item.id === tabId)?.page);
    const terminals = options.terminals;
    if (page === null || terminals === undefined) return;
    const current = terminals.state().terminals.find((terminal) => terminal.sessionId === page.owner);
    if (current !== undefined) {
      if (run) terminals.again(current.id, page.command, terminalSize);
      return;
    }
    const id = terminals.start(page.owner, page.shell, terminalSize, page.folder, run ? page.command : undefined);
    if (page.command !== '') terminals.rename(id, page.command);
  }

  const endLoose = (): void => {
    if (options.terminals !== undefined) endLooseRuns(tabs.pages(), options.terminals);
  };
  options.terminals?.subscribe((event) => {
    if (event.type !== 'ended' || event.code !== 0 || event.sessionId?.startsWith(runOwnerPrefix) !== true) return;
    for (const tab of tabs.all()) if (terminalPageOf(tab.page)?.owner === event.sessionId) tabs.close(tab.id);
  });
  const onOpenAt = (listener: (message: ServerMessage) => void): (() => void) => {
    openAt.add(listener);
    return () => openAt.delete(listener);
  };
  let port = options.port;

  const frameSources = (): string[] => {
    const origins = options.devices?.frameOrigins() ?? [];
    return origins.length === 0 ? [] : [`frame-src ${origins.join(' ')}`];
  };

  const remoteHeaders = (hostOrigin: string | null): Record<string, string> => ({
    ...headers(),
    'Content-Security-Policy': ["default-src 'none'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data:", "media-src 'self'", "font-src 'self'", "connect-src 'self'", ...frameSources(), "base-uri 'none'", "form-action 'none'", `frame-ancestors ${hostOrigin ?? "'none'"}`].join('; '),
  });

  const headers = (): Record<string, string> => ({
    'Content-Security-Policy': [
      "default-src 'none'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data:",
      "media-src 'self'",
      "font-src 'self'",
      `connect-src 'self' ws://127.0.0.1:${port}`,
      ...frameSources(),
      "base-uri 'none'",
      "form-action 'none'",
      "frame-ancestors 'none'",
    ].join('; '),
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-store',
    'Document-Policy': 'include-js-call-stacks-in-crash-reports',
  });

  function trusted(req: http.IncomingMessage): boolean {
    if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(req.headers.host ?? '')) return false;
    const origin = req.headers.origin;
    if (origin !== undefined && origin !== `http://127.0.0.1:${port}`) return false;
    const given = tokenOf(req);
    return given !== undefined && sameToken(given, token);
  }

  function status(res: http.ServerResponse, code: number): void {
    res.writeHead(code, headers()).end();
  }

  function guarded(route: (req: http.IncomingMessage, res: http.ServerResponse) => Promise<void>, req: http.IncomingMessage, res: http.ServerResponse): void {
    route(req, res).catch((error: unknown) => {
      options.log?.('route-failed', { route: req.url?.split('?')[0] ?? null, error: String(error) });
      if (!res.headersSent) status(res, 500);
      else res.destroy();
    });
  }

  function answer<T>(request: string, work: Promise<T> | undefined, reply: (value: T) => void, failed: (error: string) => T): void {
    void work?.then(reply, (error: unknown) => {
      options.log?.('request-failed', { request, error: String(error) });
      reply(failed(error instanceof Error ? error.message : String(error)));
    });
  }

  async function serveAttachment(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const query = new URL(req.url ?? '/', 'http://127.0.0.1').searchParams;
    const file = query.get('path');
    const owner = query.get('owner');
    const own = file !== null && options.attachments?.servable(file) === true;
    const named = !own && owner !== null && file !== null && !isRemotePath(file) && drafts.load(owner).parts.some((part) => part.kind === 'file' && part.path === file);
    const stat = named ? await fs.promises.stat(file).catch(() => null) : null;
    if (file === null || (!own && !(stat !== null && stat.isFile() && stat.size <= frameFileLimit))) {
      status(res, 404);
      return;
    }
    fs.readFile(file, (error, body) => {
      if (error !== null) status(res, 404);
      else sendBytes(req, res, { ...headers(), 'Content-Type': mimeOf(file) }, body);
    });
  }

  async function serveChatFile(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const [sessionId, wanted] = [url.searchParams.get('session'), url.searchParams.get('path')];
    const file = sessionId === null || wanted === null || isRemotePath(wanted) ? null : await chats.localFile(sessionId, wanted);
    const stat = file === null ? null : await fs.promises.stat(file).catch(() => null);
    if (stat !== null && stat.isFile() && stat.size > chatFileMax) return status(res, 413);
    const body = file === null || stat === null || !stat.isFile() ? null : await fs.promises.readFile(file).catch(() => null);
    if (file === null || body === null) status(res, 404);
    else sendBytes(req, res, { ...headers(), ...savedAs(url.searchParams, file), 'Content-Type': mimeOf(file) }, body);
  }

  async function servePathPreview(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const query = new URL(req.url ?? '/', 'http://127.0.0.1').searchParams;
    const device = query.get('device');
    const asked = (device === null ? query.get('path') : options.networkFiles?.there(device, query.get('path') ?? '')) ?? '';
    const shared = options.networkFiles?.peer(asked) != null && isPicturePath(asked);
    const file = shared ? asked : picturePathOf(options.networkFiles?.home(asked) ?? asked);
    const stat = file === null ? null : shared ? await options.networkFiles?.stat(file) : await fs.promises.stat(file).then((found) => ({ size: found.size, mtimeMs: found.mtimeMs, file: found.isFile() }), () => null);
    if (file === null || stat == null || !stat.file) return status(res, 404);
    if (stat.size > previewMax) return status(res, 413);
    const tag = `"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
    const kept = { ...headers(), ...savedAs(query, file), 'Cache-Control': incognito === undefined || incognito.list().length === 0 ? 'no-cache' : 'no-store', ETag: tag, 'X-Harness-Path': encodeURIComponent(file) };
    if (req.headers['if-none-match'] === tag) return void res.writeHead(304, kept).end();
    const body = req.method === 'HEAD' ? null : shared ? ((await options.networkFiles?.read(file)) ?? null) : await fs.promises.readFile(file).catch(() => null);
    if (req.method !== 'HEAD' && body === null) return status(res, 404);
    res.writeHead(200, { ...kept, 'Content-Type': mimeOf(file) }).end(body ?? undefined);
  }

  async function sharedPathAction(name: string, action: PathAction, file: string, line: number | null, show: ShowExplorer): Promise<string | null> {
    const target = (await options.networkFiles?.open(file)) ?? null;
    return target === null ? `${name} does not answer, or this file is not there: ${file}` : sessionActions.openShared(action, target, line, show);
  }

  async function farPathAction({ device, session, action, path: given, line }: Extract<ClientMessage, { type: 'path-action' }> & { device: string }, show: ShowExplorer): Promise<{ error: string | null; note?: string }> {
    const name = options.devices?.trust.trusted(device)?.name;
    const file = pathForm(given);
    if (name === undefined || file === null) return { error: `This path does not open here: ${given}` };
    const shared = options.networkFiles?.there(device, file) ?? null;
    const target = shared === null ? null : ((await options.networkFiles?.open(shared)) ?? null);
    if (target !== null) return { error: await sessionActions.openShared(action, target, line, show) };
    const apart = `${name} does not share this folder with this PC`;
    if (action === 'show-in-explorer' || session === undefined || options.fileCopies === undefined) return { error: `${apart}, or it does not answer.` };
    const copy = await options.fileCopies.get({ id: device, name }, session, file);
    if ('error' in copy) return copy;
    const error = await sessionActions.openShared(action, { path: copy.path, real: copy.path, folder: false }, line, show);
    return error === null ? { error, note: `${apart}, so this is a read-only copy.` } : { error };
  }

  async function serveToolPart(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const prompt = url.pathname === '/prompt-media';
    const [sessionId, id, index] = [url.searchParams.get('session'), url.searchParams.get(prompt ? 'line' : 'tool'), Number(url.searchParams.get('index'))];
    if (sessionId === null || id === null || !Number.isInteger(index)) return status(res, 404);
    const part = prompt
      ? await chats.promptMedia(sessionId, id, index)
      : url.pathname === '/tool-media'
        ? await chats.media(sessionId, id, index)
        : await chats.file(sessionId, id, index).then((file) => (file === null ? null : fs.promises.readFile(file).then((body) => ({ mime: mimeOf(file), body }), () => null)));
    if (part === null) status(res, 404);
    else sendBytes(req, res, { ...headers(), 'Content-Type': part.mime }, part.body);
  }

  function serveFile(req: http.IncomingMessage, res: http.ServerResponse, fileHeaders: Record<string, string> = headers(), packed?: Packed): void {
    let pathname: string;
    try {
      pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://127.0.0.1').pathname);
    } catch {
      status(res, 404);
      return;
    }
    const uiDir = uiDirOf();
    const file = path.resolve(uiDir, `.${pathname === '/' ? '/index.html' : pathname}`);
    if (!file.startsWith(uiDir + path.sep)) {
      status(res, 404);
      return;
    }
    const name = path.relative(uiDir, file);
    const older = name.startsWith(`assets${path.sep}`) ? (options.olderUi?.() ?? []).map((folder) => path.join(folder, name)) : [];
    void firstFile([file, ...older]).then((body) => {
      if (body === null) {
        status(res, 404);
        return;
      }
      const type = contentTypes[path.extname(file)] ?? 'application/octet-stream';
      if (packed === undefined || !pathname.startsWith('/assets/')) {
        res.writeHead(200, { ...fileHeaders, 'Content-Type': type });
        res.end(req.method === 'HEAD' ? undefined : body);
        return;
      }
      const kept = { ...fileHeaders, 'Content-Type': type, 'Cache-Control': 'private, max-age=31536000, immutable', Vary: 'Accept-Encoding' };
      void packed(file, body, req.headers['accept-encoding']).then((found) => {
        res.writeHead(200, { ...kept, ...(found.encoding === null ? {} : { 'Content-Encoding': found.encoding }) });
        res.end(req.method === 'HEAD' ? undefined : found.body);
      });
    });
  }

  let sessionsReady = false;
  const listReady = Promise.resolve(options.sessionsReady).then(
    () => {
      sessionsReady = true;
    },
    () => {
      sessionsReady = true;
    },
  );
  let statesReady = false;
  const statesStart = Promise.resolve(states.ready).then(
    () => {
      statesReady = true;
    },
    () => {
      statesReady = true;
    },
  );

  const fronts = new Set<(window: string) => void>();
  const front = (window: string): void => callEach(fronts, [window]);
  tabs.onFront(front);
  const panelsOf = (window: string) => (window === mainWindow ? (({ hidden, sidebarHidden, statusHidden, pageHidden }) => ({ railHidden: hidden, sidebarHidden, statusHidden, pageRailHidden: pageHidden }))(options.rail?.get() ?? { hidden: false, sidebarHidden: false, statusHidden: false, pageHidden: true }) : tabs.panels(window));

  function closeWindowOf(window: string): void {
    const staying = window === mainWindow || isRemoteWindow(window) ? [] : tabs.state(window).tabs.filter((tab) => tab.sessionId !== null && incognito?.isHome(tab.id) === true);
    for (const tab of tabs.state(window).tabs) {
      if (tabOwnsDraft(tab)) options.terminals?.endOwner(`tab:${tab.id}`);
      keepClosedDraft(tab);
    }
    tabs.closeWindow(window);
    endLoose();
    for (const tab of staying) asksToEnd(tab.id);
    if (staying.length > 0) front(mainWindow);
  }

  async function endRemoteTerminal(terminal: string, force: boolean, asker: string | undefined): Promise<boolean> {
    const window = askersTerminalWindow(asker, terminal);
    if (window === null) return false;
    const owners = tabs.state(window).tabs.flatMap((tab) => terminalPageOf(tab.page)?.owner ?? []);
    const busy = force || owners.length === 0 ? [] : await (options.terminals?.commands() ?? Promise.resolve([])).catch(() => []);
    if (busy.some((item) => owners.includes(item.sessionId))) return true;
    closeWindowOf(window);
    return false;
  }

  function openPreset(id: string): void {
    const preset = options.presets?.get(id);
    if (preset !== undefined) return front(tabs.openPreset(preset));
    front(mainWindow);
    const shown = tabs.state().tabs.find((tab) => tab.id === tabs.state().active);
    if (shown === undefined || tabKind(shown) === 'page') tabs.newTab(newSessionPage(tabs));
    const active = tabs.state().tabs.find((tab) => tab.id === tabs.state().active);
    if (active !== undefined) notice(draftOwner(active), 'The window preset of this shortcut is gone. Make a new one with "Save window as shortcut…".');
  }

  const channelFeeds = (send: (message: ServerMessage) => void): Array<() => void> => {
    notices.add(send);
    return [
      () => notices.delete(send),
      onDraft(send),
      options.queues.subscribe((sessionId, rows) => send({ type: 'queue', sessionId, rows })),
      launches.subscribe((sessionId) => send({ type: 'session-launch', sessionId, launch: shownLaunch(sessionId) })),
      options.compactWindows?.subscribe((sessionId, view) => send({ type: 'compact-window', sessionId, view })) ?? (() => {}),
      options.sideChat?.subscribe((sessionId, chat) => send({ type: 'side-chat', sessionId, chat })) ?? (() => {}),
    ];
  };

  function onSocket(ws: WebSocket, req: http.IncomingMessage, remote?: RemoteSocket): void {
    const store = options.tabs;
    const win = remote?.windowId ?? new URL(req.url ?? '/', 'http://127.0.0.1').searchParams.get('window') ?? mainWindow;
    const filter = remote !== undefined && isChannelWindow(win) ? channelFilter() : null;
    const leave = filter === null ? store.touch(win) : () => {};
    const tabs = store.window(win);
    const placeOpened = (target: TabPlace | undefined, opened: (tab: Tab) => boolean): void => {
      const { tabs: shown, active } = tabs.state();
      const tab = shown.find((item) => item.id === active);
      if (target !== undefined && tab !== undefined && opened(tab)) tabs.place(tab.id, targetOf(target));
    };
    const first = remote === undefined || filter !== null || !allows('window', remote.shares()) ? null : new URL(req.url ?? '/', 'http://127.0.0.1').searchParams.get('session');
    if (first !== null && PeerSessionId.safeParse(first).success) tabs.openSession(first);
    const ownTab = (tabId: string): boolean => tabs.state().tabs.some((tab) => tab.id === tabId);
    const sees = (device: string): boolean => options.peers?.sees(device, remote?.view().viewer ?? null) === true;
    const untrack = remote?.track(ws) ?? (() => {});
    const refusedKinds = new Set<string>();
    const railOf = (rail: RailState): RailState => (win === mainWindow ? rail : { ...rail, hidden: store.panels(win).railHidden, sidebarHidden: store.panels(win).sidebarHidden, statusHidden: store.panels(win).statusHidden, pageHidden: store.panels(win).pageRailHidden });
    const openAsks = new Map<string, ClientMessage>();
    const send = (message: ServerMessage): void => {
      if (filter?.passes(message) === false) return;
      const out = remote === undefined ? message : outgoing(message, remote, ownTab, sees);
      const text = out === null ? '' : JSON.stringify(out);
      for (const [mark, ask] of openAsks) {
        if (!isAnswer(ask, message)) continue;
        openAsks.delete(mark);
        heldMarks.give(mark, message, text.length);
      }
      if (out !== null) ws.send(text);
    };
    const showExplorer = (request: ExplorerRequest): Promise<string | null> => {
      send({ type: 'explorer-show', request });
      return Promise.resolve(null);
    };
    const slowMs = options.testSlowMs ?? 0;
    const sendLate = (message: ServerMessage): void => {
      if (slowMs <= 0) send(message);
      else setTimeout(() => ws.readyState === ws.OPEN && send(message), slowMs);
    };
    const unacked = new Map<string, number>();
    let acks = false;
    const flow = (id: string, bytes: number): void => {
      const pending = Math.max(0, (unacked.get(id) ?? 0) + bytes);
      unacked.set(id, pending);
      if (!acks) return;
      if (pending > flowMarks.high) options.terminals?.flow(id, ws, true);
      else if (pending < flowMarks.low) options.terminals?.flow(id, ws, false);
    };
    if (filter === null) send({
      type: 'snapshot',
      engines: engines.states(),
      cuts: options.cuts.all(),
      queues: options.queues.all(),
      shells: options.shells?.all() ?? {},
      commands: options.commands?.all() ?? [],
      folderCommands: options.commands?.folders() ?? {},
      engineDefaults: newSessions.defaults(),
      models: options.models?.get() ?? noModels,
      shutdown: options.shutdown?.state() ?? null,
      ...(options.shutdown?.quiet() == null ? {} : { quietRestart: options.shutdown.quiet() }),
      elsewhere: Object.fromEntries(Object.entries(elsewhere.all()).filter(([sessionId]) => engines.get(sessionId) === undefined)),
      asks: Object.fromEntries([...asks].map(([tabId, asked]) => [tabId, asked.ask])),
      tabs: tabs.state(),
      spellCheck: settings.current().spellCheck,
      projectViews: projectViews.all(),
      projectGroups: options.projectGroups?.all() ?? [],
      projectJoins: options.projectJoins?.all() ?? [],
      marks: options.marks?.all() ?? { sessions: {}, projects: {} },
      settingsNotice: windowNotice(),
      extensionsOff: offExtensions(settings.current()),
      zoom: settings.current().zoom,
      sessions: [...sessions.list()],
      ...(incognito?.refused() == null ? {} : { incognitoOff: incognito.refused() ?? '' }),
      ...(sessionsReady ? {} : { sessionsReady: false }),
      registry: [...registry.processes()],
      states: { ...states.all() },
      limits: limits.latest(),
      statusLine: settings.current().statusLine,
      settings: pageSettings(settings.current()),
      settingsPicked: settings.picked(),
      builds: buildsView(),
      terminals: options.terminals?.state() ?? emptyTerminals,
      engineFacts: options.engineFacts?.get() ?? null,
      fallbacks: options.fallbacks?.states() ?? [],
      riderFound: options.riderFound?.() ?? null,
      rail: railOf(options.rail?.get() ?? { hidden: false, collapsed: [], width: null, sidebarWidth: null, sidebarHidden: false, statusHidden: false, pageHidden: true, parts: ['info'], partsInLayout: true, columns: [], overlayWidth: null, heights: {} }),
      windows: store.windows(),
      presets: options.presets?.list() ?? [],
      panes: options.panes?.all() ?? {},
      keepGoing: options.keepGoing?.views() ?? {},
      adminMode: adminViews(),
      keepWarm: options.keepWarm?.views() ?? {},
      remoteControl: options.remoteControl?.views() ?? {},
    });
    for (const terminal of (filter === null ? options.terminals?.state().terminals : undefined) ?? []) send({ type: 'terminal-output', id: terminal.id, data: options.terminals?.output(terminal.id) ?? '', replay: true });
    if (remote !== undefined && filter === null && mayGiveAdmin(remote.view())) for (const late of options.adminMode?.recent() ?? []) send({ type: 'notice', ...late });
    if (options.networks !== undefined && filter === null) {
      send({ type: 'networks', ...options.networks.all() });
      void options.networks.refresh();
    }
    if (deviceMessages !== undefined && filter === null) {
      send({ type: 'devices', ...deviceMessages.view() });
      void deviceMessages.refresh().catch(() => {});
    }
    const unsubscribers = filter !== null ? channelFeeds(send) : [
      remote === undefined ? (options.phoneFiles?.attach(send) ?? (() => {})) : () => {},
      deviceMessages?.subscribe(() => send({ type: 'devices', ...deviceMessages.view() })) ?? (() => {}),
      options.networks?.subscribe(() => send({ type: 'networks', ...(options.networks?.all() ?? noNetworks) })) ?? (() => {}),
      options.cuts.subscribe((cuts) => send({ type: 'cuts', cuts })),
      ...(options.commands === undefined ? [] : [options.commands.subscribe((commands, folder) => send({ type: 'commands', commands, folder }))]),
      ...(options.models === undefined ? [] : [options.models.subscribe((models) => send({ type: 'models', models }))]),
      options.queues.subscribe((sessionId, rows) => send({ type: 'queue', sessionId, rows })),
      ...(options.shells === undefined ? [] : [options.shells.subscribe((sessionId, rows) => send({ type: 'shells', sessionId, rows }))]),
      engines.subscribe((sessionId, engine) => {
        send({ type: 'engine', sessionId, engine });
        if (engine === null && elsewhere.get(sessionId) !== null) send({ type: 'elsewhere', sessionId, info: elsewhere.get(sessionId) });
      }),
      tabs.subscribe((state) => send({ type: 'tabs', tabs: state })),
      (() => {
        let windows = JSON.stringify(store.windows());
        let panels = JSON.stringify(store.panels(win));
        return store.subscribe(() => {
          const nextWindows = JSON.stringify(store.windows());
          if (nextWindows !== windows) send({ type: 'windows', windows: store.windows() });
          windows = nextWindows;
          const nextPanels = JSON.stringify(store.panels(win));
          if (win !== mainWindow && nextPanels !== panels && options.rail !== undefined) send({ type: 'rail', rail: railOf(options.rail.get()) });
          panels = nextPanels;
        });
      })(),
      (() => {
        const sendFront = (window: string): void => send({ type: 'window-front', window });
        fronts.add(sendFront);
        return () => fronts.delete(sendFront);
      })(),
      options.presets?.subscribe((presets) => send({ type: 'presets', presets })) ?? (() => {}),
      (() => {
        notices.add(send);
        return () => notices.delete(send);
      })(),
      remote === undefined ? onOpenAt(send) : () => {},
      onAsk(send),
      elsewhere.subscribe((sessionId, info) => send({ type: 'elsewhere', sessionId, info: engines.get(sessionId) === undefined ? info : null })),
      onDraft(send),
      launches.subscribe((sessionId) => send({ type: 'session-launch', sessionId, launch: shownLaunch(sessionId) })),
      ...(options.shutdown === undefined ? [] : [options.shutdown.subscribe((state, quiet) => send({ type: 'shutdown', state, ...(quiet === null ? {} : { quiet }) }))]),
      projectViews.subscribe((views) => send({ type: 'project-views', views })),
      options.projectGroups?.subscribe((groups) => send({ type: 'project-groups', groups })) ?? (() => {}),
      options.projectJoins?.subscribe((joins) => send({ type: 'project-joins', joins })) ?? (() => {}),
      options.onRepos?.((repos) => send({ type: 'project-repos', repos })) ?? (() => {}),
      options.marks?.subscribe((marks) => send({ type: 'marks', marks })) ?? (() => {}),
      options.keepGoing?.subscribe((views) => send({ type: 'keep-going', sessions: views })) ?? (() => {}),
      ...(() => {
        const sendAdmin = (): void => send({ type: 'admin-mode', sessions: adminViews() });
        planWatchers.add(sendAdmin);
        return [() => planWatchers.delete(sendAdmin), options.adminMode?.subscribe(sendAdmin) ?? (() => {})];
      })(),
      options.keepWarm?.subscribe((views) => send({ type: 'keep-warm', sessions: views })) ?? (() => {}),
      options.remoteControl?.subscribe((views) => send({ type: 'remote-control', sessions: views })) ?? (() => {}),
      options.compactWindows?.subscribe((sessionId, view) => send({ type: 'compact-window', sessionId, view })) ?? (() => {}),
      options.sideChat?.subscribe((sessionId, chat) => send({ type: 'side-chat', sessionId, chat })) ?? (() => {}),
      options.peers?.attach(send, win) ?? (() => {}),
      (() => {
        const sendBuilds = (): void => send({ type: 'builds', builds: buildsView() });
        buildWatchers.add(sendBuilds);
        return () => buildWatchers.delete(sendBuilds);
      })(),
      options.disk?.subscribe(() => send({ type: 'settings-notice', notice: windowNotice() })) ?? (() => {}),
      settings.subscribe(() => {
        send({ type: 'settings-notice', notice: windowNotice() });
        send({ type: 'spell-check', on: settings.current().spellCheck });
        send({ type: 'zoom', zoom: settings.current().zoom });
        send({ type: 'status-line', layout: settings.current().statusLine });
        send({ type: 'settings', settings: pageSettings(settings.current()), settingsPicked: settings.picked() });
      }),
      sessions.subscribe(send),
      ...(sessionsReady ? [] : [(() => {
        let live = true;
        void listReady.then(() => live && ws.readyState === ws.OPEN && send({ type: 'sessions-ready' }));
        return () => {
          live = false;
        };
      })()]),
      registry.subscribe((processes) => send({ type: 'registry', processes: [...processes] })),
      states.subscribe(send),
      ...(statesReady ? [] : [(() => {
        let live = true;
        void statesStart.then(() => live && ws.readyState === ws.OPEN && send({ type: 'states', states: { ...states.all() } }));
        return () => {
          live = false;
        };
      })()]),
      limits.subscribe((limit) => send({ type: 'limit', limit })),
      limitHits.subscribe(send),
      options.rail?.subscribe((rail) => send({ type: 'rail', rail: railOf(rail) })) ?? (() => {}),
      options.panes?.subscribe((sessionId, state) => send({ type: 'pane', sessionId, state })) ?? (() => {}),
      options.fallbacks?.subscribe(() => send({ type: 'fallbacks', fallbacks: options.fallbacks?.states() ?? [] })) ?? (() => {}),
      options.engineFacts?.subscribe(() => options.engineFacts && send({ type: 'engine-facts', facts: options.engineFacts.get() })) ?? (() => {}),
      options.dialogs?.subscribe((event) => send(event.type === 'show' ? { type: 'terminal-show', id: event.id } : { type: 'sign-in-end', ok: event.ok })) ?? (() => {}),
      options.terminals?.subscribe((event) => {
        if (event.type === 'state') send({ type: 'terminals', terminals: options.terminals?.state() ?? emptyTerminals });
        if (event.type === 'output') {
          send({ type: 'terminal-output', id: event.id, data: event.data, replay: false });
          flow(event.id, event.data.length);
        }
      }) ?? (() => {}),
    ];
    const windowPeers = options.channels === undefined || filter !== null ? null : openWindowPeers({ channels: options.channels, window: win, remote, nameOf: (device) => devices?.trust.get(device)?.name ?? 'the other PC', older: (device) => options.peers?.older(device) === true, sees, send });
    const watches = new Map<number, () => void>();
    const chatViews = new Map<number, ChatHandle>();
    ws.on('close', () => {
      untrack();
      leave();
      if (shownSockets.delete(ws)) limits.windowShown(shownSockets.size > 0);
      options.seen?.view(ws, null);
      for (const unsubscribe of [...unsubscribers, ...watches.values()]) unsubscribe();
      for (const id of unacked.keys()) options.terminals?.flow(id, ws, false);
      for (const chat of chatViews.values()) chat.close();
      windowPeers?.close();
    });
    ws.on('message', (data) => {
      let raw: unknown;
      let parsed: ReturnType<typeof ClientMessage.safeParse> | undefined;
      try {
        raw = JSON.parse(String(data));
        parsed = ClientMessage.safeParse(raw);
      } catch {}
      if (parsed?.success !== true) {
        ws.close(1008, 'The message fails its schema.');
        return;
      }
      const message = parsed.data;
      if (remote === undefined) {
        if (foreignTab(store, message, win)) return;
        if (message.type !== 'send-prompt' || message.id === undefined) return void handle(message);
        const { id } = message;
        const there = HeldMark.safeParse(raw).data?.again === true && wentOut(id);
        const { done } = heldMarks.take(`${win}:${id}`, () => Promise.resolve(there || handle(message)).then((out) => ({ stays: out ?? true })));
        return void done.then(() => send({ type: 'got', held: id }));
      }
      if (message.type === 'ping') return send({ type: 'pong', now: Date.now() });
      const mark = HeldMark.safeParse(raw).data;
      remoteTurn = remoteTurn.then(() => (mark === undefined ? remoteStep(remote, message) : heldStep(remote, message, mark))).then(
        () => {},
        (error: unknown) => options.log?.('remote-message-failed', { kind: message.type, error: String(error) }),
      );
    });
    const trustedHere = (sessionId: string, run: () => void, say: (text: string) => void = (text) => notice(sessionId, text)): void => {
      if (filter === null) return whenTrusted(sessionId, run);
      const cwd = launchOf(sessionId).cwd;
      void folderFacts(cwd).then((facts) => {
        const project = facts.repo ?? cwd;
        if (folderTrust.needsAsk(cwd, project)) say(`The folder ${project} is not trusted yet. Open this Session on ${remote?.homeName() ?? 'its PC'} and trust the folder there.`);
        else run();
      });
    };
    let remoteTurn: Promise<void> = Promise.resolve();
    const refuse = (message: ClientMessage, access: Access, why: string, text?: string): Outcome => {
      if (!refusedKinds.has(message.type)) options.log?.('remote-refused', { kind: message.type, access, why });
      refusedKinds.add(message.type);
      for (const answer of refusal(message, access, remote?.homeName() ?? '', text)) send(answer);
      return { stays: !isAsk(message) };
    };
    const heldStep = (gated: RemoteSocket, message: ClientMessage, mark: HeldMark): Promise<unknown> => {
      const key = `${gated.windowId}:${mark.held}`;
      if (isAsk(message) && !heldMarks.has(key)) openAsks.set(key, message);
      else if (isAsk(message)) heldMarks.wait(key, send);
      const there = mark.again === true && message.type === 'send-prompt' && message.id !== undefined && wentOut(message.id);
      const { started, done } = heldMarks.take(key, () => (there ? Promise.resolve({ stays: true }) : remoteStep(gated, message)));
      void done.then(() => send({ type: 'got', held: mark.held }));
      return started;
    };
    const remoteStep = async (gated: RemoteSocket, message: ClientMessage): Promise<Outcome> => {
      if (filter === null ? message.type === 'agent-call' : travels[message.type] === 'no') return refuse(message, 'never', 'channel');
      if (givesAdmin(message) && !fromPc(gated.view())) return refuse(message, 'never', 'admin');
      const missing = needsOf(message, settings.current().extensionSettings).find((access) => !allows(access, gated.shares()));
      if (missing !== undefined) return refuse(message, missing, 'share');
      const named = tabNamed(message);
      if (named !== null && !ownTab(named)) return refuse(message, 'window', 'tab', `This Tab is not in this window of ${gated.homeName()}.`);
      if (message.type === 'admin-mode' && message.tab === undefined && message.sessionId !== null && sessions.get(message.sessionId) === undefined && engines.get(message.sessionId) === undefined && options.adminMode?.views()[message.sessionId] === undefined) return refuse(message, 'window', 'session', `This Session is not in the Session list of ${gated.homeName()}.`);
      if (message.type === 'tab-reopen' && !tabs.state().closed.some((tab) => tab.id === message.tab)) return refuse(message, 'window', 'tab', `This Tab is not in this window of ${gated.homeName()}.`);
      const paths = pathsOf(message);
      if (namesPaths(paths) && !(await (remotePaths?.check(paths, gated.shares().control) ?? Promise.resolve(false)).catch(() => false))) return refuse(message, 'files', 'path', (paths.named.length > 0 && gated.shares().control ? closedFileText : filesText)(gated.homeName()));
      if (ws.readyState !== ws.OPEN) return { stays: false };
      filter?.sent(message);
      return { stays: handle(message) ?? true };
    };
    const handle = (message: ClientMessage): Promise<boolean> | undefined => {
      const refused = incognito === undefined ? null : incognitoRefusal(message, isIncognitoOwner);
      if (refused !== null) {
        for (const answer of refusal(message, 'never', '', refused)) send(answer);
        return;
      }
      if (message.type === 'save-draft') {
        const draft = withFiles(message.owner, message.draft);
        if (message.mark !== undefined) send({ type: 'got', held: message.mark });
        if (message.age === undefined) drafts.save(message.owner, draft, message.by);
        else if (!drafts.saveLate(message.owner, draft, message.age, message.by)) return keepLate(message.owner, draft, send);
        if (!message.owner.startsWith('tab:')) draftTyped(message.owner, draft, send);
        if (message.owner.startsWith('tab:') && draftText(message.draft.parts).trim() === '') options.history?.release(message.owner);
        if (message.owner.startsWith('tab:') && message.draft.parts.length > 0) void holdNewSession(message.owner.slice('tab:'.length));
      } else if (message.type === 'draft-add') {
        const known = sessions.get(message.sessionId) !== undefined;
        if (known) addToDraft(message.sessionId, draftAtEnd(message.parts));
        send({ type: 'session-action-result', id: message.id, error: known ? null : 'The Session is not in the Session list.' });
      } else if (message.type === 'draft-load') {
        send({ type: 'draft', owner: message.owner, draft: drafts.load(message.owner), load: true, ...(message.n === undefined ? {} : { n: message.n }) });
      } else if (message.type === 'send-prompt') {
        if (remote !== undefined && message.admin === true && !adminForms.has(message.tab)) setFormAdmin(message.tab, true, remote.view().viewer, true);
        return sendPrompt(message.tab, message.draft, [], send, false, message.id, remote);
      } else if (message.type === 'session-send' || message.type === 'session-resend') {
        const { id, sessionId } = message;
        const answer = guard(sessionId, 'engine');
        const found = message.type === 'session-send' ? [{ kind: 'text' as const, text: message.text }] : (options.sentPrompts?.last(sessionId)?.parts ?? null);
        if (found === null) {
          send({ type: 'session-action-result', id, error: 'The Harness has no Prompt of this Session to send again.' });
          return;
        }
        const parts: Draft['parts'] = found;
        const queues = options.queues;
        const sendIt = (): void => {
          const session = resumed(sessionId);
          const waits = states.state(session.id).limitWait !== undefined || session.view().state === 'running';
          let taken = true;
          if (queues !== undefined && waits) queues.add(session.id, parts);
          else if (queues !== undefined && (queues.all()[session.id]?.length ?? 0) > 0) queues.sendNow(session.id, undefined, parts);
          else taken = session.send(parts);
          send({ type: 'session-action-result', id, error: taken ? null : 'Claude Code did not take the Prompt.' });
        };
        if (!answer.on) send({ type: 'session-action-result', id, error: answer.reason });
        else if (options.shutdown?.holds() === true) {
          if (queues === undefined) send({ type: 'session-action-result', id, error: 'The Harness is shutting down.' });
          else {
            queues.add(sessionId, parts);
            send({ type: 'session-action-result', id, error: null });
          }
        } else if (engines.get(sessionId) !== undefined) sendIt();
        else trustedHere(sessionId, sendIt, (error) => send({ type: 'session-action-result', id, error }));
      } else if (message.type === 'ask-answer') {
        const asked = asks.get(message.tab);
        if (asked?.answer !== undefined) asked.answer(message.wait === true ? 'wait' : message.yes ? 'yes' : 'no');
        else if (asked !== undefined) {
          setAsk(message.tab, null);
          if (message.yes && (asked.ask.kind === 'trust' || asked.ask.kind === 'unity')) {
            const tab = store.all().find((item) => item.id === message.tab);
            if (asked.ask.kind === 'trust') folderTrust.trust(asked.ask.project, tab === undefined || !isIncognitoOwner(draftOwner(tab)));
            asked.run([...asked.answered, asked.ask.kind]);
          }
        }
      } else if (message.type === 'terminal-new') {
        const tab = message.sessionId.startsWith('tab:') ? tabs.state().tabs.find((item) => `tab:${item.id}` === message.sessionId) : undefined;
        const folder = tab === undefined ? undefined : newSessions.launchOf(tab.page?.id === 'new-session' ? tab.page.state : undefined).cwd;
        options.terminals?.start(message.sessionId, message.shell ?? settings.current().defaultShell, message, folder);
        if (remote === undefined) options.terminals?.setOpen(message.sessionId, true);
      } else if (message.type === 'pane') {
        const before = options.panes?.all()[message.sessionId];
        options.panes?.change(message.sessionId, {
          ...(message.pane === undefined ? {} : { pane: message.pane }),
          ...(message.width === undefined ? {} : { width: message.width }),
          ...(message.fill === undefined ? {} : { fill: message.fill }),
          ...(message.state === undefined ? {} : { states: { ...before?.states, [message.state.pane]: message.state.value } }),
        });
      } else if (message.type === 'rail') {
        if (win !== mainWindow) store.setPanels(win, { ...(message.hidden === undefined ? {} : { railHidden: message.hidden }), ...(message.sidebarHidden === undefined ? {} : { sidebarHidden: message.sidebarHidden }), ...(message.statusHidden === undefined ? {} : { statusHidden: message.statusHidden }), ...(message.pageHidden === undefined ? {} : { pageRailHidden: message.pageHidden }) });
        options.rail?.set({
          ...(message.hidden === undefined || win !== mainWindow ? {} : { hidden: message.hidden }),
          ...(message.collapsed === undefined ? {} : { collapsed: message.collapsed }),
          ...(message.width === undefined ? {} : { width: message.width }),
          ...(message.sidebarWidth === undefined ? {} : { sidebarWidth: message.sidebarWidth }),
          ...(message.sidebarHidden === undefined || win !== mainWindow ? {} : { sidebarHidden: message.sidebarHidden }),
          ...(message.statusHidden === undefined || win !== mainWindow ? {} : { statusHidden: message.statusHidden }),
          ...(message.pageHidden === undefined || win !== mainWindow ? {} : { pageHidden: message.pageHidden }),
          ...(message.parts === undefined ? {} : { parts: message.parts }),
          ...(message.columns === undefined ? {} : { columns: message.columns }),
          ...(message.overlayWidth === undefined ? {} : { overlayWidth: message.overlayWidth }),
          ...(message.heights === undefined ? {} : { heights: message.heights }),
        });
      } else if (message.type === 'rail-convert') {
        if (options.rail !== undefined && !options.rail.get().partsInLayout) {
          settings.change({ railLayout: JSON.stringify(message.layout) === JSON.stringify(defaultRailLayout) ? undefined : message.layout });
          options.rail.set({ partsInLayout: true, columns: message.columns });
        }
      } else if (message.type === 'fallback-move') {
        answer('fallback-move', options.fallbacks?.move(message.sessionId), (error) => send({ type: 'session-action-result', id: message.id, error }), (error) => error);
      } else if (message.type === 'fallback-back') {
        const error = options.fallbacks?.back(message.sessionId) ?? null;
        if (error !== null) send({ type: 'session-action-result', id: message.id, error });
      } else if (message.type === 'account-read') {
        const notKnown = (error: string): AccountStatus => ({ signedIn: null, email: null, organization: null, plan: null, error });
        void (options.account?.() ?? Promise.resolve(notKnown('This engine server cannot read the account.'))).then(
          (account) => send({ type: 'account', account }),
          (error: unknown) => send({ type: 'account', account: notKnown(error instanceof Error ? error.message : String(error)) }),
        );
      } else if (message.type === 'dialog-run') {
        options.dialogs?.run(message.kind, { sessionId: message.sessionId, ...(message.server === undefined ? {} : { server: message.server }), ...(remote === undefined ? {} : { panel: false }) });
      } else if (message.type === 'terminal-wake') {
        options.terminals?.wake(message.id, message);
      } else if (message.type === 'terminal-input') {
        options.terminals?.input(message.id, message.data);
      } else if (message.type === 'terminal-ack') {
        acks = true;
        flow(message.id, -message.bytes);
      } else if (message.type === 'terminal-resize') {
        options.terminals?.resize(message.id, message.cols, message.rows);
      } else if (message.type === 'terminal-close') {
        options.terminals?.close(message.id);
      } else if (message.type === 'terminal-title') {
        options.terminals?.rename(message.id, message.name);
      } else if (message.type === 'terminal-pane') {
        options.terminals?.setOpen(message.sessionId, message.open);
      } else if (message.type === 'terminal-layout') {
        options.terminals?.setLayout(message);
      } else if (message.type === 'terminal-run') {
        runTerminal(message.tab, message.command, send, remote);
      } else if (message.type === 'terminal-tab') {
        openTerminalTab(message.tab, message.run);
      } else if (message.type === 'terminal-open') {
        tabs.openPage({ id: terminalPage, state: { owner: `${runOwnerPrefix}${randomUUID()}`, folder: message.folder, project: message.folder, command: '', shell: settings.current().defaultShell } satisfies TerminalPageState }, { newTab: message.newTab });
      } else if (message.type === 'terminal-end') {
        void endRemoteTerminal(message.terminal, message.force, remote?.windowId).then((busy) => send({ type: 'terminal-busy', id: message.id, busy }));
      } else if (message.type === 'terminal-busy') {
        answer('terminal-busy', options.terminals?.commands() ?? Promise.resolve([]), (busy) => send({ type: 'terminal-busy', id: message.id, busy: busy.some((item) => message.owners.includes(item.sessionId)) }), () => []);
      } else if (message.type === 'recent-commands') {
        answer('recent-commands', recentReply(message.folder), send, () => noRecent(message.folder));
      } else if (message.type === 'recent-command-remove') {
        const recent = options.recentCommands;
        const removed = recentKey(message.folder).then(async (key) => {
          recent?.remove(key, message.command);
          return recentReply(message.folder);
        });
        answer('recent-command-remove', removed, send, () => noRecent(message.folder));
      } else if (message.type === 'shutdown-now') {
        options.shutdown?.now();
      } else if (message.type === 'shutdown-cancel') {
        options.shutdown?.cancel();
        sendQueues(new Set());
      } else if (message.type === 'open-anyway') {
        const answer: GuardAnswer = options.fallbacks?.all().includes(message.sessionId) === true ? guard(message.sessionId, 'engine') : { on: true };
        if (!answer.on) notice(message.sessionId, `${answer.reason}.`);
        else if (elsewhere.accept(message.sessionId)) resumed(message.sessionId);
      } else if (message.type === 'continue') {
        const answer = guard(message.sessionId, 'engine');
        const cutAt = options.cuts.at(message.sessionId) ?? Date.now();
        if (!answer.on) notice(message.sessionId, `${answer.reason}.`);
        else trustedHere(message.sessionId, () => resumed(message.sessionId, Math.max(maxCutAgeMs, Date.now() - cutAt + 60_000)));
      } else if (message.type === 'folder-facts') {
        if (message.ahead !== true) wantCommandsIn(message.folder);
        answer('folder-facts', folderView(message.folder), (view) => send({ type: 'folder-facts', folder: message.folder, ...view }), () => ({ git: false, unity: false, worktrees: null, project: message.folder, start: noProjectSettings, defaults: newSessions.defaults() }));
      } else if (message.type === 'project-settings-load') {
        const read = folderFacts(message.project).then((facts) => settingsOf(facts.repo ?? message.project));
        answer('project-settings-load', read, (settings) => send({ type: 'project-settings', project: message.project, settings }), () => noProjectSettings);
      } else if (message.type === 'project-settings-save') {
        const { project, settings } = message;
        const saved = folderFacts(project).then((facts) => options.projectSettings?.set(facts.repo ?? project, settings) ?? noProjectSettings);
        answer('project-settings-save', saved, (next) => callEach(notices, [{ type: 'project-settings', project, settings: next }]), () => noProjectSettings);
      } else if (message.type === 'start-command-run') {
        const folder = message.sessionId === undefined ? (message.project ?? null) : (sessions.get(message.sessionId)?.folder ?? launchOf(message.sessionId).cwd);
        if (folder !== null) answer('start-command-run', runStartIn(folder), (done) => send({ type: 'start-command-result', id: message.id, ...done }), (error) => ({ ok: false, text: error }));
      } else if (message.type === 'send-now') {
        return sendPrompt(message.tab, message.draft, [], send, true);
      } else if (message.type === 'queue-remove') {
        const removed = options.queues.remove(message.uuid);
        const project = removed === null ? null : projectFor(removed.sessionId, null);
        if (removed !== null && project !== null) options.history?.unsent(project, removed.sessionId, removed.parts);
      } else if (message.type === 'queue-move') {
        options.queues.move(message.sessionId, message.order);
      } else if (message.type === 'queue-send-now') {
        if (options.shutdown?.holds() !== true) options.queues.sendNow(message.sessionId, message.uuid);
      } else if (message.type === 'queue-edit' || message.type === 'queue-take') {
        const parts = message.type === 'queue-edit' ? options.queues.edit(message.uuid) : options.queues.takeBack(message.sessionId);
        if (parts != null && parts.length > 0) {
          const draft = backIntoDraft(drafts, message.sessionId, parts, true);
          send({ type: 'draft', owner: message.sessionId, draft });
          draftTyped(message.sessionId, draft, send);
        }
      } else if (message.type === 'stop') {
        options.queues.stop(message.sessionId);
      } else if (message.type === 'fork') {
        void (message.id === undefined ? forkFrom(tabs, message) : answerFork(message, message.id, send, trustedHere));
      } else if (message.type === 'engine-stop') {
        queueIntoDraft(message.sessionId);
        void engines.stop(message.sessionId);
      } else if (message.type === 'prompt-history') {
        const { sessionId, project, newest = Infinity } = message;
        answer('prompt-history', options.history?.entries(sessionId, project), (entries) => send({ type: 'prompt-history', sessionId, project, entries: entries.slice(0, newest), ...(entries.length > newest ? { more: true } : {}) }), () => []);
      } else if (message.type === 'prompt-search') {
        const { sessionId, project } = message;
        const early = (entries: SearchEntry[]): void => send({ type: 'prompt-search', sessionId, project, entries, more: true });
        answer('prompt-search', options.history?.search(sessionId, project, early), (entries) => send({ type: 'prompt-search', sessionId, project, entries }), () => []);
      } else if (message.type === 'shell-stop') {
        options.shells?.stop(message.sessionId);
      } else if (message.type === 'mentions') {
        const launch = message.sessionId === null ? null : launchOf(message.sessionId);
        const cwd = launch?.cwd ?? message.folder;
        if (cwd === null) send({ type: 'mentions', sessionId: message.sessionId, folder: message.folder, items: [] });
        else void mentions.follow({ cwd, folders: [cwd, ...(launch?.additionalDirectories ?? [])] }, (items) => send({ type: 'mentions', sessionId: message.sessionId, folder: message.folder, items }));
      } else if (message.type === 'attach-mention') {
        const draft = attachMention(drafts.load(message.sessionId), mentionText(mentionPath(launchOf(message.sessionId).cwd, message.path)));
        drafts.save(message.sessionId, draft);
        callEach(draftListeners, [{ type: 'draft', owner: message.sessionId, draft }]);
      } else if (message.type === 'stash-load') {
        send({ type: 'stash', owner: message.owner, parts: options.stashes?.load(message.owner) ?? null });
      } else if (message.type === 'stash') {
        const project = message.sessionId === null && isIncognitoOwner(message.owner) ? null : projectFor(message.sessionId, message.project);
        if (message.parts === null) options.stashes?.take(message.owner);
        else options.stashes?.put(message.owner, message.parts, project, message.sessionId);
        if (message.parts === null && message.owner.startsWith('tab:')) options.history?.release(`stash:${message.owner}`);
        callEach(draftListeners, [{ type: 'stash', owner: message.owner, parts: message.parts }]);
      } else if (message.type === 'unsent') {
        const project = message.sessionId === null && message.owner !== undefined && isIncognitoOwner(message.owner) ? null : projectFor(message.sessionId, message.project);
        if (project !== null) options.history?.unsent(project, message.sessionId, message.draft.parts);
      } else if (message.type === 'launch-change' || message.type === 'session-facts') {
        if (message.type === 'launch-change') changeLaunch(message.sessionId, message.change);
        if (options.compactWindows !== undefined) send({ type: 'compact-window', sessionId: message.sessionId, view: options.compactWindows.view(message.sessionId) });
        const launch = shownLaunch(message.sessionId);
        const file = sessions.get(message.sessionId)?.file;
        const folder = sessions.get(message.sessionId)?.folder;
        if (folder != null && !(message.type === 'session-facts' && message.ahead === true)) wantCommandsIn(folder);
        answer(
          'session-facts',
          file === undefined ? Promise.resolve(null) : contextMemo(file, () => contextOf(file)),
          (context) => send({ type: 'session-facts', sessionId: message.sessionId, launch, context }),
          () => null,
        );
      } else if (message.type === 'add-dir') {
        void addFolder(message.sessionId, path.normalize(message.folder));
      } else if (message.type === 'tab-new') {
        tabs.newTab(newSessionPage(tabs));
      } else if (message.type === 'answer') {
        const session = engines.get(message.sessionId);
        const plan = engines.planOf(message.sessionId);
        const answer = isIncognito(message.sessionId) && typeof message.answer === 'object' && 'approve' in message.answer && message.answer.approve === 'clear' ? { ...message.answer, approve: 'ask' as const } : message.answer;
        if (session?.answer(message.id, answer) === true && typeof answer === 'object' && 'approve' in answer && answer.approve === 'clear' && plan !== null) {
          const text = answer.plan ?? plan;
          whenTrusted(message.sessionId, () => {
            const launch = { ...launchOf(message.sessionId), permissionMode: 'acceptEdits' as const };
            const next = engines.start(launch);
            launches.save(next.id, launch);
            next.send([{ kind: 'text', text: `Implement this plan:\n\n${text}` }]);
            const tab = tabs.state().tabs.find((item) => item.sessionId === message.sessionId);
            if (tab !== undefined) tabs.follow(tab.id, next.id);
          });
        }
      } else if (message.type === 'tab-new-session') {
        const place = message.folder === undefined ? {} : message.worktree === true ? { worktree: true } : message.worktreeFolder === undefined ? {} : { worktreeFolder: message.worktreeFolder };
        const page = newSessionPage(tabs, { ...(message.mode === undefined ? {} : { mode: message.mode }), ...place }, message.folder, message.incognito === true);
        if (message.newTab === true || message.incognito === true) tabs.newTab(page);
        else tabs.openPage(page);
        if (message.incognito === true) {
          const { active } = tabs.state();
          if (setIncognito(active, true)) tabs.setPageState(active, { ...(page.state as object), incognito: true, worktree: false });
          hideCommandsIn(page.state.folder);
        }
        if (message.text !== undefined) promptIntoDraft(`tab:${tabs.state().active}`, [{ kind: 'text', text: message.text }], page.state.folder, null);
      } else if (message.type === 'tab-page') {
        tabs.openPage(homePage(message.page), { newTab: message.newTab, id: message.newId });
        if (message.text !== undefined && message.page.id === 'new-session') promptIntoDraft(`tab:${tabs.state().active}`, [{ kind: 'text', text: message.text }], null, null);
        if (message.front === true && remote === undefined) front(win);
      } else if (message.type === 'tab-page-state') {
        const old = store.all().find((item) => item.id === message.tab)?.page;
        if (message.page !== undefined && message.page !== (old?.id ?? 'new-session')) return;
        const state = old?.id === 'new-session' ? { ...(message.state as object), ...keptHeld(newSessionStateOf(old.state), newSessionStateOf(message.state)) } : message.state;
        const form = (old?.id ?? 'new-session') === 'new-session' ? newSessionStateOf(message.state).incognito === true : null;
        tabs.setPageState(message.tab, form === null || setIncognito(message.tab, form) === form ? state : { ...(state as object), incognito: undefined });
        if (form === true) hideCommandsIn(newSessionStateOf(message.state).folder);
        void holdNewSession(message.tab);
      } else if (message.type === 'history') {
        if (message.to === 'back') tabs.back(message.tab);
        else if (message.to === 'forward') tabs.forward(message.tab);
        else tabs.toSession();
      } else if (message.type === 'project-view') {
        const { type: _type, project, ...change } = message;
        projectViews.change(project, Object.fromEntries(Object.entries(change).filter(([, value]) => value !== undefined)));
      } else if (message.type === 'session-words') {
        send({ type: 'session-words', sessionId: message.sessionId, words: options.words?.(message.sessionId) ?? noWords });
      } else if (message.type === 'import-retry') {
        options.imports?.resumeFailed(message.sessionId, null);
      } else if (message.type === 'delete-plan') {
        void (options.deletes?.plan(message.sessionIds) ?? Promise.resolve({ sessions: [], count: 0, size: 0 })).then(
          (plan) => send({ type: 'delete-plan', id: message.id, plan }),
          (error: unknown) => send({ type: 'delete-plan', id: message.id, plan: { sessions: message.sessionIds.map((sessionId) => ({ sessionId, name: null, refused: `The plan failed: ${error instanceof Error ? error.message : String(error)}`, warnings: [], files: [], size: 0 })), count: 0, size: 0 } }),
        );
      } else if (message.type === 'delete-run') {
        void (options.deletes?.run(message.sessionIds) ?? Promise.resolve({ moved: [], kept: [], size: 0 })).then(
          (result) => send({ type: 'delete-result', id: message.id, result }),
          (error: unknown) => send({ type: 'delete-result', id: message.id, result: { moved: [], kept: message.sessionIds.map((sessionId) => ({ sessionId, reason: `The Delete stopped: ${error instanceof Error ? error.message : String(error)}` })), size: 0 } }),
        );
      } else if (message.type === 'move-check') {
        send({ type: 'session-action-result', id: message.id, error: options.moves === undefined ? 'Move is not in this build.' : options.moves.check(message.sessionId, message.folder) });
      } else if (message.type === 'move-run') {
        const { id, sessionId } = message;
        answer(
          'move-run',
          options.moves?.run(sessionId, message.folder).then(({ folder, left }) => {
            if (left.length > 0) notice(sessionId, `The Session moved to ${folder}. The Recycle Bin did not take its old Session folder, so it stays: ${left.join(', ')}`);
            return null;
          }) ?? Promise.resolve('Move is not in this build.'),
          (error) => send({ type: 'session-action-result', id, error }),
          (error) => error,
        );
      } else if (message.type === 'rewind-targets') {
        answer('rewind-targets', options.rewinds?.targets(message.sessionId) ?? Promise.resolve([]), (targets) => send({ type: 'rewind-targets', sessionId: message.sessionId, targets }), () => []);
      } else if (message.type === 'up-to-edit') {
        answer('up-to-edit', upToEdit(message.sessionId), (error) => send({ type: 'rewind-result', sessionId: message.sessionId, error, edit: true }), (error) => error);
      } else if (message.type === 'rewind') {
        answer('rewind', rewind(message.sessionId, message.prompt, message.restore), (error) => send({ type: 'rewind-result', sessionId: message.sessionId, error }), (error) => error);
      } else if (message.type === 'pin-order') {
        options.marks?.order(message.sessions);
      } else if (message.type === 'project-action') {
        answer('project-action', sessionActions.showProject(message.project, showExplorer), (error) => send({ type: 'session-action-result', id: message.id, error }), (error) => error);
      } else if (message.type === 'tab-close-others') {
        const before = tabs.state();
        for (const tab of before.tabs) if (tab.id !== message.tab) keepClosedDraft(tab);
        tabs.closeOthers(message.tab);
        endLoose();
        const group = (before.layout === undefined ? undefined : groupOf(before.layout, message.tab))?.tabs ?? before.tabs.map((tab) => tab.id);
        for (const tab of before.tabs) if (tab.id !== message.tab && group.includes(tab.id)) asksToEnd(tab.id);
      } else if (message.type === 'session-rename') {
        const renaming = guard(message.sessionId, 'rename');
        if (!renaming.on) send({ type: 'session-rename-result', sessionId: message.sessionId, error: renaming.reason });
        else
          void renames.rename(message.sessionId, message.name).then(
            () => send({ type: 'session-rename-result', sessionId: message.sessionId, error: null }),
            (error: unknown) => send({ type: 'session-rename-result', sessionId: message.sessionId, error: error instanceof Error ? error.message : String(error) }),
          );
      } else if (message.type === 'path-action' && message.device !== undefined) {
        answer('path-action', farPathAction({ ...message, device: message.device }, showExplorer), (done) => send({ type: 'session-action-result', id: message.id, ...done }), (error) => ({ error }));
      } else if (message.type === 'path-action') {
        const file = options.networkFiles?.home(message.path) ?? message.path;
        const peer = options.networkFiles?.peer(file) ?? null;
        const run = peer !== null ? sharedPathAction(peer.name, message.action, file, message.line, showExplorer) : isRemotePath(file) ? Promise.resolve('The Harness opens a network path only when it is in a shared folder of a paired PC.') : message.action === 'open-in-editor' ? sessionActions.openInEditor(file, message.line) : message.action === 'open' ? sessionActions.openPath(file, showExplorer) : sessionActions.showPath(file, showExplorer);
        answer('path-action', run, (error) => send({ type: 'session-action-result', id: message.id, error }), (error) => error);
      } else if (message.type === 'attach-data' || message.type === 'attach-path') {
        const tab = message.owner.startsWith('tab:') ? tabs.state().tabs.find((item) => `tab:${item.id}` === message.owner) : undefined;
        const launch = tab === undefined ? launchOf(message.owner) : newSessions.launchOf(tab.page?.state);
        const attach = async (): Promise<FilePart | null> => {
          if (options.attachments === undefined) return null;
          if (message.type === 'attach-data') return options.attachments.save(message.owner, message.name, message.mime, Buffer.from(message.data, 'base64'));
          return options.attachments.fromPath(message.owner, message.path, [launch.cwd, ...launch.additionalDirectories]);
        };
        void attach().then(
          (part) => send({ type: 'attached', id: message.id, part, error: part === null ? 'this engine server keeps no attachments' : null }),
          (error: unknown) => send({ type: 'attached', id: message.id, part: null, error: attachError(error) }),
        );
      } else if (message.type === 'path-kind') {
        const file = options.networkFiles?.home(message.path) ?? message.path;
        const kind = isRemotePath(file) ? (options.networkFiles?.stat(file) ?? Promise.resolve(null)) : fs.promises.stat(file).then((stat) => ({ folder: stat.isDirectory() }));
        void kind.then(
          (found) => send({ type: 'path-kind', id: message.id, folder: found?.folder === true, there: found !== null }),
          () => send({ type: 'path-kind', id: message.id, folder: false, there: false }),
        );
      } else if (message.type === 'path-moves') {
        const looks = remote?.via != null ? undefined : options.pathLooks?.({ viewer: remote?.view().viewer ?? null, sees, ...(remote === undefined ? {} : { allowed: (file: string) => remotePaths?.allowed(file) ?? Promise.resolve(false) }) });
        answer('path-moves', looks === undefined ? Promise.resolve(noMoves) : pathMovesOf(looks, message.text, message.from, message.to), (found) => send({ type: 'path-moves', id: message.id, ...found }), () => noMoves);
      } else if (message.type === 'command-definition') {
        const launch = message.sessionId === null ? null : launchOf(message.sessionId);
        const cwd = launch?.cwd ?? (message.folder !== null && path.isAbsolute(message.folder) && !isRemotePath(message.folder) ? message.folder : null);
        answer('command-definition', options.commandFiles?.find(message.name, { cwd, added: launch?.additionalDirectories ?? [] }) ?? Promise.resolve(null), (file) => send({ type: 'command-definition', id: message.id, file }), () => null);
      } else if (message.type === 'session-action') {
        answer('session-action', message.action === 'open-in-app' ? sessionActions.openInApp(message.sessionId) : sessionActions.showInExplorer(message.sessionId, showExplorer), (error) => send({ type: 'session-action-result', id: message.id, error }), (error) => error);
      } else if (message.type === 'tab-close') {
        const closing = tabs.state().tabs.find((tab) => tab.id === message.tab);
        if (closing !== undefined && asksToEnd(closing.id)) return;
        if (closing !== undefined && tabOwnsDraft(closing)) options.terminals?.endOwner(`tab:${closing.id}`);
        if (closing !== undefined) keepClosedDraft(closing);
        tabs.close(message.tab, message.next);
        endLoose();
      } else if (message.type === 'incognito-end') {
        void incognito?.end(message.sessionId);
      } else if (message.type === 'tab-activate') {
        tabs.activate(message.tab);
        send({ type: 'tab-activated' });
      } else if (message.type === 'tab-move') {
        tabs.move(message.tab, message.index);
      } else if (message.type === 'tab-place') {
        tabs.place(message.tab, targetOf(message), message.next);
      } else if (message.type === 'tab-resize') {
        tabs.resize(message.split, message.ratio);
      } else if (message.type === 'tab-reopen') {
        tabs.reopen(message.tab);
      } else if (message.type === 'tab-reopen-last') {
        tabs.reopenLast();
      } else if (message.type === 'tab-lock') {
        tabs.lock(message.tab, message.locked);
      } else if (message.type === 'open-session') {
        if (message.draftFrom !== undefined) carryDraft(message.draftFrom, message.sessionId);
        tabs.openSession(message.sessionId, { newTab: message.newTab, id: message.newId });
        placeOpened(message.target, (tab) => tab.sessionId === message.sessionId);
        if (message.front === true && remote === undefined) front(store.windowOf(store.all().find((tab) => tab.sessionId === message.sessionId)?.id ?? '') ?? win);
        const at = message.at;
        if (at !== undefined) callEach(remote === undefined ? openAt : [send], [{ type: 'open-at', sessionId: message.sessionId, at }]);
      } else if (message.type === 'window-shown') {
        if (message.shown) shownSockets.add(ws);
        else shownSockets.delete(ws);
        limits.windowShown(shownSockets.size > 0);
      } else if (message.type === 'project-order') {
        projectViews.order(message.projects);
      } else if (message.type === 'project-group') {
        options.projectGroups?.run(message.action);
      } else if (message.type === 'project-join') {
        const { device, project, to, path: joined } = message;
        if (to !== 'with') options.projectJoins?.set(device, project, to);
        else if (joined !== undefined) options.projectJoins?.set(device, project, { path: joined });
      } else if (message.type === 'window-view') {
        options.seen?.view(ws, { focused: message.focused, away: message.away, window: win, ...(message.input === undefined ? {} : { input: message.input }) });
      } else if (message.type === 'tab-window') {
        store.toNewWindow(message.tab, message.place, message.next);
      } else if (message.type === 'window-new') {
        store.newWindow(newSessionPage(tabs));
      } else if (message.type === 'window-close') {
        closeWindowOf(message.window ?? win);
      } else if (message.type === 'window-preset') {
        openPreset(message.preset);
      } else if (message.type === 'preset-save') {
        const snapshot = store.snapshot(win);
        if (snapshot === null || options.presets === undefined) send({ type: 'preset-saved', id: message.id, preset: null });
        else {
          const saved = options.presets.save(message.name, { ...snapshot, panels: panelsOf(win) }, message.replace, message.icon);
          store.setPreset(win, saved.id);
          send({ type: 'preset-saved', id: message.id, preset: { id: saved.id, name: saved.name } });
        }
      } else if (message.type === 'preset-rename') {
        options.presets?.rename(message.preset, message.name);
      } else if (message.type === 'preset-icon') {
        options.presets?.setIcon(message.preset, message.icon);
      } else if (message.type === 'preset-delete') {
        options.presets?.remove(message.preset);
        store.setPreset(null, message.preset);
      } else if (message.type === 'session-seen') {
        options.seen?.mark(message.sessionId, message.action);
      } else if (message.type === 'set-mark') {
        options.marks?.set(message.target, message.mark, message.on);
      } else if (message.type === 'keep-going') {
        options.keepGoing?.set(message.sessionId, message.on);
      } else if (message.type === 'admin-mode') {
        if (message.tab !== undefined) {
          setFormAdmin(message.tab, message.on, remote?.view().viewer ?? null);
          void holdNewSession(message.tab);
        } else if (message.sessionId === null) {
          if (message.on) options.adminMode?.again();
          else options.adminMode?.offAll();
        } else if (!message.sessionId.startsWith('tab:')) options.adminMode?.set(message.sessionId, message.on, remote?.view().viewer ?? null);
      } else if (message.type === 'admin-log') {
        const file = options.adminMode?.logFile() ?? null;
        const run = file === null ? Promise.resolve('No log yet: no Session had Admin mode on in the last 14 days.') : sessionActions.openPath(file, showExplorer);
        answer('admin-log', run, (error) => send({ type: 'session-action-result', id: message.id, error }), (error) => error);
      } else if (message.type === 'keep-warm') {
        options.keepWarm?.set(message.sessionId, message.on, message.hours, message.minutes, message.all === true ? 'all' : 'you');
      } else if (message.type === 'remote-control') {
        const { sessionId } = message;
        const answer = guard(sessionId, 'engine');
        if (!message.on) options.remoteControl?.off(sessionId, engines.get(sessionId));
        else if (!answer.on) notice(sessionId, `Remote Control stays off: ${answer.reason.charAt(0).toLowerCase()}${answer.reason.slice(1)}.`);
        else {
          const connect = (): void => options.remoteControl?.on(sessionId, resumed(sessionId), message.name ?? null);
          if (engines.get(sessionId) === undefined) trustedHere(sessionId, connect);
          else connect();
        }
      } else if (message.type === 'compact-window') {
        options.compactWindows?.set(message.sessionId, message.value);
      } else if (message.type === 'side-load') {
        if (options.sideChat !== undefined) send({ type: 'side-chat', sessionId: message.sessionId, chat: options.sideChat.view(message.sessionId) });
      } else if (message.type === 'side-ask') {
        const { sessionId, question } = message;
        const refused = sideRefusal(guard(sessionId, 'engine'), { engine: engines.get(sessionId) !== undefined, listed: sessions.get(sessionId) !== undefined, transcript: () => options.hasTranscript?.(sessionId) === true });
        const pick = options.sideChat?.pick(sessionId) ?? { model: null, effort: null };
        const launch = launchOf(sessionId);
        const models = options.models?.get() ?? noModels;
        const model = pick.model ?? launch.model ?? null;
        const effort = effortLevels.find((level) => level === (pick.effort ?? launch.effort)) ?? null;
        const label = { model: modelName(model ?? newSessions.defaults().model ?? 'default', models), effort: effort ?? newSessions.defaults().effort ?? null };
        const sideRun = followsSession(pick) ? undefined : options.sideRun;
        const run: SideRun = sideRun === undefined ? (history, signal) => resumed(sessionId).askSide(question, history, signal) : (history, signal) => sideRun({ sessionId, cwd: launch.cwd, model, effort, question, history, signal, ...(options.compactWindows === undefined ? {} : { compactWindow: options.compactWindows.of(sessionId) }) }).then((answer) => (answer?.model === undefined ? answer : { ...answer, model: modelName(answer.model, models) }));
        const ask = (): void => void options.sideChat?.ask(sessionId, question, refused === null ? run : () => Promise.reject(new SideRefused(refused)), label);
        if (refused === null && engines.get(sessionId) === undefined) trustedHere(sessionId, ask);
        else ask();
      } else if (message.type === 'side-stop') {
        options.sideChat?.stop(message.sessionId);
      } else if (message.type === 'side-clear') {
        options.sideChat?.clear(message.sessionId);
      } else if (message.type === 'side-pick') {
        options.sideChat?.setPick(message.sessionId, { model: message.model, effort: message.effort });
      } else if (message.type === 'keep-warm-list') {
        void options.keepWarm?.candidates().then((sessions) => send({ type: 'keep-warm-list', sessions }), () => send({ type: 'keep-warm-list', sessions: [] }));
      } else if (message.type === 'zoom') {
        settings.change({ zoom: message.step === 'reset' ? undefined : stepZoom(settings.current().zoom, message.step) });
      } else if (message.type === 'build-apply') {
        requestBuild({ __host: 'apply', build: message.build });
      } else if (message.type === 'build-roll-back') {
        requestBuild({ __host: 'roll-back' });
      } else if (message.type === 'build-update') {
        options.update?.();
      } else if (message.type === 'build-update-check') {
        options.updateCheck?.();
      } else if (message.type === 'whats-new-seen') {
        options.builds?.seen?.();
      } else if (message.type === 'restart') {
        for (const part of message.parts) options.restart?.(part);
      } else if (message.type === 'search-rebuild') {
        options.rebuildIndex?.();
      } else if (message.type === 'settings-change') {
        const value = message.value === undefined ? undefined : Settings.shape[message.key].safeParse(message.value);
        if (value === undefined) settings.change({ [message.key]: undefined });
        else if (value.success) settings.change({ [message.key]: value.data });
      } else if (message.type === 'find-hits') {
        answer('find-hits', chatViews.get(message.chat)?.find(message.query) ?? Promise.resolve([]), (hits) => send({ type: 'hits', id: message.id, hits }), () => []);
      } else if (message.type === 'ext-call') {
        answer(
          'ext-call',
          extensions.call(message.extension, message.action, message.input),
          (result) => sendLate(result.ok ? { type: 'ext-result', call: message.call, output: result.value } : { type: 'ext-result', call: message.call, error: result.error }),
          (error) => ({ ok: false as const, error }),
        );
      } else if (message.type === 'ext-watch') {
        watches.get(message.watch)?.();
        let last: { value: unknown } | null = null;
        const stop = extensions.watch(
          message.extension,
          message.data,
          message.sessionId,
          (result) => {
            if (!result.ok) {
              last = null;
              return sendLate({ type: 'ext-data', watch: message.watch, error: result.error });
            }
            const value = remote !== undefined && message.extension === 'search' && message.data === 'agent' ? agentHitsFor(result.value, (device) => device === remote.view().viewer || sees(device)) : result.value;
            const patch = message.patches === true && last !== null ? patchOf(last.value, value) : null;
            last = { value };
            sendLate(patch === null || patch[0] === 'set' ? { type: 'ext-data', watch: message.watch, value } : { type: 'ext-data', watch: message.watch, patch });
          },
          filter === null ? undefined : channelGapMs,
        );
        watches.set(message.watch, stop);
      } else if (message.type === 'chat-open') {
        chatViews.get(message.chat)?.close();
        chatViews.set(message.chat, chats.open(message.sessionId, (update) => sendLate({ type: 'chat', chat: message.chat, ...update }), message.own === true ? { view: message.view } : undefined, message.ahead === true, message.newSteps === true));
      } else if (message.type === 'chat-load') {
        chatViews.get(message.chat)?.load(message.part);
      } else if (message.type === 'chat-jump') {
        chatViews.get(message.chat)?.jump(message.target);
      } else if (message.type === 'chat-view') {
        if (message.own !== true) chats.view(message.sessionId, message.view);
        else for (const chat of chatViews.values()) if (chat.sessionId === message.sessionId) chat.view(message.view);
      } else if (message.type === 'chat-ask-close') {
        chats.closeAsk(message.sessionId, message.target);
      } else if (message.type === 'chat-scroll') {
        chats.scroll(message.sessionId, message.row === null ? null : { row: message.row, offset: message.offset });
      } else if (message.type === 'tool-output') {
        answer('tool-output', chats.output(message.sessionId, message.toolUseId), (text) => send({ type: 'tool-output', id: message.id, text }), () => null);
      } else if (message.type === 'tool-detail') {
        answer('tool-detail', chats.detail(message.sessionId, message.toolUseId), (detail) => send({ type: 'tool-detail', id: message.id, detail }), () => null);
      } else if (message.type === 'chat-close') {
        chatViews.get(message.chat)?.close();
        chatViews.delete(message.chat);
      } else if (message.type === 'open-remote') {
        const state = remoteTabStateOf(message);
        const moved = state === null ? null : tabs.openRemote(state, message.here, message.newTab, message.newId);
        placeOpened(message.target, (tab) => {
          const shown = remoteTabOf(tab.page);
          return state !== null && shown !== null && sameRemoteTab(shown, state);
        });
        if (moved !== null && message.here !== undefined) {
          moveDraft(`tab:${message.here}`, `tab:${moved}`);
          setFormAdmin(message.here, false);
        }
      } else if (isSettingsCopyMessage(message)) {
        if (options.settingsCopy === undefined) send(message.type === 'device-settings-read' ? { type: 'device-settings', id: message.id, preview: null, undo: null, error: noSettingsCopy } : { type: 'device-settings-done', id: message.id, changed: 0, restart: false, undo: null, error: noSettingsCopy });
        else void options.settingsCopy.handle(message, send);
      } else if (isPhoneFilesMessage(message)) {
        if (remote === undefined) options.phoneFiles?.handle(message, send);
      } else if (message.type === 'peer-send') {
        windowPeers?.handle(message);
      } else if (message.type === 'agent-call') {
        const { id, tool, input, caller } = message;
        const deviceId = remote?.view().viewer;
        const run = deviceId === undefined ? undefined : options.agentCall?.({ tool, input, caller, deviceId });
        answer('agent-call', run ?? Promise.resolve({ text: 'This PC takes no calls of agents.', error: true }), (result) => send({ type: 'agent-call-result', id, ...result }), (error) => ({ text: `The tool failed: ${error}`, error: true }));
      } else if (isDeviceMessage(message)) {
        if (deviceMessages === undefined) noDevices(message, send);
        else void deviceMessages.handle(message, send, { remote, enginePort: port }).catch((error: unknown) => options.log?.('device-message-failed', { kind: message.type, error: String(error) }));
      } else if (message.type === 'ext-unwatch') {
        watches.get(message.watch)?.();
        watches.delete(message.watch);
      }
    };
  }

  async function serveKeepGoing(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    let body = '';
    for await (const chunk of req) {
      body += String(chunk);
      if (body.length > keepGoingBodyMax) return status(res, 413);
    }
    let input: unknown;
    try {
      input = JSON.parse(body);
    } catch {
      return status(res, 400);
    }
    const answer = await options.keepGoing?.request(input);
    res.writeHead(200, { ...headers(), 'Content-Type': 'application/json' }).end(JSON.stringify(answer ?? { ok: false, text: 'Keep going is not on this engine server.' }));
  }

  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/git-helper' && options.gitHelper !== undefined) options.gitHelper.serve(req, res, port);
    else if (!trusted(req)) status(res, 403);
    else if (req.method === 'POST' && req.url === '/keep-going') guarded(serveKeepGoing, req, res);
    else if (req.method === 'GET' && req.url === '/window-facts') res.writeHead(200, { ...headers(), 'Content-Type': 'application/json' }).end(JSON.stringify({ shutdown: options.shutdown?.state() ?? null, system: options.system?.() ?? null, waits: options.shutdown?.quiet()?.busy.map(({ sessionId }) => sessions.get(sessionId)?.name ?? sessionId) ?? null } satisfies WindowFacts));
    else if (req.method === 'POST' && (req.url === '/shutdown-now' || req.url === '/shutdown-cancel')) {
      if (req.url === '/shutdown-now') options.shutdown?.now();
      else options.shutdown?.cancel();
      status(res, 204);
    }
    else if (req.method !== 'GET' && req.method !== 'HEAD') status(res, 405);
    else serveGet(req, res, headers());
  });

  function serveGet(req: http.IncomingMessage, res: http.ServerResponse, fileHeaders: Record<string, string>, packed?: Packed): void {
    if (req.url?.startsWith('/attachment?') === true) guarded(serveAttachment, req, res);
    else if (req.url?.startsWith('/tool-media?') === true || req.url?.startsWith('/tool-file?') === true || req.url?.startsWith('/prompt-media?') === true) guarded(serveToolPart, req, res);
    else if (req.url?.startsWith('/chat-file?') === true) guarded(serveChatFile, req, res);
    else if (req.url?.startsWith('/path-preview?') === true) guarded(servePathPreview, req, res);
    else if (req.url?.startsWith('/git-blob?') === true) guarded((request, response) => serveGitBlob(request, response, headers()), req, res);
    else serveFile(req, res, fileHeaders, packed);
  }

  const remoteWss = new WebSocketServer({ noServer: true, maxPayload: remotePayloadMax, perMessageDeflate: remoteDeflate });
  const packed = createPacked();
  const devices = options.devices;
  const deviceMessages = devices === undefined ? undefined : createDeviceMessages({ devices, settings });
  const knownFolders = (): Array<string | null | undefined> => [...sessions.list()].flatMap((session) => [session.project?.path, session.folder, session.worktree, ...(options.launches.get(session.sessionId)?.additionalDirectories ?? [])]);
  const remotePaths = devices === undefined ? undefined : createPathRule({ ...devices.places(), folders: knownFolders, repoTop: async (folder) => (await gitResult(folder, ['-c', 'core.fsmonitor=false', 'rev-parse', '--path-format=absolute', '--show-toplevel'], { limitMs: 10_000 })).stdout?.trim().split('\n')[0] || null });
  devices?.routes.setFallback({
    request(req, res) {
      const session = devices.remote.find(req);
      const paths = previewPaths(req.url ?? '/', options.networkFiles, session?.via === null ? session.deviceId : null);
      if (session === null) status(res, 401);
      else if (req.method !== 'GET' && req.method !== 'HEAD') status(res, 405);
      else if (!allows(routeAccess(new URL(req.url ?? '/', 'http://127.0.0.1').pathname), session.shares())) status(res, 403);
      else if (!namesPaths(paths)) serveGet(req, res, remoteHeaders(session.hostOrigin), packed);
      else void (remotePaths?.check(paths, session.shares().control) ?? Promise.resolve(false)).catch(() => false).then((ok) => (ok ? serveGet(req, res, remoteHeaders(session.hostOrigin), packed) : status(res, 403)));
      return true;
    },
    upgrade(req, socket, head) {
      const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
      if (pathname !== '/ws' && !pathname.startsWith('/ws/')) return false;
      const session = devices.remote.find(req);
      const name = RemoteWindowName.safeParse(pathname.slice('/ws/'.length));
      if (session === null) refuseUpgrade(socket, 401);
      else if (!name.success) refuseUpgrade(socket, 400);
      else remoteWss.handleUpgrade(req, socket, head, (ws) => onSocket(ws, req, devices.remoteSocket(session, name.data)));
      return true;
    },
  });

  server.on('upgrade', (req, socket, head) => {
    if (!trusted(req)) refuseUpgrade(socket, 403);
    else if (new URL(req.url ?? '/', 'http://127.0.0.1').pathname !== '/ws') refuseUpgrade(socket, 404);
    else wss.handleUpgrade(req, socket, head, (ws) => onSocket(ws, req));
  });

  if (deviceMessages !== undefined) options.peers?.bind(deviceMessages);

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve());
  });
  port = (server.address() as AddressInfo).port;

  return {
    port,
    notice,
    continueCuts(attached) {
      options.queues.release(attached);
      void Promise.resolve(registry.ready).then(() => {
        const decided = cutOffRule(options.records.open().filter((turn) => !isIncognito(turn.sessionId)), attached, Date.now());
        for (const sessionId of decided.continue.filter((id) => guard(id, 'engine').on)) {
          whenTrusted(sessionId, () => {
            if (guard(sessionId, 'engine').on) resumed(sessionId, maxCutAgeMs);
            else showCut(sessionId, Date.now(), false);
          });
        }
        for (const { sessionId, cutAt, told } of [...decided.banner, ...decided.continue.filter((id) => !guard(id, 'engine').on).map((id) => ({ sessionId: id, cutAt: Date.now(), told: false }))]) showCut(sessionId, cutAt, told);
        sendQueues(new Set([...attached, ...decided.continue, ...decided.banner.map((cut) => cut.sessionId)]));
      });
    },
    resume: goOn,
    startSession,
    promptSession,
    async close() {
      stopBuilds?.();
      stopForms();
      stopNetworks?.();
      stopAdminForms();
      for (const client of [...wss.clients, ...remoteWss.clients]) client.terminate();
      devices?.routes.setFallback(null);
      server.closeAllConnections();
      await Promise.all([engines.close(), new Promise<void>((resolve) => server.close(() => resolve()))]);
    },
  };
}
