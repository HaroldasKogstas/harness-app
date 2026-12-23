import { createContext, memo, useCallback, useDeferredValue, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AutostartState, ClientMessage, EngineState, FallbackState, PaneState, ProjectGroupAction, RailState, QueueRow, ServerMessage, ShellRow, ShutdownState } from '@harness/protocol';
import type { BuildsView } from '@harness/protocol/builds';
import { draftOwner, draftText, fileNames, type Draft, type DraftPart, type FilePart } from '@harness/protocol/draft';
import { keyMap } from '@harness/protocol/keys';
import { effortFor, effortLevels, heldDefaults, newSessionStateOf, NewSessionState, noModels, StartChoices, type AccountStatus, type Ask, type EngineDefaults, type EngineFacts, type LaunchChange, type ModelList, type ProjectSettings, type SessionFacts, type WorktreeRow } from '@harness/protocol/launch';
import { canStillRun } from '@harness/protocol/peer-channel';
import { adminText, findMoveTarget, keepGoingText, type DeletePlan, type Elsewhere, type GuardAnswer, type AdminView, type KeepGoingView, type ListedSession, type MarkName, type MarksView, type MarkTarget, type ProjectGroup, type ProjectView, type RewindTarget, type SeenAction, type SessionState } from '@harness/protocol/sessions';
import { ElsewhereBanner, programName } from './ElsewhereBanner.tsx';
import { guardOf, setGuardState } from './session-actions.ts';
import { trayState } from './tray.ts';
import type { TrayState } from '@harness/protocol/tray';
import { ShutdownBar } from './ShutdownBar.tsx';
import { agentsVideoOn, defaultSettings, defaultStatusLine, defaultWindowZoom, defaultZoom, pageSettings, stepPanelZoom, stepPreviewHeight, stepZoom, zoomFactor, type PageSettings, type PanelZooms, type Zoom, type ZoomStep } from '@harness/protocol/settings';
import { railOfPages, remoteTabOf, showsSession, tabKind, tabOwnsDraft, terminalPageOf, type Tab, type TabsState, type WindowInfo, type WindowPreset } from '@harness/protocol/tabs';
import { windowIcon } from '@harness/protocol/app-icons';
import { groupOf, groupsOf, layoutOf, minSize, nextGroup, splitFits, withActive } from '@harness/protocol/tab-groups';
import { GroupRail, groupRailWidth, SplitArea } from './TabGroups.tsx';
import { DialogKind, emptyTerminals, settingsOwner, type TerminalsState } from '@harness/protocol/terminals';
import type { Shell as ShellName } from '@harness/protocol/settings';
import { CloseTerminalTab, CommandBox, TerminalTab } from './TerminalTab.tsx';
import { AskCard } from './AskCard.tsx';
import { bridge, copyText, fronting, mainUi, phoneApp, remote, windowId } from './bridge.ts';
import { checkEnds, remoteSocketClose, socketUrl } from '@harness/protocol/remote-frame';
import { focusHeld, frameLink } from './remote/frameLink.ts';
import { typedTaker } from './remote/formDraft.ts';
import { frameFocusEvent, frameRailEvent, frameRailPartEvent } from './remote/framePlace.tsx';
import { useInSight } from './shown.tsx';
import { ownView } from './remote/ownView.ts';
import { useHostView } from './remote/useHostView.ts';
import { pickLocalFiles } from './remote/pick.ts';
import { hasNewPage } from './remote/newPage.ts';
import { useFrameSide } from './remote/useFrameSide.ts';
import { useRemoteTabs } from './remote/useRemoteTabs.tsx';
import { useFormFrame, type AttachFile } from './remote/useFormFrame.ts';
import { launchLists, nextDevicesOff, useAskPlaces, useDevicePlaces, type LaunchLists, type PlacesLink, type RemotePick } from './devices/launchPlaces.tsx';
import type { RowDevice, SidebarDevices } from './devices/sidebar.ts';
import type { FormOptions } from '@harness/protocol/remote-frame';
import { receiveRemote, shownItems, showsKind } from './remote/access.ts';
import { fileMenuGroups, type FileMenuTarget } from './fileMenu.ts';
import { ChatView } from './chat/ChatView.tsx';
import { usePrefetch } from './chat/prefetch.ts';
import { noSends, promptId, sendOf, sendsIn, withoutEnded, withSends, type Send } from './chat/sends.ts';
import { ChatContext, noChat, type FileActions, type SignInActions } from './chat/context.ts';
import type { MenuEntry, NoticeAction, PathMenuOptions, UiApi } from '@harness/extension-api';
import { jumpOf, type ChatTask, type OpenAt } from '@harness/protocol/chat';
import type { ForkStart } from '@harness/protocol/launch';
import { QueueRows } from './chat/QueueRows.tsx';
import { previewUrl } from './chat/PathPreview.tsx';
import { LargeViewHost } from './chat/previews.tsx';
import { setWheelZoom } from './wheel.ts';
import { copyPicture, pngOf, savePicture } from './chat/thumbs.ts';
import { Shell } from './chat/rows.tsx';
import { SnippetContext, type SnippetLook } from './chat/Snippet.tsx';
import { LocalNotices, noticeCap, type Notice } from './chat/LocalNotices.tsx';
import { type MenuCommand } from './SlashMenu.tsx';
import { useCommandDefinitions } from './CommandDefinition.tsx';
import { nextMode, PromptRow, tokens, type RowMenu, type RowValues } from './PromptRow.tsx';
import { closeAllPopups, popupCount } from './popups.ts';
import { commandFolder, harnessRoutes, parseSlash, type SlashCommand } from '@harness/protocol/slash';
import { directives } from '@harness/protocol/directives';
import { templateRows } from './promptTemplates.ts';
import type { HistoryEntry, SearchEntry } from '@harness/protocol/history';
import type { MentionItem } from '@harness/protocol/mentions';
import { ContinueBanner, DockedArea, LimitNotice, WaitCards, type CardHandlers } from './chat/Docked.tsx';
import { createChatLink } from './chat/link.ts';
import { Backgrounds, ChatHeaderItems, ChatStrip, createExtensionLink, ExtensionMenu, ExtensionPage, PaneFrame, type SettingsLink, loadExtensions, ModulePlace, noExtensions, PageButtons, railColumnCount, RailPlace, requestMute, SearchRow, settingsPage, SpellCheck, StatusLine, TopSettingsButton, type UiExtensionEntry } from './extensions.tsx';
import { MuteButton } from './MuteButton.tsx';
import { createDraftLink, useDraft, useStash, type DraftLink } from './drafts.ts';
import { Icon } from './icons.tsx';
import { useImpulse } from './impulse.ts';
import { ContinueList, continueSessions } from './ContinueList.tsx';
import { continuesSession, LaunchOptions, type ProjectChoice } from './LaunchOptions.tsx';
import { NewSessionPage } from './NewSessionPage.tsx';
import { GlyphWaterLook, ringFrom } from './GlyphWater.tsx';
import { commandRows, KeyMap, PagePart } from './keys.tsx';
import { menuGroups, resumeCommand, type MenuItem } from './sessionMenu.ts';
import { entryItem, SessionInfo, SessionMenu } from './SessionMenu.tsx';
import { groupMenuGroups, newGroupId, newGroupName, projectGroupItems } from './projectGroups.ts';
import type { WordCounts } from '@harness/protocol/usage';
import { SettingsPage } from './SettingsPage.tsx';
import { ViewMenu } from './ViewMenu.tsx';
import { SidebarFilter } from './SidebarFilter.tsx';
import { RewindMenu } from './RewindMenu.tsx';
import { DeleteConfirm, formatSize } from './DeleteConfirm.tsx';
import { MoveDialog } from './MoveDialog.tsx';
import { Dialog } from './Dialog.tsx';
import { RenameField } from './RenameField.tsx';
import { StopDialog } from './StopDialog.tsx';
import { SaveWindowDialog } from './SaveWindowDialog.tsx';
import { WindowPresets } from './WindowPresets.tsx';
import { ProjectSettingsDialog } from './ProjectSettings.tsx';

const rewindPreview = 'diff-review.rewind-preview';
const turnDiff = 'diff-review.open';
const gitOpenSession = 'git.open-session';
const gitLocalChanges = 'git.local-changes';
const gitOpenFolder = 'git.open-folder';
import { PromptBox, saveDrafts, type PromptBoxProps } from './PromptBox.tsx';
import { editable, holdKeys, releaseSoon, typing } from './typeAhead.ts';
import { DevicesPage } from './devices/DevicesPage.tsx';
import { DeviceSettings } from './devices/DeviceSettings.tsx';
import { DevicesProvider } from './devices/DeviceMark.tsx';
import { homesOf, offOf as deviceOff, olderDevices, olderText, parsePeerKey, peerKey, peerPart, peerProjects, withPeers, type PeerPart, type ProjectHomes } from './devices/sidebar.ts';
import { mergeBack, peerProjectItems } from './devices/projectMenu.ts';
import { createPeerData } from './devices/peerData.ts';
import { withPeerData } from './devices/peerLink.ts';
import { createPeerCommands, rawId, withWishes, type Wish } from './devices/peerCommands.ts';
import { itselfText, peerItems } from './devices/peerMenu.ts';
import { usePeerChannel } from './devices/channel.ts';
import { UnityForkDialog } from './devices/UnityForkDialog.tsx';
import { usePeerNotices } from './devices/PeerNotices.tsx';
import { Sidebar } from './Sidebar.tsx';
import { keepWarmPlan, pendingView } from './warmFace.ts';
import { pageCommandOf } from '@harness/protocol/remote-frame';
import { MergeDialog } from './devices/MergeDialog.tsx';
import { projectsOf, type ProjectJoin } from '@harness/protocol/project-join';
import { awayFrom, devicesPage, linkStateOf, useDevices } from './devices/state.ts';
import { useSettingsCopy } from './devices/CopySettings.tsx';
import { PhoneFilesPlace } from './devices/files/PhoneFilesPage.tsx';
import { usePhoneFiles } from './devices/files/state.ts';
import { phoneFilesPage, phonePageOf } from '@harness/protocol/phone-files';
import { isLive, StateDot, TasksIcon } from './StateDot.tsx';
import { KeepGoingButton, KeepGoingMark } from './KeepGoingMark.tsx';
import { goingFace } from './goingFace.ts';
import { AdminButton, AdminLog, AdminSessions } from './AdminMark.tsx';
import { KeepWarmButton, KeepWarmMark, TabWarmToggle } from './KeepWarmMark.tsx';
import { KeepWarmDialog, KeepWarmMenu, type WarmAsk } from './KeepWarmAll.tsx';
import { CacheNotice } from './CacheNotice.tsx';
import { keepWarmForm, keepWarmText, parseKeepWarm, type KeepWarmView, type WarmCandidate } from '@harness/protocol/keep-warm';
import { remoteControlOn, type RemoteControlView } from '@harness/protocol/remote-control';
import { RemoteControlChip } from './RemoteControlChip.tsx';
import type { SideChatView } from '@harness/protocol/side-chat';
import { showSideChat, sideChatUpdate, SideChatButton, SideChatPanel } from './chat/SideChat.tsx';
import { useSyncedState } from './synced.ts';
import { TabStrip, tabDrop, type TabLabel, type TabMarks } from './TabStrip.tsx';
import { Page, SessionLayout, TerminalPlace, TitleLead, Window } from './Window.tsx';
import { PhoneTabs } from './compact/PhoneTabs.tsx';
import { ScreenFacts } from './compact/ScreenFacts.tsx';
import { touchFirst } from './compact/mode.ts';
import { LogoUpdateProvider, UpdateFailedBar } from './UpdateLogo.tsx';
import { narrowestMain, sidebarFits, useInnerWidth } from './resize.tsx';
import { partsIntoLayout } from './railColumns.ts';
import { appendLeaf, leavesOf, tidy, treeOfColumns, type RailNode } from '@harness/protocol/rail-tree';
import { scrollBarOf, withScrollBar, type ScrollBars } from '@harness/protocol/scroll-bars';
import { barMenu, BarChoicesContext, useScrollBars } from './scrollBars.tsx';
import { firstRail, keepRail } from './railStart.ts';
import { useStrayFiles } from './windowDrag.ts';
import { TerminalPane } from './TerminalPane.tsx';
import { createTerminalOutputs } from './terminalOutputs.ts';
import { panelAt, usePanelZooms, useZoomBadge } from './zoom.tsx';
import { ListSortsContext, type ListSorts } from './sortable.tsx';
import { ModelChipsContext } from './ModelChips.tsx';
import { AutoCompact, CompactContext } from './AutoCompact.tsx';
import { compactFace } from './compactFace.ts';
import { compactForm, compactLabel, parseCompactWindow, type CompactView, type CompactWindow } from '@harness/protocol/compact';
import { useLate, Wait } from './Wait.tsx';
import { LiveLooks, Spinner } from './Spinner.tsx';
import { savedTabNames, saveTabNames } from './tabNames.ts';
import { useColorScheme } from './colorScheme.ts';

const reconnectMs = 1000;

const inputReportMs = 10_000;

const newPageMs = 500;

const inputKinds = ['keydown', 'pointerdown', 'pointermove', 'wheel'] as const;

const dragOutWaitMs = 350;
const leaves: ReadonlySet<ClientMessage['type']> = new Set(['tab-page', 'open-session', 'tab-new-session', 'history', 'tab-close', 'tab-close-others', 'window-close', 'fork', 'terminal-open', 'open-remote']);
const opens = (message: ClientMessage): boolean => message.type === 'tab-new' || message.type === 'tab-page' || message.type === 'open-session' || message.type === 'open-remote' || (message.type === 'tab-new-session' && message.mode !== 'terminal');
const idleSlots: { pasteSlot: { current: ((text: string) => void) | null }; cardHandlers: { current: CardHandlers | null }; replies: { current: string[] } } = { pasteSlot: { current: null }, cardHandlers: { current: null }, replies: { current: [] } };
const StableTabStrip = memo(TabStrip);
const StableStatusLine = memo(StatusLine);
const StableChatView = memo(ChatView);
const noNotices: Notice[] = [];
const ownsSend = (send: Send, owner: string): boolean => owner === `tab:${send.tab}` || owner === send.sessionId;
type ChatPartName = 'banner' | 'footer' | 'tail' | 'header' | 'cover';
const ChatParts = createContext<Partial<Record<ChatPartName, ReactNode>>>({});
function ChatPart({ part }: { part: ChatPartName }) {
  return useContext(ChatParts)[part] ?? null;
}
const chatSlots = { banner: <ChatPart part="banner" />, footer: <ChatPart part="footer" />, tail: <ChatPart part="tail" />, header: <ChatPart part="header" />, cover: <ChatPart part="cover" /> };

function useHandlers<T extends Record<string, (...args: never[]) => unknown>>(handlers: T): T {
  const latest = useRef(handlers);
  latest.current = handlers;
  return useMemo(() => Object.fromEntries(Object.keys(latest.current).map((key) => [key, (...args: never[]) => latest.current[key]?.(...args)])) as T, []);
}
const sessionOfTab = (tab: Tab | undefined): string | null => {
  const remoteState = tab === undefined ? null : remoteTabOf(tab.page);
  if (remoteState === null) return tab?.sessionId ?? null;
  return remoteState.view === 'session' && remoteState.sessionId !== undefined ? peerKey(remoteState.device, remoteState.sessionId) : null;
};
const heldTab = (tab: Tab): boolean => tab.page === null || remoteTabOf(tab.page) !== null;
const placePages: ReadonlySet<string> = new Set(['git', 'fork-tree']);
const lastPart = (folder: string): string => folder.split(/[/\\]/).filter(Boolean).at(-1) ?? folder;
const newLinkId = (): string => crypto.randomUUID().replaceAll('-', '');
const offOf = (answer: GuardAnswer): { off?: string } => (answer.on ? {} : { off: answer.reason });

type Attached = { part: FilePart | null; error: string | null };

type Attacher = { files(owner: string, files: File[]): Promise<FilePart[]>; pick(owner: string): Promise<FilePart[]> };

function OwnedPromptBox({ owner, drafts, onStashOf, attacher, ...box }: { owner: string; drafts: DraftLink; onStashOf(owner: string, parts: DraftPart[] | null): void; attacher: Attacher } & Omit<PromptBoxProps, 'draft'>) {
  const draft = useDraft(drafts, owner);
  const loaded = draft !== null;
  useEffect(() => (loaded ? frameLink?.box() : undefined), [loaded]);
  return <PromptBox key={owner} {...box} draft={draft} stash={useStash(drafts, owner)} onStash={(parts) => onStashOf(owner, parts)} onLateFiles={(files) => drafts.append(owner, files)} onAttach={(files) => attacher.files(owner, files)} {...(remote !== null ? { onPickFiles: () => pickLocalFiles().then((files) => attacher.files(owner, files)) } : bridge()?.pickFiles === undefined ? {} : { onPickFiles: () => attacher.pick(owner) })} />;
}

function base64Of(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let text = '';
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(text);
}

const sessionLabel = (listed: ListedSession | undefined): TabLabel | null => {
  if (listed === undefined) return null;
  const worktree = listed.worktree?.split(/[/\\]/).filter(Boolean).at(-1);
  return { project: listed.project?.name ?? null, name: listed.name ?? rawId(listed.sessionId).slice(0, 8), ...(listed.longName === undefined ? {} : { longName: listed.longName }), ...(worktree === undefined ? {} : { worktree }) };
};

const factsAheadMs = 150;
const folderAheadMs = 600;

const focusPrompt = (): void => {
  if (!touchFirst() && !focusHeld()) document.querySelector<HTMLElement>('[data-group-focus="true"] [aria-label="Prompt"], [data-group-focus="true"] [aria-label="Command line"]')?.focus();
};

const focusFrame = (): void => {
  if (document.activeElement === document.body) window.dispatchEvent(new Event(frameFocusEvent));
};

const flipMs = 1000;

const focusPromptBack = (): void => {
  if (editable(document.activeElement)) return;
  focusPrompt();
  focusFrame();
};

type FolderView = { worktrees: WorktreeRow[] | null; start: string | null; defaults: EngineDefaults };

type SyncedState = readonly [state: NewSessionState, change: (state: NewSessionState) => void];

function NewSessionTab({ tab, onChange, options, box, ...page }: { tab: Tab; onChange(state: NewSessionState): void; options(...synced: SyncedState): ReactNode; box(...synced: SyncedState): ReactNode } & Omit<Parameters<typeof NewSessionPage>[0], 'options' | 'box'>) {
  const [state, setState] = useSyncedState(newSessionStateOf(tab.page?.state), onChange);
  const change = (next: NewSessionState): void => setState(newSessionStateOf(next));
  return <NewSessionPage {...page} options={options(state, change)} box={box(state, change)} />;
}

function NewSessionOptions({ state: stored, change, defaults, models, projects, git, view, round, onFolder, isFolder, continueList, lists, onDevice, places, devices, onAway }: { lists: LaunchLists | undefined; onDevice(device: RowDevice, only: boolean): void; places: PlacesLink; devices: SidebarDevices | undefined; onAway(pick: RemotePick): void; state: NewSessionState; change(state: NewSessionState): void; defaults: EngineDefaults; models: ModelList; projects: readonly ProjectChoice[]; git(folder: string | null): boolean | null; view(folder: string | null): FolderView | null; round: string; onFolder(folder: string): void; isFolder(path: string): Promise<boolean>; continueList(folder: string): ReactNode }) {
  const state = stored.folder === null && projects[0] !== undefined ? { ...stored, folder: projects[0].path } : stored;
  const pick = bridge()?.pickFolder;
  useEffect(() => {
    const folder = state.folder;
    if (folder === null) return;
    onFolder(folder);
    const again = (): void => onFolder(folder);
    window.addEventListener('focus', again);
    return () => window.removeEventListener('focus', again);
  }, [state.folder, onFolder, round]);
  useAskPlaces(places, state.folder, devices);
  const facts = view(state.folder);
  return <LaunchOptions lists={lists} onDevice={onDevice} away={devices === undefined ? undefined : { self: devices.self, ownOn: lists?.on.has(devices.self.id) !== false, sections: places.sections(state.folder).filter((section) => lists === undefined || lists.on.has(section.device.id)), onPick: onAway }} state={state} defaults={heldDefaults(state) ?? facts?.defaults ?? defaults} models={models} projects={projects} git={git(state.folder)} worktrees={facts?.worktrees ?? null} start={facts?.start ?? null} isFolder={isFolder} onChange={change} {...(pick === undefined ? {} : { onBrowse: pick })} {...(state.folder === null ? {} : { continueList: continueList(state.folder) })} />;
}

function NewTerminalBox({ state, change, projects, shell, recent, onRecent, onRun, onRemove }: { state: NewSessionState; change(state: NewSessionState): void; projects: readonly ProjectChoice[]; shell: ShellName; recent: Readonly<Record<string, string[]>>; onRecent(folder: string): void; onRun(command: string): void; onRemove(folder: string, command: string): void }) {
  const folder = state.folder ?? projects[0]?.path ?? null;
  useEffect(() => {
    if (folder !== null) onRecent(folder);
  }, [folder, onRecent]);
  return (
    <CommandBox
      command={state.command}
      shell={shell}
      recent={folder === null ? [] : (recent[folder] ?? [])}
      onCommand={(command) => change({ ...state, command })}
      onRun={(command) => {
        if (state.command !== '') change({ ...state, command: '' });
        onRun(command);
      }}
      onRemove={(command) => folder !== null && onRemove(folder, command)}
    />
  );
}

function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function TopModule({ onNewSession, lead, children }: { onNewSession(newTab: boolean): void; lead?: ReactNode; children: ReactNode }) {
  const row = (
    <>
      {lead}
      <button type="button" data-opens-view onClick={(event) => onNewSession(event.ctrlKey)} className="btn hover-glow no-drag h-9 min-w-0 flex-1 border-line2 bg-raised font-semibold">
        <span className="text-acc">
          <Icon name="plus" />
        </span>
        New Session
      </button>
    </>
  );
  return lead ? (
    <>
      <div data-testid="title-row" className="flex flex-none items-center" style={{ height: 'calc(38px * var(--unzoom, 1))' }}>
        {row}
      </div>
      <div data-testid="top-module" className="pane flex flex-col gap-2 p-2.5">
        {children}
      </div>
    </>
  ) : (
    <div data-testid="top-module" className="pane flex flex-col gap-2 p-2.5">
      <div className="flex items-center">{row}</div>
      {children}
    </div>
  );
}

function UnreadCount({ useCount, onCount }: { useCount(): unknown; onCount(count: number): void }) {
  const count = useCount();
  useEffect(() => onCount(typeof count === 'number' ? count : 0), [count, onCount]);
  return null;
}

const inboxPage = 'inbox.main';

function useListedSessions(): [ReadonlyMap<string, ListedSession>, (message: ServerMessage) => void] {
  const [sessions, setSessions] = useState<ReadonlyMap<string, ListedSession>>(() => new Map());
  const receive = useCallback((message: ServerMessage) => {
    if (message.type === 'snapshot') setSessions(new Map(message.sessions.map((session) => [session.sessionId, session])));
    else if (message.type === 'session-added' || message.type === 'session-changed') setSessions((current) => new Map(current).set(message.session.sessionId, message.session));
    else if (message.type === 'project-repos')
      setSessions(
        (current) =>
          new Map(
            [...current].map(([id, session]) => {
              if (session.project === null || !Object.hasOwn(message.repos, session.project.path)) return [id, session];
              const { repo: _old, ...project } = session.project;
              const repo = message.repos[session.project.path];
              return [id, { ...session, project: { ...project, ...(repo == null ? {} : { repo }) } }];
            }),
          ),
      );
    else if (message.type === 'session-removed') setSessions((current) => new Map([...current].filter(([id]) => id !== message.sessionId)));
  }, []);
  return [sessions, receive];
}

export function App({ extensions: entries = [] }: { extensions?: readonly UiExtensionEntry[] }) {
  const [spellCheck, setSpellCheck] = useState(true);
  const [settingsNotice, setSettingsNotice] = useState<string | null>(null);
  const [statusLayout, setStatusLayout] = useState<string[]>(defaultStatusLine);
  const [settings, setSettings] = useState<PageSettings>(() => pageSettings(defaultSettings));
  const [settingsPicked, setSettingsPicked] = useState<string[] | undefined>(undefined);
  const savePanelZooms = useCallback((zooms: PanelZooms) => post({ type: 'settings-change', key: 'panelZoom', value: zooms === defaultSettings.panelZoom ? undefined : zooms }), []);
  const [panelZooms, changePanelZooms] = usePanelZooms(settings.panelZoom, savePanelZooms);
  const liveLooks = useMemo(() => ({ spinner: settings.spinnerAnimation, dot: settings.runningDotAnimation }), [settings.spinnerAnimation, settings.runningDotAnimation]);
  useEffect(() => {
    document.documentElement.style.setProperty('--chat-backing', `${settings.thinkingVideoBacking}%`);
    document.documentElement.dataset.chatBacking = settings.thinkingVideoBackingShape;
  }, [settings.thinkingVideoBacking, settings.thinkingVideoBackingShape]);
  useColorScheme(settings.colorScheme);
  const listSorts = useMemo<ListSorts>(() => ({ sorts: settings.listSorts, set: (list, sort) => post({ type: 'settings-change', key: 'listSorts', value: { ...settings.listSorts, [list]: sort } }) }), [settings.listSorts]);
  const [zoomBadge, showZoomBadge] = useZoomBadge();
  const windowZoom = useRef<Zoom>(defaultWindowZoom);
  const extensionValues = useRef(settings.extensionSettings);
  const settingsListeners = useRef(new Set<() => void>());
  const settingsLink = useMemo<SettingsLink>(
    () => ({
      get: () => extensionValues.current,
      subscribe(listener) {
        settingsListeners.current.add(listener);
        return () => settingsListeners.current.delete(listener);
      },
      set(extension, name, value) {
        const own = Object.fromEntries(Object.entries(extensionValues.current[extension] ?? {}).filter(([key]) => key !== name));
        if (value !== undefined) own[name] = value;
        const rest = Object.fromEntries(Object.entries(extensionValues.current).filter(([key]) => key !== extension));
        post({ type: 'settings-change', key: 'extensionSettings', value: Object.keys(own).length === 0 ? rest : { ...rest, [extension]: own } });
      },
    }),
    [],
  );
  useEffect(() => {
    extensionValues.current = settings.extensionSettings;
    for (const listener of settingsListeners.current) listener();
  }, [settings.extensionSettings]);
  const [builds, setBuilds] = useState<BuildsView>({ builds: [], last: null, running: null });
  const [terminals, setTerminals] = useState<TerminalsState>(emptyTerminals);
  const [engineFacts, setEngineFacts] = useState<EngineFacts | null>(null);
  const [riderFound, setRiderFound] = useState<string | null>(null);
  const [autostart, setAutostart] = useState<AutostartState | null | undefined>(undefined);
  const [fallbackStates, setFallbacks] = useState<FallbackState[]>([]);
  const [rail, setRail] = useState<RailState>(firstRail);
  const [panes, setPanes] = useState<Record<string, PaneState>>({});
  const panesNow = useRef(panes);
  panesNow.current = panes;
  const [paneFocus, setPaneFocus] = useState(0);
  const openPane = useCallback((id: string, pane: string, options: { state?: unknown; focus?: boolean } = {}): void => {
    post({ type: 'pane', sessionId: id, pane, ...(options.state === undefined ? {} : { state: { pane, value: options.state } }) });
    if (options.focus === true) setPaneFocus((count) => count + 1);
  }, []);
  const closePane = useCallback((id: string): void => {
    post({ type: 'pane', sessionId: id, pane: null });
    focusPrompt();
  }, []);
  const paneOf = useCallback((id: string): string | null => panesNow.current[id]?.pane ?? null, []);
  const flips = useRef<Partial<Record<'hidden' | 'pageHidden' | 'sidebarHidden' | 'statusHidden', { value: boolean; at: number }>>>({});
  const railNow = useRef(rail);
  railNow.current = rail;
  const [railFocus, setRailFocus] = useState<{ id: string; at: number } | null>(null);
  const [railRoom, setRailRoom] = useState(true);
  const [railOverlay, setRailOverlay] = useState(false);
  const [sidebarOverlay, setSidebarOverlay] = useState(false);
  const railRoomNow = useRef(railRoom);
  railRoomNow.current = railRoom;
  const onRailRoom = useCallback((room: boolean): void => {
    setRailRoom(room);
    if (room) setRailOverlay(false);
  }, []);
  const railTreeNow = useRef<RailNode | null>(null);
  const showRail = useCallback((id: string): void => {
    if (!window.dispatchEvent(new CustomEvent(frameRailPartEvent, { detail: id, cancelable: true }))) return;
    if (!railRoomNow.current) setRailOverlay(true);
    post({ type: 'rail', hidden: false, collapsed: railNow.current.collapsed.filter((item) => item !== id) });
    if (!leavesOf(railTreeNow.current).includes(id)) post({ type: 'settings-change', key: 'railTree', value: appendLeaf(railTreeNow.current, id) });
    setRailFocus({ id, at: Date.now() });
  }, []);
  const fallbacks = useMemo(() => fallbackStates.map((item) => item.sessionId), [fallbackStates]);
  const terminalOutputs = useMemo(() => createTerminalOutputs((id, bytes) => post({ type: 'terminal-ack', id, bytes })), []);
  const [terminalFocus, setTerminalFocus] = useState(0);
  const [terminalShow, setTerminalShow] = useState<{ id: string; n: number } | null>(null);
  const [signIns, setSignIns] = useState<Record<string, { notice: string; state: 'running' | 'done' | 'sent' }>>({});
  const [account, setAccount] = useState<AccountStatus | null>(null);
  const [signInRound, setSignInRound] = useState(0);
  const pasteSlot = useRef<((text: string) => void) | null>(null);
  const [tabs, setTabs] = useState<TabsState | null>(null);
  const switching = useRef<{ count: number; active: string; server: TabsState | null }>({ count: 0, active: '', server: null });
  const [engines, setEngines] = useState<Record<string, EngineState>>({});
  const [cuts, setCuts] = useState<Record<string, number>>({});
  const [queues, setQueues] = useState<Record<string, QueueRow[]>>({});
  const [sends, setSends] = useState<readonly Send[]>([]);
  const [shells, setShells] = useState<Record<string, ShellRow[]>>({});
  const [engineCommands, setEngineCommands] = useState<SlashCommand[]>([]);
  const [folderCommands, setFolderCommands] = useState<Record<string, SlashCommand[]>>({});
  const [facts, setFacts] = useState<Record<string, SessionFacts>>({});
  const [promptHistory, setPromptHistory] = useState<{ key: string; entries: HistoryEntry[] } | null>(null);
  const [mentionList, setMentionList] = useState<{ key: string; items: MentionItem[] } | null>(null);
  const [promptSearch, setPromptSearch] = useState<{ key: string; entries: SearchEntry[]; more: boolean } | null>(null);
  const [rowMenu, setRowMenu] = useState<RowMenu | null>(null);
  const noticeOwner = useRef<string | null>(null);
  const [notices, setNotices] = useState<Record<string, Notice[]>>({});
  const [help, setHelp] = useState(false);
  const replies = useRef<string[]>([]);
  const [states, setStates] = useState<Record<string, SessionState>>({});
  const [limitNotices, setLimitNotices] = useState<Record<string, { asked: boolean; waited: number | null }>>({});
  const [elsewhere, setElsewhere] = useState<Record<string, Elsewhere>>({});
  const [renaming, setRenaming] = useState<{ sessionId: string; tabId: string | null; dialog?: true } | null>(null);
  const needsSince = useRef(new Map<string, number>());
  const [projectViews, setProjectViews] = useState<Record<string, ProjectView>>({});
  const [marks, setMarks] = useState<MarksView>({ sessions: {}, projects: {} });
  const [keepGoing, setKeepGoing] = useState<Record<string, KeepGoingView>>({});
  const [adminMode, setAdminMode] = useState<Record<string, AdminView>>({});
  const [keepWarm, setKeepWarm] = useState<Record<string, KeepWarmView>>({});
  const [remoteControl, setRemoteControl] = useState<Record<string, RemoteControlView>>({});
  const [compactViews, setCompactViews] = useState<Record<string, CompactView>>({});
  const [sideChats, setSideChats] = useState<Record<string, SideChatView>>({});
  const [warmAsk, setWarmAsk] = useState<WarmAsk | null>(null);
  const [warmList, setWarmList] = useState<WarmCandidate[] | null>(null);
  const [projectMenu, setProjectMenu] = useState<{ project: string; at: { x: number; y: number } } | null>(null);
  const [projectGroups, setProjectGroups] = useState<ProjectGroup[]>([]);
  const [merging, setMerging] = useState<string | null>(null);
  const [groupMenu, setGroupMenu] = useState<{ group: string; at: { x: number; y: number } } | null>(null);
  const [renamingGroup, setRenamingGroup] = useState<string | null>(null);
  const [sidebarFilter, setSidebarFilter] = useState('');
  const listFilter = useDeferredValue(sidebarFilter);
  const [engineDefaults, setEngineDefaults] = useState<EngineDefaults>({ model: null, effort: null, permissionMode: null });
  const [models, setModels] = useState<ModelList>(noModels);
  const modelChips = useMemo(() => ({ models, values: { agentSearch: settings.agentSearch }, set: (key: 'agentSearch', value: unknown) => post({ type: 'settings-change', key, value }) }), [models, settings.agentSearch]);
  const compact = useMemo(() => ({ views: compactViews, global: settings.autoCompactWindow, set: (sessionId: string, value: CompactWindow | null) => post({ type: 'compact-window', sessionId, value }), setDefault: (value: CompactWindow) => post({ type: 'settings-change', key: 'autoCompactWindow', value }) }), [compactViews, settings.autoCompactWindow]);
  const [asks, setAsks] = useState<Record<string, Ask>>({});
  const [gitFolders, setGitFolders] = useState<Record<string, boolean>>({});
  const [folderViews, setFolderViews] = useState<Record<string, FolderView>>({});
  const [projectSettings, setProjectSettings] = useState<Record<string, ProjectSettings>>({});
  const [settingsRound, setSettingsRound] = useState(0);
  const [projectDialog, setProjectDialog] = useState<{ project: string; name: string } | null>(null);
  const askFolder = useCallback((folder: string) => post({ type: 'folder-facts', folder }), []);
  const isFolder = useCallback(
    (file: string) =>
      new Promise<boolean>((resolve) => {
        const call = ++calls.current;
        pathKinds.current.set(call, resolve);
        post({ type: 'path-kind', id: call, path: file });
      }),
    [],
  );
  const [recentCommands, setRecentCommands] = useState<Record<string, string[]>>({});
  const askRecent = useCallback((folder: string) => post({ type: 'recent-commands', folder }), []);
  const [closeAsk, setCloseAsk] = useState<{ close(): void } | null>(null);
  const busyWaits = useRef(new Map<number, (busy: boolean) => void>());
  const [menu, setMenu] = useState<{ sessionId: string | null; tabId: string | null; at: { x: number; y: number } } | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [rewindMenu, setRewindMenu] = useState<{ sessionId: string; at: string | null } | null>(null);
  const [rewindTargets, setRewindTargets] = useState<{ sessionId: string; targets: RewindTarget[] } | null>(null);
  const [rewindError, setRewindError] = useState<string | null>(null);
  const [upToEdit, setUpToEdit] = useState<string | null>(null);
  const [infoWords, setInfoWords] = useState<{ sessionId: string; words: WordCounts | string } | null>(null);
  const [deleting, setDeleting] = useState<{ id: number; sessionIds: string[]; plan: DeletePlan | null } | null>(null);
  const [moving, setMoving] = useState<{ sessionId: string; folder: string | null } | null>(null);
  const [stopAsk, setStopAsk] = useState<string | null>(null);
  const [presets, setPresets] = useState<WindowPreset[]>([]);
  const [ownPreset, setOwnPreset] = useState<string | null>(null);
  const receivePresets = (list: WindowPreset[]): void => {
    setPresets(list);
    if (mainUi) bridge()?.presetIcons?.(Object.fromEntries(list.map((preset) => [preset.id, preset.icon])));
  };
  const receiveWindows = (list: WindowInfo[]): void => {
    setOwnPreset(list.find((info) => info.id === windowId)?.preset ?? null);
    if (mainUi) bridge()?.windows?.(list);
  };
  const [savingWindow, setSavingWindow] = useState(false);
  const [shortcutFor, setShortcutFor] = useState<WindowPreset | null>(null);
  const closeWindowNow = useRef<() => void>(() => {});
  const presetWaits = useRef(new Map<number, (preset: { id: string; name: string } | null) => void>());
  const [infoSize, setInfoSize] = useState<{ id: number; sessionId: string; size: number | 'unknown' | null } | null>(null);
  const deleteCalls = useRef(0);
  const actionResults = useRef(new Map<number, (error: string | null) => void>());
  const pathKinds = useRef(new Map<number, (folder: boolean) => void>());
  const attachWaits = useRef(new Map<number, (answer: Attached) => void>());
  const calls = useRef(0);
  const [fileMenu, setFileMenu] = useState<(FileMenuTarget & { at: { x: number; y: number } }) | null>(null);
  const [pathMenu, setPathMenu] = useState<{ path: string; line: number | null; sessionId: string | null; at: { x: number; y: number }; folder: boolean; extra: MenuEntry[][] } | null>(null);
  const renameResults = useRef(new Map<string, (error: string | null) => void>());
  function renameSession(id: string, name: string): Promise<string | null> {
    return new Promise((resolve) => {
      renameResults.current.set(id, resolve);
      post({ type: 'session-rename', sessionId: id, name });
    });
  }
  const now = useNow();
  const [sessions, receiveSessions] = useListedSessions();
  const devices = useDevices(post);
  const deviceName = useRef<(device: string) => string>(() => 'The other PC');
  deviceName.current = (device) => devices.state.view?.devices.find((item) => item.deviceId === device)?.name ?? 'The other PC';
  const deliverPeer = useRef<(message: ServerMessage) => void>(() => {});
  const tellNow = useRef<(session: string | null, text: string) => void>(() => {});
  const postNow = useRef(post);
  postNow.current = post;
  const warmNow = useRef<() => KeepWarmView>(() => pendingView(null, Date.now(), settings.keepWarmHours, settings.keepWarmMinutes));
  warmNow.current = () => pendingView(Date.now(), Date.now(), settings.keepWarmHours, settings.keepWarmMinutes);
  const [unityFork, setUnityFork] = useState<{ device: string; message: ClientMessage } | null>(null);
  const [projectJoins, setProjectJoins] = useState<ProjectJoin[]>([]);
  const ownProjects = useMemo(() => projectsOf(sessions.values()), [sessions]);
  const awayProjects = useMemo(() => peerProjects(devices.state), [devices.state]);
  const [peerWishes, setPeerWishes] = useState<readonly Wish[]>([]);
  const peerCommands = useMemo(
    () =>
      createPeerCommands({
        post: (message) => postNow.current(message),
        deliver: (message) => (message.type === 'notice' ? tellNow.current(message.sessionId, message.text) : deliverPeer.current(message)),
        tell: (session, text) => tellNow.current(session, text),
        forked: (device, session, newTab) => postNow.current({ type: 'open-remote', device, view: 'session', session, newTab }),
        unity: (message, device) => setUnityFork({ device, message }),
        nextId: () => ++calls.current,
        nameOf: (device) => deviceName.current(device),
        warm: () => warmNow.current(),
        changed: setPeerWishes,
      }),
    [],
  );
  useEffect(() => () => peerCommands.close(), [peerCommands]);
  useEffect(() => peerCommands.settle(devices.state), [peerCommands, devices.state]);
  const peerState = useMemo(() => withWishes(devices.state, peerWishes), [devices.state, peerWishes]);
  const olderPeers = useMemo(() => olderDevices(devices.state), [devices.state]);
  const homes = useRef<ProjectHomes>(new Map());
  homes.current = useMemo(() => homesOf(awayProjects, ownProjects, projectJoins, homes.current), [awayProjects, ownProjects, projectJoins]);
  const peers: PeerPart = useMemo(() => peerPart(peerState, 'all', homes.current, olderPeers), [peerState, homes.current, olderPeers]);
  const sidebarPeers: PeerPart = useMemo(() => (settings.sessionDevices === 'all' ? peers : { ...peerPart(peerState, 'this') }), [peers, peerState, settings.sessionDevices]);
  const known = useMemo(() => withPeers({ sessions, states, marks, keepGoing, keepWarm }, peers), [sessions, states, marks, keepGoing, keepWarm, peers]);
  const listed = useMemo(() => (sidebarPeers === peers ? known : withPeers({ sessions, states, marks, keepGoing, keepWarm }, sidebarPeers)), [known, peers, sidebarPeers, sessions, states, marks, keepGoing, keepWarm]);
  const knownNow = useRef(known);
  knownNow.current = known;
  for (const id of needsSince.current.keys()) if (listed.states[id]?.state !== 'needs-you') needsSince.current.delete(id);
  for (const [id, state] of Object.entries(listed.states)) if (state.state === 'needs-you' && !needsSince.current.has(id)) needsSince.current.set(id, Date.now());
  const otherSessions = peers.sessions.length > 0;
  const receiveDevices = devices.receive;
  const devicePlaces = useDevicePlaces(post, peers.devices);
  const receivePlaces = devicePlaces.receive;
  const settingsCopy = useSettingsCopy(post);
  const receiveSettingsCopy = settingsCopy.receive;
  const phoneFiles = usePhoneFiles(post);
  const receivePhoneFiles = phoneFiles.receive;
  const [sessionsReady, setSessionsReady] = useState(false);
  const savedNames = useMemo(savedTabNames, []);
  useEffect(() => {
    if (!sessionsReady || tabs === null) return;
    saveTabNames(Object.fromEntries(tabs.tabs.flatMap((tab) => {
      const listed = tab.sessionId === null ? undefined : sessions.get(tab.sessionId);
      return listed === undefined ? [] : [[listed.sessionId, { project: listed.project?.name ?? null, name: listed.name ?? listed.sessionId.slice(0, 8), ...(listed.longName === undefined ? {} : { longName: listed.longName }) }]];
    })));
  }, [sessionsReady, tabs, sessions]);
  const awayPlaceOf = (project: string) => (peers.devices?.away(project) !== true ? undefined : (peers.devices.places(project).find((place) => place.device.online) ?? peers.devices.places(project)[0]));
  const placeKeyOf = (project: string): string => {
    const place = awayPlaceOf(project);
    return place === undefined ? project : peerKey(place.device.id, place.path);
  };
  const projectKeyOf = (id: string): string | null => {
    const place = peers.devices?.placeOf(id) ?? null;
    return place === null ? (known.sessions.get(id)?.project?.path ?? null) : peerKey(place.device.id, place.path);
  };
  const onlineKey = (key: string | null): string | null => {
    const peer = key === null ? null : parsePeerKey(key);
    return peer === null || peers.devices?.others.find((device) => device.id === peer.device)?.online === true ? key : null;
  };
  const menuProject = onlineKey(projectMenu !== null ? placeKeyOf(projectMenu.project) : menu?.sessionId == null ? null : projectKeyOf(menu.sessionId));
  useEffect(() => {
    if (menuProject !== null) post({ type: 'project-settings-load', project: menuProject });
  }, [menuProject]);
  const blocked = useMemo(() => Object.fromEntries([...sessions.values()].flatMap((session) => (session.imported?.resumeFailed == null ? [] : [[session.sessionId, session.imported.resumeFailed]]))), [sessions]);
  useEffect(() => setGuardState(elsewhere, fallbacks, blocked), [elsewhere, fallbacks, blocked]);
  const [mutedUntil, setMuted] = useState<number | null | undefined>(undefined);
  const [unread, setUnread] = useState(0);
  const trayNow = trayState([...listed.sessions.values()], listed.states, needsSince.current);
  const tray = JSON.stringify({ ...trayNow, muted: typeof mutedUntil === 'number', unread, animation: settings.taskbarAnimation });
  const logoDot = trayNow.running > 0 ? settings.taskbarAnimation : null;
  useEffect(() => (mainUi ? bridge()?.setTray?.(JSON.parse(tray) as TrayState) : undefined), [tray]);
  useEffect(() => bridge()?.onOpenSession?.((sessionId) => post({ type: 'open-session', sessionId, front: true })), []);
  const shellAsks = useRef<ClientMessage[]>([]);
  const askServer = (message: ClientMessage): void => {
    if (socket.current?.readyState === WebSocket.OPEN && loaded.current) post(message);
    else shellAsks.current.push(message);
  };
  useEffect(() => bridge()?.onOpenPreset?.((preset) => askServer({ type: 'window-preset', preset })), []);
  useEffect(() => bridge()?.onNewWindow?.(() => askServer({ type: 'window-new' })), []);
  useEffect(() => bridge()?.onCloseWindow?.((target) => (target === null ? closeWindowNow.current() : askServer({ type: 'window-close', window: target }))), []);
  useEffect(() => bridge()?.onTitleBarPress?.(closeAllPopups), []);
  const [extensions, setExtensions] = useState(noExtensions);
  const [problems, setProblems] = useState<string[]>([]);
  const socket = useRef<WebSocket | null>(null);
  const peerData = useMemo(() => createPeerData((message) => post(message), (device) => deviceName.current(device)), []);
  const link = useMemo(() => withPeerData(createExtensionLink((message) => post(message)), peerData), []);
  const inSight = useInSight();
  const reached = JSON.stringify(inSight ? (peers.devices?.others ?? []).flatMap((device) => (device.online ? [device.id] : [])) : []);
  useEffect(() => link.reach(JSON.parse(reached) as string[]), [link, reached]);
  const chatLink = useMemo(() => createChatLink((message) => post(message)), []);
  const cardHandlers = useRef<CardHandlers | null>(null);
  const draftChanged = useRef<(owner: string) => void>(() => {});
  const drafts = useMemo(() => createDraftLink((message) => post(message), (owner) => draftChanged.current(owner)), []);
  const activeTab = tabs?.tabs.find((tab) => tab.id === tabs.active);
  const layout = useMemo(() => (tabs === null ? null : withActive(layoutOf(tabs), tabs.active)), [tabs]);
  const split = layout?.kind === 'split';
  const merged = split && settings.mergeTopBar;
  const windowWidth = useInnerWidth();
  const mainLeast = split && layout !== null ? Math.max(narrowestMain, minSize(layout, 'row')) : narrowestMain;
  const sidebarRoom = sidebarFits(windowWidth, mainLeast);
  const sidebarInPlace = !rail.sidebarHidden && sidebarRoom;
  useEffect(() => {
    if (sidebarRoom) setSidebarOverlay(false);
  }, [sidebarRoom]);
  const focusGroup = layout === null || tabs === null ? undefined : groupOf(layout, tabs.active);
  const groupStates = useMemo(() => {
    const byId = new Map((tabs?.tabs ?? []).map((tab) => [tab.id, tab]));
    return new Map((layout === null ? [] : groupsOf(layout)).map((group) => [group.id, { tabs: group.tabs.flatMap((id) => byId.get(id) ?? []), active: group.active, closed: tabs?.closed ?? [] }]));
  }, [tabs, layout]);
  const sessionId = activeTab?.sessionId ?? null;
  const onSettingsPage = activeTab?.page?.id === settingsPage;
  useEffect(() => {
    if (!onSettingsPage) return;
    const read = bridge()?.autostart?.();
    if (read === undefined) setAutostart(null);
    else read.then(setAutostart, () => setAutostart(null));
  }, [onSettingsPage]);
  const [jump, setJump] = useState<{ sessionId: string; at: string } | null>(null);
  const [finding, setFinding] = useState<{ sessionId: string; query: string; id: number } | null>(null);
  const keyRows = useMemo(() => [...keyMap, ...commandRows(extensions.commands)], [extensions]);
  const runCommand = useCallback((name: string) => void extensions.runCommand(name, sessionId === null ? {} : { sessionId }), [extensions, sessionId]);

  const [connection, setConnection] = useState(0);
  const [generation, setGeneration] = useState(0);
  const [reconnecting, setReconnecting] = useState(false);
  const peerChannel = usePeerChannel(post, (device) => deviceName.current(device), !reconnecting);
  const [remoteEnded, setRemoteEnded] = useState(false);
  const [shutdown, setShutdown] = useState<ShutdownState | null>(null);
  const loaded = useRef(false);
  const socketFailures = useRef(0);

  useEffect(() => {
    const ws = new WebSocket(socketUrl(location, windowId));
    let left = false;
    const ended = (): void => {
      setRemoteEnded(true);
      frameLink?.ended();
      phoneApp()?.reenter();
    };
    ws.onclose = (event) => {
      if (left) return;
      failPending();
      const close = remote === null ? { failures: 0, next: 'later' as const } : remoteSocketClose(event.code, socketFailures.current);
      socketFailures.current = close.failures;
      if (close.next === 'ended') return ended();
      setReconnecting(true);
      const again = (): void => void setTimeout(() => setConnection((count) => count + 1), close.next === 'now' ? 0 : reconnectMs);
      if (close.next !== 'check') return again();
      void fetch('/', { method: 'HEAD', cache: 'no-store' })
        .then(
          (response) => response.status,
          () => null,
        )
        .then((status) => {
          if (left) return;
          if (checkEnds(status)) ended();
          else again();
        });
    };
    const receive = (message: ServerMessage): void => {
      if (message.type === 'snapshot') {
        if (loaded.current) {
          setGeneration((count) => count + 1);
          link.resync();
          peerData.resync();
          chatLink.resync();
          drafts.resync();
          if (remote !== null)
            void hasNewPage().then((changed) => {
              if (!changed) return;
              saveDrafts();
              setTimeout(() => location.reload(), newPageMs);
            });
        }
        setReconnecting(false);
        setSessionsReady(message.sessionsReady !== false);
        setSpellCheck(message.spellCheck);
        setSettingsNotice(message.settingsNotice);
        switching.current = { count: 0, active: '', server: null };
        setTabs(message.tabs);
        setEngines(message.engines);
        setCuts(message.cuts);
        setQueues(message.queues);
        setSends([]);
        setShells(message.shells ?? {});
        setEngineCommands(message.commands);
        setFolderCommands(message.folderCommands ?? {});
        setStates(message.states);
        setElsewhere(message.elsewhere);
        setShutdown(message.shutdown);
        setProjectViews(message.projectViews);
        setProjectGroups(message.projectGroups ?? []);
        setProjectJoins(message.projectJoins ?? []);
        setMarks(message.marks);
        setKeepGoing(message.keepGoing ?? {});
        setAdminMode(message.adminMode ?? {});
        setKeepWarm(message.keepWarm ?? {});
        setRemoteControl(message.remoteControl ?? {});
        setSideChats({});
        setEngineDefaults(message.engineDefaults);
        setModels(message.models ?? noModels);
        setAsks(message.asks);
        if (message.presets !== undefined) receivePresets(message.presets);
        if (message.windows !== undefined) receiveWindows(message.windows);
        for (const asked of shellAsks.current.splice(0)) ws.send(JSON.stringify(asked));
        if (!loaded.current) {
          loaded.current = true;
          const report = (problem: string): void => setProblems((current) => (current.includes(problem) ? current : [...current, problem]));
          const onDevice = (id: string, { device }: { device?: string | null }): string => (device == null ? id : peerKey(device, id));
          const openSession: UiApi['openSession'] = (id, options = {}) => {
            const to = options.at === undefined ? undefined : jumpOf(options.at);
            if (!openKnown(id, options.newTab, to !== undefined && 'target' in to ? to.target : undefined)) return;
            if (to !== undefined && 'find' in to) setFinding({ sessionId: id, query: to.find, id: Date.now() });
          };
          void loadExtensions(entries, { off: message.extensionsOff, link, peerData, setMuted, openPage: (id, options = {}) => post({ type: 'tab-page', page: { id, ...(options.state === undefined ? {} : { state: options.state }) }, ...(options.newTab === undefined ? {} : { newTab: options.newTab }) }), openTerminalTab: (folder, options = {}) => post({ type: 'terminal-open', folder, ...(options.newTab === undefined ? {} : { newTab: options.newTab }) }), openSession: (id, options = {}) => openSession(onDevice(id, options), options), openSessionMenu: (id, at, on = {}) => setMenu({ sessionId: resolveSession(onDevice(id, on)), tabId: null, at }), openRemote: (device, session) => post(session === null ? { type: 'open-remote', device, view: 'window' } : { type: 'open-remote', device, view: 'session', session }), openRemoteSession: (device, session) => post({ type: 'open-remote', device, view: 'session', session }), openRemotePage: (device, page, folder) => post({ type: 'open-remote', device, view: 'page', page, folder }), openNewSessionPage: (options = {}) => post({ type: 'tab-new-session', ...options }), notice: (text, actions, until) => noticeOwner.current !== null && notice(noticeOwner.current, text, actions, until), settings: settingsLink, openSettings: (section) => post({ type: 'tab-page', page: { id: settingsPage, state: { section } } }), showRail, send: (id, text) =>
            new Promise((resolve) => {
              const call = ++calls.current;
              actionResults.current.set(call, resolve);
              post({ type: 'session-send', id: call, sessionId: id, text });
            }), openRewind: (id, prompt) => openRewind(id, prompt), openPane, closePane, paneOf, openPath: (file, options = {}) => runPath(options.editor === true ? 'open-in-editor' : 'open', file, options.line ?? null), showInExplorer: (file) => runPath('show-in-explorer', file, null), runDialog: (kind, options = {}) => post({ type: 'dialog-run', kind, sessionId: options.sessionId ?? null, ...(options.server === undefined ? {} : { server: options.server }) }), fork: (id, options = {}) => post({ type: 'fork', source: id, start: options.start ?? { kind: 'end' }, tab: options.tab ?? 'here', ...(options.title === undefined ? {} : { title: options.title }), ...(options.prompt === undefined ? {} : { prompt: options.prompt }) }), renameSession, attachMention: (id, file) => {
                saveDrafts();
                post({ type: 'attach-mention', sessionId: id, path: file });
              }, openPathMenu: (file, options = {}) => openPathMenu(file, options), runAway, report }).then(setExtensions);
        }
      }
      if (message.type === 'tabs') {
        const own = switching.current;
        if (own.count > 0) own.server = message.tabs;
        setTabs(own.count > 0 && message.tabs.tabs.some((tab) => tab.id === own.active) ? { ...message.tabs, active: own.active } : message.tabs);
      }
      if (message.type === 'tab-activated') {
        const own = switching.current;
        own.count = Math.max(0, own.count - 1);
        if (own.count === 0 && own.server !== null) setTabs(own.server);
        if (own.count === 0) own.server = null;
      }
      if (message.type === 'sessions-ready') setSessionsReady(true);
      if (message.type === 'windows') receiveWindows(message.windows);
      if (message.type === 'window-front' && mainUi) bridge()?.frontWindow?.(message.window);
      if (message.type === 'explorer-show') bridge()?.showInExplorer?.(message.request);
      if (message.type === 'presets') receivePresets(message.presets);
      if (message.type === 'preset-saved') {
        presetWaits.current.get(message.id)?.(message.preset);
        presetWaits.current.delete(message.id);
      }
      if (message.type === 'shutdown') {
        setShutdown(message.state);
        if (message.state !== null && mainUi) bridge()?.showWindow?.();
      }
      if (message.type === 'elsewhere')
        setElsewhere((current) => {
          const { [message.sessionId]: _, ...rest } = current;
          return message.info === null ? rest : { ...rest, [message.sessionId]: message.info };
        });
      if (message.type === 'session-state') setStates((current) => ({ ...current, [message.sessionId]: message.state }));
      if (message.type === 'states') setStates(message.states);
      if (message.type === 'project-views') setProjectViews(message.views);
      if (message.type === 'session-removed') setMoving((current) => (current?.sessionId === message.sessionId ? null : current));
      if (message.type === 'session-removed') chatLink.forget(message.sessionId);
      if (message.type === 'project-groups') setProjectGroups(message.groups);
      if (message.type === 'project-joins') setProjectJoins(message.joins);
      if (message.type === 'marks') setMarks(message.marks);
      if (message.type === 'keep-going') setKeepGoing(message.sessions);
      if (message.type === 'admin-mode') setAdminMode(message.sessions);
      if (message.type === 'keep-warm') setKeepWarm(message.sessions);
      if (message.type === 'remote-control') setRemoteControl(message.sessions);
      if (message.type === 'compact-window') setCompactViews((current) => ({ ...current, [message.sessionId]: message.view }));
      if (message.type === 'side-chat') {
        sideChatUpdate(message.sessionId, message.chat);
        setSideChats((current) => ({ ...current, [message.sessionId]: message.chat }));
      }
      if (message.type === 'keep-warm-list') setWarmList(message.sessions);
      if (message.type === 'session-words') setInfoWords({ sessionId: message.sessionId, words: message.words });
      if (message.type === 'notice') notice(message.sessionId, message.text);
      if (message.type === 'delete-plan') {
        setDeleting((current) => (current?.id === message.id ? { ...current, plan: message.plan } : current));
        setInfoSize((current) => (current?.id === message.id ? { ...current, size: parsePeerKey(current.sessionId) !== null && message.plan.sessions.every((item) => item.refused !== null && item.files.length === 0) ? 'unknown' : message.plan.size } : current));
      }
      if (message.type === 'delete-result') {
        setDeleting(null);
        const { moved, kept, size } = message.result;
        const away = parsePeerKey(moved[0] ?? kept[0]?.sessionId ?? '')?.device;
        const text = [moved.length === 0 ? '' : `Moved ${moved.length} ${moved.length === 1 ? 'Session' : 'Sessions'} (${formatSize(size)}) to the Recycle Bin${away === undefined ? '' : ` of ${deviceName.current(away)}`}.`, ...kept.map((item) => `${item.reason.endsWith(canStillRun) ? '' : 'Kept '}${knownNow.current.sessions.get(item.sessionId)?.name ?? rawId(item.sessionId).slice(0, 8)}: ${item.reason}`)].filter(Boolean).join(' ');
        if (away !== undefined && text !== '') tellNow.current(null, text);
        else if (noticeOwner.current !== null && text !== '') notice(noticeOwner.current, text);
      }
      if (message.type === 'rewind-targets') setRewindTargets({ sessionId: message.sessionId, targets: message.targets });
      if (message.type === 'rewind-result') {
        if (message.edit === true) {
          if (message.error !== null) notice(message.sessionId, message.error);
        } else {
          if (message.error === null) setRewindMenu(null);
          setRewindError(message.error);
        }
      }
      if (message.type === 'folder-facts') {
        setGitFolders((current) => ({ ...current, [message.folder]: message.git }));
        setFolderViews((current) => ({ ...current, [message.folder]: { worktrees: message.worktrees, start: message.start.startCommand, defaults: message.defaults } }));
      }
      if (message.type === 'project-settings') {
        setProjectSettings((current) => ({ ...current, [message.project]: message.settings }));
        setSettingsRound((count) => count + 1);
      }
      if (message.type === 'start-command-result') tellNow.current(null, message.text);
      if (message.type === 'recent-commands') setRecentCommands((current) => ({ ...current, [message.folder]: message.commands }));
      if (message.type === 'terminal-busy') {
        busyWaits.current.get(message.id)?.(message.busy);
        busyWaits.current.delete(message.id);
      }
      if (message.type === 'ask') {
        const { tab: tabId, ask } = message;
        setAsks((current) => (ask === null ? Object.fromEntries(Object.entries(current).filter(([key]) => key !== tabId)) : { ...current, [tabId]: ask }));
      }
      if (message.type === 'session-rename-result') {
        renameResults.current.get(message.sessionId)?.(message.error);
        renameResults.current.delete(message.sessionId);
      }
      if (message.type === 'attached') {
        attachWaits.current.get(message.id)?.({ part: message.part, error: message.error });
        attachWaits.current.delete(message.id);
      }
      if (message.type === 'command-definition') definitions.reply(message.id, message.file);
      if (message.type === 'path-kind') {
        pathKinds.current.get(message.id)?.(message.folder);
        pathKinds.current.delete(message.id);
      }
      if (message.type === 'session-action-result') {
        actionResults.current.get(message.id)?.(message.error);
        actionResults.current.delete(message.id);
      }
      if (message.type === 'open-at') setJump({ sessionId: message.sessionId, at: message.at });
      if (message.type === 'cuts') setCuts(message.cuts);
      if (message.type === 'commands') {
        const { commands, folder } = message;
        setEngineCommands(commands);
        if (folder !== undefined) setFolderCommands((current) => ({ ...current, [folder]: commands }));
      }
      if (message.type === 'models') setModels(message.models);
      if (message.type === 'prompt-search') setPromptSearch({ key: `${message.sessionId ?? ''}|${message.project ?? ''}`, entries: message.entries, more: message.more === true });
      if (message.type === 'prompt-history') setPromptHistory({ key: `${message.sessionId ?? ''}|${message.project ?? ''}`, entries: message.entries });
      if (message.type === 'mentions') setMentionList({ key: `${message.sessionId ?? ''}|${message.folder ?? ''}`, items: message.items });
      if (message.type === 'session-facts') setFacts((current) => ({ ...current, [message.sessionId]: { launch: message.launch, context: message.context } }));
      if (message.type === 'session-launch') {
        setFacts((current) => {
          const known = current[message.sessionId];
          return known === undefined ? current : { ...current, [message.sessionId]: { ...known, launch: message.launch } };
        });
      }
      if (message.type === 'queue') setQueues((current) => ({ ...current, [message.sessionId]: message.rows }));
      if (message.type === 'queue') setSends((current) => (current.some((send) => message.rows.some((row) => row.uuid === send.row.id)) ? current.filter((send) => !message.rows.some((row) => row.uuid === send.row.id)) : current));
      if (message.type === 'draft' && message.load !== true && draftText(message.draft.parts).trim() !== '') setSends((current) => (current.some((send) => ownsSend(send, message.owner)) ? current.filter((send) => !ownsSend(send, message.owner)) : current));
      if (message.type === 'shells') setShells((current) => ({ ...current, [message.sessionId]: message.rows }));
      if (message.type === 'engine') {
        const { sessionId: id, engine } = message;
        setEngines((current) => (engine === null ? Object.fromEntries(Object.entries(current).filter(([key]) => key !== id)) : { ...current, [id]: engine }));
      }
      if (message.type === 'settings-notice') setSettingsNotice(message.notice);
      if (message.type === 'snapshot') setStatusLayout(message.statusLine);
      if (message.type === 'snapshot' || message.type === 'settings') {
        extensionValues.current = message.settings.extensionSettings;
        setSettings(message.settings);
        setSettingsPicked(message.settingsPicked);
      }
      if (message.type === 'snapshot' || message.type === 'builds') setBuilds(message.builds);
      if (message.type === 'snapshot') setTerminals(message.terminals);
      if (message.type === 'snapshot') setEngineFacts(message.engineFacts);
      if (message.type === 'snapshot') setRiderFound(message.riderFound);
      if (message.type === 'engine-facts') setEngineFacts(message.facts);
      if (message.type === 'account') setAccount(message.account);
      if (message.type === 'terminal-show') setTerminalShow((current) => ({ id: message.id, n: (current?.n ?? 0) + 1 }));
      if (message.type === 'sign-in-end') {
        setSignIns((current) => Object.fromEntries(Object.entries(current).flatMap(([key, item]) => (item.state !== 'running' ? [[key, item]] : message.ok ? [[key, { ...item, state: 'done' as const }]] : []))));
        if (message.ok) setSignInRound((count) => count + 1);
      }
      if (message.type === 'snapshot') setFallbacks(message.fallbacks);
      if (message.type === 'fallbacks') setFallbacks(message.fallbacks);
      if (message.type === 'snapshot' || message.type === 'rail') {
        setRail(message.rail);
        keepRail(message.rail);
      }
      if (message.type === 'snapshot') setPanes(message.panes ?? {});
      if (message.type === 'pane') setPanes((current) => ({ ...current, [message.sessionId]: message.state }));
      if (message.type === 'terminals') {
        setTerminals(message.terminals);
        terminalOutputs.keep(new Set(message.terminals.terminals.map((terminal) => terminal.id)));
      }
      if (message.type === 'terminal-output') terminalOutputs.add(message.id, message.data, message.replay);
      if (message.type === 'status-line') setStatusLayout(message.layout);
      if (message.type === 'spell-check') setSpellCheck(message.on);
      if (message.type === 'snapshot' || message.type === 'zoom') {
        bridge()?.setZoom(zoomFactor(message.zoom));
        if (bridge() !== undefined) setWheelZoom(zoomFactor(message.zoom));
        if (message.type === 'zoom' && message.zoom !== windowZoom.current) showZoomBadge(message.zoom, null);
        windowZoom.current = message.zoom;
      }
      receiveSessions(message);
      remoteTabs.receive(message);
      receivePlaces(message);
      receiveRemote(message, (text) => noticeOwner.current !== null && notice(noticeOwner.current, text));
      receiveDevices(message);
      peerCommands.receive(message);
      peerChannel.receive(message);
      receiveSettingsCopy(message);
      receivePhoneFiles(message);
      link.receive(message);
      peerData.receive(message);
      chatLink.receive(message);
      drafts.receive(message);
    };
    const stopOwnView = ownView?.listen(receive);
    deliverPeer.current = receive;
    ws.onmessage = (event) => {
      const message = JSON.parse(String(event.data)) as ServerMessage;
      receive(ownView?.incoming(message) ?? message);
    };
    let windowShown: boolean | null = null;
    const shown = (): void => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'window-shown', shown: windowShown ?? document.visibilityState === 'visible' } satisfies ClientMessage));
    };
    const stopShown = bridge()?.onShown?.((value) => {
      windowShown = value;
      shown();
    });
    let focused = document.hasFocus();
    let away = false;
    let input = 0;
    let sentInput = 0;
    const view = (): void => {
      sentInput = input;
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'window-view', focused, away, input } satisfies ClientMessage));
    };
    const onInput = (): void => {
      input = Date.now();
      if (input - sentInput >= inputReportMs) view();
    };
    const focus = (): void => {
      focused = true;
      view();
    };
    const blur = (): void => {
      focused = false;
      view();
    };
    const stopAway = bridge()?.onAway?.((value) => {
      away = value;
      view();
    });
    ws.onopen = () => {
      socketFailures.current = 0;
      shown();
      view();
    };
    document.addEventListener('visibilitychange', shown);
    window.addEventListener('focus', focus);
    window.addEventListener('blur', blur);
    for (const kind of inputKinds) window.addEventListener(kind, onInput, { capture: true, passive: true });
    socket.current = ws;
    return () => {
      left = true;
      document.removeEventListener('visibilitychange', shown);
      window.removeEventListener('focus', focus);
      window.removeEventListener('blur', blur);
      for (const kind of inputKinds) window.removeEventListener(kind, onInput, { capture: true });
      stopAway?.();
      stopShown?.();
      stopOwnView?.();
      ws.close();
    };
  }, [entries, link, chatLink, drafts, receiveSessions, receiveDevices, receiveSettingsCopy, receivePhoneFiles, connection, terminalOutputs]);

  useEffect(() => {
    focusPrompt();
    const afterPress = setTimeout(focusPromptBack, 0);
    return () => clearTimeout(afterPress);
  }, [tabs?.active, sessionId, activeTab?.page?.id]);

  useEffect(() => {
    const typedNowhere = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.target !== document.body || !typing(event) || event.key === ' ' || popupCount() > 0 || document.getSelection()?.isCollapsed === false || document.querySelector('[aria-modal="true"]') !== null) return;
      focusPrompt();
    };
    window.addEventListener('keydown', typedNowhere);
    return () => window.removeEventListener('keydown', typedNowhere);
  }, []);

  const busyBefore = useRef<readonly string[]>([]);
  useEffect(() => {
    const busy = Object.keys(engines).filter((id) => engines[id]?.state === 'running');
    const ended = busyBefore.current.filter((id) => !busy.includes(id));
    busyBefore.current = busy;
    if (ended.length > 0) setSends((current) => withoutEnded(current, ended, (id) => tabs?.tabs.find((tab) => tab.id === id)?.sessionId ?? null));
  }, [engines]);

  const turnRuns = sessionId !== null && engines[sessionId]?.state === 'running';
  const newSessionFolder = activeTab?.page?.id === 'new-session' ? (NewSessionState.safeParse(activeTab.page.state ?? {}).data?.folder ?? null) : null;
  const newSessionTab = activeTab !== undefined && tabKind(activeTab) === 'new-session';
  const historyFor = newSessionTab ? { sessionId: null, project: newSessionFolder } : { sessionId, project: null };
  const historyKey = `${historyFor.sessionId ?? ''}|${historyFor.project ?? ''}`;
  useEffect(() => {
    if (newSessionTab || historyFor.sessionId !== null || historyFor.project !== null) post({ type: 'prompt-history', ...historyFor });
  }, [historyKey, newSessionTab, turnRuns, generation, queues[sessionId ?? '']?.length, settings.devices.promptsFromDevices]);
  usePrefetch(tabs?.tabs ?? [], (id) => {
    if (parsePeerKey(id) !== null) return;
    chatLink.prefetch(id);
    if (facts[id] === undefined) post({ type: 'session-facts', sessionId: id });
  });
  const factsMissing = sessionId !== null && facts[sessionId] === undefined;
  useEffect(() => {
    if (sessionId !== null && (!turnRuns || factsMissing)) post({ type: 'session-facts', sessionId });
  }, [sessionId, turnRuns, generation, factsMissing]);
  const factsAhead = [...new Set((tabs?.tabs ?? []).flatMap((tab) => (tab.page === null && tab.sessionId !== null && facts[tab.sessionId] === undefined && sessions.has(tab.sessionId) ? [tab.sessionId] : [])))].filter((id) => id !== sessionId)[0];
  useEffect(() => {
    if (factsAhead === undefined || factsMissing) return;
    const wait = setTimeout(() => post({ type: 'session-facts', sessionId: factsAhead, ahead: true }), factsAheadMs);
    return () => clearTimeout(wait);
  }, [factsAhead, factsMissing, generation]);

  useEffect(() => {
    if (jump === null || jump.sessionId !== sessionId) return;
    chatLink.jump(jump.sessionId, jump.at);
    setJump(null);
  }, [jump, sessionId, chatLink]);

  function attachOne(owner: string, message: { type: 'attach-path'; path: string } | { type: 'attach-data'; name: string; mime: string; data: string }): Promise<Attached> {
    return new Promise((resolve) => {
      const id = ++calls.current;
      attachWaits.current.set(id, resolve);
      post({ ...message, id, owner });
    });
  }

  const formBack = useRef<(tab: Tab) => boolean>(() => false);
  const formOptions = useRef(new Map<string, FormOptions>());
  const attachFile: AttachFile = (owner, file) => attachOne(owner, { type: 'attach-data', name: file.name, mime: file.mime, data: base64Of(file.data) });
  const formFrame = useFormFrame(tabs, drafts, draftChanged, attachFile, post);

  async function attachAll(owner: string, names: readonly string[], work: ReadonlyArray<Promise<Attached>>): Promise<FilePart[]> {
    const answers = await Promise.all(work.map((one) => one.catch((): Attached => ({ part: null, error: 'the file cannot be read' }))));
    const failed = answers.flatMap((answer, index) => (answer.part === null ? [`${names[index]}: ${answer.error ?? 'unknown error'}`] : []));
    if (failed.length > 0) notice(owner, `Not attached: ${failed.slice(0, 3).join('; ')}${failed.length > 3 ? `; and ${failed.length - 3} more` : ''}.`);
    return answers.flatMap((answer) => (answer.part === null ? [] : [answer.part]));
  }

  const attacher: Attacher = {
    files: (owner, files) =>
      attachAll(
        owner,
        files.map((file) => file.name),
        files.map(async (file) => {
          const at = bridge()?.pathOf?.(file) ?? null;
          if (at !== null) return attachOne(owner, { type: 'attach-path', path: at });
          return attachOne(owner, { type: 'attach-data', name: file.name === '' ? 'pasted.png' : file.name, mime: file.type === '' ? 'application/octet-stream' : file.type, data: base64Of(await file.arrayBuffer()) });
        }),
      ),
    async pick(owner) {
      const paths = (await bridge()?.pickFiles?.()) ?? [];
      return attachAll(owner, paths.map((at) => at.split(/[\\/]/).at(-1) ?? at), paths.map((at) => attachOne(owner, { type: 'attach-path', path: at })));
    },
  };

  function runPath(action: 'open' | 'open-in-editor' | 'show-in-explorer', file: string, line: number | null): void {
    if (showsKind('path-action')) return post({ type: 'path-action', id: ++calls.current, action, path: file, line });
    const event = window.event;
    const box = document.activeElement?.getBoundingClientRect();
    const at = event instanceof MouseEvent && (event.clientX !== 0 || event.clientY !== 0) ? { x: event.clientX, y: event.clientY } : { x: box?.left ?? 0, y: box?.bottom ?? 0 };
    const session = noticeOwner.current !== null && sessionsNow.current.has(noticeOwner.current) ? noticeOwner.current : null;
    setFileMenu({ path: file, at, image: false, preview: false, sessionId: session, folder: session === null ? null : (sessionsNow.current.get(session)?.folder ?? null) });
  }

  function openPathMenu(file: string, options: PathMenuOptions): void {
    const call = ++calls.current;
    const at = options.at ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    if (options.sessionId != null && parsePeerKey(options.sessionId) !== null) return setPathMenu({ path: file, line: null, sessionId: options.sessionId, at, folder: true, extra: [] });
    pathKinds.current.set(call, (folder) => setPathMenu({ path: file, line: options.line ?? null, sessionId: options.sessionId ?? null, at, folder, extra: options.extra ?? [] }));
    post({ type: 'path-kind', id: call, path: file });
  }

  function failPending(): void {
    const error = 'The engine server is not connected. Try again.';
    for (const done of [...actionResults.current.values(), ...renameResults.current.values()]) done(error);
    for (const done of attachWaits.current.values()) done({ part: null, error: 'the engine server is not connected' });
    actionResults.current.clear();
    renameResults.current.clear();
    attachWaits.current.clear();
    pathKinds.current.clear();
    busyWaits.current.clear();
    link.fail(error);
    peerData.lost();
    remoteTabs.fail();
    peerCommands.fail(error);
    setDeleting(null);
    setInfo(null);
    setProjectDialog(null);
    setRewindError(error);
  }

  function post(message: ClientMessage): void {
    if (toPeer(message)) return;
    if (ownView === null) postToHost(message);
    else ownView.intercept(message).forEach(postToHost);
  }

  function postToHost(message: ClientMessage): void {
    if (frameLink?.intercept(message) === true) return;
    if (message.type === 'history' && message.to === 'back' && message.tab === undefined && activeTab !== undefined && formBack.current(activeTab)) return;
    if (leaves.has(message.type)) saveDrafts();
    const shown = message.type === 'open-session' ? activeTab?.page === null && activeTab.sessionId === message.sessionId : message.type === 'tab-page' && activeTab?.page?.id === message.page?.id;
    if (opens(message) && !shown && ['keydown', 'input', 'click'].includes(window.event?.type ?? '')) holdKeys();
    const front = (message.type === 'open-session' || message.type === 'tab-page') && Date.now() < fronting.until;
    if (front) fronting.until = 0;
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify(front ? { ...message, front: true } : message));
    else queueMicrotask(failPending);
  }

  function resolveSession(id: string): string {
    const { sessions: all } = knownNow.current;
    return all.has(id) ? id : ([...all.keys()].find((key) => parsePeerKey(key)?.sessionId === id) ?? id);
  }

  function openKnown(id: string, newTab: boolean | undefined, at: string | undefined): boolean {
    const session = resolveSession(id);
    if ((remote === null || remote.view === 'window') && !knownNow.current.sessions.has(session) && !mayBeNew.current(session)) {
      tellNow.current(null, `No PC of yours has the Session ${rawId(session).slice(0, 8)} in its list.`);
      return false;
    }
    postNow.current({ type: 'open-session', sessionId: session, newTab, at });
    return parsePeerKey(session) === null;
  }

  function runAway(command: string, session: string): boolean {
    const peer = parsePeerKey(session);
    const page = command.split('.')[0] ?? '';
    if (peer === null || !placePages.has(page)) return false;
    postNow.current({ type: 'open-remote', device: peer.device, view: 'page', page, session: peer.sessionId, ...(command === gitLocalChanges ? { at: 'changes' } : {}) });
    return true;
  }

  function toPeer(message: ClientMessage): boolean {
    const peer = message.type === 'open-session' ? parsePeerKey(message.sessionId) : null;
    if (message.type !== 'open-session') return message.type !== 'peer-send' && peerCommands.take(message);
    if (peer === null) return false;
    post({ type: 'open-remote', device: peer.device, view: 'session', session: peer.sessionId, ...(message.at === undefined ? {} : { at: message.at }), newTab: message.newTab === true });
    return true;
  }

  noticeOwner.current = activeTab === undefined ? null : draftOwner(activeTab);
  const notice = (owner: string, text: string, actions?: readonly NoticeAction[], until?: Promise<unknown>, warm?: true): void => {
    const id = Date.now() + Math.random();
    setNotices((current) => ({ ...current, [owner]: [...(current[owner] ?? []), { id, text, ...(actions === undefined ? {} : { actions }), ...(until === undefined ? {} : { busy: true }), ...(warm === undefined ? {} : { warm }) }].slice(-noticeCap) }));
    void until?.catch(() => {}).finally(() => setNotices((current) => ({ ...current, [owner]: (current[owner] ?? []).map((item) => (item.id === id ? { ...item, busy: false } : item)) })));
  };
  const peerNotices = usePeerNotices();
  tellNow.current = (session, text) => {
    const name = session === null || session === sessionOfTab(activeTab) ? null : (known.sessions.get(session)?.name ?? rawId(session).slice(0, 8));
    const line = name === null ? text : `${name}: ${text}`;
    if (activeTab === undefined || remoteTabOf(activeTab.page) !== null || terminalPageOf(activeTab.page) !== null || [settingsPage, devicesPage, phoneFilesPage].includes(activeTab.page?.id ?? '')) peerNotices.add(line);
    else notice(draftOwner(activeTab), line);
  };
  const noticeDone = (owner: string, id: number): void => setNotices((current) => ({ ...current, [owner]: (current[owner] ?? []).map((item) => (item.id === id ? { id: item.id, text: item.text, ...(item.busy === undefined ? {} : { busy: item.busy }) } : item)) }));
  const noticeGone = (owner: string, id: number): void => setNotices((current) => ({ ...current, [owner]: (current[owner] ?? []).filter((item) => item.id !== id) }));
  const issues = extensions.settingIssues(settings.extensionSettings);
  const extensionNotice = issues.length === 0 ? null : `settings.json has a bad Extension value, so the Extension uses its default. ${issues.join('; ')}`;
  const busy = sessionId !== null && engines[sessionId]?.state === 'running';
  const previewHeight = settings.imagePreviewHeight;
  const sessionsNow = useRef(sessions);
  sessionsNow.current = sessions;
  const mayBeNew = useRef<(id: string) => boolean>(() => true);
  mayBeNew.current = (id) => !sessionsReady || engines[id] !== undefined || tabs?.tabs.some((tab) => tab.sessionId === id) === true;
  const snippets = useMemo<SnippetLook>(
    () => ({ wrap: settings.snippetWrap, numbers: settings.snippetLineNumbers, set: (key, on) => post({ type: 'settings-change', key, value: on }) }),
    [settings.snippetWrap, settings.snippetLineNumbers],
  );
  const fileActions = useMemo<FileActions>(
    () => ({
      previewHeight,
      pathPreviews: settings.pathPreviews,
      resize: (step) => {
        const next = stepPreviewHeight(previewHeight, step);
        if (next !== previewHeight) post({ type: 'settings-change', key: 'imagePreviewHeight', value: next });
      },
      open: (file) => runPath('open', file, null),
      show: (file) => runPath('show-in-explorer', file, null),
      menu: (file, at, kind) => setFileMenu({ path: file, at, ...kind, sessionId, folder: sessionId === null ? null : (sessionsNow.current.get(sessionId)?.folder ?? null) }),
    }),
    [previewHeight, settings.pathPreviews, sessionId],
  );
  const targets: Record<string, (arg: string, owner: string) => void> = {
    'core.help': () => setHelp(true),
    'limits.options': () => sessionId !== null && setLimitNotices((current) => ({ ...current, [sessionId]: { asked: true, waited: current[sessionId]?.waited ?? null } })),
    'prompt.model': (arg) => (arg === '' ? setRowMenu('model') : changeRow({ model: arg })),
    'prompt.effort': (arg, owner) => {
      if (arg === '') return setRowMenu('effort');
      const level = effortLevels.find((item) => item === arg);
      if (level === undefined) return notice(owner, `The effort levels are ${effortLevels.join(', ')}.`);
      changeRow({ effort: level });
    },
    'prompt.fast': (arg) => changeRow({ fastMode: arg === 'on' ? true : arg === 'off' ? false : !(rowValues.fastMode ?? false) }),
    'prompt.plan': (arg) => {
      changeRow({ permissionMode: 'plan' });
      if (arg !== '' && activeTab !== undefined) sendDraft(activeTab, { parts: [{ kind: 'text', text: arg }], cursor: 0 });
    },
    'core.copy': (arg, owner) => {
      const n = Math.max(1, Number.parseInt(arg || '1', 10) || 1);
      const reply = replies.current.at(-n);
      if (reply === undefined) notice(owner, `There is no reply ${n} to copy.`);
      else {
        copyText(reply);
        notice(owner, `Copied the Markdown of reply ${n}.`);
      }
    },
    'settings.open': () => openPage(settingsPage, false),
    'devices.open': () => openPage(devicesPage, false),
    'rail.context': () => showRail('session-rail.context'),
    'rail.mcp': () => showRail('session-rail.mcp'),
    'rail.tasks': () => showRail('session-rail.tasks'),
    'settings.engine': () => post({ type: 'tab-page', page: { id: settingsPage, state: { section: 'engine' } } }),
    ...Object.fromEntries(DialogKind.options.map((kind) => [`dialogs.${kind}`, () => post({ type: 'dialog-run', kind, sessionId: activeTab?.page == null ? sessionId : null })])),
    'tabs.clear': () => post({ type: 'tab-new-session' }),
    'forks.rewind': () => sessionId !== null && openRewind(sessionId, null),
    'tabs.background': () => activeTab !== undefined && post({ type: 'tab-close', tab: activeTab.id }),
    'tabs.exit': (_arg, owner) => {
      const exit = (): void => {
        if (sessionId !== null) post({ type: 'engine-stop', sessionId });
        if (activeTab !== undefined) post({ type: 'tab-close', tab: activeTab.id });
      };
      if (busy) notice(owner, 'A Turn runs. Stop it, stop the Engine, and close the Tab?', [{ label: 'Stop and close', run: exit }]);
      else exit();
    },
    'engines.stop': (_arg, owner) => {
      const stop = (): void => {
        if (sessionId !== null) post({ type: 'engine-stop', sessionId });
      };
      if (busy) notice(owner, 'A Turn runs. Stop it and stop the Engine?', [{ label: 'Stop the Engine', run: stop }]);
      else stop();
    },
    'sidebar.resume': (arg, owner) => {
      if (arg === '') {
        const search = document.querySelector<HTMLInputElement>('[aria-label="Search Sessions"]');
        if (search === null) return notice(owner, 'Not in this build yet: the search box of the Sidebar');
        return search.focus();
      }
      const wanted = arg.toLowerCase();
      const found = [...known.sessions.values()].find((item) => rawId(item.sessionId).startsWith(arg) || item.name?.toLowerCase() === wanted);
      if (found === undefined) notice(owner, `No Session has the ID or name ${arg}.`);
      else post({ type: 'open-session', sessionId: found.sessionId });
    },
    'sessions.keep-going': (arg, owner) => {
      if (sessionId === null) return notice(owner, 'This Tab holds no Session yet.');
      if (arg === '') return notice(owner, keepGoingText(keepGoing[sessionId]));
      if (arg !== 'on' && arg !== 'off') return notice(owner, 'Use /keep-going on, /keep-going off, or /keep-going.');
      post({ type: 'keep-going', sessionId, on: arg === 'on' });
      notice(owner, arg === 'on' ? 'Keep going is on.' : 'Keep going is off.');
    },
    'sessions.admin-mode': (arg, owner) => {
      if (!showsKind('admin-mode')) return notice(owner, 'Only the Harness window on the PC itself can change Admin mode.');
      if (arg === '') return notice(owner, adminText(adminMode[owner], form !== null));
      if (arg !== 'on' && arg !== 'off') return notice(owner, 'Use /admin-mode on, /admin-mode off, or /admin-mode.');
      setAdmin(owner, arg === 'on');
      if (arg === 'off') notice(owner, 'Admin mode is off.');
    },
    'sessions.keep-warm': (arg, owner) => {
      if (arg.trim().toLowerCase() === 'all') return askWarm({ kind: 'dialog' });
      if (sessionId === null) return notice(owner, 'This Tab holds no Session yet.');
      const args = parseKeepWarm(arg);
      if (args === null) return notice(owner, keepWarmForm);
      if (args.action === 'off') {
        post({ type: 'keep-warm', sessionId, on: false });
        return notice(owner, 'Keep warm is off.', undefined, undefined, keepWarm[sessionId] === undefined ? undefined : true);
      }
      if (arg === '' && keepWarm[sessionId] !== undefined) return notice(owner, keepWarmText(keepWarm[sessionId]));
      const hours = (args.ms ?? settings.keepWarmHours * 3_600_000) / 3_600_000;
      const minutes = args.minutes ?? settings.keepWarmMinutes;
      post({ type: 'keep-warm', sessionId, on: true, hours, minutes });
      notice(owner, `Keep warm is on until ${new Date(Date.now() + hours * 3_600_000).toLocaleString([], hours > 20 ? { weekday: 'short', hour: '2-digit', minute: '2-digit' } : { hour: '2-digit', minute: '2-digit' })}, with a ping each ${minutes} minutes while the Session is idle.`, undefined, undefined, true);
    },
    'sessions.remote-control': (arg, owner) => {
      if (sessionId === null) return notice(owner, 'This Tab holds no Session yet.');
      if (remoteControlOn(remoteControl[sessionId])) return post({ type: 'remote-control', sessionId, on: false });
      const name = (arg || sessions.get(sessionId)?.name || '').slice(0, 200);
      post({ type: 'remote-control', sessionId, on: true, ...(name.trim() === '' ? {} : { name }) });
    },
    'sessions.autocompact': (arg, owner) => {
      if (sessionId === null) return notice(owner, 'This Tab holds no Session yet.');
      if (arg === '') return notice(owner, compactFace(compactViews[sessionId], settings.autoCompactWindow).title);
      if (arg.toLowerCase() === 'default') {
        post({ type: 'compact-window', sessionId, value: null });
        return notice(owner, `The Session follows the default Auto-compact window: ${compactLabel(settings.autoCompactWindow)}.`);
      }
      const value = parseCompactWindow(arg);
      if (value === null) return notice(owner, compactForm);
      post({ type: 'compact-window', sessionId, value });
      notice(owner, `The Auto-compact window of this Session is ${compactLabel(value)}.`);
    },
    'sessions.side-chat': (arg, owner) => {
      if (sessionId === null || activeTab === undefined || activeTab.page !== null) return notice(owner, 'This Tab holds no Session yet.');
      showSideChat(activeTab.id);
      if (arg !== '') post({ type: 'side-ask', sessionId, question: arg });
    },
    'sessions.rename': (arg, owner) => {
      if (sessionId === null) return notice(owner, 'This Tab holds no Session yet.');
      if (arg === '') return startRename(sessionId, activeTab?.id ?? null);
      void renameSession(sessionId, arg).then((error) => error !== null && notice(owner, error));
    },
    'sessions.move': (arg, owner) => {
      if (sessionId === null) return notice(owner, 'This Tab holds no Session yet.');
      if (arg === '') return setMoving({ sessionId, folder: null });
      const target = findMoveTarget(arg, projects);
      if ('error' in target) return notice(owner, target.error);
      void moveRequest(sessionId, target.folder, true).then((error) => notice(owner, error ?? `The Session moved to ${target.name === target.folder ? target.folder : `${target.name} (${target.folder})`}.`));
    },
  };
  const formTargets = (tab: Tab, form: NewSessionState): typeof targets => ({
    'sessions.keep-going': (arg, owner) => {
      if (arg === '') return notice(owner, form.keepGoing === true ? goingFace(true, undefined, 0, settings.keepGoingMinutes, true).hover : 'Keep going is off.');
      if (arg !== 'on' && arg !== 'off') return notice(owner, 'Use /keep-going on, /keep-going off, or /keep-going.');
      changeForm(tab, { keepGoing: arg === 'on' });
      notice(owner, arg === 'on' ? 'Keep going starts with this Session.' : 'Keep going is off.');
    },
    'sessions.keep-warm': (arg, owner) => {
      if (arg.trim().toLowerCase() === 'all') return askWarm({ kind: 'dialog' });
      const args = parseKeepWarm(arg);
      if (args === null) return notice(owner, keepWarmForm);
      if (args.action === 'off') {
        changeForm(tab, { keepWarm: undefined });
        return notice(owner, 'Keep warm is off.');
      }
      const picked = arg === '' && form.keepWarm !== undefined ? form.keepWarm : { ...(args.ms === undefined ? {} : { hours: args.ms / 3_600_000 }), ...(args.minutes === undefined ? {} : { minutes: args.minutes }) };
      changeForm(tab, { keepWarm: picked });
      notice(owner, keepWarmPlan(picked.hours ?? settings.keepWarmHours, picked.minutes ?? settings.keepWarmMinutes));
    },
    'sessions.remote-control': (arg, owner) => {
      const name = arg.trim().slice(0, 200);
      changeForm(tab, { remoteControl: form.remoteControl === undefined ? (name === '' ? {} : { name }) : undefined });
      notice(owner, form.remoteControl === undefined ? 'Remote Control starts with this Session.' : 'Remote Control is off.');
    },
    'sessions.autocompact': (arg, owner) => {
      if (arg === '') return notice(owner, compactFace(compactPlan(form.compactWindow), settings.autoCompactWindow).title);
      const value = arg.toLowerCase() === 'default' ? undefined : parseCompactWindow(arg);
      if (value === null) return notice(owner, compactForm);
      changeForm(tab, { compactWindow: value });
      notice(owner, value === undefined ? `The Session follows the default Auto-compact window: ${compactLabel(settings.autoCompactWindow)}.` : `The Auto-compact window of this Session is ${compactLabel(value)}.`);
    },
  });
  function startRename(id: string, tabId: string | null): void {
    if (!guardOf(id)('rename').on) return;
    const row = tabId === null && document.querySelector(`[data-testid="sidebar-list"] [data-session="${id}"]`) !== null;
    const tab = tabId ?? (row ? null : sessionOfTab(activeTab) === id ? (activeTab?.id ?? null) : (held.get(id) ?? null));
    setRenaming({ sessionId: id, tabId: tab, ...((tab === null && !row) || (remote !== null && remote.view !== 'window') ? { dialog: true as const } : {}) });
  }
  function finishRename(id: string, name: string | null): void {
    setTimeout(focusFrame, 0);
    if (name === null) return setRenaming(null);
    const away = parsePeerKey(id) !== null;
    if (away) setRenaming(null);
    void renameSession(id, name).then((error) => {
      if (!away) setRenaming((current) => (current?.sessionId === id ? null : current));
      if (error !== null && away) tellNow.current(id, error);
      else if (error !== null && activeTab !== undefined) notice(draftOwner(activeTab), error);
    });
  }
  function nextNeedsYou(): void {
    const next = [...needsSince.current].sort((a, b) => a[1] - b[1])[0]?.[0];
    if (next === undefined) return;
    const holder = tabs?.tabs.find((tab) => heldTab(tab) && sessionOfTab(tab) === next);
    if (holder !== undefined) post({ type: 'tab-activate', tab: holder.id });
    else post({ type: 'open-session', sessionId: next });
  }
  const sendDraft = (tab: Tab, draft: Draft): boolean => {
    const owner = draftOwner(tab);
    if (socket.current?.readyState !== WebSocket.OPEN) {
      setTimeout(() => drafts.giveBack(owner, draft));
      notice(owner, 'The Prompt was not sent, because the engine server is not connected. It is back in the Prompt box.');
      return false;
    }
    const id = promptId();
    const to = tabOwnsDraft(tab) ? null : tab.sessionId;
    const waits = to !== null && (engines[to]?.state === 'running' || states[to]?.limitWait !== undefined || (queues[to]?.length ?? 0) > 0);
    if (!waits) setSends((current) => withSends(current, sendOf(id, tab.id, to, draft.parts)));
    if (to === null) formFrame.sent(draft);
    post({ type: 'send-prompt', tab: tab.id, id, draft });
    return true;
  };
  const routed = (draft: Draft): boolean => {
    const slash = parseSlash(draftText(draft.parts));
    const route = slash === null ? undefined : harnessRoutes[slash.name];
    if (slash === null || route === undefined || activeTab === undefined) return false;
    const owner = draftOwner(activeTab);
    const run = (form === null ? undefined : formTargets(activeTab, form)[route.target]) ?? targets[route.target];
    if (run !== undefined) run(slash.arg, owner);
    else if (extensions.commands.some((command) => command.name === route.target)) void extensions.runCommand(route.target, { ...(sessionId === null ? {} : { sessionId }), args: slash.arg });
    else notice(owner, `Not in this build yet: /${slash.name}`);
    return true;
  };
  const owners = new Set([...extensions.commands.map((command) => command.extension), ...extensions.pages.map((item) => item.id.split('.')[0] ?? item.id)]);
  const tabFolder = activeTab?.page?.id === 'new-session' ? newSessionFolder : sessionId === null ? null : (sessions.get(sessionId)?.folder ?? null);
  const shownCommands = (tabFolder === null ? undefined : folderCommands[commandFolder(tabFolder)]) ?? engineCommands;
  const menuCommands: MenuCommand[] = [
    ...Object.entries(harnessRoutes)
      .filter(([, route]) => route.extension === undefined || owners.has(route.extension))
      .map(([name, route]) => ({ name, description: route.description, argumentHint: route.argumentHint, skill: false })),
    ...templateRows(settings.promptTemplates, shownCommands),
    ...Object.entries(directives).map(([name, info]) => ({ name, description: info.description, argumentHint: info.argumentHint, skill: false, directive: true })),
    ...shownCommands.filter((command) => harnessRoutes[command.name] === undefined && directives[command.name] === undefined && !(command.name.startsWith('harness:') && directives[command.name.slice('harness:'.length)] !== undefined)).map((command) => ({ ...command, skill: true })),
  ];
  const folderLate = useLate(newSessionFolder === null || folderViews[newSessionFolder] !== undefined ? null : newSessionFolder);
  const lastFolder = useRef<string | null>(null);
  if (newSessionFolder !== null && folderViews[newSessionFolder] !== undefined) lastFolder.current = newSessionFolder;
  const knownFolder = (folder: string): string => (folderViews[folder] === undefined && !folderLate ? (lastFolder.current ?? folder) : folder);
  const rowOf = (tab: Tab | undefined) => {
    const tabSession = tab?.sessionId ?? null;
    const form = tab !== undefined && tabKind(tab) === 'new-session' ? newSessionStateOf(tab.page?.state) : null;
    const rowValues: RowValues =
      tabSession !== null && form === null
        ? { ...(facts[tabSession]?.launch ?? { model: null, effort: null, permissionMode: null, fastMode: false }), permissionMode: engines[tabSession]?.mode ?? facts[tabSession]?.launch.permissionMode ?? null }
        : { model: form?.model ?? null, effort: form?.effort ?? null, permissionMode: form?.permissionMode ?? null };
    const pageFolder = form?.folder ?? null;
    const rowDefaults = form === null || pageFolder === null ? engineDefaults : (heldDefaults(form) ?? folderViews[knownFolder(pageFolder)]?.defaults ?? engineDefaults);
    return { tabSession, form, rowValues, pageFolder, rowDefaults };
  };
  const { form, rowValues, pageFolder, rowDefaults } = rowOf(activeTab);
  const changeForm = (tab: Tab, change: Partial<NewSessionState>): void => post({ type: 'tab-page-state', tab: tab.id, page: 'new-session', state: { ...newSessionStateOf(tab.page?.state), ...change } });
  function changeRow(change: LaunchChange): void {
    if (sessionId !== null && form === null) post({ type: 'launch-change', sessionId, change });
    else if (activeTab !== undefined && form !== null) {
      const { fastMode: _fast, additionalDirectories: _dirs, ...picked } = change;
      changeForm(activeTab, picked);
    }
  }
  const formTab = (id: string): string | undefined => (id.startsWith('tab:') ? id.slice('tab:'.length) : undefined);
  const openAdmin = (id: string): void => {
    const tab = formTab(id);
    if (tab === undefined) openSession(id);
    else post(tab === activeTab?.id ? { type: 'history', to: sessionId === null ? 'session' : 'back' } : { type: 'tab-activate', tab });
  };
  const setAdmin = (id: string, on: boolean): void => post(formTab(id) === undefined ? { type: 'admin-mode', sessionId: id, on } : { type: 'admin-mode', sessionId: null, tab: formTab(id), on });
  const askWarm = (ask: WarmAsk): void => {
    setWarmList(null);
    setWarmAsk(ask);
    post({ type: 'keep-warm-list' });
  };
  const compactPlan = (value: CompactWindow | undefined): CompactView => ({ own: value ?? null, point: null, window: null, engine: null, held: false });
  const modeButtons = (tab: Tab | undefined, form: NewSessionState | null) => {
    if (tab === undefined) return undefined;
    const id = form === null ? tab.sessionId : draftOwner(tab);
    if (id === null) return undefined;
    const adminButton = showsKind('admin-mode') && <AdminButton view={adminMode[id]} planned={form !== null} onToggle={(on) => setAdmin(id, on)} />;
    const warmMenu = (at: { x: number; y: number }): void => askWarm({ kind: 'menu', at });
    if (form !== null) {
      return (
        <>
          <CompactContext value={{ ...compact, views: { [id]: compactPlan(form.compactWindow) }, set: (_id, value) => changeForm(tab, { compactWindow: value ?? undefined }) }}>
            <AutoCompact sessionId={id} look="chip" />
          </CompactContext>
          <KeepGoingButton planned={form.keepGoing === true} minutes={settings.keepGoingMinutes} onToggle={(on) => changeForm(tab, { keepGoing: on })} />
          {adminButton}
          <KeepWarmButton planned={form.keepWarm !== undefined} hours={form.keepWarm?.hours ?? settings.keepWarmHours} minutes={form.keepWarm?.minutes ?? settings.keepWarmMinutes} onToggle={(on) => changeForm(tab, { keepWarm: on ? {} : undefined })} onMenu={warmMenu} />
          {form.remoteControl !== undefined && <RemoteControlChip planned view={{ state: 'connected', url: null, name: form.remoteControl.name ?? null, detail: null }} onDisconnect={() => changeForm(tab, { remoteControl: undefined })} />}
        </>
      );
    }
    const view = remoteControl[id];
    return (
      <>
        <AutoCompact sessionId={id} look="chip" />
        <KeepGoingButton view={keepGoing[id]} minutes={settings.keepGoingMinutes} onToggle={(on) => post({ type: 'keep-going', sessionId: id, on })} />
        {adminButton}
        <KeepWarmButton view={keepWarm[id]} cacheAt={cacheOf(id, engines[id]?.state === 'running')} hours={settings.keepWarmHours} minutes={settings.keepWarmMinutes} onToggle={(on) => post({ type: 'keep-warm', sessionId: id, on })} onMenu={warmMenu} />
        <RemoteControlChip view={view} onConnect={() => post({ type: 'remote-control', sessionId: id, on: true, ...(view?.name == null ? {} : { name: view.name }) })} onDisconnect={() => post({ type: 'remote-control', sessionId: id, on: false })} />
      </>
    );
  };
  const row = <PromptRow values={rowValues} defaults={{ ...rowDefaults, ...(form === null ? {} : { effort: effortFor(rowValues.model, rowDefaults, models) }) }} models={models} context={sessionId === null || form !== null ? null : (facts[sessionId]?.context?.size ?? null)} waiting={sessionId !== null && form === null ? facts[sessionId] === undefined : pageFolder !== null && folderViews[knownFolder(pageFolder)] === undefined} after={modeButtons(activeTab, form)} open={rowMenu} onOpen={setRowMenu} onChange={changeRow} />;
  const idleRow = (tab: Tab | undefined) => {
    const other = rowOf(tab);
    return <PromptRow values={other.rowValues} defaults={{ ...other.rowDefaults, ...(other.form === null ? {} : { effort: effortFor(other.rowValues.model, other.rowDefaults, models) }) }} models={models} context={other.tabSession === null || other.form !== null ? null : (facts[other.tabSession]?.context?.size ?? null)} waiting={false} after={modeButtons(tab, other.form)} open={null} onOpen={() => {}} onChange={changeRow} />;
  };
  const onRowKey = (key: 'nextMode' | RowMenu): void => {
    if (key !== 'nextMode') return setRowMenu(rowMenu === key ? null : key);
    const mode = nextMode(rowValues.permissionMode ?? rowDefaults.permissionMode);
    changeRow({ permissionMode: mode });
    if (activeTab === undefined) return;
    const owner = draftOwner(activeTab);
    const said = `${keyMap.find((row) => row.action === 'prompt.nextMode')?.keys[0] ?? 'The next mode key'} changed the permission mode to `;
    setNotices((current) => ({ ...current, [owner]: (current[owner] ?? []).filter((item) => !item.text.startsWith(said)) }));
    notice(owner, `${said}${mode}.`);
  };
  const definitions = useCommandDefinitions({
    post,
    run: (action, file) => pathAction(action, file, null),
    chat: {
      commands: menuCommands,
      place: (target) => {
        const group = layout === null ? undefined : groupsOf(layout).find((item) => item.id === target.closest<HTMLElement>('[data-group]')?.dataset['group']);
        const shownTab = group?.active ?? tabs?.active;
        return { sessionId: tabs?.tabs.find((tab) => tab.id === shownTab)?.sessionId ?? null, folder: null };
      },
    },
  });
  const box = {
    searchEntries: promptSearch?.key === historyKey ? promptSearch.entries : null,
    searchMore: promptSearch?.key === historyKey && promptSearch.more,
    onSearch: () => post({ type: 'prompt-search', ...historyFor }),
    onStashOf: (owner: string, parts: DraftPart[] | null) => post({ type: 'stash', owner, ...historyFor, parts }),
    attacher,
    history: promptHistory?.key === historyKey ? promptHistory.entries : null,
    mentions: mentionList?.key === historyKey ? mentionList.items : null,
    onMentions: () => post({ type: 'mentions', sessionId: historyFor.sessionId, folder: historyFor.project }),
    onUnsent: (draft: Draft) => {
      post({ type: 'unsent', ...historyFor, draft });
      post({ type: 'prompt-history', ...historyFor });
    },
    row,
    onRowKey,
    drafts,
    spellCheck,
    pathPreviews: settings.pathPreviews,
    commands: menuCommands,
    menuAll: help,
    menuFooter: (
      <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => post({ type: 'tab-page', page: { id: settingsPage, state: { section: 'keys' } } })} className="text-acc2 hover:underline">
        Keys: the Keys section of the Settings page
      </button>
    ),
    onMenuClose: () => setHelp(false),
    onDefinition: (command: MenuCommand, at: { x: number; y: number } | null, back: () => void) => definitions.open(command, at, { sessionId: activeTab?.page?.id === 'new-session' ? null : sessionId, folder: tabFolder }, back),
    onSend: (draft: Draft) => {
      setUpToEdit(null);
      if (routed(draft) || activeTab === undefined) return;
      if (tabOwnsDraft(activeTab)) ringFrom(document.querySelector('[data-group-focus="true"] [data-testid="new-session-page"] [data-send]'));
      if (sendDraft(activeTab, draft)) post({ type: 'prompt-history', ...historyFor });
    },
    onStop: () => {
      if (sessionId === null) return;
      const shell = (shells[sessionId]?.length ?? 0) > 0;
      if (!shell) setUpToEdit(sessionId);
      post({ type: shell ? 'shell-stop' : 'stop', sessionId });
    },
    onStopKey: () => {
      if (sessionId !== null && (shells[sessionId]?.length ?? 0) === 0) setStopAsk(sessionId);
      else box.onStop();
    },
    onSave: (draft: Draft) => activeTab !== undefined && drafts.save(draftOwner(activeTab), draft),
  };

  const page = activeTab?.page ?? null;
  const openButton = activeTab === undefined || showsSession(activeTab) ? null : (page?.id ?? null);
  useImpulse(tabs?.active, () => "[role='tab'][data-testid='tab'].edge");
  useImpulse(tabs === null ? undefined : sessionId, (id) => `[role='option'][data-session="${CSS.escape(id)}"].edge`);
  useImpulse(tabs === null ? undefined : (openButton ?? 'session'), () => "[data-testid='page-buttons'] > [aria-current='page']");
  const unreadCount = extensions.pages.find((item) => item.id === inboxPage)?.useCount;
  const pageTitle = (id: string): string => (id === settingsPage ? 'Settings' : id === devicesPage ? 'Devices' : id === 'new-session' ? 'New Session' : (extensions.pages.find((item) => item.id === id)?.title ?? id));
  const hostView = useHostView({ on: tabs?.tabs.some((tab) => remoteTabOf(tab.page) !== null) === true, settings, rail, terminals, issues: extensions.settingIssues, link, post });
  const remoteTabs = useRemoteTabs(post, keyRows, pageTitle, hostView, (device, session) => sessionLabel(known.sessions.get(peerKey(device, session))), (device, folder) => awayProjects.find((project) => project.device === device && project.path.toLowerCase() === folder.toLowerCase())?.name ?? lastPart(folder), { drafts, attach: attachFile, notice, options: (form) => formOptions.current.get(form) }, (id) => activate(id), (id) => sessionsNow.current.has(id));

  const projects = useMemo(() => {
    const newest = new Map<string, ProjectChoice & { at: number }>();
    for (const listed of sessions.values()) {
      if (listed.project === null || listed.project.folderGone) continue;
      const known = newest.get(listed.project.path);
      const at = listed.lastActivity ?? 0;
      if (known === undefined || at > known.at) newest.set(listed.project.path, { path: listed.project.path, name: listed.project.name, at });
    }
    return [...newest.values()].sort((a, b) => b.at - a.at).map(({ path, name }) => ({ path, name }));
  }, [sessions]);

  formBack.current = remoteTabs.back;
  const openAway = (message: ClientMessage & { type: 'open-remote'; form: string }, state: NewSessionState): void => {
    const { name, model, effort, permissionMode } = state;
    formOptions.current.set(message.form, { name, model, effort, permissionMode, ...StartChoices.parse(state) });
    post(message);
  };
  const launchDevices = remote === null ? peers.devices : undefined;
  const folderLists = useMemo(() => launchLists(projects, ownProjects, homes.current, launchDevices, settings.newSessionDevicesOff), [projects, ownProjects, homes.current, launchDevices, settings.newSessionDevicesOff]);
  const continueChoices = useMemo(() => (launchDevices === undefined ? [...sessions.values()] : [...known.sessions.values()].filter((session) => folderLists === undefined || folderLists.on.has(launchDevices.of(session.sessionId)?.id ?? launchDevices.self.id))), [known.sessions, sessions, folderLists, launchDevices]);
  const continueAway = async (id: string, owner: string): Promise<void> => {
    saveDrafts();
    const draft = await drafts.load(owner);
    const parts = draft.parts.filter((part) => part.kind !== 'file');
    const files = draft.parts.filter((part) => part.kind === 'file');
    const error = draftText(parts).trim() === '' ? null : await peerCommands.run({ type: 'draft-add', id: ++calls.current, sessionId: id, parts });
    if (error === null && parts.length > 0) drafts.put(owner, { parts: files, cursor: files.length });
    postNow.current({ type: 'open-session', sessionId: id });
    if (error !== null) tellNow.current(id, `Your text stays in the New Session form, and Back shows it: ${error}`);
    else if (files.length > 0) tellNow.current(id, `${fileNames(files)} ${files.length === 1 ? 'stays' : 'stay'} in the New Session form, and Back shows it.`);
  };
  const heldProject = sessionId === null ? null : sessions.get(sessionId)?.project;
  const nextFolder = heldProject?.folderGone === false ? heldProject.path : projects[0]?.path;
  const folderAhead = tabs === null || nextFolder === undefined || folderViews[nextFolder] !== undefined ? null : nextFolder;
  useEffect(() => {
    if (folderAhead === null) return;
    const wait = setTimeout(() => post({ type: 'folder-facts', folder: folderAhead, ahead: true }), folderAheadMs);
    return () => clearTimeout(wait);
  }, [folderAhead, generation]);

  const projectLabel = (folder: string): string => projects.find((project) => project.path === folder)?.name ?? lastPart(folder);
  const newLabels = useRef(new Map<string, TabLabel>());
  const labelOf = (tab: Tab): TabLabel => {
    const run = terminalPageOf(tab.page);
    if (run !== null) return { project: projectLabel(run.project ?? run.folder), name: run.command === '' ? 'Terminal' : run.command };
    const remoteLabel = remoteTabs.label(tab);
    if (remoteLabel !== null) return remoteLabel;
    const filesOf = phonePageOf(tab.page);
    if (filesOf !== null) return { project: devices.state.view?.devices.find((item) => item.deviceId === filesOf.device)?.name ?? null, name: 'Files' };
    if (tab.page !== null && tabKind(tab) === 'page') {
      const detail = extensions.pages.find((item) => item.id === tab.page?.id)?.label?.(tab.page.state) ?? null;
      return detail === null ? { project: null, name: pageTitle(tab.page.id) } : { project: pageTitle(tab.page.id), name: detail };
    }
    if (tab.sessionId === null || tabKind(tab) === 'new-session') {
      const folder = newSessionStateOf(tab.page?.state).folder;
      const label = { project: folder === null ? null : projectLabel(folder), name: 'New Session' };
      newLabels.current.set(tab.id, label);
      return label;
    }
    const listed = sessions.get(tab.sessionId);
    if (listed === undefined && !sessionsReady) return savedNames[tab.sessionId] ?? { project: null, name: '…' };
    if (listed === undefined && newLabels.current.has(tab.id)) return newLabels.current.get(tab.id) as TabLabel;
    return sessionLabel(listed) ?? { project: null, name: tab.sessionId.slice(0, 8) };
  };

  const closeAsking = (tabIds: readonly string[], close: () => void): void => {
    const closing = (tabs?.tabs ?? []).filter((tab) => tabIds.includes(tab.id));
    const away = closing.flatMap((tab) => {
      const state = remoteTabOf(tab.page);
      return state?.terminal === undefined ? [] : [{ device: state.device, terminal: state.terminal }];
    });
    if (away.length > 0) return void endAway(away, false).then((busy) => (busy ? setCloseAsk({ close: () => void endAway(away, true).then(() => closeOwn(closing, close)) }) : closeOwn(closing, close)));
    closeOwn(closing, close);
  };
  const endAway = async (terminals: ReadonlyArray<{ device: string; terminal: string }>, force: boolean): Promise<boolean> => {
    const busy = await Promise.all(
      terminals.map(async ({ device, terminal }) => {
        try {
          if (peers.devices?.others.find((item) => item.id === device)?.online === false) throw new Error('It is offline.');
          return (await peerChannel.call(device, { type: 'terminal-end', id: ++calls.current, terminal, force }, 'terminal-busy')).busy;
        } catch (error) {
          tellNow.current(null, `The Terminal can still run on ${deviceName.current(device)}: ${error instanceof Error ? error.message : String(error)}`);
          return false;
        }
      }),
    );
    return busy.includes(true);
  };
  const closeOwn = (closing: readonly Tab[], close: () => void): void => {
    const owners = closing.flatMap((tab) => terminalPageOf(tab.page)?.owner ?? []);
    if (owners.length === 0) return close();
    const call = ++calls.current;
    busyWaits.current.set(call, (busy) => (busy ? setCloseAsk({ close }) : close()));
    post({ type: 'terminal-busy', id: call, owners });
  };
  const closeTab = (tabId: string): void => closeAsking([tabId], () => post({ type: 'tab-close', tab: tabId }));
  const windowAlone = (tabs?.tabs.length ?? 0) < 2;
  const aloneContext = windowAlone ? (extensions.pages.find((item) => item.id === tabs?.tabs[0]?.page?.id)?.keyContext ?? null) : null;
  closeWindowNow.current = () => closeAsking((tabs?.tabs ?? []).map((tab) => tab.id), () => post({ type: 'window-close' }));
  const moveToWindow = (tabId: string, at: Promise<{ x: number; y: number } | null>): void => {
    const home = layout === null ? undefined : groupOf(layout, tabId);
    const box = home === undefined ? undefined : document.querySelector(`[data-group="${home.id}"]`)?.getBoundingClientRect();
    const factor = zoomFactor(windowZoom.current);
    const size = { width: Math.round((box?.width ?? window.innerWidth) * factor), height: Math.round(window.innerHeight * factor) };
    const send = (point: { x: number; y: number } | null): void => post({ type: 'tab-window', tab: tabId, ...(point === null ? {} : { place: { x: Math.round(point.x - 80), y: Math.round(point.y - 20), ...size } }) });
    void at.then(send, () => send(null));
  };
  const pointer = (): Promise<{ x: number; y: number; inside: boolean } | null> => bridge()?.pointer?.() ?? Promise.resolve(null);
  const dragOut = (tabId: string): void => {
    if (windowAlone || bridge()?.pointer === undefined) return tabDrop.set(null);
    const read = pointer();
    let stopped = false;
    const esc = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') stopped = true;
    };
    window.addEventListener('keyup', esc, true);
    setTimeout(() => {
      window.removeEventListener('keyup', esc, true);
      void read.then((point) => {
        if (!stopped && point !== null && !point.inside) moveToWindow(tabId, Promise.resolve(point));
        else tabDrop.set(null);
      }, () => tabDrop.set(null));
    }, dragOutWaitMs);
  };
  const activeProject = terminalPageOf(activeTab?.page)?.project ?? newSessionFolder ?? (sessionId === null ? null : (sessions.get(sessionId)?.project?.path ?? null));
  const newTerminalTab = (folder: string | null): void => post({ type: 'tab-new-session', newTab: true, mode: 'terminal', ...(folder === null ? {} : { folder }) });
  const newTerminalOn = (device: string, folder: string, here?: string): void => post({ type: 'open-remote', device, view: 'page', page: 'new-session', folder, terminal: newLinkId(), ...(here === undefined ? {} : { here }) });
  const openPage = (id: string, newTab: boolean): void => post({ type: 'tab-page', page: { id }, newTab });
  const back = (): void => post({ type: 'history', to: 'back' });
  const searchCommand = extensions.commands.find((command) => command.name === 'search.open');

  const lockTab = (id: string, locked: boolean): void => {
    setTabs((current) => current && { ...current, tabs: current.tabs.map((tab) => (tab.id === id ? { ...tab, locked } : tab)) });
    post({ type: 'tab-lock', tab: id, locked });
  };

  const activate = (id: string): void => {
    setTabs((current) => current && { ...current, active: id });
    switching.current = { ...switching.current, count: switching.current.count + 1, active: id };
    post({ type: 'tab-activate', tab: id });
    setTimeout(focusPromptBack, 0);
  };

  const groupTabs = focusGroup?.tabs ?? [];
  const goTo = (index: number): void => {
    const tab = groupTabs.at(index);
    if (tab !== undefined) activate(tab);
  };

  const step = (by: number): void => {
    if (tabs === null) return;
    const index = groupTabs.indexOf(tabs.active);
    goTo((index + by + groupTabs.length) % groupTabs.length);
  };

  const engine = sessionId === null ? undefined : engines[sessionId];
  useEffect(() => setStopAsk(null), [sessionId, turnRuns]);
  useEffect(releaseSoon, [tabs]);
  function cacheOf(id: string | null, running: boolean): number | null {
    if (id === null || running) return null;
    const times = [facts[id]?.context?.cacheAt ?? facts[id]?.context?.lastReplyAt ?? null, keepWarm[id]?.cacheAt ?? null].filter((time) => time !== null);
    return times.length === 0 ? null : Math.max(...times);
  }
  const cacheAt = cacheOf(sessionId, engine?.state === 'running');
  const wait = engine?.waits[0];
  const lockedBy = sessionId === null ? undefined : elsewhere[sessionId];
  const cannotResume = sessionId === null ? null : (sessions.get(sessionId)?.imported?.resumeFailed ?? null);
  const openSession = (id: string, options: { newTab?: boolean; at?: OpenAt } = {}): void => {
    const to = options.at === undefined ? undefined : jumpOf(options.at);
    openKnown(id, options.newTab, to !== undefined && 'target' in to ? to.target : undefined);
  };

  const moveRequest = (id: string, folder: string | null, run: boolean): Promise<string | null> =>
    new Promise((resolve) => {
      const call = actionResults.current.size + Date.now();
      actionResults.current.set(call, resolve);
      if (run && folder !== null) post({ type: 'move-run', id: call, sessionId: id, folder });
      else post({ type: 'move-check', id: call, sessionId: id, folder });
    });
  const moveCall = useCallback((folder: string | null, run: boolean): Promise<string | null> => (moving === null ? Promise.resolve('No Session to move.') : moveRequest(moving.sessionId, folder, run)), [moving]);
  const moveCheck = useCallback((folder: string | null) => moveCall(folder, false), [moveCall]);

  const sessionAction = (action: 'open-in-app' | 'show-in-explorer', id: string): Promise<string | null> =>
    new Promise((resolve) => {
      const call = actionResults.current.size + Date.now();
      actionResults.current.set(call, resolve);
      post({ type: 'session-action', id: call, action, sessionId: id });
    });

  const signInEntry = sessionId === null ? undefined : signIns[sessionId];
  const signIn = useMemo<SignInActions | undefined>(
    () =>
      sessionId === null
        ? undefined
        : {
            state: (noticeId) => (signInEntry?.notice === noticeId ? signInEntry.state : 'ready'),
            start: (noticeId) => {
              setSignIns((current) => ({ ...current, [sessionId]: { notice: noticeId, state: 'running' } }));
              post({ type: 'dialog-run', kind: 'login', sessionId });
            },
            resend: () => {
              const mark = (state: 'done' | 'sent'): void => setSignIns((current) => (current[sessionId] === undefined ? current : { ...current, [sessionId]: { ...(current[sessionId] as { notice: string }), state } }));
              mark('sent');
              const call = ++calls.current;
              actionResults.current.set(call, (error) => {
                if (error === null) return;
                mark('done');
                notice(sessionId, error);
              });
              post({ type: 'session-resend', id: call, sessionId });
            },
          },
    [sessionId, signInEntry],
  );

  const pathAction = (action: 'open' | 'open-in-editor' | 'show-in-explorer', file: string, line: number | null): Promise<string | null> =>
    new Promise((resolve) => {
      const call = ++calls.current;
      actionResults.current.set(call, resolve);
      post({ type: 'path-action', id: call, action, path: file, line });
    });

  const pathItems = (target: NonNullable<typeof pathMenu>, away = target.sessionId === null ? null : (peers.devices?.of(target.sessionId) ?? null)): MenuItem[][] => [
    [
      { id: 'path.attach', label: 'Attach as context', ...(target.sessionId === null ? { off: 'No Session to attach it to' } : away === null ? {} : deviceOff(away)), run: () => (target.sessionId !== null && post({ type: 'attach-mention', sessionId: target.sessionId, path: target.path }), null) },
      ...(target.folder ? [] : [{ id: 'path.editor', label: 'Open in editor', run: () => pathAction('open-in-editor', target.path, target.line) }]),
      { id: 'path.explorer', label: 'Show in Explorer', ...(away === null ? {} : { off: itselfText(away.name) }), run: () => pathAction('show-in-explorer', target.path, null) },
      { id: 'path.copy', label: 'Copy path', run: () => (copyText(target.path), null) },
    ],
    ...target.extra.map((group) => group.map(entryItem)),
  ];

  const markLabels: Record<MarkName, [string, string]> = { pinned: ['pin', 'Pin'], unimportant: ['unimportant', 'Unimportant'], archived: ['archive', 'Archive'] };
  const markItems = (target: MarkTarget, names: MarkName[]): MenuItem[] =>
    names.map((mark) => {
      const set = 'session' in target ? known.marks.sessions[target.session] : marks.projects[target.project];
      const on = (set as Record<string, unknown> | undefined)?.[mark] === true;
      const [id, label] = markLabels[mark];
      return { id, label, checked: on, run: () => (post({ type: 'set-mark', target, mark, on: !on }), null) };
    });

  const startItem = (project: string | null, run: { project: string } | { sessionId: string }): MenuItem => {
    const known = project === null ? undefined : projectSettings[project];
    return {
      id: 'run-start',
      label: 'Run the Start command',
      ...(known !== undefined && known.startCommand === null ? { off: 'The Project has no Start command' } : {}),
      run: () => (post({ type: 'start-command-run', id: ++calls.current, ...run }), null),
    };
  };
  const projectNameOf = (project: string): string => awayPlaceOf(project)?.name ?? [...sessions.values()].find((listed) => listed.project?.path === project)?.project?.name ?? project.split(/[/\\]/).filter(Boolean).at(-1) ?? project;

  const runGroup = (action: ProjectGroupAction): void => post({ type: 'project-group', action });
  const newGroup = (project?: string): void => {
    const id = newGroupId();
    runGroup({ do: 'new', id, name: newGroupName, ...(project === undefined ? {} : { project }) });
    setRenamingGroup(id);
  };
  const placeOfPeer = (device: string, path: string) => (peers.devices === undefined ? null : ([...new Set([...homes.current.values()].map((home) => home.path))].flatMap((home) => peers.devices?.places(home) ?? []).find((place) => place.device.id === device && place.path === path) ?? null));
  const peerItemsOf = (project: string) => peerProjectItems(project, peers.devices, (places) => mergeBack(places, ownProjects, awayProjects, projectJoins, placeOfPeer), post, setMerging);
  const projectMenuGroups = (project: string): MenuItem[][] => (peers.devices?.away(project) === true ? awayProjectMenu(project, peerItemsOf(project)) : ownProjectMenu(project, peerItemsOf(project)));
  const projectPaths = (): Set<string> => new Set([...known.sessions.values()].flatMap((listed) => (listed.project === null ? [] : [listed.project.path])));
  const awayProjectMenu = (project: string, onPeers: ReturnType<typeof peerProjectItems>): MenuItem[][] => {
    const place = awayPlaceOf(project);
    if (place === undefined) return [];
    const { device, path } = place;
    const key = peerKey(device.id, path);
    return [
      [...onPeers.start, ...peerItems([{ id: 'new-terminal-tab', label: 'New Terminal Tab', run: () => (newTerminalOn(device.id, path), null) }, startItem(key, { project: key })], device)],
      [...markItems({ project }, ['pinned', 'unimportant']), ...projectGroupItems(project, projectGroups, projectViews, projectPaths(), runGroup, newGroup), ...onPeers.join],
      peerItems(
        [
          { id: 'open-in-git', label: 'Open in Git', run: () => (post({ type: 'open-remote', device: device.id, view: 'page', page: 'git', folder: path }), null) },
          { id: 'show-project-in-explorer', label: 'Show in Explorer', run: () => null },
          { id: 'copy-project-path', label: 'Copy path', run: () => (copyText(path), null) },
        ],
        device,
      ),
      peerItems([settingsItem(key, `${place.name} on ${device.name}`)], device),
    ];
  };
  const settingsItem = (project: string, name: string): MenuItem => ({
    id: 'project-settings',
    label: 'Project settings...',
    run: () => {
      setProjectDialog({ project, name });
      post({ type: 'project-settings-load', project });
      return null;
    },
  });
  const ownProjectMenu = (project: string, onPeers: ReturnType<typeof peerProjectItems>): MenuItem[][] => [
    [
      { id: 'new-session-here', label: 'New Session here', run: () => (post({ type: 'tab-new-session', folder: project }), null) },
      { id: 'new-terminal-tab', label: 'New Terminal Tab', run: () => (newTerminalTab(project), null) },
      startItem(project, { project }),
      ...onPeers.start,
    ],
    [
      ...markItems({ project }, ['pinned', 'unimportant']),
      ...projectGroupItems(project, projectGroups, projectViews, projectPaths(), runGroup, newGroup),
      ...onPeers.join,
    ],
    [
      ...(extensions.commands.some((command) => command.name === gitOpenFolder) ? [{ id: 'open-in-git', label: 'Open in Git', run: () => (void extensions.runCommand(gitOpenFolder, { args: project }), null) }] : []),
      {
        id: 'show-project-in-explorer',
        label: 'Show in Explorer',
        run: () =>
          new Promise<string | null>((resolve) => {
            const call = actionResults.current.size + Date.now();
            actionResults.current.set(call, resolve);
            post({ type: 'project-action', id: call, action: 'show-in-explorer', project });
          }),
      },
      { id: 'copy-project-path', label: 'Copy path', run: () => (copyText(project), null) },
    ],
    [
      settingsItem(project, projectNameOf(project)),
    ],
  ];

  function openRewind(id: string, at: string | null): void {
    setRewindMenu({ sessionId: id, at });
    setRewindTargets(null);
    setRewindError(null);
    post({ type: 'rewind-targets', sessionId: id });
  }

  const markRead = (id: string): void => post({ type: 'session-seen', sessionId: id, action: 'read' });

  const deleteGuard = (id: string): GuardAnswer => {
    const guard = guardOf(id)('delete');
    if (!guard.on) return guard;
    return known.states[id]?.busy === true || engines[id]?.state === 'running' ? { on: false, reason: 'The Session is busy' } : { on: true };
  };

  const rewindOff = (id: string): string | null => {
    const guard = guardOf(id)('rewind');
    if (!guard.on) return guard.reason;
    return engines[id]?.state === 'running' || states[id]?.state === 'running' ? 'A turn runs. The rewind menu opens when it ends.' : null;
  };

  const seenItems = (id: string): MenuItem[] => {
    const seen = (action: SeenAction) => () => (post({ type: 'session-seen', sessionId: id, action }), null);
    const state = known.states[id];
    const stopped = state?.needs?.kind === 'error' || state?.needs?.kind === 'cut-off';
    return [
      state?.unread === true || stopped ? { id: 'mark-read', label: 'Mark as read', run: seen('read') } : { id: 'mark-read', label: 'Mark as unread', run: seen('unread') },
      ...(state?.state === 'needs-you' && !stopped ? [{ id: 'mark-completed', label: 'Mark as completed', run: seen('completed') }] : []),
      ...((engines[id]?.waits.length ?? 0) > 0 || (parsePeerKey(id) !== null && state?.waits === true) ? [{ id: 'stop-turn', label: 'Stop the turn', run: () => (post({ type: 'stop', sessionId: id }), null) }] : []),
    ];
  };

  const newSessionOn = (device: string, folder: string): void => post({ type: 'open-remote', device, view: 'page', page: 'new-session', ...(folder === '' ? {} : { folder }) });
  const folderKeyOf = (id: string, folder: string): string => {
    const peer = parsePeerKey(id);
    return peer === null ? folder : peerKey(peer.device, folder);
  };
  const menuOf = (target: NonNullable<typeof menu>): MenuItem[][] => {
    const listed = target.sessionId === null ? undefined : known.sessions.get(target.sessionId);
    const away = target.sessionId === null ? null : (peers.devices?.of(target.sessionId) ?? null);
    const folderAt = listed?.folder == null ? null : folderKeyOf(listed.sessionId, listed.folder);
    const fork = (source: string, event: { ctrlKey: boolean }, worktree: boolean): Promise<string | null> | null => {
      const message: ClientMessage = { type: 'fork', source, start: { kind: 'end' }, tab: event.ctrlKey ? 'new' : 'here', ...(worktree ? { worktree } : {}) };
      return away === null ? (post(message), null) : peerCommands.run(message);
    };
    const copy = (text: string) => () => {
      copyText(text);
      return null;
    };
    const core: MenuItem[] =
      target.sessionId === null
        ? []
        : [
            { id: 'open-new-tab', label: 'Open in new Tab', run: () => (post({ type: 'open-session', sessionId: target.sessionId ?? '', newTab: true }), null) },
            { id: 'rename', label: 'Rename', ...offOf(guardOf(target.sessionId)('rename')), run: () => (startRename(target.sessionId ?? '', target.tabId), null) },
            ...markItems({ session: target.sessionId }, ['pinned', 'unimportant', 'archived']),
            ...seenItems(target.sessionId),
            { id: 'keep-going', label: 'Keep going', checked: known.keepGoing[target.sessionId] !== undefined, run: () => (post({ type: 'keep-going', sessionId: target.sessionId ?? '', on: known.keepGoing[target.sessionId ?? ''] === undefined }), null) },
            { id: 'admin-mode', label: 'Admin mode', checked: adminMode[target.sessionId]?.state === 'on', run: () => (post({ type: 'admin-mode', sessionId: target.sessionId ?? '', on: adminMode[target.sessionId ?? '']?.state !== 'on' }), null) },
            { id: 'keep-warm', label: 'Keep warm', checked: known.keepWarm[target.sessionId] !== undefined, run: () => (post({ type: 'keep-warm', sessionId: target.sessionId ?? '', on: known.keepWarm[target.sessionId ?? ''] === undefined }), null) },
            { id: 'fork', label: 'Fork', run: (event) => fork(target.sessionId ?? '', event, false) },
            {
              id: 'fork-worktree',
              label: 'Fork into a new worktree',
              ...(folderAt !== null && gitFolders[folderAt] === false ? { off: 'The Project is not a git repo' } : {}),
              run: (event) => fork(target.sessionId ?? '', event, true),
            },
            {
              id: 'move-to-terminal',
              label: 'Move to terminal',
              ...(() => {
                const id = target.sessionId ?? '';
                const off = fallbacks.includes(id) ? 'The Session already runs in the terminal pane' : elsewhere[id] !== undefined ? 'Another program has this Session open' : engines[id]?.state === 'running' || (away !== null && known.states[id]?.busy === true) ? 'A turn runs' : (engines[id]?.waits.length ?? 0) > 0 || (away !== null && known.states[id]?.waits === true) ? 'The Session waits for you' : null;
                return off === null ? {} : { off };
              })(),
              run: () =>
                new Promise<string | null>((resolve) => {
                  const call = ++calls.current;
                  actionResults.current.set(call, (error) => {
                    if (error === null && away !== null) openSession(target.sessionId ?? '');
                    resolve(error);
                  });
                  post({ type: 'fallback-move', id: call, sessionId: target.sessionId ?? '' });
                }),
            },
            startItem(projectKeyOf(target.sessionId), { sessionId: target.sessionId }),
            { id: 'copy-id', label: 'Copy ID', run: copy(rawId(target.sessionId)) },
            listed?.folder == null
              ? { id: 'copy-resume', label: 'Copy resume command', off: 'The folder of the Session is not known', run: () => null }
              : { id: 'copy-resume', label: 'Copy resume command', run: copy(resumeCommand(listed.folder, rawId(target.sessionId))) },
            ...(listed === undefined
              ? []
              : [
                  { id: 'copy-path', label: 'Copy file path', ...(listed.file === '' ? { off: away?.older === true ? olderText(away.name) : 'The file of the Session is not known' } : {}), run: copy(listed.file) },
                  { id: 'show-in-explorer', label: 'Show in Explorer', run: () => sessionAction('show-in-explorer', listed.sessionId) },
                  { id: 'open-in-app', label: 'Open in the Claude app', run: () => sessionAction('open-in-app', listed.sessionId) },
                  { id: 'move-to-project', label: 'Move to Project…', ...offOf(deleteGuard(listed.sessionId)), run: () => (setMoving({ sessionId: listed.sessionId, folder: null }), null) },
                  {
                    id: 'info',
                    label: 'Info',
                    run: () => {
                      const id = ++deleteCalls.current;
                      setInfo(listed.sessionId);
                      setInfoSize({ id, sessionId: listed.sessionId, size: null });
                      if (away === null) post({ type: 'session-words', sessionId: listed.sessionId });
                      else void peerCommands.run({ type: 'session-words', sessionId: listed.sessionId }).then((error) => error !== null && setInfoWords({ sessionId: listed.sessionId, words: error }));
                      post({ type: 'delete-plan', id, sessionIds: [listed.sessionId] });
                      return null;
                    },
                  },
                  {
                    id: 'delete',
                    label: 'Delete',
                    ...offOf(deleteGuard(listed.sessionId)),
                    run: () => {
                      const id = ++deleteCalls.current;
                      setDeleting({ id, sessionIds: [listed.sessionId], plan: null });
                      post({ type: 'delete-plan', id, sessionIds: [listed.sessionId] });
                      return null;
                    },
                  },
                ]),
          ];
    const extension: MenuItem[] =
      target.sessionId === null
        ? []
        : extensions.commands
            .filter((command) => command.sessionMenu === true)
            .reduce<MenuItem[]>((items, command) => {
              const item: MenuItem = { id: command.name, label: command.title, run: () => (away === null ? void extensions.runCommand(command.name, { sessionId: target.sessionId ?? undefined }) : !placePages.has(command.extension) ? void extensions.runCommand(command.name, { sessionId: rawId(target.sessionId ?? ''), device: away.id }) : post({ type: 'open-remote', device: away.id, view: 'page', page: command.extension, session: rawId(target.sessionId ?? '') }), null) };
              if (command.submenu === undefined) return [...items, item];
              const id = `${command.extension}.${command.submenu.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
              const parent = items.find((entry) => entry.id === id);
              if (parent !== undefined) return items.map((entry) => (entry === parent ? { ...entry, items: [...(entry.items ?? []), item] } : entry));
              return [...items, { id, label: command.submenu, items: [item], run: () => null }];
            }, []);
    const own = menuGroups(core, extension);
    const groups =
      away === null
        ? own
        : [
            ...own.map((group) => peerItems(group, away)),
            [
              { id: 'new-session-on', label: `New Session on ${away.name}`, ...deviceOff(away), run: () => (newSessionOn(away.id, peers.devices?.placeOf(target.sessionId ?? '')?.path ?? ''), null) },
              { id: 'open-device', label: `Open the whole Harness of ${away.name}`, ...(away.online ? {} : { off: `${away.name} is offline` }), run: () => (post({ type: 'open-remote', device: away.id, view: 'window' }), null) },
            ],
          ];
    if (target.tabId === null) return groups;
    const tabId = target.tabId;
    const reopen = tabs?.closed[0];
    const locked = tabs?.tabs.find((tab) => tab.id === tabId)?.locked === true;
    const home = layout === null ? undefined : groupOf(layout, tabId);
    const alone = (home?.tabs.length ?? 0) < 2;
    const next = layout === null || home === undefined ? undefined : nextGroup(layout, home.id);
    const splitTo = (side: 'right' | 'bottom') => () => (home !== undefined && post({ type: 'tab-place', tab: tabId, group: home.id, side }), null);
    const box = home === undefined ? undefined : document.querySelector(`[data-group="${home.id}"]`)?.getBoundingClientRect();
    const splitOff = (side: 'right' | 'bottom') => (alone ? { off: 'This is the only Tab of its group' } : box !== undefined && !splitFits(side, box.width, box.height) ? { off: side === 'right' ? 'The group is too narrow to split' : 'The group is too low to split' } : {});
    const splitItems: MenuItem[] = [
      { id: 'tab-split-right', label: 'Split right', ...splitOff('right'), run: splitTo('right') },
      { id: 'tab-split-down', label: 'Split down', ...splitOff('bottom'), run: splitTo('bottom') },
      ...(next === undefined ? [] : [{ id: 'tab-next-group', label: 'Move to the next group', run: () => (post({ type: 'tab-place', tab: tabId, group: next.id }), null) }]),
      { id: 'tab-window', label: 'Move to new window', ...(windowAlone ? { off: 'This is the only Tab of the window' } : {}), run: () => (moveToWindow(tabId, pointer()), null) },
      { id: 'window-save', label: 'Save window as shortcut…', run: () => (setSavingWindow(true), null) },
    ];
    return [
      [
        { id: 'tab-close', label: 'Close', run: () => (closeTab(tabId), null) },
        { id: 'tab-close-others', label: 'Close other Tabs', ...(alone ? { off: split ? 'This is the only Tab of its group' : 'This is the only Tab' } : {}), run: () => (closeAsking((home?.tabs ?? []).filter((id) => id !== tabId), () => post({ type: 'tab-close-others', tab: tabId })), null) },
        reopen === undefined
          ? { id: 'tab-reopen', label: 'Reopen closed Tab', off: 'No Tab was closed', run: () => null }
          : { id: 'tab-reopen', label: 'Reopen closed Tab', run: () => (post({ type: 'tab-reopen-last' }), null) },
      ],
      [
        { id: 'tab-lock', label: locked ? 'Unlock Tab' : 'Lock Tab', run: () => (lockTab(tabId, !locked), null) },
        { id: 'tab-split', label: 'Split and move', items: splitItems, run: () => null },
        { id: 'tab-wrap', label: 'Wrap text', checked: settings.chatWrap, run: () => (post({ type: 'settings-change', key: 'chatWrap', value: !settings.chatWrap }), null) },
        ...(target.sessionId === null ? [] : [barMenu(scrollBarOf(settings.scrollBars, 'chat'), (bar) => barChoices.setBars(withScrollBar(settings.scrollBars, 'chat', bar)), 'Scroll bar of the chat')]),
      ],
      ...groups.map((group) => group.filter((item) => item.id !== 'open-new-tab')).filter((group) => group.length > 0),
    ];
  };

  const menuPlace = menu?.sessionId == null ? null : (known.sessions.get(menu.sessionId)?.folder ?? null);
  const menuFolder = menu?.sessionId == null || menuPlace === null ? null : onlineKey(folderKeyOf(menu.sessionId, menuPlace));
  useEffect(() => {
    if (menuFolder === null) return;
    if (parsePeerKey(menuFolder) === null) askFolder(menuFolder);
    else postNow.current({ type: 'folder-facts', folder: menuFolder, ahead: true });
  }, [menuFolder, askFolder]);

  const movingPeer = moving === null ? null : parsePeerKey(moving.sessionId);
  const movingListed = moving === null ? undefined : known.sessions.get(moving.sessionId);
  const movingPlace = moving === null ? null : (peers.devices?.placeOf(moving.sessionId) ?? null);
  const movingSession = movingListed === undefined || movingPlace === null ? movingListed : { ...movingListed, project: { path: movingPlace.path, name: movingPlace.name, folderGone: movingPlace.gone } };
  const projectsOn = (device: string): ProjectChoice[] => projectsOf((peerState.peers[device]?.sessions ?? []).filter((session) => session.project.gone !== true)).sort((a, b) => b.newest - a.newest).map(({ path, name }) => ({ path, name }));
  const deletingPeer = parsePeerKey(deleting?.sessionIds[0] ?? '')?.device;
  const infoListed = info === null ? undefined : known.sessions.get(info);
  const infoPlace = info === null ? null : (peers.devices?.placeOf(info) ?? null);
  const infoSession = infoListed === undefined ? undefined : { ...infoListed, sessionId: rawId(infoListed.sessionId), ...(infoPlace === null ? {} : { project: { path: infoPlace.path, name: infoPlace.name, folderGone: infoPlace.gone } }) };

  const activeMenu = (): void => {
    if (activeTab === undefined) return;
    const rect = document.querySelector('[data-testid="main-area"]')?.getBoundingClientRect();
    setMenu({ sessionId: sessionOfTab(activeTab), tabId: null, at: { x: (rect?.left ?? 0) + 12, y: (rect?.top ?? 0) + 12 } });
  };
  const terminalTab = terminalPageOf(activeTab?.page);
  const draftTab = activeTab !== undefined && tabOwnsDraft(activeTab);
  const terminalSession = page?.id === settingsPage ? settingsOwner : activeTab === undefined || terminalTab !== null ? null : activeTab.sessionId !== null && tabKind(activeTab) === 'session' ? activeTab.sessionId : tabOwnsDraft(activeTab) ? draftOwner(activeTab) : null;
  const sessionTerminals = terminals.terminals.filter((terminal) => terminal.sessionId === terminalSession);
  const inFallback = terminalSession !== null && fallbacks.includes(terminalSession);
  const sessionPane = sessionId === null ? undefined : panes[sessionId];
  const sidePane = extensions.panes.find((item) => item.id === sessionPane?.pane) ?? null;
  const paneOpen = terminalSession !== null && (terminals.open.includes(terminalSession) || inFallback);
  const paneFill = terminals.fill || inFallback;
  const openTerminals = (): boolean => {
    if (terminalSession === null || !showsKind('terminal-new')) return false;
    if (!paneOpen) post({ type: 'terminal-pane', sessionId: terminalSession, open: true });
    if (sessionTerminals.length === 0) post({ type: 'terminal-new', sessionId: terminalSession, cols: 80, rows: 24 });
    setTerminalFocus((count) => count + 1);
    return true;
  };
  const hideTerminals = (): void => {
    if (terminalSession !== null) post({ type: 'terminal-pane', sessionId: terminalSession, open: false });
    setTimeout(focusPrompt, 0);
  };
  const terminalPane = (
              paneOpen && (
                <TerminalPane
                  key={terminalSession}
                  terminals={sessionTerminals}
                  height={terminals.height}
                  fill={paneFill}
                  outputs={terminalOutputs}
                  focus={terminalFocus}
                  show={terminalShow}
                  onNew={(shell) => terminalSession !== null && post({ type: 'terminal-new', sessionId: terminalSession, shell, cols: 80, rows: 24 })}
                  onClose={(id) => post({ type: 'terminal-close', id })}
                  onInput={(id, data) => post({ type: 'terminal-input', id, data })}
                  onResize={(id, cols, rows) => post({ type: 'terminal-resize', id, cols, rows })}
                  onTitle={(id, name) => name.trim() !== '' && post({ type: 'terminal-title', id, name: name.trim().slice(0, 200) })}
                  onHeight={(height) => post({ type: 'terminal-layout', height })}
                  onFill={(fill) => post({ type: 'terminal-layout', fill })}
                  onHide={hideTerminals}
                  onWake={(id, cols, rows) => post({ type: 'terminal-wake', id, cols, rows })}
                  onAddToPrompt={(text) => pasteSlot.current?.(text)}
                />
              )
  );
  const railParts = extensions.railParts.map((part) => part.id).join(' ');
  const converted = useMemo(() => (rail.partsInLayout ? null : partsIntoLayout(settings.railLayout, rail.columns, rail.parts, railParts === '' ? [] : railParts.split(' '))), [rail.partsInLayout, rail.columns, rail.parts, settings.railLayout, railParts]);
  const railLayout = converted?.layout ?? settings.railLayout;
  const extensionsReady = extensions !== noExtensions;
  useEffect(() => {
    if (converted !== null && extensionsReady) post({ type: 'rail-convert', layout: converted.layout, columns: converted.widths });
  }, [converted, extensionsReady]);
  const railWidths = converted?.widths ?? rail.columns;
  const railTree = useMemo(() => settings.railTree ?? treeOfColumns(railLayout, railWidths), [settings.railTree, railLayout, railWidths]);
  railTreeNow.current = railTree;
  const barChoices = useMemo(
    () => ({
      bars: settings.scrollBars,
      rail: tidy(railTree),
      setBars: (bars: ScrollBars) => post({ type: 'settings-change', key: 'scrollBars', value: Object.keys(bars).length === 0 ? undefined : bars }),
      setRail: (tree: RailNode) => post({ type: 'settings-change', key: 'railTree', value: tree }),
    }),
    [settings.scrollBars, railTree],
  );
  useScrollBars();
  useStrayFiles();
  const railColumns = railColumnCount(extensions, railTree);
  const railed = (tab: Tab | undefined): tab is Tab => tab !== undefined && terminalPageOf(tab.page) === null && (tab.page === null || tab.page.id === 'new-session');
  const onPages = railOfPages((layout === null ? [] : groupsOf(layout)).flatMap((group) => tabs?.tabs.find((tab) => tab.id === group.active) ?? []));
  const railHidden = onPages ? rail.pageHidden : rail.hidden;
  const remoteState = remoteTabOf(activeTab?.page ?? null);
  const remoteActive = remoteState !== null;
  const remoteSession = remoteState?.sessionId === undefined ? null : peerKey(remoteState.device, remoteState.sessionId);
  const railTab = !split || railed(activeTab) ? activeTab : (layout === null ? [] : groupsOf(layout)).map((group) => tabs?.tabs.find((tab) => tab.id === group.active)).find(railed);
  const heldNow = JSON.stringify((layout === null ? [] : groupsOf(layout)).flatMap((group) => {
    const tab = tabs?.tabs.find((item) => item.id === group.active);
    return railed(tab) && !tabOwnsDraft(tab) && tab.sessionId !== null ? [tab.sessionId] : [];
  }));
  const heldBefore = useRef(heldNow);
  const heldSessions = heldNow === '[]' ? heldBefore.current : heldNow;
  heldBefore.current = heldSessions;
  useEffect(() => link.hold?.(JSON.parse(heldSessions) as string[]), [link, heldSessions]);
  const railPlace = (
              <RailPlace
                extensions={extensions}
                tree={railTree}
                sessionId={railTab === undefined || tabOwnsDraft(railTab) ? null : railTab.sessionId}
                collapsed={rail.collapsed}
                onCollapsed={(collapsed) => post({ type: 'rail', collapsed })}
                focus={railFocus}
                onTree={(next) => post({ type: 'settings-change', key: 'railTree', value: next })}
                heights={rail.heights}
                onHeights={(heights) => post({ type: 'rail', heights })}
              />
  );
  const viewOf = (tab: Tab | undefined, focused: boolean) => {
    if (focused) return { sessionId, page, terminalTab, draftTab, engine, wait, lockedBy, cannotResume, cacheAt, inFallback, paneOpen, paneFill, sidePane, sessionPane, terminalPane, sessionTerminals, box, pasteSlot, cardHandlers, replies };
    const id = tab?.sessionId ?? null;
    const tabEngine = id === null ? undefined : engines[id];
    return {
      sessionId: id,
      page: tab?.page ?? null,
      terminalTab: terminalPageOf(tab?.page),
      draftTab: tab !== undefined && tabOwnsDraft(tab),
      engine: tabEngine,
      wait: tabEngine?.waits[0],
      lockedBy: id === null ? undefined : elsewhere[id],
      cannotResume: id === null ? null : (sessions.get(id)?.imported?.resumeFailed ?? null),
      cacheAt: cacheOf(id, tabEngine?.state === 'running'),
      inFallback: false,
      paneOpen: false,
      paneFill: false,
      sidePane: null,
      sessionPane: undefined,
      terminalPane: null,
      sessionTerminals: [],
      box: { ...box, row: idleRow(tab) },
      ...idleSlots,
    };
  };
  const held = new Map((tabs?.tabs ?? []).flatMap((tab) => {
    const id = sessionOfTab(tab);
    return id === null ? [] : [[id, tab.id] as const];
  }));
  const tabFacts = JSON.stringify([...(tabs?.tabs ?? []), ...(tabs?.closed ?? [])].map((tab) => [labelOf(tab), tab.sessionId === null || tab.page !== null ? null : [states[tab.sessionId] ?? null, elsewhere[tab.sessionId] ?? null, fallbacks.includes(tab.sessionId), keepGoing[tab.sessionId] ?? null, keepWarm[tab.sessionId] ?? null]]));
  const tabLabel = useMemo(() => labelOf, [tabFacts]);
  const activeLabel = activeTab === undefined ? null : tabLabel(activeTab);
  useFrameSide(tabs, activeLabel?.name ?? 'Harness', activeLabel?.project ?? null, sessionId === null ? undefined : states[sessionId], post, focusPrompt);
  const activeIcon = windowIcon(activeTab?.page == null ? null : extensions.pages.find((item) => item.id === activeTab.page?.id)?.icon, presets.find((preset) => preset.id === ownPreset)?.icon);
  const iconKnown = tabs !== null && extensions !== noExtensions;
  const placed = useRef(false);
  useEffect(() => {
    if (remote === null || !iconKnown || placed.current) return;
    placed.current = true;
    const command = pageCommandOf(remote);
    if (command !== null) void extensions.runCommand(command.name, { ...(command.sessionId === undefined ? {} : { sessionId: command.sessionId }), ...(command.args === undefined ? {} : { args: command.args }) });
  }, [iconKnown, extensions]);
  useEffect(() => (iconKnown ? bridge()?.setWindowIcon?.(activeIcon) : undefined), [iconKnown, activeIcon]);
  const windowTitle = activeTab === undefined || activeLabel === null ? 'Harness' : `${!showsSession(activeTab) && activeLabel.project !== null ? `${activeLabel.project}: ` : ''}${activeLabel.name} - Harness`;
  useEffect(() => {
    document.title = windowTitle;
  }, [windowTitle]);
  const peerMarks = (tab: Tab, marks: TabMarks | null): TabMarks | null => {
    const id = sessionOfTab(tab);
    if (marks === null || id === null || known.sessions.get(id) === undefined || peers.devices?.of(id)?.online !== true) return marks;
    const warm = known.keepWarm[id];
    return {
      ...marks,
      warm: <TabWarmToggle view={warm} hours={settings.keepWarmHours} minutes={settings.keepWarmMinutes} onToggle={() => post({ type: 'keep-warm', sessionId: id, on: warm === undefined })} />,
      lit: <KeepWarmMark view={warm} />,
      icons: (
        <>
          {marks.icons}
          {known.states[id]?.tasks === true && <TasksIcon />}
          <KeepGoingMark view={known.keepGoing[id]} />
          <KeepWarmMark view={warm} />
        </>
      ),
    };
  };
  const tabState = useMemo(
    () =>
      (tab: Tab): TabMarks =>
        peerMarks(tab, remoteTabs.marks(tab, (device, session) => linkStateOf(devices.state, device, session))) ??
        (terminalPageOf(tab.page) !== null
          ? {
              icons: (
                <span data-testid="tab-terminal" className="text-faint">
                  <Icon name="term" className="size-3" />
                </span>
              ),
            }
          : tab.sessionId === null || tab.page !== null
            ? {}
            : {
                dot: isLive(states[tab.sessionId]) ? <StateDot state={states[tab.sessionId]} tasks={false} /> : null,
                warm: <TabWarmToggle view={keepWarm[tab.sessionId]} hours={settings.keepWarmHours} minutes={settings.keepWarmMinutes} onToggle={() => post({ type: 'keep-warm', sessionId: tab.sessionId ?? '', on: keepWarm[tab.sessionId ?? ''] === undefined })} />,
                lit: <KeepWarmMark view={keepWarm[tab.sessionId]} />,
                icons: states[tab.sessionId]?.tasks === true || elsewhere[tab.sessionId] !== undefined || fallbacks.includes(tab.sessionId) || keepGoing[tab.sessionId] !== undefined || keepWarm[tab.sessionId] !== undefined ? (
                  <>
                    {states[tab.sessionId]?.tasks === true && <TasksIcon />}
                    {(elsewhere[tab.sessionId] !== undefined || fallbacks.includes(tab.sessionId)) && (
                      <span data-testid="tab-lock" title={elsewhere[tab.sessionId] === undefined ? 'Runs in the terminal' : `Open in ${programName(elsewhere[tab.sessionId] as Elsewhere)}`} className="text-faint">
                        <Icon name="lock" className="size-3" />
                      </span>
                    )}
                    <KeepGoingMark view={keepGoing[tab.sessionId]} />
                    <KeepWarmMark view={keepWarm[tab.sessionId]} />
                  </>
                ) : undefined,
              }),
    [tabFacts, settings.keepWarmHours, settings.keepWarmMinutes, remoteTabs.key, devices.state, peers],
  );
  const tabHandlers = useHandlers({
    onActivate: activate,
    onClose: (tab: string) => closeTab(tab),
    onNew: () => post({ type: 'tab-new' }),
    onDragOut: (tab: string) => dragOut(tab),
    ...(showsKind('preset-save') ? { onSaveWindow: () => setSavingWindow(true) } : {}),
    onReopen: (tab: string) => post({ type: 'tab-reopen', tab }),
    onMenu: (tabId: string, at: { x: number; y: number }) => setMenu({ sessionId: sessionOfTab(tabs?.tabs.find((tab) => tab.id === tabId)), tabId, at }),
    onEdit: (tabId: string) => {
      const held = tabs?.tabs.find((tab) => tab.id === tabId);
      const id = sessionOfTab(held);
      if (held !== undefined && id !== null && heldTab(held)) startRename(id, tabId);
    },
    onRename: (tabId: string, name: string | null) => finishRename(sessionOfTab(tabs?.tabs.find((tab) => tab.id === tabId)) ?? '', name),
    onLock: lockTab,
  });
  const flip = (part: 'hidden' | 'pageHidden' | 'sidebarHidden' | 'statusHidden'): void => {
    const last = flips.current[part];
    const value = !(last !== undefined && performance.now() - last.at < flipMs ? last.value : rail[part]);
    flips.current[part] = { value, at: performance.now() };
    post({ type: 'rail', [part]: value });
  };
  const toggleRail = (): void => {
    if (railRoom) flip(onPages && remoteState?.view !== 'session' ? 'pageHidden' : 'hidden');
    else if (window.dispatchEvent(new Event(frameRailEvent, { cancelable: true }))) setRailOverlay(!railOverlay);
  };
  const railOfHost = useHandlers({ toggle: toggleRail });
  useEffect(() => frameLink?.onRail(railOfHost.toggle), []);
  useEffect(() => frameLink?.onRailPart(showRail), [showRail]);
  const [statusInHost, setStatusInHost] = useState(() => frameLink?.statusInHost() === true);
  useEffect(() => {
    if (frameLink?.statusInHost() === true) setStatusInHost(true);
    frameLink?.onStatus(() => setStatusInHost(true));
  }, []);
  useEffect(() => {
    if (remote?.view !== 'session') return;
    const owner = remote.session;
    const typedOf = typedTaker();
    frameLink?.onTyped((message) => {
      void drafts.load(owner).then((draft) => {
        saveDrafts();
        const next = typedOf(drafts.known(owner) ?? draft, message);
        if (message.text !== '') drafts.put(owner, next);
      });
    });
  }, [drafts]);
  const toggleSidebar = (): void => (sidebarRoom ? flip('sidebarHidden') : setSidebarOverlay(!sidebarOverlay));
  const toggleStatus = (): void => flip('statusHidden');
  const onStatusLayout = useHandlers({ run: (next: string[]) => post({ type: 'settings-change', key: 'statusLine', value: next }) }).run;
  const onModuleOptions = useHandlers({ run: (next: Record<string, Record<string, string>>) => post({ type: 'settings-change', key: 'moduleOptions', value: Object.keys(next).length === 0 ? undefined : next }) }).run;
  const onStatusRows = useHandlers({ run: (next: number) => post({ type: 'settings-change', key: 'statusLineRows', value: next }) }).run;
  const onModuleSizes = useHandlers({ run: (next: Record<string, string>) => post({ type: 'settings-change', key: 'moduleSizes', value: Object.keys(next).length === 0 ? undefined : next }) }).run;
  const chatHandlers = useHandlers({
    notice: (owner: string, id: number) => noticeDone(owner, id),
    turnDiff: (turn: string) => sessionId !== null && void extensions.runCommand(turnDiff, { sessionId, args: turn }),
    branch: () => sessionId !== null && void extensions.runCommand(gitOpenSession, { sessionId }),
    sent: (ids: readonly string[]) => setSends((current) => current.filter((send) => !ids.includes(send.row.id))),
    rewind: (promptId: string) => sessionId !== null && openRewind(sessionId, promptId),
    openSession: (id: string, options?: { newTab?: boolean; at?: OpenAt }) => openSession(id, options),
    sessionMenu: (id: string, at: { x: number; y: number }) => setMenu({ sessionId: id, tabId: null, at }),
    fork: (start: ForkStart, newTab: boolean) => sessionId !== null && post({ type: 'fork', source: sessionId, start, tab: newTab ? 'new' : 'here' }),
    stop: () => box.onStopKey(),
    showTasks: () => showRail('session-rail.tasks'),
    markRead: () => sessionId !== null && markRead(sessionId),
    stopTask: (taskId: string) => (sessionId === null ? Promise.resolve() : link.call('session-rail', 'stop', { sessionId, taskId })),
    strip: (tasks: readonly ChatTask[]) => (sessionId === null ? null : <ChatStrip extensions={extensions} sessionId={sessionId} tasks={tasks} />),
  });
  const taskHandlers = useMemo(() => ({ show: chatHandlers.showTasks, stop: chatHandlers.stopTask }), [chatHandlers]);
  const commandKey = menuCommands.map((command) => `${command.skill ? '*' : ''}${command.name}`).join(' ');
  const chatCommands = useMemo(() => menuCommands, [commandKey]);

  function zoomWindow(step: ZoomStep): void {
    if (stepZoom(windowZoom.current, step) === windowZoom.current) showZoomBadge(windowZoom.current, null);
    post({ type: 'zoom', step });
  }

  function zoom(event: Event, step: 'in' | 'out'): void {
    const at = panelAt(event);
    if (at === null) return zoomWindow(step);
    const next = stepPanelZoom(panelZooms, at.panel, step);
    changePanelZooms(next);
    showZoomBadge(next[at.panel] ?? defaultZoom, at.place);
  }

  return (
    <LiveLooks value={liveLooks}>
    <ListSortsContext value={listSorts}>
    <ModelChipsContext value={modelChips}>
    <CompactContext value={compact}>
    <SpellCheck value={spellCheck}>
    <BarChoicesContext value={barChoices}>
    <SnippetContext value={snippets}>
    <GlyphWaterLook value={settings.glyphWater ? settings.glyphWaterLook : null}>
    <KeyMap
      rows={keyRows}
      runCommand={runCommand}
      alone={aloneContext}
      handlers={{
        'zoom.in': (event) => zoom(event, 'in'),
        'zoom.out': (event) => zoom(event, 'out'),
        'zoom.reset': () => {
          changePanelZooms(defaultSettings.panelZoom);
          zoomWindow('reset');
        },
        'tab.new': () => post({ type: 'tab-new' }),
        'tab.reopen': () => post({ type: 'tab-reopen-last' }),
        'history.back': back,
        'settings.open': () => openPage(settingsPage, false),
        'devices.open': () => openPage(devicesPage, false),
        'session.menu': activeMenu,
        'session.markRead': () => {
          const id = sessionOfTab(activeTab);
          return activeTab === undefined || id === null || !heldTab(activeTab) ? false : markRead(id);
        },
        'session.sideChat': () => (activeTab?.sessionId == null || activeTab.page !== null ? false : showSideChat(activeTab.id)),
        menu: activeMenu,
        'history.forward': () => post({ type: 'history', to: 'forward' }),
        'sidebar.focus': () => document.querySelector<HTMLElement>('[data-testid="sidebar-list"]')?.focus(),
        'tab.close': () => activeTab !== undefined && closeTab(activeTab.id),
        'tab.next': () => step(1),
        'tab.previous': () => step(-1),
        'tab.1': () => goTo(0),
        'tab.2': () => goTo(1),
        'tab.3': () => goTo(2),
        'tab.4': () => goTo(3),
        'tab.5': () => goTo(4),
        'tab.6': () => goTo(5),
        'tab.7': () => goTo(6),
        'tab.8': () => goTo(7),
        'tab.last': () => goTo(-1),
        'tab.lock': () => activeTab !== undefined && lockTab(activeTab.id, activeTab.locked !== true),
        'tab.newTerminal': () => newTerminalTab(activeProject),
        'window.new': () => post({ type: 'window-new' }),
        'window.save': () => setSavingWindow(true),
        'session.rename': () => {
          const id = sessionOfTab(activeTab);
          return activeTab === undefined || id === null || !heldTab(activeTab) ? false : startRename(id, activeTab.id);
        },
        'session.nextNeedsYou': () => nextNeedsYou(),
        'terminal.toggle': openTerminals,
        'rail.toggle': toggleRail,
        'sidebar.toggle': toggleSidebar,
        'status.toggle': toggleStatus,
        'sounds.mute': () => requestMute('toggle'),
      }}
    >
      <DevicesProvider view={devices.state.view} remote={devices.state.remote} peers={devices.state.peers} homes={homes.current}>
      <LogoUpdateProvider view={builds} onUpdate={() => post({ type: 'build-update' })} onOpenUpdates={() => post({ type: 'tab-page', page: { id: settingsPage, state: { section: 'updates' } } })} onWhatsNewSeen={() => post({ type: 'whats-new-seen' })}>
      <Window
        logoDot={logoDot}
        logoIcon={activeIcon}
        panelZooms={panelZooms}
        sidebarWidth={rail.sidebarWidth}
        sidebarHidden={rail.sidebarHidden}
        sidebarOverlay={sidebarOverlay}
        onSidebarOverlayClose={() => setSidebarOverlay(false)}
        mainLeast={mainLeast}
        bare={remote !== null && remote.view !== 'window'}
        onSidebarWidth={(width) => post({ type: 'rail', sidebarWidth: width })}
        onSidebarToggle={toggleSidebar}
        railHidden={!railRoom ? !railOverlay : remoteState?.view === 'session' ? rail.hidden : railHidden}
        onRailToggle={toggleRail}
        statusHidden={rail.statusHidden || remoteState?.view === 'window' || remote?.view === 'page'}
        statusElsewhere={statusInHost || (remoteState !== null && remoteTabs.statusInFrame(remoteState))}
        statusRows={settings.statusLineRows}
        onStatusToggle={toggleStatus}
        {...(mutedUntil !== undefined ? { mute: <MuteButton until={mutedUntil} /> } : extensions === noExtensions || extensions.pages.some((item) => item.id === inboxPage) ? { mute: <span aria-hidden="true" className="w-[34px] flex-none" /> } : {})}
        settings={<TopSettingsButton open={openButton === settingsPage} onOpen={openPage} />}
        merged={merged}
        phone={{
          viewKey: activeTab === undefined ? null : `${activeTab.id}|${activeTab.sessionId ?? ''}|${activeTab.page?.id ?? ''}`,
          title: activeLabel == null ? 'Harness' : activeTab !== undefined && tabKind(activeTab) === 'page' && remoteTabOf(activeTab.page)?.view !== 'session' && activeLabel.project !== null ? `${activeLabel.project} · ${activeLabel.name}` : activeLabel.name,
          dot: activeTab === undefined ? undefined : tabState(activeTab).dot,
          device: activeTab === undefined || remoteTabOf(activeTab.page) === null ? undefined : tabState(activeTab).icons,
          onMenu: activeTab === undefined || sessionOfTab(activeTab) === null || !heldTab(activeTab) ? undefined : activeMenu,
          tabs: tabs !== null && <PhoneTabs state={tabs} labelOf={tabLabel} stateOf={tabState} onActivate={activate} onClose={closeTab} onNew={() => post({ type: 'tab-new' })} />,
        }}
        tabStrip={
          tabs !== null && !split && (
            <StableTabStrip state={tabs} labelOf={tabLabel} stateOf={tabState} {...tabHandlers} editing={renaming?.tabId ?? null} design={settings.tabDesign} />
          )
        }
        bars={
          <>
            {shutdown !== null && <ShutdownBar state={shutdown} sessions={sessions} onNow={() => post({ type: 'shutdown-now' })} onCancel={() => post({ type: 'shutdown-cancel' })} />}
            {remoteEnded && (
              <p role="alert" data-testid="remote-ended" className="rounded-[3px] border border-line2 px-4 py-2 text-muted">
                This remote window ended. Open it again from the other Device.
              </p>
            )}
            {(settingsNotice ?? extensionNotice) !== null && (
              <p role="status" className="rounded-[3px] border border-acc bg-tint px-4 py-2 text-acc2">
                {settingsNotice ?? extensionNotice}
              </p>
            )}
            <UpdateFailedBar />
            {peerNotices.bars}
            {problems.map((problem, index) => (
              <p key={index} role="alert" className="flex items-start gap-3 rounded-[3px] border border-red px-4 py-2 text-red">
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{problem}</span>
                <button type="button" aria-label="Close the message" title="Close the message" onClick={() => setProblems((current) => current.filter((item) => item !== problem))} className="flex-none text-muted hover:text-text">
                  <Icon name="x" />
                </button>
              </p>
            ))}
          </>
        }
        sidebarTop={
          <TopModule onNewSession={(newTab) => post({ type: 'tab-new-session', newTab })} lead={merged && sidebarInPlace && <TitleLead onSidebarToggle={toggleSidebar} drag logoDot={logoDot} logoIcon={activeIcon} />}>
            <SearchRow extensions={extensions} onSearch={searchCommand === undefined ? undefined : (text) => void extensions.runCommand('search.open', { args: text })} onOpen={openPage}>
              <ViewMenu settings={settings} change={(key, value) => post({ type: 'settings-change', key, value })} devices={settings.devices.enabled || otherSessions} onNewGroup={() => newGroup()} />
            </SearchRow>
            <PageButtons extensions={extensions} open={openButton} onOpen={openPage} onSession={() => post({ type: 'history', to: 'session' })} />
            <SidebarFilter
              text={sidebarFilter}
              mode={settings.filterMode}
              active={settings.filterActive}
              unread={settings.filterUnread}
              onText={setSidebarFilter}
              onMode={(mode) => post({ type: 'settings-change', key: 'filterMode', value: mode })}
              onActive={(on) => post({ type: 'settings-change', key: 'filterActive', value: on })}
              onUnread={(on) => post({ type: 'settings-change', key: 'filterUnread', value: on })}
            />
            <Backgrounds extensions={extensions} main={mainUi} />
          </TopModule>
        }
        sidebar={
          <>
            <Sidebar
              {...(sidebarPeers.devices === undefined ? {} : { devices: sidebarPeers.devices })}
              loading={!sessionsReady}
              filter={listFilter}
              sessions={[...listed.sessions.values()]}
              states={listed.states}
              held={held}
              activeSessionId={sessionId ?? remoteSession}
              projectViews={projectViews}
              now={now}
              onOpen={(id, newTab) => post({ type: 'open-session', sessionId: id, newTab })}
              onProjectView={(project, change) => post({ type: 'project-view', project, ...change })}
              onLeave={focusPrompt}
              onMarkRead={markRead}
              onMenu={(id, at) => setMenu({ sessionId: id, tabId: null, at })}
              editing={renaming !== null && renaming.tabId === null && renaming.dialog !== true ? renaming.sessionId : null}
              onEdit={(id) => startRename(id, null)}
              onRename={finishRename}
              inTerminal={new Set(fallbacks)}
              elsewhere={elsewhere}
              keepGoing={listed.keepGoing}
              keepWarm={listed.keepWarm}
              view={settings}
              marks={listed.marks}
              onPinOrder={(ids) => post({ type: 'pin-order', sessions: ids })}
              onMoveDrop={(id, folder) => setMoving({ sessionId: id, folder })}
              onProjectMenu={(project, at) => setProjectMenu({ project, at })}
              onNewSessionHere={(project) => post({ type: 'tab-new-session', folder: project })}
              onNewSessionOn={newSessionOn}
              groups={projectGroups}
              onGroup={runGroup}
              onGroupMenu={(group, at) => setGroupMenu({ group, at })}
              renamingGroup={renamingGroup}
              onGroupRenamed={(group, name) => {
                setRenamingGroup(null);
                if (name !== null) runGroup({ do: 'rename', id: group, name });
              }}
              onProjectOrder={(projects) => {
                post({ type: 'project-order', projects });
                if (settings.projectSort !== 'drag') post({ type: 'settings-change', key: 'projectSort', value: 'drag' });
              }}
            />
            <ModulePlace extensions={extensions} place="sidebar" sessionId={null} />
            {unreadCount !== undefined && <UnreadCount useCount={unreadCount} onCount={setUnread} />}
          </>
        }
        statusLine={<StableStatusLine extensions={extensions} layout={statusLayout} sessionId={remoteActive ? remoteSession : sessionId} onLayout={onStatusLayout} options={settings.moduleOptions} onOptions={onModuleOptions} sizes={settings.moduleSizes} onSizes={onModuleSizes} rows={settings.statusLineRows} onRows={onStatusRows} />}
      >
        {tabs === null || layout === null || tabs.tabs.length === 0 ? (
          <div className="flex min-h-0 flex-1 items-center justify-center">
            <Wait text="Restoring the Tabs…" />
          </div>
        ) : (
          <SplitArea
            layout={layout}
            focus={focusGroup?.id}
            strip={(group, focused, corner) =>
              split && (
                <div data-testid="group-strip" className="flex h-[46px] flex-none items-center pb-2 select-none" style={merged && corner.right ? { paddingRight: 'max(0px, var(--merge-right) - var(--rail-room))' } : undefined}>
                  {merged && corner.left && !sidebarInPlace && <TitleLead sidebarHidden={!sidebarOverlay} onSidebarToggle={toggleSidebar} drag logoDot={logoDot} logoIcon={activeIcon} />}
                  <StableTabStrip state={groupStates.get(group.id) ?? tabs} labelOf={tabLabel} stateOf={tabState} {...tabHandlers} editing={renaming?.tabId ?? null} group={group.id} focused={focused} design={settings.tabDesign} />
                </div>
              )
            }
            railAfter={() => (!railHidden && railRoom ? groupRailWidth(railColumns, rail.width) : 0)}
            onPlace={(tab, target) => post({ type: 'tab-place', tab, ...target })}
            onResize={(id, ratio) => post({ type: 'tab-resize', split: id, ratio })}
            onFocus={(group) => activate(group.active)}
            aside={
              split && (
                <GroupRail
                  hidden={railHidden}
                  width={rail.width}
                  columns={railColumns}
                  least={mainLeast}
                  onWidth={(width) => post({ type: 'rail', width })}
                  overlay={railOverlay}
                  overlayWidth={rail.overlayWidth}
                  onOverlayWidth={(width) => post({ type: 'rail', overlayWidth: width })}
                  onOverlayClose={() => setRailOverlay(false)}
                  onRoom={onRailRoom}
                >
                  {railPlace}
                </GroupRail>
              )
            }
            render={(group, focused) => {
              const activeTab = tabs.tabs.find((tab) => tab.id === group.active);
              const { sessionId, page, terminalTab, draftTab, engine, wait, lockedBy, cannotResume, cacheAt, inFallback, paneOpen, paneFill, sidePane, sessionPane, terminalPane, sessionTerminals, box, pasteSlot, cardHandlers, replies } = viewOf(activeTab, focused);
              const railProps = {
                railShown: !railHidden && !split,
                overlay: railOverlay && !split,
                onOverlayClose: () => setRailOverlay(false),
                onRoom: split ? undefined : onRailRoom,
                overlayWidth: rail.overlayWidth,
                onOverlayWidth: (width: number | null) => post({ type: 'rail', overlayWidth: width }),
                railWidth: rail.width,
                railColumns,
                onRailWidth: (width: number | null) => post({ type: 'rail', width }),
                rail: railPlace,
              };
              const withRail = (node: ReactNode): ReactNode => (split ? node : <SessionLayout main={node} {...railProps} />);
              return terminalTab !== null && activeTab !== undefined ? withRail(
          <Page>
            <TerminalPlace fill>
              <TerminalTab
                key={activeTab.id}
                terminal={terminals.terminals.find((terminal) => terminal.sessionId === terminalTab.owner)}
                command={terminalTab.command}
                windowsEnd={terminals.windowsEnd === true}
                outputs={terminalOutputs}
                onOpen={() => post({ type: 'terminal-tab', tab: activeTab.id, run: false })}
                onRunAgain={() => post({ type: 'terminal-tab', tab: activeTab.id, run: true })}
                onClose={() => closeTab(activeTab.id)}
                onInput={(id, data) => post({ type: 'terminal-input', id, data })}
                onResize={(id, cols, rows) => post({ type: 'terminal-resize', id, cols, rows })}
                onWake={(id, cols, rows) => post({ type: 'terminal-wake', id, cols, rows })}
              />
            </TerminalPlace>
          </Page>
        ) : page !== null && page.id === devicesPage ? withRail(
          <PagePart section="devices" onBack={back}>
            <DevicesPage state={devices.state} shares={settings.devices.shares} ownColor={settings.devices.color} send={devices.send} request={devices.request} copy={settingsCopy} onSettings={() => post({ type: 'tab-page', page: { id: settingsPage, state: { section: 'devices' } } })} onFiles={(device) => post({ type: 'tab-page', page: { id: phoneFilesPage, state: { device, path: null } } })} />
          </PagePart>
        ) : phonePageOf(page) !== null && activeTab !== undefined ? withRail(
          <PagePart section="devices" onBack={back}>
            <PhoneFilesPlace state={devices.state} page={phonePageOf(page)} files={phoneFiles} onOpen={(device, path) => post({ type: 'tab-page', page: { id: phoneFilesPage, state: { device, path } } })} onReplace={(device, path) => post({ type: 'tab-page-state', tab: activeTab.id, state: { device, path } })} />
          </PagePart>
        ) : page !== null && page.id === settingsPage ? withRail(
          <PagePart section="settings" onBack={back}>
            <SettingsPage
              settings={settings}
              picked={settingsPicked}
              pairedPc={devices.state.view?.devices.some((device) => device.kind === 'pc' && device.state === 'trusted') === true}
              rows={keyRows}
              builds={builds}
              extensionSections={extensions.settingsSections}
              section={(page.state as { section?: string } | undefined)?.section ?? null}
              onSection={(section) => activeTab !== undefined && post({ type: 'tab-page-state', tab: activeTab.id, state: { section } })}
              onChange={(key, value) => post({ type: 'settings-change', key, value })}
              onApply={(build) => post({ type: 'build-apply', build })}
              onRollBack={() => post({ type: 'build-roll-back' })}
              onUpdate={() => post({ type: 'build-update' })}
              onUpdateCheck={() => post({ type: 'build-update-check' })}
              builtIn={entries.map((entry) => ({ name: entry.name, server: entry.server === true, loaded: extensions.off?.includes(entry.name) !== true, ...(entry.about === undefined ? {} : { about: entry.about }) }))}
              onRestart={(parts) => post({ type: 'restart', parts })}
              onRebuildIndex={() => post({ type: 'search-rebuild' })}
              devices={<DeviceSettings state={devices.state} shares={settings.devices.shares} ownColor={settings.devices.color} promptsFromDevices={settings.devices.promptsFromDevices} alertsFromDevices={settings.devices.alertsFromDevices} agentsReach={settings.devices.agentsReach} onAgentsReach={(on) => post({ type: 'settings-change', key: 'devices', value: { ...settings.devices, agentsReach: on } })} send={devices.send} request={devices.request} onPrompts={(on) => post({ type: 'settings-change', key: 'devices', value: { ...settings.devices, promptsFromDevices: on } })} onAlerts={(on) => post({ type: 'settings-change', key: 'devices', value: { ...settings.devices, alertsFromDevices: on } })} onOpenPage={() => openPage(devicesPage, false)} copy={settingsCopy} sync={settings.devices.sync} onSync={(sync) => post({ type: 'settings-change', key: 'devices', value: { ...settings.devices, sync } })} ownView={settings.devices.ownView} onOwnView={frameLink === null ? (ownView) => post({ type: 'settings-change', key: 'devices', value: { ...settings.devices, ownView } }) : undefined} />}
              windows={<WindowPresets presets={presets} labelOf={(tab) => tabLabel(tab).name} onOpen={(preset) => post({ type: 'window-preset', preset })} onShortcut={setShortcutFor} onRename={(preset, name) => post({ type: 'preset-rename', preset, name })} onIcon={(preset, icon) => post({ type: 'preset-icon', preset, icon })} onDelete={(preset) => post({ type: 'preset-delete', preset })} />}
              engine={engineFacts}
              account={account}
              accountRound={signInRound}
              onAccountRead={() => {
                setAccount(null);
                post({ type: 'account-read' });
              }}
              onDialog={(kind) => post({ type: 'dialog-run', kind, sessionId: null })}
              general={{
                autostart,
                onAutostart: (on) => void bridge()?.setAutostart?.(on).then(setAutostart),
                riderFound,
                models,
                commands: engineCommands,
                adminSessions: <AdminSessions views={adminMode} nameOf={(id) => (formTab(id) === undefined ? (sessions.get(id)?.name ?? id) : 'New Session')} onOpen={openAdmin} onOff={(id) => (id === null ? post({ type: 'admin-mode', sessionId: null, on: false }) : setAdmin(id, false))} />,
                adminLog: (
                  <AdminLog
                    onOpen={() =>
                      new Promise((resolve) => {
                        const call = ++calls.current;
                        actionResults.current.set(call, resolve);
                        post({ type: 'admin-log', id: call });
                      })
                    }
                  />
                ),
                onPickRider: bridge() === undefined ? undefined : () => void bridge()?.pickFiles(riderFound).then((files) => files[0] !== undefined && post({ type: 'settings-change', key: 'riderPath', value: files[0] })),
              }}
            />
            {sessionTerminals.length > 0 && <TerminalPlace>{terminalPane}</TerminalPlace>}
          </PagePart>
        ) : remoteTabOf(page) !== null && activeTab !== undefined ? (
          split ? <Page>{remoteTabs.view(activeTab)}</Page> : <SessionLayout main={<Page>{remoteTabs.view(activeTab)}</Page>} {...railProps} railShown={false} overlay={false} />
        ) : page !== null && page.id !== 'new-session' && activeTab !== undefined ? withRail(
          <ExtensionPage
            key={activeTab.id}
            extensions={extensions}
            id={page.id}
            state={page.state}
            setState={(state) => post({ type: 'tab-page-state', tab: activeTab.id, state })}
            onBack={back}
            notices={<LocalNotices notices={(notices[draftOwner(activeTab)] ?? []).slice(-3)} onAction={(id) => noticeDone(draftOwner(activeTab), id)} onClose={(id) => noticeGone(draftOwner(activeTab), id)} closeAfterMs={10_000} />}
          />
        ) : (
          <SessionLayout
            terminalFill={paneOpen && paneFill}
            chatCompact={inFallback && !draftTab}
            paneFill={!draftTab && sidePane !== null && sessionPane?.fill === true}
            pane={
              !draftTab &&
              sidePane !== null &&
              sessionId !== null && (
                <PaneFrame
                  key={`${sessionId}:${sidePane.id}`}
                  pane={sidePane}
                  sessionId={sessionId}
                  state={sessionPane?.states[sidePane.id]}
                  width={sessionPane?.width ?? null}
                  fill={sessionPane?.fill === true}
                  focus={paneFocus}
                  onLeave={focusPrompt}
                  onChange={(change) => {
                    if (change.pane === null) closePane(sessionId);
                    else post({ type: 'pane', sessionId, ...(change.width === undefined ? {} : { width: change.width }), ...(change.fill === undefined ? {} : { fill: change.fill }), ...('state' in change ? { state: { pane: sidePane.id, value: change.state } } : {}) });
                  }}
                />
              )
            }
            terminal={terminalPane}
            chat={
              activeTab !== undefined &&
              (draftTab && remote !== null && !showsKind('send-prompt') ? (
                <div data-testid="remote-no-control" className="flex min-h-0 flex-1 items-center justify-center px-6">
                  <p className="max-w-[60ch] text-center text-muted">{`${devices.state.remote?.device.name ?? 'The other PC'} does not share Control with this Device, so a new Session cannot start here.`}</p>
                </div>
              ) : draftTab ? (
                <NewSessionTab
                  key={activeTab.id}
                  tab={activeTab}
                  onChange={(state) => post({ type: 'tab-page-state', tab: activeTab.id, page: 'new-session', state })}
                  options={(state, change) => (
                    <>
                      <NewSessionOptions state={state} change={change} defaults={engineDefaults} models={models} projects={projects} git={(folder) => (folder === null ? null : (gitFolders[knownFolder(folder)] ?? null))} view={(folder) => (folder === null ? null : (folderViews[knownFolder(folder)] ?? null))} round={`${settingsRound} ${settings.defaultModel} ${settings.defaultEffort} ${settings.defaultPermissionMode}`} onFolder={askFolder} isFolder={isFolder} continueList={(folder) => <ContinueList key={folder} sessions={continueSessions(continueChoices, folder, known.marks)} states={known.states} now={now} deviceOf={(id) => peers.devices?.of(id) ?? null} onOpen={(id) => (parsePeerKey(id) === null ? post({ type: 'open-session', sessionId: id, draftFrom: draftOwner(activeTab) }) : void continueAway(id, draftOwner(activeTab)))} />} lists={folderLists} onDevice={(device, only) => folderLists !== undefined && post({ type: 'settings-change', key: 'newSessionDevicesOff', value: nextDevicesOff(folderLists.devices, settings.newSessionDevicesOff, device, only) })} places={devicePlaces} devices={launchDevices} onAway={(pick) => pick.terminal === true ? newTerminalOn(pick.device, pick.folder, activeTab.id) : openAway({ type: 'open-remote', device: pick.device, view: 'page', page: 'new-session', folder: pick.folder, ...(pick.place === undefined ? {} : { place: pick.place }), ...(pick.fresh === true ? { fresh: true } : {}), form: newLinkId(), here: activeTab.id }, state)} />
                      {asks[activeTab.id] !== undefined && <AskCard ask={asks[activeTab.id] as Ask} onAnswer={(yes, wait) => post({ type: 'ask-answer', tab: activeTab.id, yes, ...(wait === true ? { wait } : {}) })} />}
                    </>
                  )}
                  box={(state, change) => (
                    <>
                      <LocalNotices notices={notices[draftOwner(activeTab)] ?? []} onAction={(id) => noticeDone(draftOwner(activeTab), id)} />
                      {continuesSession(state) ? null : state.mode === 'terminal' ? (
                        <NewTerminalBox
                          state={state}
                          change={change}
                          projects={projects}
                          shell={settings.defaultShell}
                          recent={recentCommands}
                          onRecent={askRecent}
                          onRun={(command) => post({ type: 'terminal-run', tab: activeTab.id, command })}
                          onRemove={(folder, command) => post({ type: 'recent-command-remove', folder, command })}
                        />
                      ) : (
                        <ChatContext value={{ ...noChat, files: fileActions }}>
                          <OwnedPromptBox {...box} owner={draftOwner(activeTab)} readOnly={reconnecting ? 'Reconnecting' : formFrame.waiting > 0 ? 'Send is off until your files are here' : null} sendKeepsStash pasteInto={pasteSlot} />
                        </ChatContext>
                      )}
                    </>
                  )}
                  summary={<ModulePlace extensions={extensions} place="new-session" sessionId={null} />}
                  actions={extensions.newSessionActions}
                  water={settings.glyphWater}
                />
              ) : sessionId !== null ? (
                <ChatParts value={{ banner: lockedBy === undefined ? (fallbacks.includes(sessionId) ? <p role="status" data-testid="fallback-banner" className="border-b border-line bg-tint px-4 py-2 text-acc2">Runs in the terminal. Move back to send from the chat view.</p> : cannotResume !== null ? (
                      <div role="status" data-testid="import-banner" className="flex items-center gap-3 border-b border-line bg-tint px-4 py-2 text-acc2">
                        <p className="min-w-0 flex-1">{cannotResume} You can still Fork and export it.</p>
                        <button type="button" className="btn btn-secondary flex-none" onClick={() => post({ type: 'import-retry', sessionId })}>
                          Try again
                        </button>
                      </div>
                    ) : undefined) : <ElsewhereBanner info={lockedBy} onFork={() => post({ type: 'fork', source: sessionId, start: { kind: 'latest' }, tab: 'here' })} onOpenAnyway={() => post({ type: 'open-anyway', sessionId })} />, footer: <div className="relative"><DockedArea
                      card={engine === undefined || lockedBy !== undefined ? null : <WaitCards waits={engine.waits} project={sessions.get(sessionId)?.project?.name ?? 'this Project'} onAnswer={(id, answer) => post({ type: 'answer', sessionId, id, answer })} />}
                      handlers={cardHandlers}
                      items={[
                        ...(asks[activeTab.id] === undefined ? [] : [<AskCard key="ask" ask={asks[activeTab.id] as Ask} onAnswer={(yes, wait) => post({ type: 'ask-answer', tab: activeTab.id, yes, ...(wait === true ? { wait } : {}) })} />]),
                        ...(cacheAt === null ? [] : [<CacheNotice key={`cache-${sessionId}`} cacheAt={cacheAt} size={facts[sessionId]?.context?.size ?? 0} warm={keepWarm[sessionId]} onKeepWarm={() => post({ type: 'keep-warm', sessionId, on: true })} />]),
                        ...(cuts[sessionId] === undefined ? [] : [<ContinueBanner key="continue" cutAt={cuts[sessionId]} answer={`${notices[sessionId]?.length ?? 0}|${engine?.state ?? ''}|${asks[activeTab.id]?.kind ?? ''}|${reconnecting}`} onContinue={() => post({ type: 'continue', sessionId })} />]),
                        ...(limitNotices[sessionId]?.asked === true || (states[sessionId]?.limitWait !== undefined && limitNotices[sessionId]?.waited !== states[sessionId]?.limitWait)
                          ? [<LimitNotice key="limit" name={states[sessionId]?.limitName ?? null} resetsAt={states[sessionId]?.limitWait ?? null} onWait={() => setLimitNotices((current) => ({ ...current, [sessionId]: { asked: false, waited: states[sessionId]?.limitWait ?? null } }))} />]
                          : []),
                      ]}
                      notes={engine?.stopReason != null && cuts[sessionId] === undefined ? [{ key: 'stop', text: engine.stopReason, ...(engine.stopReason.includes('claude auth login') ? { action: { label: 'Sign in', run: () => post({ type: 'dialog-run', kind: 'login', sessionId }) } } : {}) }] : []}
                    >
                      <OwnedPromptBox
                        {...box}
                        owner={sessionId}
                        pasteInto={pasteSlot}
                        card={wait !== undefined}
                        running={engine?.state === 'running' || (shells[sessionId]?.length ?? 0) > 0}
                        {...(fallbacks.includes(sessionId) ? { instead: { label: 'Move back', off: (() => {
                          const status = fallbackStates.find((item) => item.sessionId === sessionId)?.status;
                          return status === 'busy' ? 'The CLI works. Move back when it is idle.' : status === 'waiting' ? 'The CLI waits for you. Move back when it is idle.' : null;
                        })(), run: () => post({ type: 'fallback-back', id: ++calls.current, sessionId }) } } : {})}
                        readOnly={reconnecting ? 'Reconnecting' : !sessionsReady && engine === undefined && !sessions.has(sessionId) ? 'Send is off while the Session opens' : fallbacks.includes(sessionId) ? 'The Session runs in the terminal pane.' : lockedBy !== undefined ? `Send is off while ${programName(lockedBy)} has this Session open` : cannotResume !== null ? 'This imported Session cannot resume here.' : null}
                        onSend={(draft) => (wait === undefined ? box.onSend(draft) : routed(draft) || cardHandlers.current?.text?.(draftText(draft.parts)))}
                        onSendNow={(draft) => post({ type: 'send-now', tab: activeTab.id, draft })}
                        onTakeBack={(queues[sessionId]?.length ?? 0) > 0 ? () => {
                          saveDrafts();
                          post({ type: 'queue-take', sessionId });
                        } : undefined}
                        upHint={upToEdit === sessionId}
                        onUpToEdit={() => {
                          setUpToEdit(null);
                          post({ type: 'up-to-edit', sessionId });
                        }}
                        onRewindMenu={() => openRewind(sessionId, null)}
                        side={<SideChatButton tab={activeTab.id} sessionId={sessionId} />}
                      />
                    </DockedArea>
                    <SideChatPanel
                      key={sessionId}
                      tab={activeTab.id}
                      sessionId={sessionId}
                      view={sideChats[sessionId]}
                      blocked={lockedBy !== undefined ? `No Side chat while ${programName(lockedBy)} has this Session open.` : fallbacks.includes(sessionId) ? 'No Side chat while the Session runs in the terminal pane.' : cannotResume !== null ? 'No Side chat: this imported Session cannot resume here.' : null}
                      cacheAt={cacheAt}
                      size={facts[sessionId]?.context?.size ?? 0}
                      models={models}
                      session={{ model: facts[sessionId]?.launch.model ?? engineDefaults.model ?? 'default', effort: facts[sessionId]?.launch.effort ?? engineDefaults.effort ?? 'default' }}
                      onPick={(pick) => post({ type: 'side-pick', sessionId, model: pick.model, effort: effortLevels.find((level) => level === pick.effort) ?? null })}
                      onLoad={() => post({ type: 'side-load', sessionId })}
                      onAsk={(question) => post({ type: 'side-ask', sessionId, question })}
                      onStop={() => post({ type: 'side-stop', sessionId })}
                      onClear={() => post({ type: 'side-clear', sessionId })}
                      onToPrompt={(text) => pasteSlot.current?.(text)}
                    /></div>, tail: <>
                    {(shells[sessionId] ?? []).map((row) => (
                      <Shell key={row.id} row={{ kind: 'shell', ...row }} running />
                    ))}
                    <QueueRows
                      rows={lockedBy === undefined ? (queues[sessionId] ?? []) : []}
                      waitsFor={states[sessionId]?.limitWait ?? null}
                      commands={menuCommands}
                      onEdit={(uuid) => {
                        saveDrafts();
                        post({ type: 'queue-edit', sessionId, uuid });
                      }}
                      onSendNow={(uuid) => post({ type: 'queue-send-now', sessionId, uuid })}
                      onRemove={(uuid) => post({ type: 'queue-remove', uuid })}
                      onMove={(order) => post({ type: 'queue-move', sessionId, order })}
                    />
                    </>, header: <>
                    <ChatHeaderItems extensions={extensions} sessionId={sessionId} />
                    {showsKind('terminal-new') && (
                      <button type="button" aria-label="Terminal" aria-pressed={paneOpen} onClick={() => (paneOpen ? hideTerminals() : openTerminals())} className={`flex h-7 items-center rounded-[3px] border border-line2 px-2 hover:text-text ${paneOpen ? 'bg-raised text-text' : ''}`}>
                        <Icon name="term" className="size-3.5" />
                      </button>
                    )}
                    </>, cover: focused && stopAsk === sessionId && engine?.state === 'running' && (
                    <StopDialog
                      onStop={() => {
                        setStopAsk(null);
                        box.onStop();
                      }}
                      onClose={() => setStopAsk(null)}
                    />
                  ) }}>
                <StableChatView
                  cut={cuts[sessionId] !== undefined}
                  key={`${activeTab.id}:${sessionId}`}
                  link={chatLink}
                  sessionId={sessionId}
                  find={finding?.sessionId === sessionId ? finding : undefined}
                  renderers={extensions.chatRenderers}
                  turnEnds={extensions.turnEndItems}
                  {...(extensions.commands.some((command) => command.name === turnDiff) ? { onTurnDiff: chatHandlers.turnDiff } : {})}
                  {...(extensions.commands.some((command) => command.name === gitOpenSession) ? { onBranch: chatHandlers.branch } : {})}
                  onRewind={chatHandlers.rewind}
                  {...(extensions.modules.some((item) => item.id === 'session-rail.tasks') ? { onTasks: taskHandlers } : {})}
                  {...(states[sessionId]?.needs?.kind === 'error' || states[sessionId]?.needs?.kind === 'cut-off' ? { onMarkRead: chatHandlers.markRead } : {})}
                  {...(engine?.state === 'running' || (shells[sessionId]?.length ?? 0) > 0 ? { onStop: chatHandlers.stop } : {})}
                  files={fileActions}
                  {...(signIn === undefined ? {} : { signIn })}
                  phrases={settings.activityPhrases}
                  thinkingVideo={settings.thinkingVideo}
                  thinkingVideoFit={settings.thinkingVideoFit}
                  agentsVideo={agentsVideoOn(settings)}
                  wrap={settings.chatWrap}
                  commands={chatCommands}
                  banner={chatSlots.banner}
                  cover={chatSlots.cover}
                  footer={chatSlots.footer}
                  replies={replies}
                  tail={chatSlots.tail}
                  sends={sends.length === 0 ? noSends : sendsIn(sends, activeTab.id, sessionId)}
                  onSent={chatHandlers.sent}
                  notices={notices[sessionId] ?? noNotices}
                  onNotice={chatHandlers.notice}
                  onOpenSession={chatHandlers.openSession}
                  onSessionMenu={chatHandlers.sessionMenu}
                  onFork={chatHandlers.fork}
                  compact={fallbacks.includes(sessionId)}
                  strip={chatHandlers.strip}
                  headerItems={chatSlots.header}
                />
                </ChatParts>
              ) : (
                null
              ))
            }
            {...railProps}
          />
        );
            }}
          />
        )}
      </Window>
      </LogoUpdateProvider>
      </DevicesProvider>
      {zoomBadge}
      {reconnecting && (
        <p role="status" data-testid="reconnecting" className="pointer-events-none fixed top-[62px] left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-[3px] border border-acc bg-raised px-4 py-2 text-acc2 shadow-(--shadow-float)">
          <Spinner />
          Reconnecting
        </p>
      )}
      {settings.screenFacts && <ScreenFacts build={String(builds.builds.find((build) => build.current)?.number ?? 'unknown')} />}
      {menu !== null && menuOf(menu).length > 0 && <SessionMenu groups={shownItems(menuOf(menu))} at={menu.at} onClose={() => setMenu(null)} />}
      <LargeViewHost zoomSpeed={settings.pictureZoomSpeed} />
      {pathMenu !== null && <SessionMenu groups={shownItems(pathItems(pathMenu))} at={pathMenu.at} onClose={() => setPathMenu(null)} />}
      {definitions.view}
      <ExtensionMenu />
      {fileMenu !== null && (
        <SessionMenu
          groups={shownItems(fileMenuGroups(fileMenu, {
            copyImage: async (file) => {
              const shell = bridge();
              if (shell?.copyImage === undefined) return (await copyPicture(previewUrl(file))) ? null : 'The image could not be copied.';
              if (await shell.copyImage(file)) return null;
              const png = await pngOf(previewUrl(file));
              return png !== null && (await shell.copyImage(file, png)) ? null : 'The image could not be copied.';
            },
            saveImage: async (file) => {
              const shell = bridge();
              if (shell?.saveImage === undefined) return savePicture(previewUrl(file), file), null;
              await shell.saveImage(file);
              return null;
            },
            open: (file) => pathAction('open', file, null),
            editor: (file, line) => pathAction('open-in-editor', file, line),
            attach: (id, file) => post({ type: 'attach-mention', sessionId: id, path: file }),
            copy: copyText,
            copyFile: (file) => bridge()?.copyFile?.(file) ?? Promise.resolve('Copy needs the Harness window.'),
            show: (file) => pathAction('show-in-explorer', file, null),
          }, showsKind('path-action') ? null : (awayFrom(devices.state) ?? 'the other PC')))}
          at={fileMenu.at}
          onClose={() => setFileMenu(null)}
        />
      )}
      {savingWindow && tabs !== null && (
        <SaveWindowDialog
          name={`Harness - ${activeTab === undefined ? 'window' : tabLabel(activeTab).name}`}
          tabs={tabs.tabs.map((tab) => tabLabel(tab).name)}
          presets={presets}
          folder={bridge()?.shortcutFolder?.() ?? Promise.resolve(null)}
          {...(bridge()?.pickFolder === undefined ? {} : { onPickFolder: bridge()?.pickFolder })}
          onSave={(name, folder, replace, icon) =>
            new Promise((resolve) => {
              const call = ++calls.current;
              presetWaits.current.set(call, (preset) => {
                const write = bridge()?.writeShortcut;
                if (preset === null) resolve({ error: 'The engine server did not save the window.' });
                else if (write === undefined) resolve({ error: 'Only the window of the Harness writes shortcuts.' });
                else void write({ preset: preset.id, name: preset.name, folder, icon }).then(resolve, (error: unknown) => resolve({ error: String(error) }));
              });
              post({ type: 'preset-save', id: call, name, icon, ...(replace === undefined ? {} : { replace }) });
            })
          }
          onShow={(file) => void pathAction('show-in-explorer', file, null)}
          onClose={() => setSavingWindow(false)}
        />
      )}
      {shortcutFor !== null && (
        <SaveWindowDialog
          title="Create shortcut"
          fixedName
          name={shortcutFor.name}
          icon={shortcutFor.icon}
          tabs={shortcutFor.state.tabs.map((tab) => tabLabel({ ...tab, locked: tab.locked === true }).name)}
          presets={presets}
          folder={bridge()?.shortcutFolder?.() ?? Promise.resolve(null)}
          {...(bridge()?.pickFolder === undefined ? {} : { onPickFolder: bridge()?.pickFolder })}
          onSave={(_name, folder, _replace, icon) => {
            if (icon !== shortcutFor.icon) post({ type: 'preset-icon', preset: shortcutFor.id, icon });
            return bridge()?.writeShortcut?.({ preset: shortcutFor.id, name: shortcutFor.name, folder, icon }) ?? Promise.resolve({ error: 'Only the window of the Harness writes shortcuts.' });
          }}
          onShow={(file) => void pathAction('show-in-explorer', file, null)}
          onClose={() => setShortcutFor(null)}
        />
      )}
      {renaming?.dialog === true && (
        <Dialog title="Rename Session" onClose={() => setRenaming(null)}>
          <div className="flex items-center gap-2">
            <RenameField name={known.sessions.get(renaming.sessionId)?.name ?? rawId(renaming.sessionId).slice(0, 8)} onDone={(name) => finishRename(renaming.sessionId, name)} inDialog />
          </div>
          <p className="text-[12px] text-faint">Enter saves the name. Esc keeps the old one.</p>
        </Dialog>
      )}
      {moving !== null && movingSession !== undefined && (
        <MoveDialog key={`${moving.sessionId}:${moving.folder ?? ''}`} session={movingSession} projects={movingPeer === null ? projects : projectsOn(movingPeer.device)} {...(movingPeer === null ? {} : { device: deviceName.current(movingPeer.device) })} target={moving.folder} check={moveCheck} onMove={(folder) => moveCall(folder, true)} {...(movingPeer !== null || bridge()?.pickFolder === undefined ? {} : { onBrowse: bridge()?.pickFolder })} onClose={() => setMoving(null)} />
      )}
      {warmAsk?.kind === 'menu' && (
        <KeepWarmMenu
          at={warmAsk.at}
          list={warmList}
          warmCount={Object.keys(keepWarm).length}
          onDialog={() => setWarmAsk({ kind: 'dialog' })}
          onAllOff={() => Object.keys(keepWarm).forEach((id) => post({ type: 'keep-warm', sessionId: id, on: false, all: true }))}
          onSettings={() => post({ type: 'tab-page', page: { id: settingsPage, state: { section: 'keep-warm' } } })}
          onClose={() => setWarmAsk((current) => (current?.kind === 'menu' ? null : current))}
        />
      )}
      {warmAsk?.kind === 'dialog' && <KeepWarmDialog list={warmList} sessions={sessions} hours={settings.keepWarmHours} minutes={settings.keepWarmMinutes} onKeep={(ids) => ids.forEach((id) => post({ type: 'keep-warm', sessionId: id, on: true }))} onClose={() => setWarmAsk(null)} />}
      {unityFork !== null && (
        <UnityForkDialog
          device={deviceName.current(unityFork.device)}
          onYes={() => {
            post(unityFork.message);
            setUnityFork(null);
          }}
          onClose={() => setUnityFork(null)}
        />
      )}
      {deleting !== null && <DeleteConfirm plan={deleting.plan} device={deletingPeer === undefined ? null : deviceName.current(deletingPeer)} onConfirm={() => post({ type: 'delete-run', id: deleting.id, sessionIds: deleting.sessionIds })} onClose={() => setDeleting(null)} />}
      {rewindMenu !== null && (
        <RewindMenu
          key={`${rewindMenu.sessionId}:${rewindMenu.at ?? ''}`}
          targets={rewindTargets?.sessionId === rewindMenu.sessionId ? rewindTargets.targets : null}
          at={rewindMenu.at}
          off={rewindOff(rewindMenu.sessionId)}
          error={rewindError}
          {...(extensions.commands.some((command) => command.name === rewindPreview) ? { onShowDiff: (prompt: string) => void extensions.runCommand(rewindPreview, { sessionId: rewindMenu.sessionId, args: prompt }) } : {})}
          onRestore={(prompt, restore) => {
            setRewindError(null);
            post({ type: 'rewind', sessionId: rewindMenu.sessionId, prompt, restore });
          }}
          onClose={() => setRewindMenu(null)}
        />
      )}
      {closeAsk !== null && (
        <CloseTerminalTab
          windowsEnd={terminals.windowsEnd === true}
          onClose={() => {
            closeAsk.close();
            setCloseAsk(null);
          }}
          onCancel={() => setCloseAsk(null)}
        />
      )}
      {tabs !== null && layout !== null && remoteTabs.frames(tabs.tabs, groupsOf(layout).map((group) => group.active), tabs.active)}
      {projectMenu !== null && <SessionMenu label="Project menu" groups={shownItems(projectMenuGroups(projectMenu.project))} at={projectMenu.at} onClose={() => setProjectMenu(null)} />}
      {merging !== null && <MergeDialog places={peers.devices?.places(merging) ?? []} projects={projects} onMerge={(path) => (peers.devices?.places(merging) ?? []).forEach((place) => post({ type: 'project-join', device: place.device.id, project: place.path, to: 'with', path }))} onClose={() => setMerging(null)} />}
      {groupMenu !== null && <SessionMenu label="Group menu" groups={groupMenuGroups(groupMenu.group, projectGroups, runGroup, setRenamingGroup)} at={groupMenu.at} onClose={() => setGroupMenu(null)} />}
      {projectDialog !== null && (
        <ProjectSettingsDialog
          key={projectDialog.project}
          name={projectDialog.name}
          path={rawId(projectDialog.project)}
          settings={projectSettings[projectDialog.project] ?? null}
          models={models}
          onSave={(next) => {
            post({ type: 'project-settings-save', project: projectDialog.project, settings: next });
            setProjectDialog(null);
          }}
          onClose={() => setProjectDialog(null)}
        />
      )}
      {info !== null && infoSession !== undefined && <SessionInfo session={infoSession} now={now} words={infoWords?.sessionId === info ? infoWords.words : null} size={infoSize?.sessionId === info && infoSize.size !== null ? (infoSize.size === 'unknown' ? 'unknown' : formatSize(infoSize.size)) : null} marks={known.marks.sessions[info]} onClose={() => setInfo(null)} />}
    </KeyMap>
    </GlyphWaterLook>
    </SnippetContext>
    </BarChoicesContext>
    </SpellCheck>
    </CompactContext>
    </ModelChipsContext>
    </ListSortsContext>
    </LiveLooks>
  );
}
