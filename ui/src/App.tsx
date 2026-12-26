import { createContext, memo, startTransition, useCallback, useDeferredValue, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import type { AutostartState, ClientMessage, EngineState, FallbackState, PaneState, ProjectGroupAction, RailState, QueueRow, ServerMessage, ShellRow, ShutdownState } from '@harness/protocol';
import type { BuildsView } from '@harness/protocol/builds';
import type { DeviceSummary } from '@harness/protocol/devices';
import { draftOwner, draftText, fileNames, type Draft, type DraftPart, type FilePart } from '@harness/protocol/draft';
import { keyMap } from '@harness/protocol/keys';
import { awayForm, effortFor, effortLevels, folderLabel, heldDefaults, modeName, needsSignIn, newSessionStateOf, noModels, type NewSessionState, type AccountStatus, type Ask, type EngineDefaults, type EngineFacts, type LaunchChange, type ModelList, type ProjectSettings, type SessionFacts, type WorktreeRow } from '@harness/protocol/launch';
import { canStillRun } from '@harness/protocol/peer-channel';
import { adminLine, adminText, findMoveTarget, keepGoingText, type DeletePlan, type Elsewhere, type GuardAnswer, type AdminView, type KeepGoingView, type ListedSession, type MarkName, type MarksView, type MarkTarget, type ProjectGroup, type ProjectView, type RewindTarget, type SeenAction, type SessionState } from '@harness/protocol/sessions';
import { ElsewhereBanner, programName } from './ElsewhereBanner.tsx';
import { guardOf, setGuardState } from './session-actions.ts';
import { nextWaiting, trayState, waitingSessions } from './tray.ts';
import type { TrayState } from '@harness/protocol/tray';
import { QuietRestart, ShutdownBar } from './ShutdownBar.tsx';
import { agentsVideoOn, defaultSettings, defaultStatusLine, defaultWindowZoom, defaultZoom, pageSettings, stepPanelZoom, stepPreviewHeight, stepZoom, zoomFactor, type PageSettings, type PanelZooms, type Zoom, type ZoomStep } from '@harness/protocol/settings';
import { railOfPages, remoteTabOf, showsSession, tabKind, tabOwnsDraft, terminalPageOf, type RemoteTabState, type Tab, type TabsState, type WindowInfo, type WindowPreset } from '@harness/protocol/tabs';
import { windowIcon } from '@harness/protocol/app-icons';
import { groupOf, groupsOf, layoutOf, minSize, nextGroup, splitFits, withActive, type TabGroup } from '@harness/protocol/tab-groups';
import { lateStep, showsAhead, tabsAhead } from '@harness/protocol/tabs-ahead';
import { GroupRail, groupRailWidth, groupsWish, SplitArea } from './TabGroups.tsx';
import { DialogKind, emptyTerminals, settingsOwner, type TerminalsState } from '@harness/protocol/terminals';
import type { Shell as ShellName } from '@harness/protocol/settings';
import { CloseTerminalTab, CommandBox, TerminalTab } from './TerminalTab.tsx';
import { AskCard } from './AskCard.tsx';
import { answerMs, askedWith, noneAsked, pickedWith, settingsWith, unanswered, type Asked } from './askedSettings.ts';
import { Boundary } from './boundary.tsx';
import { bridge, copyText, fronting, mainUi, onNetwork, phoneApp, phoneCalls, remote, tellDrawn, windowId } from './bridge.ts';
import { pageIdOf, pageNameOf, socketUrl, type PathAsk, type PathDone, type RemoteTarget } from '@harness/protocol/remote-frame';
import { holdMs, noAnswer, sameHold } from '@harness/protocol/held';
import { focusHeld, frameLink, type PlaceMessage } from './remote/frameLink.ts';
import { givenPc, withHostPc } from './remote/hostNumbers.ts';
import { typedTaker } from './remote/formDraft.ts';
import { frameFocusEvent, frameRailEvent, frameRailPartEvent } from './remote/framePlace.tsx';
import { useInSight } from './shown.tsx';
import { ownView } from './remote/ownView.ts';
import { useHostView } from './remote/useHostView.ts';
import { pickLocalFiles, type PickFrom } from './remote/pick.ts';
import { hasNewPage, inputKinds, loadWhenQuiet } from './remote/newPage.ts';
import { asksClock, hearsClock } from './remote/pageClock.ts';
import { createLine, lookAtPc, type LineView } from './remote/line.ts';
import { createOutbox, draftSession, goesAgain, KeptPrompt } from './remote/outbox.ts';
import { goingWith, marksWith, statesWith, warmWith } from './remote/undone.ts';
import { shelfOf } from './remote/shelf.ts';
import { pageKept, placedIn, placingMessage, showsPlaced, type PageAhead, type Placing } from './remote/placed.ts';
import { takeSession, useFrameSide } from './remote/useFrameSide.ts';
import { MainSwitch } from './remote/MainSwitch.tsx';
import { StandIn } from './remote/StandIn.tsx';
import { useRemoteTabs } from './remote/useRemoteTabs.tsx';
import { useFormFrame, type AttachFile } from './remote/useFormFrame.ts';
import { deviceOf, formFolder, formPlaces, movedTo, pastePlaces, pathPlaces, readyForm, rowOf as formRowOf, twinOn, withPlace, type FormPlaces } from './devices/formPlaces.ts';
import { isNetworkPath, noMoves, noNetworks, seenFrom, withPlaces, type Networks, type PathAction, type PathMoves, type PathPlace } from '@harness/protocol/network-paths';
import type { PathLink } from './usePathMoves.ts';
import { homeName, opensHere, receiveRemote, shownItems, showsKind } from './remote/access.ts';
import { fileMenuGroups, type FileMenuTarget } from './fileMenu.ts';
import { FileView, neverText, saveChatFile, type ShownFile } from './FileView.tsx';
import { ChatView, SentRows } from './chat/ChatView.tsx';
import { usePrefetch } from './chat/prefetch.ts';
import { queueGone, queueOf, queueSent, queueShown, type QueueNow } from './chat/queueNow.ts';
import { firstWords, noName, noSends, promptId, queuedIn, sendOf, sendsIn, withoutEnded, withoutQueued, withSends, type Send } from './chat/sends.ts';
import { ChatContext, noChat, type FileActions, type SignInActions } from './chat/context.ts';
import type { MenuEntry, NoticeAction, PathMenuOptions, UiApi } from '@harness/extension-api';
import { jumpOf, type ChatTask, type OpenAt } from '@harness/protocol/chat';
import type { ForkStart } from '@harness/protocol/launch';
import { QueueRows } from './chat/QueueRows.tsx';
import { previewUrl } from './chat/PathPreview.tsx';
import { LargeViewHost } from './chat/previews.tsx';
import { setWheelZoom } from './wheel.ts';
import { copyPicture, pngOf, saveFile } from './chat/thumbs.ts';
import { Shell } from './chat/rows.tsx';
import { SnippetContext, type SnippetLook } from './chat/Snippet.tsx';
import { LocalNotices, noticeCap, PageNotices, type Notice } from './chat/LocalNotices.tsx';
import { type MenuCommand } from './SlashMenu.tsx';
import { useCommandDefinitions } from './CommandDefinition.tsx';
import { nextMode, PromptRow, tokens, type RowMenu, type RowValues } from './PromptRow.tsx';
import { forgetPageScroll } from './pageScroll.ts';
import { closeAllPopups, popupCount, viewChanged } from './popups.ts';
import { commandFolder, harnessRoutes, parseSlash, type SlashCommand } from '@harness/protocol/slash';
import { directives } from '@harness/protocol/directives';
import { templateRows } from './promptTemplates.ts';
import type { HistoryEntry, SearchEntry } from '@harness/protocol/history';
import type { MentionItem } from '@harness/protocol/mentions';
import { ContinueBanner, DockedArea, holdsPrompt, keepCards, LimitNotice, WaitCards, type CardHandlers } from './chat/Docked.tsx';
import { createChatLink } from './chat/link.ts';
import { Backgrounds, ChatHeaderItems, ChatStrip, createExtensionLink, ExtensionMenu, ExtensionPage, PaneFrame, PanePlace, type SettingsLink, loadExtensions, ModulePlace, noExtensions, PageButtons, panelChoices, placeStatusLine, railColumnCount, RailPlace, requestMute, settingsPage, SpellCheck, StatusLine, TopSettingsButton, type UiExtensionEntry } from './extensions.tsx';
import { MuteButton } from './MuteButton.tsx';
import { createDraftLink, KeptDraft, useDraft, useStash, type DraftLink } from './drafts.ts';
import { Icon } from './icons.tsx';
import { useImpulse } from './impulse.ts';
import { ContinueList, continueSessions } from './ContinueList.tsx';
import { continuesSession, LaunchOptions, type ProjectChoice } from './LaunchOptions.tsx';
import { NewSessionActions, NewSessionPage } from './NewSessionPage.tsx';
import { GlyphWaterLook, ringFrom } from './GlyphWater.tsx';
import { commandRows, KeyMap, PagePart } from './keys.tsx';
import { menuGroups, resumeCommand, tabMenuGroups, type MenuItem } from './sessionMenu.ts';
import { entryItem, SessionInfo, SessionMenu, type ShownItem } from './SessionMenu.tsx';
import type { ListNote } from './ListBar.tsx';
import { groupMenuGroups, newGroupId, newGroupName, projectGroupItems } from './projectGroups.ts';
import { foldAll } from './sidebarView.ts';
import type { WordCounts } from '@harness/protocol/usage';
import { SettingsPage } from './SettingsPage.tsx';
import { ViewMenu } from './ViewMenu.tsx';
import { SidebarFilter } from './SidebarFilter.tsx';
import { RewindMenu } from './RewindMenu.tsx';
import { DeleteConfirm, formatSize } from './DeleteConfirm.tsx';
import { MoveDialog } from './MoveDialog.tsx';
import { RenameSheet } from './compact/RenameSheet.tsx';
import { ArrangeSheet } from './compact/ArrangeSheet.tsx';
import { columnOfAll, firstOrderOf, fitRows, PanelGoContext, phoneStatus, sessionNameModule } from './compact/arrange.ts';
import { usePanelBack } from './compact/panelBack.ts';
import { PhonePanel, statusRowFace, statusTilesFace } from './compact/PhonePanel.tsx';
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
import { editable, historyMs, holdKeys, releaseSoon, takesNoText, typing } from './typeAhead.ts';
import { DevicesPage } from './devices/DevicesPage.tsx';
import { DeviceSettings } from './devices/DeviceSettings.tsx';
import { DevicesProvider, PanelPcs } from './devices/DeviceMark.tsx';
import { homesOf, offOf as deviceOff, offWhy, olderDevices, olderText, parsePeerKey, peerKey, peerPart, peerProjects, withPeers, type PeerPart, type ProjectHomes, type RowDevice } from './devices/sidebar.ts';
import { mergeBack, peerProjectItems } from './devices/projectMenu.ts';
import { createPeerData } from './devices/peerData.ts';
import { withPeerData } from './devices/peerLink.ts';
import { createPeerCommands, rawId, withWishes, type Wish } from './devices/peerCommands.ts';
import { peerItems } from './devices/peerMenu.ts';
import { usePeerChannel, type PeerChannel } from './devices/channel.ts';
import { UnityForkDialog } from './devices/UnityForkDialog.tsx';
import { usePeerNotices } from './devices/PeerNotices.tsx';
import { keepWarmPlan, pendingView } from './warmFace.ts';
import { pageCommandOf } from '@harness/protocol/remote-frame';
import { MergeDialog } from './devices/MergeDialog.tsx';
import { projectsOf, type ProjectJoin } from '@harness/protocol/project-join';
import { awayFrom, devicesPage, linkStateOf, panelPeers, useDevices } from './devices/state.ts';
import { useSettingsCopy } from './devices/CopySettings.tsx';
import { PhoneFilesPlace } from './devices/files/PhoneFilesPage.tsx';
import { usePhoneFiles } from './devices/files/state.ts';
import { phoneFilesPage, phonePageOf } from '@harness/protocol/phone-files';
import { isBusy, isLive, StateDot, stateWords, TasksIcon } from './StateDot.tsx';
import { KeepGoingButton, KeepGoingMark } from './KeepGoingMark.tsx';
import { goingFace } from './goingFace.ts';
import { AdminButton, AdminLine, AdminLog } from './AdminMark.tsx';
import { AdminList, AdminMark, adminRowsOf, AdminRightsContext, AdminShield, adminWords, keepAdminRights, type AdminRights, type AdminRow } from './AdminRights.tsx';
import { KeepWarmButton, KeepWarmMark, TabWarmToggle } from './KeepWarmMark.tsx';
import { AgentMark, MutedMark, StartedContext } from './StartedMark.tsx';
import { EndIncognitoDialog, IncognitoChip, incognitoForm, IncognitoMark } from './Incognito.tsx';
import { incognitoLine, incognitoName, incognitoOff } from '@harness/protocol/incognito';
import { sameStarters, startersOf, type Starters } from './startedBy.ts';
import { KeepWarmDialog, KeepWarmMenu, type WarmAsk } from './KeepWarmAll.tsx';
import { CacheNotice } from './CacheNotice.tsx';
import { keepWarmForm, keepWarmText, parseKeepWarm, type KeepWarmView, type WarmCandidate } from '@harness/protocol/keep-warm';
import { remoteControlOn, type RemoteControlView } from '@harness/protocol/remote-control';
import { RemoteControlChip } from './RemoteControlChip.tsx';
import type { SideChatView } from '@harness/protocol/side-chat';
import { keepSideChats, showSideChat, sideChatUpdate, SideChatButton, SideChatPanel } from './chat/SideChat.tsx';
import { useSyncedState } from './synced.ts';
import { sessionOfDrag, showsLive, tabDrop, TabFilterButton, type TabLabel, type TabMarks, TabStrip } from './TabStrip.tsx';
import { Page, SessionLayout, sidebarIn, TerminalPlace, TitleLead, Window } from './Window.tsx';
import { PhoneTabs } from './compact/PhoneTabs.tsx';
import { PhoneFilter } from './compact/PhoneFrame.tsx';
import { SessionList } from './compact/PhoneList.tsx';
import { PhoneNote } from './compact/PhoneNote.tsx';
import { barSub, formView, goneOnPhone, listOnPhone, phoneOpened, phoneViewOf, phoneViewWaits, showAgainOnPhone, showOnPhone, storageOf, type PhoneNext } from './compact/nav.ts';
import { ScreenFacts } from './compact/ScreenFacts.tsx';
import { isPhone, touchFirst, useLayoutMode, usePhone } from './compact/mode.ts';
import { usePairList } from './compact/pairList.ts';
import { usePhonePanes, type PaneChange } from './compact/phonePanes.ts';
import { lineWords, listInFront, onListInFront } from './compact/frameBar.ts';
import { PhoneLayer, PhoneTitle, ScreenWait } from './compact/screen.tsx';
import { LogoUpdateProvider, UpdateFailedBar } from './UpdateLogo.tsx';
import { columnGap, narrowestChat, narrowestMain, narrowestPane, sidebarFits, useInnerWidth, useLowWindow } from './resize.tsx';
import { partsIntoLayout } from './railColumns.ts';
import { appendLeaf, leavesOf, tidy, treeOfColumns, type RailNode } from '@harness/protocol/rail-tree';
import { scrollBarOf, withScrollBar, type ScrollBars } from '@harness/protocol/scroll-bars';
import { barMenu, BarChoicesContext, BarMenu, useScrollBars } from './scrollBars.tsx';
import { firstRail, keepRail } from './railStart.ts';
import { useStrayFiles } from './windowDrag.ts';
import { giveCaretBack, keepCaret } from './keptCaret.ts';
import { useKeptFocus } from './keptFocus.ts';
import { TerminalPane } from './TerminalPane.tsx';
import { createTerminalOutputs } from './terminalOutputs.ts';
import { holdPlaces, panelAt, usePanelZooms, useZoomBadge } from './zoom.tsx';
import { ListSortsContext, type ListSorts } from './sortable.tsx';
import { ModelChipsContext } from './ModelChips.tsx';
import { useAtOnce } from './atOnce.ts';
import { AutoCompact, CompactContext } from './AutoCompact.tsx';
import { compactFace } from './compactFace.ts';
import { compactForm, compactLabel, parseCompactWindow, type CompactView, type CompactWindow } from '@harness/protocol/compact';
import { useLate, Wait } from './Wait.tsx';
import { createLateMessages } from './lateMessages.ts';
import { LinkLine, lineText } from './LinkLine.tsx';
import { LiveLooks } from './Spinner.tsx';
import { savedTabNames, saveTabNames } from './tabNames.ts';
import { useColorScheme } from './colorScheme.ts';

const reconnectMs = 1000;

const quickReconnect = { ms: 250, tries: 20 };

const inputReportMs = 10_000;

const newPageMs = 150;

const onWayMs = 60_000;

const filterKey = 'harness-sidebar-filter';

const historyWaitMs = 400;

const firstPeersMs = 600;

const historyFirst = 100;

const lateAskMs = 5000;

const hiddenOwners = { now: new Set<string>() };

const mayKeep = (owner: string): boolean => !hiddenOwners.now.has(owner);

const keeps = remote?.view === 'window';

const outbox = remote === null ? null : createOutbox(promptId(), Date.now, keeps ? shelfOf(`harness-kept-prompts:${windowId}`, KeptPrompt, ({ message, sessionId }) => mayKeep(sessionId ?? `tab:${message.tab}`)) : undefined);

const dragOutWaitMs = 350;
const commandAnswerMs = 5000;
const openingMs = 600;
const frameAheadMs = 1000;

const pageAheadMs = 3000;
const leaves: ReadonlySet<ClientMessage['type']> = new Set(['tab-page', 'open-session', 'tab-new-session', 'history', 'tab-close', 'tab-close-others', 'window-close', 'fork', 'terminal-open', 'open-remote']);
const opens = (message: ClientMessage): boolean => message.type === 'tab-new' || message.type === 'tab-page' || message.type === 'open-session' || message.type === 'open-remote' || (message.type === 'tab-new-session' && message.mode !== 'terminal');
const idleSlots: { pasteSlot: { current: ((text: string) => void) | null }; cardHandlers: { current: CardHandlers | null }; replies: { current: string[] } } = { pasteSlot: { current: null }, cardHandlers: { current: null }, replies: { current: [] } };
const StableTabStrip = memo(TabStrip);
const StableStatusLine = memo(StatusLine);
const StableSessionList = memo(SessionList);
const StableChatView = memo(ChatView);
const noNotices: Notice[] = [];
const pagePlaceOf = (tabId: string, pageId: string): string => `${tabId}/${pageId}`;
const ownsSend = (send: Send, owner: string): boolean => owner === `tab:${send.tab}` || owner === send.sessionId;
type ChatPartName = 'banner' | 'footer' | 'tail' | 'header' | 'headerEnd' | 'cover';
const ChatParts = createContext<Partial<Record<ChatPartName, ReactNode>>>({});
function ChatPart({ part }: { part: ChatPartName }) {
  return useContext(ChatParts)[part] ?? null;
}
const chatSlots = { banner: <ChatPart part="banner" />, footer: <ChatPart part="footer" />, tail: <ChatPart part="tail" />, header: <ChatPart part="header" />, headerEnd: <ChatPart part="headerEnd" />, cover: <ChatPart part="cover" /> };

function useHandlers<T extends Record<string, (...args: never[]) => unknown>>(handlers: T): T {
  const latest = useRef(handlers);
  latest.current = handlers;
  return useMemo(() => Object.fromEntries(Object.keys(latest.current).map((key) => [key, (...args: never[]) => latest.current[key]?.(...args)])) as T, []);
}

const throughRef =
  <A extends unknown[], R>(latest: { readonly current: (...args: A) => R }) =>
  (...args: A): R =>
    latest.current(...args);

function useFresh<A extends unknown[], R>(call: (...args: A) => R, deps: readonly unknown[]): (...args: A) => R {
  const latest = useRef(call);
  latest.current = call;
  return useMemo(() => throughRef(latest), deps);
}

const sessionOfTab = (tab: Tab | undefined): string | null => {
  const remoteState = tab === undefined ? null : remoteTabOf(tab.page);
  if (remoteState === null) return tab?.sessionId ?? null;
  return remoteState.view === 'session' && remoteState.sessionId !== undefined ? peerKey(remoteState.device, remoteState.sessionId) : null;
};
const heldTab = (tab: Tab): boolean => tab.page === null || remoteTabOf(tab.page) !== null;
const placePages: ReadonlySet<string> = new Set(['git', 'fork-tree']);
const compactPlan = (value: CompactWindow | undefined): CompactView => ({ own: value ?? null, point: null, window: null, engine: null, held: false });

const lastPart = (folder: string): string => folder.split(/[/\\]/).filter(Boolean).at(-1) ?? folder;
const newLinkId = (): string => crypto.randomUUID().replaceAll('-', '');
const offOf = (answer: GuardAnswer): { off?: string } => (answer.on ? {} : { off: answer.reason });

type Attached = { part: FilePart | null; error: string | null };

type Attacher = { files(owner: string, files: File[]): Promise<FilePart[]>; pick(owner: string): Promise<FilePart[]> };

function OwnedPromptBox({ owner, drafts, onStashOf, attacher, ...box }: { owner: string; drafts: DraftLink; onStashOf(owner: string, parts: DraftPart[] | null): void; attacher: Attacher } & Omit<PromptBoxProps, 'draft'>) {
  const draft = useDraft(drafts, owner);
  const loaded = draft !== null;
  useEffect(() => (loaded ? frameLink?.box(owner) : undefined), [loaded, owner]);
  return <PromptBox key={owner} {...box} draft={draft} stash={useStash(drafts, owner)} onStash={(parts) => onStashOf(owner, parts)} onLeave={(left) => drafts.leave(owner, left)} onLateFiles={(files) => drafts.append(owner, files)} onAttach={(files) => attacher.files(owner, files)} {...(remote !== null ? { onPickFiles: (from?: PickFrom) => pickLocalFiles(from).then((files) => attacher.files(owner, files)) } : bridge()?.pickFiles === undefined ? {} : { onPickFiles: () => attacher.pick(owner) })} />;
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

const incognitoLabel = 'New incognito Session';

const factsAheadMs = 150;
const factsWaitMs = 500;
const folderAheadMs = 600;

const homeOf = (...parts: string[]): HTMLElement | null => {
  if (touchFirst() || focusHeld()) return null;
  for (const part of parts) {
    const found = document.querySelector<HTMLElement>(`[data-group-focus="true"] ${part}`);
    if (found !== null) return found;
  }
  return null;
};

const homeNow = (): HTMLElement | null => homeOf('[aria-label="Prompt"]', '[aria-label="Command line"]', '[aria-label^="Prompt for "]', '[data-testid="remote-frame"]', '[data-testid="page"]', '[aria-label="Terminal input"]', '[data-testid="chat-scroll"]');

const goHome = (): void => homeNow()?.focus();

const focusBox = (): boolean => {
  const box = homeOf('[aria-label="Prompt"]', '[aria-label="Command line"]', '[data-testid="terminal-tab"] .xterm-helper-textarea');
  box?.focus();
  return box !== null;
};

const focusPrompt = (): void => void focusBox();

const focusFrame = (): void => {
  if (document.activeElement === document.body) window.dispatchEvent(new Event(frameFocusEvent));
};

const focusList = (): void => document.querySelector<HTMLElement>('[data-testid="sidebar-list"]')?.focus();

const leavePanel = (panel: string): void => {
  const inside = [...document.querySelectorAll(`[data-testid="${panel}"]`)].some((element) => element.contains(document.activeElement));
  if (inside) goHome();
};

const flipMs = 1000;

const movesLimitMs = 8000;
const listNoteMs = 8000;

const markNotes: Record<MarkName, [string, string]> = {
  pinned: ['Pinned …', 'Unpinned …'],
  muted: ['Muted …', 'Unmuted …'],
  unimportant: ['Marked … as unimportant', '… is no longer unimportant'],
  archived: ['Archived …', 'Unarchived …'],
};

const phoneOrderKey = 'harness-phone-order';

const focusFilter = (): void => document.querySelector<HTMLInputElement>('[aria-label="Filter Sessions"]')?.focus();

const focusPromptSoon = (): void => {
  const before = document.activeElement;
  setTimeout(() => {
    if (document.activeElement === before || !editable(document.activeElement)) focusPrompt();
  }, 0);
};

const focusPromptBack = (): void => {
  if (editable(document.activeElement) || popupCount() > 0) return;
  focusPrompt();
  focusFrame();
};

const timeless = (context: SessionFacts['context']): SessionFacts['context'] => (context === null ? null : { ...context, lastReplyAt: null, cacheAt: null });

type FolderView = { worktrees: WorktreeRow[] | null; start: string | null; defaults: EngineDefaults };

type SyncedState = readonly [state: NewSessionState, change: (state: NewSessionState) => void];

function NewSessionTab({ tab, live, onChange, options, box, ...page }: { tab: Tab; live: Map<string, NewSessionState>; onChange(state: NewSessionState): void; options(...synced: SyncedState): ReactNode; box(...synced: SyncedState): ReactNode } & Omit<Parameters<typeof NewSessionPage>[0], 'options' | 'box'>) {
  const [state, setState] = useSyncedState(newSessionStateOf(tab.page?.state), onChange);
  const change = (next: NewSessionState): void => setState(newSessionStateOf(next));
  useEffect(() => {
    live.set(tab.id, state);
    return () => void live.delete(tab.id);
  }, [live, tab.id, state]);
  return <NewSessionPage {...page} options={options(state, change)} box={box(state, change)} />;
}

function NewSessionOptions({ state: stored, change, projects, git, view, round, onFolder, onAhead, isFolder, continueList, places, showsPlace, aside, noIncognito }: { state: NewSessionState; change(state: NewSessionState): void; projects: readonly ProjectChoice[]; git(folder: string | null): boolean | null; view(folder: string | null): FolderView | null; round: string; onFolder(folder: string): void; onAhead(folder: string): void; isFolder(path: string, device: string | null): Promise<boolean>; continueList(state: NewSessionState): ReactNode; places: FormPlaces | undefined; showsPlace: boolean; aside: ReactNode; noIncognito: string | null }) {
  const state = withPlace(stored, projects, places);
  const pick = bridge()?.pickFolder;
  const folder = formFolder(state);
  const device = state.away?.device ?? null;
  const placed = places?.devices.find((item) => item.id === device);
  const reached = device === null || (placed !== undefined && offWhy(placed) === undefined);
  useEffect(() => {
    if (folder === null) return;
    onFolder(folder);
    const again = (): void => onFolder(folder);
    window.addEventListener('focus', again);
    return () => window.removeEventListener('focus', again);
  }, [folder, onFolder, round, reached]);
  const ahead = (places?.devices ?? []).flatMap((item) => (offWhy(item) !== undefined || item === (places === undefined ? undefined : deviceOf(state, places)) ? [] : (formFolder(movedTo(state, item, places as FormPlaces)) ?? []))).join('\n');
  useEffect(() => {
    if (ahead !== '') for (const next of ahead.split('\n')) onAhead(next);
  }, [ahead]);
  const known = useCallback((path: string, on: string | null = device) => isFolder(path, on), [isFolder, device]);
  const facts = view(folder);
  return <LaunchOptions places={showsPlace || (places?.devices.length ?? 0) > 1 ? places : undefined} state={state} projects={projects} git={git(folder)} worktrees={facts?.worktrees ?? null} start={facts?.start ?? null} isFolder={known} onChange={change} aside={aside} noIncognito={noIncognito} {...(pick === undefined ? {} : { onBrowse: pick })} {...(folder === null ? {} : { continueList: continueList(state) })} />;
}

function NewTerminalBox({ state, change, projects, shell, recent, onRecent, onRun, onRemove }: { state: NewSessionState; change(state: NewSessionState): void; projects: readonly ProjectChoice[]; shell: ShellName; recent: Readonly<Record<string, string[]>>; onRecent(folder: string): void; onRun(command: string): void; onRemove(folder: string, command: string): void }) {
  const folder = formFolder(state) ?? (state.away === undefined ? (projects[0]?.path ?? null) : null);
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

const incognitoItems: ReadonlySet<string> = new Set(['open-new-tab', 'mark-read', 'stop-turn', 'run-start', 'open-session', 'export']);

function TopModule({ onNewSession, onMenu, lead, children }: { onNewSession(newTab: boolean): void; onMenu(at: { x: number; y: number }): void; lead?: ReactNode; children: ReactNode }) {
  const row = (
    <>
      {lead}
      <button
        type="button"
        data-opens-view
        onClick={(event) => onNewSession(event.ctrlKey)}
        onContextMenu={(event) => {
          event.preventDefault();
          onMenu({ x: event.clientX, y: event.clientY });
        }}
        className="btn hover-glow no-drag h-8 min-w-0 flex-1 border-line2 bg-raised font-semibold"
      >
        <span className="text-acc">
          <Icon name="plus" />
        </span>
        New Session
      </button>
    </>
  );
  return (
    <>
      {lead && (
        <div data-testid="title-row" className="flex flex-none items-center" style={{ height: 'calc(38px * var(--unzoom, 1))' }}>
          {row}
        </div>
      )}
      <div data-testid="top-module" className="pane flex flex-col gap-1.5 p-2">
        {!lead && <div className="flex items-center">{row}</div>}
        {children}
      </div>
    </>
  );
}

type UnreadProps = { useCount(): unknown; onCount(count: number): void };

function UnreadReader({ useCount, onCount }: UnreadProps) {
  const count = useCount();
  useEffect(() => onCount(typeof count === 'number' ? count : 0), [count, onCount]);
  return null;
}

const UnreadCount = (props: UnreadProps) => (
  <Boundary fallback={() => null}>
    <UnreadReader {...props} />
  </Boundary>
);

const inboxPage = 'inbox.main';
const gitPage = 'git.main';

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
  const [spellSetting, setSpellCheck] = useState(true);
  const spellCheck = spellSetting && !touchFirst();
  const [settingsNotice, setSettingsNotice] = useState<string | null>(null);
  const [hostLayout, setStatusLayout] = useState<string[]>(defaultStatusLine);
  const [hostSettings, setSettings] = useState<PageSettings>(() => pageSettings(defaultSettings));
  const [hostPicked, setSettingsPicked] = useState<string[] | undefined>(undefined);
  const [askedSettings, setAskedSettings] = useState(noneAsked);
  const askedNow = useRef(noneAsked);
  const keepAsked = (asked: Asked): void => {
    askedNow.current = asked;
    setAskedSettings(asked);
  };
  const settings = useMemo(() => settingsWith(hostSettings, askedSettings), [hostSettings, askedSettings]);
  const settingsPicked = useMemo(() => pickedWith(hostPicked, askedSettings), [hostPicked, askedSettings]);
  const statusLayout = askedSettings.has('statusLine') ? settings.statusLine : hostLayout;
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
        extensionValues.current = Object.keys(own).length === 0 ? rest : { ...rest, [extension]: own };
        for (const listener of settingsListeners.current) listener();
        post({ type: 'settings-change', key: 'extensionSettings', value: extensionValues.current });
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
  const onPhone = usePhone();
  const listAlone = useLayoutMode() === 'one' && onPhone;
  const pairList = usePairList();
  const phonePanes = usePhonePanes(terminals.terminals);
  const panesHere = onPhone ? phonePanes.panes : panes;
  const panesNow = useRef(panesHere);
  panesNow.current = panesHere;
  const changePane = useCallback((message: PaneChange): void => (isPhone() ? phonePanes.change(message) : post(message)), []);
  const runDialog = useCallback((message: Extract<ClientMessage, { type: 'dialog-run' }>): void => {
    post(message);
    if (isPhone()) phonePanes.showTerminal(message.sessionId ?? settingsOwner);
  }, []);
  const [paneFocus, setPaneFocus] = useState(0);
  const openPane = useCallback((id: string, pane: string, options: { state?: unknown; focus?: boolean } = {}): void => {
    changePane({ type: 'pane', sessionId: id, pane, ...(options.state === undefined ? {} : { state: { pane, value: options.state } }) });
    if (options.focus === true) setPaneFocus((count) => count + 1);
  }, []);
  const closePane = useCallback((id: string): void => {
    changePane({ type: 'pane', sessionId: id, pane: null });
    focusPrompt();
  }, []);
  const paneOf = useCallback((id: string): string | null => panesNow.current[id]?.pane ?? null, []);
  const sizePanel = (change: Partial<Pick<RailState, 'width' | 'sidebarWidth' | 'overlayWidth'>>): void => {
    setRail((current) => ({ ...current, ...change }));
    post({ type: 'rail', ...change });
  };
  const flips = useRef<Partial<Record<'hidden' | 'pageHidden' | 'sidebarHidden' | 'statusHidden', { value: boolean; at: number }>>>({});
  const railNow = useRef(rail);
  railNow.current = rail;
  const [railFocus, setRailFocus] = useState<{ id: string; at: number } | null>(null);
  const [railRoom, setRailRoom] = useState(true);
  const [railOverlay, setRailOverlay] = useState(false);
  const [railWanted, setRailWanted] = useState(false);
  const [arranging, setArranging] = useState<string | null>(null);
  const [panelShown, setPanelShown] = useState<{ id: string; at: number } | null>(null);
  const panelHandlers = useHandlers({ arrange: (id = '') => setArranging(id), show: (id: string) => (setPanelShown({ id, at: Date.now() }), setRailOverlay(true)) });
  const panelGo = useMemo(() => (!onPhone && !touchFirst() ? null : { ...panelHandlers, shown: panelShown }), [onPhone, panelShown]);
  const [sidebarOverlay, setSidebarOverlay] = useState(false);
  const railRoomNow = useRef(railRoom);
  railRoomNow.current = railRoom;
  const onRailRoom = useCallback((room: boolean): void => {
    setRailRoom(room);
    if (room) setRailOverlay(false);
  }, []);
  const railTreeNow = useRef<RailNode | null>(null);
  const railPart = useRef<'hidden' | 'pageHidden'>('hidden');
  const showRail = useCallback((id: string): void => {
    if (!window.dispatchEvent(new CustomEvent(frameRailPartEvent, { detail: id, cancelable: true }))) return;
    setRailWanted(true);
    if (!railRoomNow.current) setRailOverlay(true);
    post({ type: 'rail', [railPart.current]: false, collapsed: railNow.current.collapsed.filter((item) => item !== id) });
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
  const switching = useRef<{ count: number; active: string; server: TabsState | null; late: boolean }>({ count: 0, active: '', server: null, late: false });
  const [engines, setEngines] = useState<Record<string, EngineState>>({});
  const [cuts, setCuts] = useState<Record<string, number>>({});
  const [queues, setQueues] = useState<Record<string, QueueRow[]>>({});
  const [sends, setSends] = useState<readonly Send[]>([]);
  const [queuedSend, setQueuedSend] = useState<string | null>(null);
  const [shells, setShells] = useState<Record<string, ShellRow[]>>({});
  const [engineCommands, setEngineCommands] = useState<SlashCommand[]>([]);
  const [folderCommands, setFolderCommands] = useState<Record<string, SlashCommand[]>>({});
  const [facts, setFacts] = useState<Record<string, SessionFacts>>({});
  const [promptHistory, setPromptHistory] = useState<{ key: string; entries: HistoryEntry[]; more: boolean } | null>(null);
  const [mentionList, setMentionList] = useState<{ key: string; items: MentionItem[] } | null>(null);
  const [promptSearch, setPromptSearch] = useState<{ key: string; entries: SearchEntry[]; more: boolean } | null>(null);
  const [rowMenu, setRowMenu] = useState<RowMenu | null>(null);
  const noticeOwner = useRef<string | null>(null);
  const [notices, setNotices] = useState<Record<string, Notice[]>>({});
  const commandRun = useRef<{ owner: string; at: number } | null>(null);
  const [help, setHelp] = useState(false);
  const replies = useRef<string[]>([]);
  const [undone, setUndone] = useState<readonly ClientMessage[]>([]);
  const [hostStates, setStates] = useState<Record<string, SessionState>>({});
  const states = useMemo(() => statesWith(hostStates, undone), [hostStates, undone]);
  const sentAnswers = useMemo(() => new Set(undone.flatMap((message) => (message.type === 'answer' ? [message.id] : []))), [undone]);
  const [limitNotices, setLimitNotices] = useState<Record<string, { asked: boolean; waited: number | null }>>({});
  const [elsewhere, setElsewhere] = useState<Record<string, Elsewhere>>({});
  const [renaming, setRenaming] = useState<{ sessionId: string; tabId: string | null; dialog?: true } | null>(null);
  const needsSince = useRef(new Map<string, number>());
  const [projectViews, setProjectViews] = useState<Record<string, ProjectView>>({});
  const [hostMarks, setMarks] = useState<MarksView>({ sessions: {}, projects: {} });
  const marks = useMemo(() => marksWith(hostMarks, undone), [hostMarks, undone]);
  const [hostGoing, setKeepGoing] = useState<Record<string, KeepGoingView>>({});
  const keepGoing = useMemo(() => goingWith(hostGoing, undone), [hostGoing, undone]);
  const [adminMode, setAdminMode] = useState<Record<string, AdminView>>({});
  const [hostWarm, setKeepWarm] = useState<Record<string, KeepWarmView>>({});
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
  const [namingGroup, setNamingGroup] = useState<{ project?: string } | null>(null);
  const [sidebarFilter, setSidebarFilter] = useState(() => storageOf('sessionStorage')?.getItem(filterKey) ?? '');
  const filterNow = useRef(sidebarFilter);
  filterNow.current = sidebarFilter;
  const listFilter = useDeferredValue(sidebarFilter);
  const [engineDefaults, setEngineDefaults] = useState<EngineDefaults>({ model: null, effort: null, permissionMode: null });
  const [models, setModels] = useState<ModelList>(noModels);
  const chipHandlers = useHandlers({ set: (key: 'agentSearch', value: unknown) => post({ type: 'settings-change', key, value }) });
  const modelChips = useMemo(() => ({ models, values: { agentSearch: settings.agentSearch }, ...chipHandlers }), [models, settings.agentSearch]);
  const askedRow = useAtOnce<RowValues>(() => outbox?.waits('launch-change', 'tab-page-state') === true);
  const askedCompact = useAtOnce<CompactView>(() => outbox?.waits('compact-window') === true);
  const askedQueue = useAtOnce<QueueNow>(() => outbox?.waits('queue-remove', 'queue-edit', 'queue-take', 'queue-move', 'queue-send-now') === true);
  const askQueue = (id: string, change: QueueNow): void => askedQueue.ask(id, queueOf(queues[id] ?? []), change);
  const askedStop = useAtOnce<{ turn: string }>(() => outbox?.waits('stop', 'shell-stop') === true);
  const turnOf = (id: string): { turn: string } => ({ turn: engines[id]?.state === 'running' || (shells[id]?.length ?? 0) > 0 ? 'running' : 'idle' });
  const compactOf = (id: string): CompactView => compactViews[id] ?? compactPlan(undefined);
  const compactShown = askedCompact.id === null ? compactViews : { ...compactViews, [askedCompact.id]: askedCompact.over(askedCompact.id, compactOf(askedCompact.id)) };
  const setCompact = (sessionId: string, value: CompactWindow | null): void => {
    askedCompact.ask(sessionId, compactOf(sessionId), { own: value });
    post({ type: 'compact-window', sessionId, value });
  };
  const compactHandlers = useHandlers({ set: setCompact, setDefault: (value: CompactWindow) => post({ type: 'settings-change', key: 'autoCompactWindow', value }) });
  const compact = useMemo(() => ({ views: compactShown, global: settings.autoCompactWindow, ...compactHandlers }), [compactShown, settings.autoCompactWindow]);
  const [asks, setAsks] = useState<Record<string, Ask>>({});
  const [gitFolders, setGitFolders] = useState<Record<string, boolean>>({});
  const [folderViews, setFolderViews] = useState<Record<string, FolderView>>({});
  const [projectSettings, setProjectSettings] = useState<Record<string, ProjectSettings>>({});
  const [settingsRound, setSettingsRound] = useState(0);
  const [projectDialog, setProjectDialog] = useState<{ project: string; name: string } | null>(null);
  const askFolder = useCallback((folder: string) => post({ type: 'folder-facts', folder }), []);
  const peerCall = useRef<PeerChannel['call']>(() => Promise.reject(new Error('The window is not ready.')));
  const isFolder = useCallback(
    (file: string, device: string | null = null) => {
      const id = ++calls.current;
      if (device !== null) return peerCall.current(device, { type: 'path-kind', id, path: file }, 'path-kind').then((answer) => answer.folder || answer.there === undefined, () => true);
      return new Promise<boolean>((resolve) => {
        pathKinds.current.set(id, (folder, refused) => resolve(folder || refused));
        post({ type: 'path-kind', id, path: file });
      });
    },
    [],
  );
  const [recentCommands, setRecentCommands] = useState<Record<string, string[]>>({});
  const askRecent = useCallback((folder: string) => post({ type: 'recent-commands', folder }), []);
  const [closeAsk, setCloseAsk] = useState<{ close(): void } | null>(null);
  const busyWaits = useRef(new Map<number, (busy: boolean) => void>());
  const [menu, setMenu] = useState<{ sessionId: string | null; tabId: string | null; at: { x: number; y: number }; inList?: true } | null>(null);
  const [manyMenu, setManyMenu] = useState<{ sessionIds: string[]; at: { x: number; y: number } } | null>(null);
  const [listNote, setListNote] = useState<ListNote | null>(null);
  useEffect(() => {
    if (listNote === null) return;
    const timer = setTimeout(() => setListNote(null), listNoteMs);
    return () => clearTimeout(timer);
  }, [listNote]);
  const [info, setInfo] = useState<string | null>(null);
  const [rewindMenu, setRewindMenu] = useState<{ sessionId: string; at: string | null } | null>(null);
  const [rewindTargets, setRewindTargets] = useState<{ sessionId: string; targets: RewindTarget[] } | null>(null);
  const [rewindError, setRewindError] = useState<string | null>(null);
  const [upToEdit, setUpToEdit] = useState<string | null>(null);
  const [infoWords, setInfoWords] = useState<{ sessionId: string; words: WordCounts | string } | null>(null);
  const [deleting, setDeleting] = useState<{ id: number; sessionIds: string[]; plan: DeletePlan | null; sent?: true } | null>(null);
  const [moving, setMoving] = useState<{ sessionId: string; folder: string | null } | null>(null);
  const [stopAsk, setStopAsk] = useState<string | null>(null);
  const [noIncognito, setNoIncognito] = useState<string | null>(null);
  const [endingIncognito, setEndingIncognito] = useState<string | null>(null);
  const [newMenu, setNewMenu] = useState<{ x: number; y: number } | null>(null);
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
  const listShown = useRef(false);
  const actionResults = useRef(new Map<number, (error: string | null, note?: string) => void>());
  const pathKinds = useRef(new Map<number, (folder: boolean, refused: boolean) => void>());
  const attachWaits = useRef(new Map<number, (answer: Attached) => void>());
  const moveWaits = useRef(new Map<number, (found: PathMoves) => void>());
  const calls = useRef(0);
  const [fileMenu, setFileMenu] = useState<(FileMenuTarget & { at: { x: number; y: number } }) | null>(null);
  const [fileView, setFileView] = useState<(ShownFile & { menu: FileMenuTarget & { at: { x: number; y: number } } }) | null>(null);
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
  const ownColor = (settings.deviceLooks[devices.state.view?.self.deviceId ?? ''] ?? settings.devices).color;
  const deviceName = useRef<(device: string) => string>(() => 'The other PC');
  deviceName.current = (device) => devices.state.view?.devices.find((item) => item.deviceId === device)?.name ?? 'The other PC';
  const deviceAhead = useRef<(device: string) => number>(() => 0);
  deviceAhead.current = (device) => devices.state.view?.devices.find((item) => item.deviceId === device)?.clock ?? 0;
  const deliverPeer = useRef<(message: ServerMessage) => void>(() => {});
  const tellNow = useRef<(session: string | null, text: string) => void>(() => {});
  const frameSession = useRef<string | null>(null);
  const adminAsked = useRef(new Set<string>());
  const postNow = useRef(post);
  postNow.current = post;
  const warmNow = useRef<() => KeepWarmView>(() => pendingView(null, Date.now(), settings.keepWarmHours, settings.keepWarmMinutes));
  warmNow.current = () => pendingView(Date.now(), Date.now(), settings.keepWarmHours, settings.keepWarmMinutes);
  const keepWarm = useMemo(() => warmWith(hostWarm, undone, () => warmNow.current()), [hostWarm, undone]);
  const [unityFork, setUnityFork] = useState<{ device: string; message: ClientMessage } | null>(null);
  const [projectJoins, setProjectJoins] = useState<ProjectJoin[]>([]);
  const [networks, setNetworks] = useState<Networks>(noNetworks);
  const ownProjects = useMemo(() => withPlaces(projectsOf(sessions.values()), networks), [sessions, networks]);
  const awayProjects = useMemo(() => peerProjects(devices.state), [devices.state]);
  const [peerWishes, setPeerWishes] = useState<readonly Wish[]>([]);
  const forkLabels = useRef(new Map<string, TabLabel>());
  const peerCommands = useMemo(
    () =>
      createPeerCommands({
        post: (message) => postNow.current(message),
        deliver: (message) => {
          if (message.type !== 'notice') deliverPeer.current(message);
          else if (message.sessionId !== frameSession.current) tellNow.current(message.sessionId, message.text);
        },
        tell: (session, text) => tellNow.current(session, text),
        forked: (device, session, { source, tab, title }) => {
          const from = sessionLabel(knownNow.current.sessions.get(peerKey(device, source)));
          if (from !== null) forkLabels.current.set(peerKey(device, session), { project: from.project, name: title ?? `${from.name} (fork)` });
          postNow.current({ type: 'open-remote', device, view: 'session', session, newTab: tab === 'new' });
        },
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
  const viewer = remote === null ? null : (devices.state.remote?.viewer ?? null);
  const places = useMemo(() => (remote === null || remote.view === 'window' ? formPlaces(projects, ownProjects, homes.current, peers.devices, viewer, networks) : undefined), [projects, ownProjects, homes.current, peers.devices, viewer, networks]);
  const sidebarPeers: PeerPart = useMemo(() => (settings.sessionDevices === 'all' ? peers : { ...peerPart(peerState, 'this') }), [peers, peerState, settings.sessionDevices]);
  const known = useMemo(() => withPeers({ sessions, states, marks, keepGoing, keepWarm, admin: adminMode }, peers), [sessions, states, marks, keepGoing, keepWarm, adminMode, peers]);
  const listed = useMemo(() => (sidebarPeers === peers ? known : withPeers({ sessions, states, marks, keepGoing, keepWarm, admin: adminMode }, sidebarPeers)), [known, peers, sidebarPeers, sessions, states, marks, keepGoing, keepWarm, adminMode]);
  const knownNow = useRef(known);
  knownNow.current = known;
  useEffect(() => {
    for (const id of adminAsked.current) {
      const state = known.admin[id]?.state;
      if (state !== 'asking' && state !== 'on') continue;
      adminAsked.current.delete(id);
      const device = peers.devices?.of(id) ?? null;
      if (state === 'asking' && device !== null && id !== frameSession.current) tellNow.current(id, adminLine(device.name));
    }
  }, [known, peers]);
  const startersHeld = useRef<Starters>(new Map());
  startersHeld.current = useMemo(() => {
    const view = devices.state.view;
    const names = new Map([...(view?.devices ?? []), ...(view === null ? [] : [view.self])].map((device) => [device.deviceId, device.name]));
    return sameStarters(startersHeld.current, startersOf(known.sessions, { self: view?.self.deviceId ?? null, nameOf: (device) => names.get(device) ?? null, viewer: remote === null || remote.view === 'window' ? null : viewer }));
  }, [known.sessions, devices.state.view, viewer]);
  const starters = startersHeld.current;
  const startedHandlers = useHandlers({ open: (id: string) => openNow.current(id) });
  const started = useMemo(() => ({ of: starters, ...startedHandlers }), [starters]);
  for (const id of needsSince.current.keys()) if (listed.states[id]?.state !== 'needs-you') needsSince.current.delete(id);
  for (const [id, state] of Object.entries(listed.states)) if (state.state === 'needs-you' && !needsSince.current.has(id)) needsSince.current.set(id, Date.now());
  const otherSessions = peers.sessions.length > 0;
  const receiveDevices = devices.receive;
  const settingsCopy = useSettingsCopy(post);
  const receiveSettingsCopy = settingsCopy.receive;
  const phoneFiles = usePhoneFiles(post);
  const receivePhoneFiles = phoneFiles.receive;
  const [sessionsReady, setSessionsReady] = useState(false);
  const [extensions, setExtensions] = useState(noExtensions);
  const savedNames = useMemo(savedTabNames, []);
  const pageNameKey = (tab: Tab): string => `page:${tab.id}`;
  useEffect(() => {
    if (!sessionsReady || tabs === null) return;
    const pages = tabs.tabs.filter((tab) => tab.page !== null && tabKind(tab) === 'page' && (extensions !== noExtensions || savedNames[pageNameKey(tab)] !== undefined)).map((tab) => [pageNameKey(tab), labelOf(tab)]);
    saveTabNames(Object.fromEntries([...pages, ...tabs.tabs.flatMap((tab) => {
      if (tab.sessionId === null) return [];
      const listed = sessions.get(tab.sessionId);
      const before = newLabels.current.get(tab.id) ?? savedNames[tab.sessionId];
      if (listed === undefined) return before === undefined || before.name === incognitoLabel ? [] : [[tab.sessionId, before]];
      return listed.incognito === true ? [] : [[listed.sessionId, { project: listed.project?.name ?? null, name: listed.name ?? listed.sessionId.slice(0, 8), ...(listed.longName === undefined ? {} : { longName: listed.longName }) }]];
    })]));
  }, [sessionsReady, tabs, sessions, extensions]);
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
  useEffect(() => {
    hiddenOwners.now = new Set([...[...sessions.values()].flatMap((session) => (session.incognito === true ? [session.sessionId] : [])), ...(tabs?.tabs ?? []).flatMap((tab) => (tabKind(tab) === 'new-session' && newSessionStateOf(tab.page?.state).incognito === true ? [`tab:${tab.id}`] : []))]);
  }, [sessions, tabs]);
  const incognitoKey = [...sessions.values()].flatMap((session) => (session.incognito === true ? [`${engines[session.sessionId]?.state === 'stopped' ? '-' : '+'}${session.sessionId}`] : [])).join(' ');
  useEffect(() => setGuardState(elsewhere, fallbacks, blocked, new Map(incognitoKey.split(' ').filter((item) => item !== '').map((item) => [item.slice(1), item.startsWith('+')]))), [elsewhere, fallbacks, blocked, incognitoKey]);
  const [mutedUntil, setMuted] = useState<number | null | undefined>(undefined);
  const [unread, setUnread] = useState(0);
  const trayNow = trayState([...listed.sessions.values()], listed.states, needsSince.current, listed.marks.sessions);
  const tray = JSON.stringify({ ...trayNow, muted: typeof mutedUntil === 'number', unread, animation: settings.taskbarAnimation });
  const logoDot = trayNow.running > 0 ? settings.taskbarAnimation : null;
  useEffect(() => (mainUi ? bridge()?.setTray?.(JSON.parse(tray) as TrayState) : undefined), [tray]);
  useEffect(
    () =>
      bridge()?.onOpenSession?.((sessionId) => {
        post({ type: 'open-session', sessionId, front: true });
        showOnPhone({ title: knownNow.current.sessions.get(sessionId)?.name ?? '', to: sessionId });
      }),
    [],
  );
  useEffect(() => {
    phoneCalls.open = (session, device) => {
      const { self, others } = peers.devices ?? {};
      const own = device === undefined || device === self?.id;
      if (!own && others?.some(({ id, online }) => id === device && online) !== true) return false;
      const to = own ? session : peerKey(device, session);
      closeAllPopups();
      postNow.current({ type: 'open-session', sessionId: to });
      showOnPhone({ title: knownNow.current.sessions.get(to)?.name ?? '', to });
      return true;
    };
    phoneCalls.inbox = () => {
      closeAllPopups();
      openPhonePage(inboxPage);
      showOnPhone({ title: 'Inbox', to: inboxPage, nav: true });
      return true;
    };
  });
  const shellAsks = useRef<ClientMessage[]>([]);
  const askServer = (message: ClientMessage): void => {
    if (socket.current?.readyState === WebSocket.OPEN && loaded.current) post(message);
    else shellAsks.current.push(message);
  };
  useEffect(() => bridge()?.onOpenPreset?.((preset) => askServer({ type: 'window-preset', preset })), []);
  useEffect(() => bridge()?.onNewWindow?.(() => askServer({ type: 'window-new' })), []);
  useEffect(() => bridge()?.onCloseWindow?.((target) => (target === null ? closeWindowNow.current() : askServer({ type: 'window-close', window: target }))), []);
  useEffect(() => bridge()?.onTitleBarPress?.(closeAllPopups), []);
  const allIn = tabs !== null && sessionsReady && extensions !== noExtensions;
  const peersIn = devices.state.view?.devices.every((device) => device.kind !== 'pc' || device.state !== 'trusted' || !device.online || devices.state.peers[device.deviceId] !== undefined) === true;
  useEffect(() => {
    if (!allIn) return;
    const timer = setTimeout(tellDrawn, peersIn ? 0 : firstPeersMs);
    return () => clearTimeout(timer);
  }, [allIn, peersIn]);
  const [problems, setProblems] = useState<string[]>([]);
  const socket = useRef<WebSocket | null>(null);
  const [hostPc, setHostPc] = useState<DeviceSummary | null>(null);
  const peerData = useMemo(() => withHostPc(createPeerData((message) => post(message), (device) => deviceName.current(device)), frameLink, (pc) => queueMicrotask(() => setHostPc(pc))), []);
  const link = useMemo(() => withPeerData(createExtensionLink((message) => post(message)), peerData, (device) => deviceAhead.current(device)), []);
  const inSight = useInSight();
  const reached = JSON.stringify(inSight ? (peers.devices?.others ?? []).flatMap((device) => (device.online ? [device.id] : [])) : []);
  useEffect(() => link.reach(JSON.parse(reached) as string[]), [link, reached]);
  const chatLink = useMemo(() => createChatLink((message) => post(message)), []);
  const cardHandlers = useRef<CardHandlers | null>(null);
  const draftChanged = useRef<(owner: string) => void>(() => {});
  const drafts = useMemo(() => createDraftLink((message) => post(message), (owner) => draftChanged.current(owner), keeps ? shelfOf(`harness-kept-drafts:${windowId}`, KeptDraft, ({ owner }) => mayKeep(owner)) : undefined, promptId()), []);
  const activeTab = tabs?.tabs.find((tab) => tab.id === tabs.active);
  const layout = useMemo(() => {
    if (tabs === null) return null;
    const whole = withActive(layoutOf(tabs), tabs.active);
    return onPhone ? (groupOf(whole, tabs.active) ?? whole) : whole;
  }, [tabs, onPhone]);
  const split = layout?.kind === 'split';
  const mergedKey = `harness-merged:${windowId}`;
  const [mergedBefore] = useState(() => storageOf('localStorage')?.getItem(mergedKey) === '1');
  const merged = tabs === null ? mergedBefore : split && settings.mergeTopBar;
  useEffect(() => {
    if (tabs !== null) storageOf('localStorage')?.setItem(mergedKey, merged ? '1' : '0');
  }, [tabs === null, merged]);
  const windowWidth = useInnerWidth();
  const statusLow = useLowWindow() && settings.statusLineLow;
  const [statusOpen, setStatusOpen] = useState(false);
  const frontPane = onPhone || activeTab === undefined || activeTab.sessionId === null || tabKind(activeTab) !== 'session' ? undefined : panes[activeTab.sessionId];
  const groupsLeast = split && layout !== null ? Math.max(narrowestMain, minSize(layout, 'row')) : narrowestMain;
  const paneLeast = groupsLeast === narrowestMain && frontPane !== undefined && frontPane.fill !== true && extensions.panes.some((item) => item.id === frontPane.pane) ? narrowestPane + columnGap : 0;
  const mainLeast = paneLeast + groupsLeast;
  const mainWish = paneLeast + (layout === null ? narrowestChat : groupsWish(layout));
  const sidebarRoom = sidebarFits(windowWidth, mainLeast);
  const sidebarInPlace = !rail.sidebarHidden && sidebarRoom;
  const withSidebar = remote === null || remote.view === 'window';
  const railHeld = rail.sidebarHidden && sidebarRoom && withSidebar ? sidebarIn(rail.sidebarWidth, windowWidth, mainLeast, mainWish).width + columnGap : 0;
  listShown.current = (onPhone ? listAlone || !pairList.hidden : sidebarInPlace || sidebarOverlay) && withSidebar;
  const noteInChat = onPhone && (listAlone || !listShown.current);
  const chatNote = useMemo(() => (listNote === null || !noteInChat ? undefined : <PhoneNote note={listNote} onGone={() => setListNote(null)} />), [listNote, noteInChat]);
  const listNow = listShown.current;
  const listWanted = useRef(false);
  useEffect(() => {
    if (listNow && listWanted.current) focusList();
    listWanted.current = false;
  }, [listNow]);
  const shownNow = [activeTab?.id, activeTab?.sessionId, activeTab?.page?.id].join(' ');
  useEffect(() => setSidebarOverlay(false), [sidebarRoom, shownNow]);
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
  const [finding, setFinding] = useState<{ sessionId: string; query: string; at?: string | undefined; id: number } | null>(null);
  const keyRows = useMemo(() => [...keyMap, ...commandRows(extensions.commands)], [extensions]);
  const runCommand = useFresh((name: string) => void extensions.runCommand(name, sessionId === null ? {} : { sessionId }), [extensions, sessionId]);

  const [connection, setConnection] = useState(0);
  const [generation, setGeneration] = useState(0);
  const [reconnecting, setReconnecting] = useState(false);
  const [lineView, setLineView] = useState<LineView>('up');
  useEffect(() => {
    if (askedSettings.size === 0 || reconnecting || lineView !== 'up') return;
    const timer = setTimeout(() => keepAsked(noneAsked), answerMs);
    return () => clearTimeout(timer);
  }, [askedSettings, reconnecting, lineView]);
  const peerChannel = usePeerChannel(post, (device) => deviceName.current(device), outbox !== null || !reconnecting);
  peerCall.current = peerChannel.call;
  const [remoteEnded, setRemoteEnded] = useState(false);
  const [shutdown, setShutdown] = useState<ShutdownState | null>(null);
  const [quietRestart, setQuietRestart] = useState<ShutdownState | null>(null);
  useEffect(() => {
    if (projectDialog !== null && !reconnecting) post({ type: 'project-settings-load', project: projectDialog.project });
  }, [projectDialog, reconnecting]);
  const loaded = useRef(false);
  const quickTries = useRef(0);
  const lastInput = useRef(0);
  const late = useRef(createLateMessages());
  const onWay = useRef(new Map<string, KeptPrompt>());
  const tabsThen = useRef<TabsState | null>(null);
  const staysOpen = ({ sessionId, page }: Pick<Tab, 'sessionId' | 'page'>): boolean => (sessionId === null ? page?.id === 'new-session' && newSessionStateOf(page.state).incognito === true : knownNow.current.sessions.get(sessionId)?.incognito === true);
  const [line] = useState(() =>
    outbox === null
      ? null
      : createLine({
          dial() {
            setReconnecting(true);
            setConnection((count) => count + 1);
          },
          look: lookAtPc,
          ended() {
            if (phoneApp() !== undefined) return phoneApp()?.reenter();
            setRemoteEnded(true);
            frameLink?.ended();
          },
          show(view) {
            lineWords.set(view === 'up' ? null : view === 'offline' ? 'This phone is offline' : `No connection${homeName() === null ? '' : ` to ${homeName()}`}`);
            setLineView(view);
          },
          visible: () => document.visibilityState === 'visible',
          online: () => navigator.onLine,
          busy: outbox.busy,
          rests: touchFirst(),
        }),
  );

  const placingFor = useRef<Placing | null>(null);
  const followDrafts = (state: TabsState): void => {
    for (const tab of state.tabs) if (tab.sessionId !== null && !tabOwnsDraft(tab)) drafts.moved(`tab:${tab.id}`, tab.sessionId);
  };
  const pageAhead = useRef<PageAhead | null>(null);
  const whenPlaced = (state: TabsState): TabsState => {
    if (pageAhead.current !== null) {
      if (pageKept(state, pageAhead.current, Date.now())) return placedIn(state, { page: pageAhead.current.page });
      pageAhead.current = null;
    }
    if (placingFor.current === null) return state;
    if (!showsPlaced(state, placingFor.current)) return placedIn(state, placingFor.current);
    placingFor.current = null;
    return state;
  };

  useEffect(() => {
    const ws = new WebSocket(socketUrl(location, windowId, remote?.view === 'session' ? remote.session : undefined));
    let left = false;
    let input = lastInput.current;
    const drop = (): void => {
      left = true;
      ws.close();
    };
    const ping = (): void => {
      if (ws.readyState !== WebSocket.OPEN) return;
      asksClock();
      ws.send(JSON.stringify({ type: 'ping' } satisfies ClientMessage));
    };
    asksClock(true);
    line?.dialed({ ping, unsent: () => ws.bufferedAmount, drop });
    const renew = (): void =>
      loadWhenQuiet(
        () => outbox?.busy() === true || socket.current?.readyState !== WebSocket.OPEN,
        () => {
          saveDrafts();
          setTimeout(() => {
            phoneApp()?.still?.();
            keepCaret();
            if (bridge()?.leaves?.() !== true) location.reload();
          }, newPageMs);
        },
      );
    ws.onclose = (event) => {
      if (left) return;
      setReconnecting(true);
      if (line !== null) return line.closed(event.code);
      failPending();
      const quick = quickTries.current++ < quickReconnect.tries;
      setTimeout(() => setConnection((count) => count + 1), quick ? quickReconnect.ms : reconnectMs);
    };
    const receive = (message: ServerMessage): void => {
      if (message.type === 'snapshot') {
        line?.ready();
        answerLate();
        const kept = loaded.current ? [] : (outbox?.kept() ?? []);
        for (const { held, message: prompt, sessionId } of kept.filter((row) => !goesAgain(message.tabs.tabs, row))) {
          outbox?.got(held);
          ws.send(JSON.stringify({ type: 'unsent', sessionId, project: null, draft: prompt.draft } satisfies ClientMessage));
          tellNow.current(sessionId, 'A Prompt did not go out before the app ended. It is in the Prompt history.');
        }
        for (const text of outbox?.repack(phoneViewWaits()) ?? []) ws.send(text);
        if (outbox !== null) setUndone(outbox.changes());
        saveDrafts();
        drafts.resync();
        for (const [id, row] of onWay.current) {
          if (Date.now() - row.at > onWayMs || !goesAgain(message.tabs.tabs, row)) onWay.current.delete(id);
          else ws.send(JSON.stringify({ ...row.message, held: id, again: true }));
        }
        const goesOut = new Set(onWay.current.keys());
        const waiting = loaded.current ? late.current.take() : [];
        const ahead = tabsAhead(message.tabs, waiting, staysOpen);
        if (loaded.current) {
          setGeneration((count) => count + 1);
          link.resync();
          peerData.resync();
          chatLink.resync();
          for (const step of waiting) ws.send(JSON.stringify(step));
          void hasNewPage().then((changed) => changed && renew());
        }
        link.ready?.();
        quickTries.current = 0;
        setReconnecting(false);
        setSessionsReady(message.sessionsReady !== false);
        setSpellCheck(message.spellCheck);
        setSettingsNotice(message.settingsNotice);
        const isLate = waiting.some(showsAhead);
        if (isLate) ws.send(JSON.stringify({ type: 'tab-activate', tab: ahead.active } satisfies ClientMessage));
        switching.current = isLate ? { count: waiting.filter((step) => step.type === 'tab-activate').length + 1, active: ahead.active, server: message.tabs, late: true } : { count: 0, active: '', server: null, late: false };
        followDrafts(message.tabs);
        setTabs(whenPlaced(ahead));
        if (placingFor.current !== null && remote?.view !== 'session') postNow.current(placingMessage(placingFor.current));
        setEngines(message.engines);
        setCuts(message.cuts);
        setQueues(message.queues);
        const again = kept.flatMap(({ message: prompt, sessionId }) => (prompt.type === 'send-prompt' && prompt.id !== undefined ? sendOf(prompt.id, prompt.tab, sessionId, prompt.draft.parts) : []));
        setSends((current) => [...again, ...current].filter((send) => (outbox === null ? goesOut.has(send.row.id) : outbox.hasPrompt(send.row.id))));
        setShells(message.shells ?? {});
        setEngineCommands(message.commands);
        setFolderCommands(message.folderCommands ?? {});
        setStates((current) => ({ ...current, ...message.states }));
        setElsewhere(message.elsewhere);
        setShutdown(message.shutdown);
        setQuietRestart(message.quietRestart ?? null);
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
            const session = openKnown(id, options.newTab, to?.target);
            if (session !== null && to?.find !== undefined) setFinding({ sessionId: session, query: to.find, at: to.target, id: Date.now() });
          };
          void loadExtensions(entries, { off: message.extensionsOff, link, peerData, setMuted, openPage: (id, options = {}) => postNow.current({ type: 'tab-page', page: { id, ...(options.state === undefined ? {} : { state: options.state }) }, ...(options.newTab === undefined ? {} : { newTab: options.newTab }) }), openTerminalTab: (folder, options = {}) => postNow.current({ type: 'terminal-open', folder, ...(options.newTab === undefined ? {} : { newTab: options.newTab }) }), openSession: (id, options = {}) => openSession(onDevice(id, options), options), openSessionMenu: (id, at, on = {}) => showMenu(resolveSession(onDevice(id, on)), at), openRemote: (device, session) => postNow.current(session === null ? { type: 'open-remote', device, view: 'window' } : { type: 'open-remote', device, view: 'session', session, newTab: false }), openRemoteSession: (device, session) => postNow.current({ type: 'open-remote', device, view: 'session', session }), openRemotePage: (device, page, folder, options = {}) => postNow.current({ type: 'open-remote', device, view: 'page', page, folder, newTab: options.newTab === true }), openNewSessionPage: (options = {}) => postNow.current({ type: 'tab-new-session', ...options }), notice: (text, actions, until) => noticeOwner.current !== null && notice(noticeOwner.current, text, actions, until), settings: settingsLink, openSettings: (section) => postNow.current({ type: 'tab-page', page: { id: settingsPage, state: { section } } }), showRail, send: (id, text) =>
            new Promise((resolve) => {
              const call = ++calls.current;
              actionResults.current.set(call, resolve);
              postNow.current({ type: 'session-send', id: call, sessionId: id, text });
            }), openRewind: (id, prompt) => openRewind(id, prompt), openPane, closePane, paneOf, openPath: (file, options = {}) => runPath(options.editor === true ? 'open-in-editor' : 'open', file, options.line ?? null), showInExplorer: (file) => runPath('show-in-explorer', file, null), runDialog: (kind, options = {}) => runDialog({ type: 'dialog-run', kind, sessionId: options.sessionId ?? null, ...(options.server === undefined ? {} : { server: options.server }) }), fork: (id, options = {}) => postNow.current({ type: 'fork', source: id, start: options.start ?? { kind: 'end' }, tab: options.tab ?? 'here', ...(options.title === undefined ? {} : { title: options.title }), ...(options.prompt === undefined ? {} : { prompt: options.prompt }) }), renameSession, attachMention: (id, file) => {
                saveDrafts();
                postNow.current({ type: 'attach-mention', sessionId: id, path: file });
              }, openPathMenu: (file, options = {}) => openPathMenu(file, options), runAway, report }).then(setExtensions);
        }
      }
      if (message.type === 'tabs') {
        const own = switching.current;
        followDrafts(message.tabs);
        if (own.count > 0) own.server = message.tabs;
        if (!own.late) setTabs(own.count > 0 && message.tabs.tabs.some((tab) => tab.id === own.active) ? { ...message.tabs, active: own.active } : whenPlaced(message.tabs));
      }
      if (message.type === 'tab-activated') {
        const own = switching.current;
        own.count = Math.max(0, own.count - 1);
        if (own.count === 0 && own.server !== null) setTabs(own.server);
        if (own.count === 0) switching.current = { count: 0, active: '', server: null, late: false };
      }
      if (message.type === 'snapshot') setNoIncognito(message.incognitoOff ?? (remote?.view === 'page' && remote.form !== undefined ? `${incognitoOff.away}.` : null));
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
        setQuietRestart(message.quiet ?? null);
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
      if (message.type === 'networks') setNetworks({ own: message.own, drives: message.drives, pcs: message.pcs });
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
        if (text !== '' && kept.length === 0 && listShown.current) setListNote({ text });
        else if (away !== undefined && text !== '') tellNow.current(null, text);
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
      if (message.type === 'path-moves') moveWaits.current.get(message.id)?.(message);
      if (message.type === 'path-kind') {
        pathKinds.current.get(message.id)?.(message.folder, message.there === undefined);
        pathKinds.current.delete(message.id);
      }
      if (message.type === 'session-action-result') {
        actionResults.current.get(message.id)?.(message.error, message.note);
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
      if (message.type === 'prompt-history') setPromptHistory({ key: `${message.sessionId ?? ''}|${message.project ?? ''}`, entries: message.entries, more: message.more === true });
      if (message.type === 'mentions') setMentionList({ key: `${message.sessionId ?? ''}|${message.folder ?? ''}`, items: message.items });
      if (message.type === 'session-facts') setFacts((current) => ({ ...current, [message.sessionId]: { launch: message.launch, context: busyBefore.current.includes(message.sessionId) ? timeless(message.context) : message.context } }));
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
        if (engine?.state === 'running') {
          setFacts((current) => {
            const known = current[id];
            return known?.context?.lastReplyAt == null ? current : { ...current, [id]: { ...known, context: timeless(known.context) } };
          });
        }
      }
      if (message.type === 'settings-notice') setSettingsNotice(message.notice);
      if (message.type === 'snapshot') setStatusLayout(message.statusLine);
      if (message.type === 'snapshot' || message.type === 'settings') {
        keepAsked(unanswered(askedNow.current, message.settings));
        extensionValues.current = settingsWith(message.settings, askedNow.current).extensionSettings;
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
        if (message.zoom !== windowZoom.current) holdPlaces();
        bridge()?.setZoom(zoomFactor(message.zoom));
        if (bridge() !== undefined) setWheelZoom(zoomFactor(message.zoom));
        if (message.type === 'zoom' && message.zoom !== windowZoom.current) showZoomBadge(message.zoom, null);
        windowZoom.current = message.zoom;
      }
      receiveSessions(message);
      remoteTabs.receive(message);
      receiveRemote(message, (text) => noticeOwner.current !== null && notice(noticeOwner.current, text));
      receiveDevices(message);
      peerCommands.receive(message);
      peerChannel.receive(message);
      receiveSettingsCopy(message);
      receivePhoneFiles(message);
      link.receive(message);
      peerData.receive(message);
      chatLink.receive(message);
      if (message.type === 'draft' && message.typed === true) saveDrafts();
      drafts.receive(message);
    };
    const stopOwnView = ownView?.listen(receive);
    deliverPeer.current = receive;
    ws.onmessage = (event) => {
      const message = JSON.parse(String(event.data)) as ServerMessage;
      line?.heard();
      if (message.type === 'pong') {
        hearsClock(message.now);
        return line?.answered();
      }
      if (outbox === null && message.type === 'got') onWay.current.delete(message.held);
      if (outbox !== null && message.type === 'got') {
        outbox.got(message.held);
        setUndone(outbox.changes());
        setSends((current) => withoutQueued(current, outbox.hasPrompt));
      }
      outbox?.receive(message);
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
    let sentInput = 0;
    const view = (): void => {
      sentInput = input;
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'window-view', focused: focused && document.visibilityState === 'visible' && !listInFront(), away, input } satisfies ClientMessage));
    };
    const stopList = onListInFront(view);
    const onInput = (): void => {
      input = lastInput.current = Date.now();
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
    const stopNewPage = bridge()?.onNewPage?.(renew);
    const stopAway = bridge()?.onAway?.((value) => {
      away = value;
      view();
    });
    ws.onopen = () => {
      line?.opened();
      shown();
      view();
    };
    document.addEventListener('visibilitychange', shown);
    document.addEventListener('visibilitychange', view);
    window.addEventListener('focus', focus);
    window.addEventListener('blur', blur);
    for (const kind of inputKinds) window.addEventListener(kind, onInput, { capture: true, passive: true });
    socket.current = ws;
    return () => {
      left = true;
      stopList();
      document.removeEventListener('visibilitychange', shown);
      document.removeEventListener('visibilitychange', view);
      window.removeEventListener('focus', focus);
      window.removeEventListener('blur', blur);
      for (const kind of inputKinds) window.removeEventListener(kind, onInput, { capture: true });
      stopAway?.();
      stopNewPage?.();
      stopShown?.();
      stopOwnView?.();
      ws.close();
    };
  }, [entries, link, chatLink, drafts, receiveSessions, receiveDevices, receiveSettingsCopy, receivePhoneFiles, connection, terminalOutputs]);
  useEffect(() => {
    if (line === null) return;
    const seen = (): void => {
      if (document.visibilityState === 'hidden') saveDrafts();
      line.seen();
    };
    const network = (): void => line.network();
    const stop = onNetwork(line.network);
    document.addEventListener('visibilitychange', seen);
    window.addEventListener('online', network);
    window.addEventListener('offline', network);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', seen);
      window.removeEventListener('online', network);
      window.removeEventListener('offline', network);
    };
  }, [line]);
  useEffect(() => {
    if (lineView === 'up') return;
    const timer = setInterval(answerLate, lateAskMs);
    return () => clearInterval(timer);
  }, [lineView]);

  useEffect(() => {
    if (!focusBox() && document.activeElement?.closest('[data-testid="terminal-pane"]') != null) goHome();
    const afterPress = setTimeout(focusPromptBack, 0);
    return () => clearTimeout(afterPress);
  }, [tabs?.active, sessionId ?? sessionOfTab(activeTab), activeTab?.page?.id ?? (sessionId === null ? 'new-session' : null)]);

  useEffect(() => {
    const typedNowhere = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || !takesNoText(event.target) || !typing(event) || event.key === ' ' || popupCount() > 0 || document.querySelector('[aria-modal="true"]') !== null) return;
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
    if (ended.length > 0) setSends((current) => withoutEnded(current, ended, (id) => tabs?.tabs.find((tab) => tab.id === id)?.sessionId ?? null, outbox?.hasPrompt));
  }, [engines]);

  const turnRuns = sessionId !== null && engines[sessionId]?.state === 'running';
  const activeForm = activeTab?.page?.id === 'new-session' ? newSessionStateOf(activeTab.page.state) : null;
  const newSessionFolder = activeForm === null ? null : formFolder(activeForm);
  const formTwin = activeForm?.away === undefined ? newSessionFolder : places === undefined ? null : (twinOn(formRowOf(activeForm, places), places.devices[0], places)?.path ?? null);
  const newSessionTab = activeTab !== undefined && tabKind(activeTab) === 'new-session';
  const historyFor = newSessionTab ? { sessionId: null, project: newSessionFolder } : { sessionId, project: null };
  const keptIn = newSessionTab ? { sessionId: null, project: formTwin } : historyFor;
  const historyKey = `${historyFor.sessionId ?? ''}|${historyFor.project ?? ''}`;
  const askHistory = (): void => post({ type: 'prompt-history', ...historyFor, newest: historyFirst });
  useEffect(() => {
    if (!newSessionTab && historyFor.sessionId === null && historyFor.project === null) return;
    const timer = setTimeout(askHistory, promptHistory?.key === historyKey ? 0 : historyWaitMs);
    return () => clearTimeout(timer);
  }, [historyKey, newSessionTab, turnRuns, generation, queues[sessionId ?? '']?.length, settings.devices.promptsFromDevices]);
  const fetchAhead = useHandlers({
    run: (id: string) => {
      const peer = parsePeerKey(id);
      if (peer !== null) return remoteTabs.ahead(peer.device, peer.sessionId);
      chatLink.prefetch(id);
      if (facts[id] === undefined) post({ type: 'session-facts', sessionId: id });
    },
  }).run;
  usePrefetch(tabs?.tabs ?? [], (tab) => (tab.page === null || remoteTabOf(tab.page) !== null ? sessionOfTab(tab) : null), fetchAhead);
  const formDevice = activeForm?.away?.device ?? null;
  useEffect(() => {
    if (tabs === null || touchFirst()) return;
    const timer = setTimeout(() => {
      const open = tabs.tabs.flatMap((tab) => sessionOfTab(tab) ?? []);
      const recent = formDevice === null ? [] : [...known.sessions.values()].sort((a, b) => (b.lastActivity ?? 0) - (a.lastActivity ?? 0)).map((session) => session.sessionId);
      const id = [...open, ...recent].find((item) => parsePeerKey(item) !== null && (formDevice === null || parsePeerKey(item)?.device === formDevice));
      if (id !== undefined) fetchAhead(id);
    }, frameAheadMs);
    return () => clearTimeout(timer);
  }, [tabs === null, formDevice, reached]);
  useEffect(() => frameLink?.onAhead((session) => {
    fetchAhead(session);
    void drafts.load(session);
  }), [drafts]);
  const factsMissing = sessionId !== null && facts[sessionId] === undefined;
  useEffect(() => {
    if (sessionId !== null && (!turnRuns || factsMissing)) post({ type: 'session-facts', sessionId });
  }, [sessionId, turnRuns, generation, factsMissing]);
  const inFront = new Set((layout === null ? [] : groupsOf(layout)).map((group) => group.active));
  const factsAhead = [...new Set([...(tabs?.tabs ?? [])].sort((a, b) => Number(inFront.has(b.id)) - Number(inFront.has(a.id))).flatMap((tab) => (tab.page === null && tab.sessionId !== null && facts[tab.sessionId] === undefined && sessions.has(tab.sessionId) ? [tab.sessionId] : [])))].filter((id) => id !== sessionId)[0];
  useEffect(() => {
    if (factsAhead === undefined || factsMissing) return;
    const wait = setTimeout(() => post({ type: 'session-facts', sessionId: factsAhead, ahead: true }), factsAheadMs);
    return () => clearTimeout(wait);
  }, [factsAhead, factsMissing, generation]);

  const pageShows = activeTab?.page != null;
  useEffect(() => {
    if (jump === null || jump.sessionId !== sessionId || pageShows) return;
    chatLink.jump(jump.sessionId, jump.at);
    setJump(null);
  }, [jump, sessionId, pageShows, chatLink]);

  function attachOne(owner: string, message: { type: 'attach-path'; path: string } | { type: 'attach-data'; name: string; mime: string; data: string }): Promise<Attached> {
    return new Promise((resolve) => {
      const id = ++calls.current;
      attachWaits.current.set(id, resolve);
      post({ ...message, id, owner });
    });
  }

  const attachFile: AttachFile = (owner, file) => attachOne(owner, { type: 'attach-data', name: file.name, mime: file.mime, data: base64Of(file.data) });
  const formFrame = useFormFrame(tabs, drafts, draftChanged, attachFile, post);

  async function attachAll(owner: string, names: readonly string[], work: ReadonlyArray<Promise<Attached>>): Promise<FilePart[]> {
    const answers = await Promise.all(work.map((one) => one.catch((): Attached => ({ part: null, error: 'the file cannot be read' }))));
    const failed = answers.flatMap((answer, index) => (answer.part === null ? [`${names[index]}: ${answer.error ?? 'unknown error'}`] : []));
    if (failed.length > 0) notice(owner, `Not attached: ${failed.slice(0, 3).join('; ')}${failed.length > 3 ? `; and ${failed.length - 3} more` : ''}.`);
    return answers.flatMap((answer) => (answer.part === null ? [] : [answer.part]));
  }

  function askMoves(text: string, { from, to }: { from: PathPlace; to: PathPlace }): Promise<PathMoves> {
    return new Promise((resolve) => {
      const id = ++calls.current;
      const done = (found: PathMoves): void => {
        clearTimeout(timer);
        moveWaits.current.delete(id);
        resolve(found);
      };
      const timer = setTimeout(() => done(noMoves), movesLimitMs);
      moveWaits.current.set(id, done);
      post({ type: 'path-moves', id, text: text.slice(0, 200_000), from, to });
    });
  }

  function formPaths(state: NewSessionState, owner: string): PathLink | undefined {
    const device = places === undefined ? undefined : deviceOf(state, places);
    if (places === undefined || device === undefined || places.devices.length < 2) return undefined;
    const place = { folder: state.folder, away: state.away };
    return {
      device: state.away?.device ?? null,
      name: device.name,
      here: places.devices[0]?.name ?? 'this PC',
      place,
      switched: (text, from) => askMoves(text, pathPlaces(from.place ?? place, place, places)),
      ...(state.away === undefined ? {} : { pasted: (text: string) => askMoves(text, pastePlaces(place, places)) }),
      ...(state.away === undefined || !showsKind('attach-path') ? {} : { attach: (file: string) => attachAll(owner, [file.split(/[\\/]/).at(-1) ?? file], [attachOne(owner, { type: 'attach-path', path: file })]).then(([part]) => part ?? null) }),
    };
  }

  function moveInFrame({ device, sessionId: session }: RemoteTabState, text: string): Promise<PathMoves> {
    const folder = session === undefined ? null : (peers.devices?.placeOf(peerKey(device, session))?.path ?? null);
    return askMoves(text, places === undefined ? { from: { device: null, folder: null }, to: { device, folder } } : pastePlaces(awayForm(device, folder), places));
  }

  const framePastes: PathLink | undefined = frameLink === null ? undefined : { device: null, name: 'this PC', here: 'the other PC', pasted: frameLink.movePaths };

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

  function menuOfFile(file: string): FileMenuTarget & { at: { x: number; y: number } } {
    const event = window.event;
    const box = document.activeElement?.getBoundingClientRect();
    const at = event instanceof MouseEvent && (event.clientX !== 0 || event.clientY !== 0) ? { x: event.clientX, y: event.clientY } : { x: box?.left ?? 0, y: box?.bottom ?? 0 };
    const session = noticeOwner.current !== null && sessionsNow.current.has(noticeOwner.current) ? noticeOwner.current : null;
    return { path: file, at, image: false, preview: false, sessionId: session, folder: session === null ? null : (sessionsNow.current.get(session)?.folder ?? null) };
  }

  function askPath({ session, ...ask }: PathAsk, device?: string): Promise<PathDone> {
    if (frameLink !== null && !showsKind('path-action')) return frameLink.openPath({ ...ask, ...(session === undefined ? {} : { session }) });
    return new Promise((resolve) => {
      const id = ++calls.current;
      actionResults.current.set(id, (error, note) => resolve({ error, ...(note === undefined ? {} : { note }) }));
      post({ type: 'path-action', id, ...ask, ...(device === undefined || isNetworkPath(ask.path) ? {} : { device, ...(session === undefined ? {} : { session }) }) });
    });
  }

  async function pathAction(action: PathAction, file: string, line: number | null, device?: string): Promise<string | null> {
    const owner = noticeOwner.current;
    const shown = owner === null ? undefined : sessionsNow.current.get(owner);
    const asked = askPath({ action, path: file, line, ...(shown === undefined || shown.incognito === true ? {} : { session: shown.sessionId }) }, device);
    const timer = setTimeout(() => owner !== null && notice(owner, `Opening ${lastPart(file)}…`, undefined, asked), openingMs);
    const { error, note } = await asked.finally(() => clearTimeout(timer));
    if (note !== undefined) tellNow.current(null, note);
    return error;
  }

  function runPath(action: PathAction, file: string, line: number | null): void {
    if (opensHere()) void pathAction(action, file, line).then((error) => error !== null && tellNow.current(null, error));
    else setFileMenu(menuOfFile(file));
  }

  function openPathMenu(file: string, options: PathMenuOptions): void {
    const call = ++calls.current;
    const at = options.at ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    if (options.sessionId != null && parsePeerKey(options.sessionId) !== null) return setPathMenu({ path: file, line: null, sessionId: options.sessionId, at, folder: true, extra: [] });
    pathKinds.current.set(call, (folder) => setPathMenu({ path: file, line: options.line ?? null, sessionId: options.sessionId ?? null, at, folder, extra: options.extra ?? [] }));
    post({ type: 'path-kind', id: call, path: file });
  }

  function answerLate(): void {
    const words = `No connection${homeName() === null ? '' : ` to ${homeName()}`}. Try again.`;
    for (const ask of outbox?.late() ?? []) {
      if (ask.type === 'ext-call') link.lose?.(ask.call, words);
      else for (const answer of noAnswer(ask, words)) deliverPeer.current(answer);
    }
  }

  function failPending(): void {
    const error = 'The Harness is reconnecting. Try again in a moment.';
    for (const done of [...actionResults.current.values(), ...renameResults.current.values()]) done(error);
    for (const done of attachWaits.current.values()) done({ part: null, error: 'the Harness is reconnecting' });
    for (const done of [...moveWaits.current.values()]) done(noMoves);
    actionResults.current.clear();
    renameResults.current.clear();
    attachWaits.current.clear();
    pathKinds.current.clear();
    busyWaits.current.clear();
    link.fail(error);
    peerData.lost();
    remoteTabs.fail();
    peerCommands.fail(error);
    setDeleting((current) => (current === null || current.plan === null || current.sent === true ? null : current));
    setInfo(null);
    setRewindError(error);
  }

  function post(given: ClientMessage): void {
    const message = given.type === 'tab-close' || given.type === 'tab-place' || given.type === 'tab-window' ? { ...given, ...nextShown(given.tab) } : given;
    if (toPeer(message)) return;
    if (message.type === 'settings-change') keepAsked(askedWith(askedNow.current, message.key, message.value));
    if (ownView === null) postToHost(message);
    else ownView.intercept(message).forEach(postToHost);
  }

  function postToHost(message: ClientMessage): void {
    if (frameLink?.intercept(message) === true) return;
    if (leaves.has(message.type)) saveDrafts();
    if (message.type === 'tab-page' && message.newTab !== true && activeTab !== undefined && message.page != null && !(onPhone && phonePages.current.get(message.page.id) === message.page.state)) forgetPageScroll(pagePlaceOf(activeTab.id, message.page.id));
    const formShown = message.type === 'tab-new-session' && message.newTab !== true && message.mode !== 'terminal' && newSessionTab && (message.folder ?? newSessionFolder) === newSessionFolder;
    if (formShown) setTimeout(focusPromptBack, 0);
    const away = remoteTabOf(activeTab?.page);
    const shown = formShown || (message.type === 'open-session' ? activeTab?.page === null && activeTab.sessionId === message.sessionId : message.type === 'open-remote' ? message.view === 'session' && message.newTab !== true && message.here === undefined && away?.view === 'session' && away.device === message.device && away.sessionId === message.session : message.type === 'tab-page' && activeTab?.page?.id === message.page?.id);
    const samePage = message.type === 'open-remote' && message.view !== 'session' && message.newTab !== true && message.here === undefined && phoneView === `${message.device}:${message.page ?? ''}`;
    const sameView = shown || samePage || (message.type === 'open-remote' && message.view === 'session' && message.session !== undefined && phoneView === peerKey(message.device, message.session));
    if (message.type === 'open-session' && shown && window.event?.type === 'click') focusPromptSoon();
    if (isPhone() && navigator.userActivation?.isActive !== false) {
      const asksHere = message.type === 'tab-close' && message.tab === activeTab?.id && asks[message.tab]?.kind === 'end-incognito';
      const next = sameView || remote === null || phoneOpened() ? null : nextOnPhone(message);
      if (sameView || asksHere) showAgainOnPhone();
      else if (next !== null) showOnPhone(next);
    }
    if ((opens(message) || message.type === 'history' || message.type === 'terminal-open') && !shown && ['keydown', 'input', 'click'].includes(window.event?.type ?? '')) holdKeys(message.type === 'history' ? historyMs : undefined, message.type === 'terminal-open');
    const clicked = opens(message) && Date.now() < fronting.until;
    if (clicked) fronting.until = 0;
    const front = clicked && (message.type === 'open-session' || message.type === 'tab-page');
    if (clicked && !front) bridge()?.showWindow?.();
    const at = remote !== null && message.type === 'open-session' ? message.at : undefined;
    const plain = at === undefined ? message : { ...message, at: undefined };
    const sent = front ? { ...plain, front: true } : plain;
    const open = socket.current?.readyState === WebSocket.OPEN;
    const text = outbox === null ? JSON.stringify(sent) : outbox.pack(sent, draftSession('tab' in message ? tabs?.tabs.find((tab) => tab.id === message.tab) : undefined));
    if (open) socket.current?.send(text);
    else if (outbox === null) sendLate(message);
    if (open && outbox === null && message.type === 'send-prompt' && message.id !== undefined) onWay.current.set(message.id, { held: message.id, message, at: Date.now(), sessionId: draftSession(tabs?.tabs.find((tab) => tab.id === message.tab)) });
    if (outbox !== null) setUndone(outbox.changes());
    if (holdMs(message) !== null && sameHold(message) === null) line?.asks();
    if (at !== undefined && message.type === 'open-session') setJump({ sessionId: message.sessionId, at });
    if (open && !shown && remote !== null && isPhone() && leaves.has(message.type)) goAhead(message);
    else if (open && remote !== null && (remote.view === 'page' || isPhone()) && message.type === 'tab-page' && message.newTab !== true && message.page.state !== undefined) {
      const here: Placing = { page: message.page };
      pageAhead.current = { page: message.page, until: Date.now() + pageAheadMs };
      setTabs((current) => (current !== null && showsPlaced(current, here) ? placedIn(current, here) : current));
    }
  }

  function nextOnPhone(message: ClientMessage): PhoneNext | null {
    const last = (folder: string | null | undefined): string | null => folder?.split(/[\\/]/).filter(Boolean).at(-1) ?? null;
    const chat = (id: string): PhoneNext => {
      const session = known.sessions.get(id);
      const pcs = peers.devices;
      return { title: session?.name ?? '', sub: barSub(session?.project?.name, pcs === undefined || pcs.others.length === 0 ? null : (pcs.of(id) ?? pcs.self).name), to: id, deep: true };
    };
    if (message.type === 'open-session') return placingOf(message) === null ? chat(message.sessionId) : null;
    if (message.type === 'tab-new-session') return { title: 'New Session', sub: last(message.folder), to: formView, deep: true };
    if (message.type === 'tab-page' && message.page?.id === formView) {
      const { away } = newSessionStateOf(message.page.state);
      return { title: 'New Session', sub: away == null ? null : barSub(last(away.folder), deviceName.current(away.device)), to: formView, deep: true };
    }
    if (message.type !== 'open-remote' || message.here !== undefined) return null;
    const { device, page = '', session, folder } = message;
    if (message.view === 'session') return session === undefined ? null : chat(peerKey(device, session));
    const pc = deviceName.current(device);
    const form = page === formView;
    const project = last(folder) ?? (session === undefined ? null : (known.sessions.get(peerKey(device, session))?.project?.name ?? null));
    return { title: form ? 'New Session' : ((page === 'git' ? project : null) ?? pageTitle(pageIdOf(page))), sub: form ? barSub(project, pc) : pc, to: `${device}:${page}`, bare: true, deep: true };
  }

  function sendLate(message: ClientMessage): void {
    const project = sessions.get(activeTab?.sessionId ?? '')?.project;
    const step = lateStep(message, project?.folderGone === false ? project.path : newestProject(), crypto.randomUUID());
    if (late.current.list().length === 0) tabsThen.current = tabs;
    if (!late.current.add(step)) return queueMicrotask(failPending);
    if (tabsThen.current === null || !showsAhead(step)) return;
    const ahead = tabsAhead(tabsThen.current, late.current.list(), staysOpen);
    if (step.type === 'tab-page' && step.text === undefined && ahead.tabs.some((tab) => tab.id === step.newId)) drafts.fresh(`tab:${step.newId}`);
    setTabs(ahead);
  }

  const newestProject = (): string | null => [...sessions.values()].filter((session) => session.project?.folderGone === false).sort((a, b) => (b.lastActivity ?? 0) - (a.lastActivity ?? 0))[0]?.project?.path ?? null;

  function goAhead(message: ClientMessage): void {
    if (tabs === null) return;
    const placing = placingOf(message);
    placingFor.current = placing;
    if (placing !== null) startTransition(() => setTabs((current) => (current === null ? current : placedIn(current, placing))));
  }

  function placingOf(message: ClientMessage): Placing | null {
    if (message.type === 'open-session') return message.newTab === true || (activeTab?.locked === true && tabs?.tabs.some((tab) => tab.sessionId === message.sessionId) !== true) ? null : { session: message.sessionId };
    if (message.type !== 'tab-page' || message.newTab === true || message.page.id === 'new-session' || activeTab === undefined || activeTab.locked === true || tabKind(activeTab) === 'new-session') return null;
    return sessions.get(activeTab.sessionId ?? '')?.incognito === true ? null : { page: message.page };
  }

  function resolveSession(id: string): string {
    const { sessions: all } = knownNow.current;
    return all.has(id) ? id : ([...all.keys()].find((key) => parsePeerKey(key)?.sessionId === id) ?? id);
  }

  const jumpNow = useRef<(id: string) => void>(() => {});
  const openNow = useRef<(id: string) => void>(() => {});
  openNow.current = (id) => void openKnown(id, undefined, undefined);

  function openKnown(id: string, newTab: boolean | undefined, at: string | undefined): string | null {
    const session = resolveSession(id);
    if ((remote === null || remote.view === 'window') && !knownNow.current.sessions.has(session) && !mayBeNew.current(session)) {
      if (Date.now() < fronting.until) bridge()?.showWindow?.();
      peerNotices.add(`No PC of yours has the Session ${rawId(session).slice(0, 8)} in its list.`);
      return null;
    }
    postNow.current({ type: 'open-session', sessionId: session, newTab, at });
    if (at !== undefined && isPhone()) jumpNow.current(session);
    return session;
  }

  function runAway(command: string, session: string): boolean {
    const peer = parsePeerKey(session);
    const page = command.split('.')[0] ?? '';
    if (peer === null || !placePages.has(page)) return false;
    postNow.current({ type: 'open-remote', device: peer.device, view: 'page', page, session: peer.sessionId, ...(command === gitLocalChanges ? { at: 'changes' } : {}), newTab: false });
    return true;
  }

  function toPeer(message: ClientMessage): boolean {
    const peer = message.type === 'open-session' ? parsePeerKey(message.sessionId) : null;
    if (message.type !== 'open-session') return message.type !== 'peer-send' && peerCommands.take(message);
    if (peer === null) return false;
    post({ type: 'open-remote', device: peer.device, view: 'session', session: peer.sessionId, ...(message.at === undefined ? {} : { at: message.at }), ...(message.target === undefined ? {} : { target: message.target }), newTab: message.newTab === true });
    return true;
  }

  noticeOwner.current = activeTab === undefined ? null : draftOwner(activeTab);
  const notice = (owner: string, text: string, actions?: readonly NoticeAction[], until?: Promise<unknown>, warm?: true): void => {
    const id = Date.now() + Math.random();
    const answers = commandRun.current?.owner === owner && id - commandRun.current.at < commandAnswerMs;
    setNotices((current) => ({ ...current, [owner]: [...(current[owner] ?? []), { id, text, ...(actions === undefined ? {} : { actions }), ...(until === undefined ? {} : { busy: true }), ...(warm === undefined ? {} : { warm }), ...(answers ? { answers: true as const } : {}) }].slice(-noticeCap) }));
    void until?.catch(() => {}).finally(() => noticeGone(owner, id));
  };
  const peerNotices = usePeerNotices();
  frameSession.current = activeTab !== undefined && remoteTabOf(activeTab.page) !== null ? sessionOfTab(activeTab) : null;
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
      open: (file, line, folder) => {
        if (showsKind('path-action') || sessionId === null || folder === true || neverText(file) || isNetworkPath(file)) runPath('open', file, null);
        else setFileView({ path: file, line: line ?? null, sessionId, menu: menuOfFile(file) });
      },
      program: (file) => runPath('open', file, null),
      show: (file) => runPath('show-in-explorer', file, null),
      save: (file) => sessionId !== null && void saveChatFile(sessionId, file).then((error) => error !== null && tellNow.current(sessionId, error)),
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
    ...Object.fromEntries(DialogKind.options.map((kind) => [`dialogs.${kind}`, () => runDialog({ type: 'dialog-run', kind, sessionId: draftTab ? draftOwner(activeTab) : activeTab?.page == null ? sessionId : null })])),
    'sessions.incognito': (arg, owner) => (arg === '' ? newIncognito() : notice(owner, 'Use /incognito. It opens a new incognito Session.')),
    'tabs.clear': () => post({ type: 'tab-new-session' }),
    'forks.rewind': () => sessionId !== null && openRewind(sessionId, null),
    'forks.branch': (arg, owner) => (sessionId === null ? notice(owner, 'This Tab holds no Session yet.') : post({ type: 'fork', source: sessionId, start: { kind: 'end' }, tab: 'here', ...(arg === '' ? {} : { title: arg }) })),
    'forks.fork': (arg, owner) => (sessionId === null ? notice(owner, 'This Tab holds no Session yet.') : post({ type: 'fork', source: sessionId, start: { kind: 'end' }, tab: 'none', ...(arg === '' ? {} : { prompt: arg }) })),
    'engines.add-dir': (arg, owner) => {
      if (sessionId === null) return notice(owner, 'This Tab holds no Session yet.');
      const home = sessions.get(sessionId)?.folder ?? null;
      const add = (folder: string | null): void => void (folder !== null && post({ type: 'add-dir', sessionId, folder }));
      const asked = arg.replace(/^"(.*)"$/, '$1');
      if (asked !== '') return add(home === null || /^([a-z]:[\\/]|[\\/]{2})/i.test(asked) ? asked : `${home}\\${asked}`);
      const pick = bridge()?.pickFolder;
      if (pick === undefined) return notice(owner, 'Use /add-dir <folder>.');
      void pick(home).then(add);
    },
    'tabs.background': () => activeTab !== undefined && post({ type: 'tab-close', tab: activeTab.id }),
    'tabs.exit': (_arg, owner) => {
      const exit = (): void => {
        if (sessionId !== null) post({ type: 'engine-stop', sessionId });
        if (activeTab !== undefined) post({ type: 'tab-close', tab: activeTab.id });
      };
      if (busy) notice(owner, 'A Turn runs. Stop it and close the Tab?', [{ label: 'Stop and close', run: exit }]);
      else exit();
    },
    'engines.stop': (_arg, owner) => {
      const stop = (): void => {
        if (sessionId !== null) post({ type: 'engine-stop', sessionId });
      };
      if (busy) notice(owner, 'A Turn runs. Stop it and the Session?', [{ label: 'Stop the Session', run: stop }]);
      else stop();
    },
    'sidebar.resume': (arg, owner) => {
      if (arg === '') {
        const field = document.querySelector<HTMLInputElement>('[aria-label="Filter Sessions"]');
        if (field === null) return notice(owner, 'Show the Sidebar first: its filter finds a Session by its name.');
        if (isPhone()) flushSync(listOnPhone);
        return field.focus();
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
      const { shown, place } = adminAt(owner, form);
      if (!shown) return notice(owner, `Admin mode cannot change from here. It needs a PC, and ${place ?? 'the other PC'} must share Terminal with it.`);
      if (arg === '') return notice(owner, adminText(adminMode[owner], form !== null, place));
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
    'sessions.incognito': (arg, owner) => {
      if (arg !== '' && arg !== 'on' && arg !== 'off') return notice(owner, 'Use /incognito, /incognito on, or /incognito off.');
      const on = arg === '' ? form.incognito !== true : arg === 'on';
      const off = noIncognito ?? (form.away === undefined ? null : `${incognitoOff.away}.`);
      if (on && off !== null) return notice(owner, off);
      changeForm(tab, incognitoForm(form, on));
    },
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
    if (onPhone) return setRenaming({ sessionId: id, tabId: null, dialog: true });
    const row = tabId === null && document.querySelector(`[data-testid="sidebar-list"] [data-session="${id}"]`) !== null;
    const tab = tabId ?? (row ? null : sessionOfTab(activeTab) === id ? (activeTab?.id ?? null) : (held.get(id) ?? null));
    const next = { sessionId: id, tabId: tab, ...((tab === null && !row) || (remote !== null && remote.view !== 'window') ? { dialog: true as const } : {}) };
    setRenaming((current) => (current?.sessionId === id && current.tabId === tab && current.dialog === next.dialog ? current : next));
  }
  function finishRename(id: string, name: string | null): void {
    setTimeout(focusFrame, 0);
    if (name === null) return setRenaming(null);
    const away = parsePeerKey(id) !== null;
    if (away) setRenaming(null);
    void renameSession(id, name).then((error) => {
      if (!away) setRenaming((current) => (current === renaming ? null : current));
      if (error !== null && away) tellNow.current(id, error);
      else if (error !== null && activeTab !== undefined) notice(draftOwner(activeTab), error);
    });
  }
  function nextNeedsYou(): void {
    const front = activeTab !== undefined && heldTab(activeTab) ? sessionOfTab(activeTab) : null;
    const known = Object.keys(listed.states).map((sessionId) => listed.sessions.get(sessionId) ?? { sessionId, lastActivity: null });
    const next = nextWaiting(waitingSessions(known, listed.states, needsSince.current, listed.marks.sessions), front);
    if (next === undefined) return;
    const holder = tabs?.tabs.find((tab) => heldTab(tab) && sessionOfTab(tab) === next);
    if (holder !== undefined) post({ type: 'tab-activate', tab: holder.id });
    else post({ type: 'open-session', sessionId: next });
  }
  const liveForms = useRef(new Map<string, NewSessionState>());
  const readyAway = (tab: Tab): void => {
    const stored = tabKind(tab) === 'new-session' ? (liveForms.current.get(tab.id) ?? newSessionStateOf(tab.page?.state)) : null;
    if (stored?.away === undefined) return;
    const form = withPlace(stored, projects, places);
    const folder = formFolder(form);
    post({ type: 'tab-page-state', tab: tab.id, page: 'new-session', state: folder === null ? form : readyForm(form, folderViews[folder]?.defaults ?? null, gitFolders[folder] ?? null) });
  };
  const sendDraft = (tab: Tab, draft: Draft): boolean => {
    const owner = draftOwner(tab);
    if (outbox === null && socket.current?.readyState !== WebSocket.OPEN) {
      setTimeout(() => drafts.giveBack(owner, draft));
      notice(owner, 'Not sent: the Harness is reconnecting. Your Prompt is back in the box.');
      return false;
    }
    const id = promptId();
    const to = tabOwnsDraft(tab) ? null : tab.sessionId;
    const waits = to !== null && (engines[to]?.state === 'running' || states[to]?.limitWait !== undefined || (queues[to]?.length ?? 0) > 0);
    if (waits) setQueuedSend(id);
    if (waits && outbox !== null) setSends((current) => [...current, ...sendOf(id, tab.id, to, draft.parts).map((send) => ({ ...send, queue: true as const }))]);
    if (!waits) setSends((current) => withSends(current, sendOf(id, tab.id, to, draft.parts)));
    if (to === null) {
      formFrame.sent(draft);
      drafts.sent(owner);
    }
    readyAway(tab);
    post({ type: 'send-prompt', tab: tab.id, id, draft });
    return true;
  };
  const routed = (draft: Draft): boolean => {
    const slash = parseSlash(draftText(draft.parts));
    const route = slash === null ? undefined : harnessRoutes[slash.name];
    if (slash === null || route === undefined || activeTab === undefined) return false;
    const owner = draftOwner(activeTab);
    const run = (form === null ? undefined : formTargets(activeTab, form)[route.target]) ?? targets[route.target];
    commandRun.current = { owner, at: Date.now() };
    if (run !== undefined) run(slash.arg, owner);
    else if (extensions.commands.some((command) => command.name === route.target)) void extensions.runCommand(route.target, { ...(sessionId === null ? {} : { sessionId }), args: slash.arg });
    else notice(owner, `/${slash.name} does not work in the Harness yet.`);
    return true;
  };
  const owners = new Set([...extensions.commands.map((command) => command.extension), ...extensions.pages.map((item) => item.id.split('.')[0] ?? item.id)]);
  const tabFolder = activeForm !== null ? formTwin : sessionId === null ? null : (sessions.get(sessionId)?.folder ?? null);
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
  const samePc = (a: string, b: string): boolean => parsePeerKey(a)?.device === parsePeerKey(b)?.device;
  const shownFolder = (folder: string): string => (folderViews[folder] === undefined && !folderLate ? (lastFolder.current ?? folder) : folder);
  const knownFolder = (folder: string): string => {
    const shown = shownFolder(folder);
    return samePc(shown, folder) ? shown : (Object.keys(folderViews).findLast((other) => samePc(other, folder)) ?? folder);
  };
  const rowOf = (tab: Tab | undefined) => {
    const tabSession = tab?.sessionId ?? null;
    const form = tab !== undefined && tabKind(tab) === 'new-session' ? newSessionStateOf(tab.page?.state) : null;
    const served: RowValues =
      tabSession !== null && form === null
        ? { ...(facts[tabSession]?.launch ?? { model: null, effort: null, permissionMode: null, fastMode: false }), permissionMode: engines[tabSession]?.mode ?? facts[tabSession]?.launch.permissionMode ?? null }
        : { model: form?.model ?? null, effort: form?.effort ?? null, permissionMode: form?.permissionMode ?? null };
    const rowValues = tab === undefined ? served : askedRow.over(draftOwner(tab), served);
    const pageFolder = form === null ? null : formFolder(form);
    const rowDefaults = form === null || pageFolder === null ? engineDefaults : (heldDefaults(form) ?? folderViews[knownFolder(pageFolder)]?.defaults ?? engineDefaults);
    return { tabSession, form, served, rowValues, pageFolder, rowDefaults };
  };
  const { form, served, rowValues, pageFolder, rowDefaults } = rowOf(activeTab);
  const changeForm = (tab: Tab, change: Partial<NewSessionState>): void => post({ type: 'tab-page-state', tab: tab.id, page: 'new-session', state: { ...(liveForms.current.get(tab.id) ?? newSessionStateOf(tab.page?.state)), ...change } });
  function changeRow(change: LaunchChange): void {
    const { additionalDirectories: _dirs, ...asked } = change;
    if (activeTab !== undefined) askedRow.ask(draftOwner(activeTab), served, asked);
    if (sessionId !== null && form === null) post({ type: 'launch-change', sessionId, change });
    else if (activeTab !== undefined && form !== null) {
      const { fastMode: _fast, ...picked } = asked;
      changeForm(activeTab, picked);
    }
  }
  const formTab = (id: string): string | undefined => (id.startsWith('tab:') ? id.slice('tab:'.length) : undefined);
  const openAdmin = (id: string): void => {
    const tab = formTab(id);
    if (tab === undefined) openSession(id);
    else post(tab === activeTab?.id ? { type: 'history', to: sessionId === null ? 'session' : 'back' } : { type: 'tab-activate', tab });
  };
  const awayOff = (form: NewSessionState | null): boolean => {
    const device = form?.away === undefined ? undefined : peers.devices?.others.find((row) => row.id === form.away?.device);
    return device !== undefined && offWhy(device) !== undefined;
  };
  const adminAt = (id: string, form: NewSessionState | null): { shown: boolean; place: string | null } => {
    if (form?.away === undefined) return { shown: showsKind('admin-mode'), place: remote === null ? null : (devices.state.remote?.device.name ?? null) };
    const device = peers.devices?.others.find((row) => row.id === form.away?.device);
    return { shown: remote === null && (device?.admin === true || adminMode[id] !== undefined), place: device?.name ?? 'the other PC' };
  };
  const adminLineOf = (tab: Tab, form: NewSessionState | null): ReactNode => {
    const id = draftOwner(tab);
    const { place } = adminAt(id, form);
    const ready = form?.away !== undefined && Object.entries(known.admin).some(([sessionId, view]) => view.state === 'on' && peers.devices?.of(sessionId)?.id === form.away?.device);
    return <AdminLine key="admin" view={adminMode[id]} place={place} ready={ready} onOff={() => setAdmin(id, false)} />;
  };
  const setAdmin = (id: string, on: boolean): void => post(formTab(id) === undefined ? { type: 'admin-mode', sessionId: id, on } : { type: 'admin-mode', sessionId: null, tab: formTab(id), on });
  const adminHandlers = useHandlers({
    onOpen: (row: AdminRow) => {
      openAdmin(row.id);
      if (isPhone()) showOnPhone({ title: row.name, to: formTab(row.id) === undefined ? row.id : formView });
    },
    onOff: (row: AdminRow) => setAdmin(row.id, false),
    onAgain: () => post({ type: 'admin-mode', sessionId: null, on: true }),
    onLog: () =>
      new Promise<string | null>((resolve) => {
        const call = ++calls.current;
        actionResults.current.set(call, resolve);
        post({ type: 'admin-log', id: call });
      }),
  });
  const adminRights = useMemo<AdminRights>(() => {
    const { onOpen, onOff, onAgain, onLog } = adminHandlers;
    const rows = adminRowsOf(known.admin, (id) => (formTab(id) === undefined ? (known.sessions.get(id)?.name ?? `Session ${rawId(id).slice(0, 8)}`) : 'New Session'), (id) => peers.devices?.of(id) ?? null);
    return { rows, onOpen, onOff, onAgain: remote === null ? onAgain : null, onLog: remote === null ? onLog : null };
  }, [known.admin, known.sessions, peers]);
  keepAdminRights(adminRights);
  const askWarm = (ask: WarmAsk): void => {
    setWarmList(null);
    setWarmAsk(ask);
    post({ type: 'keep-warm-list' });
  };
  const modeButtons = (tab: Tab | undefined, form: NewSessionState | null) => {
    if (tab === undefined) return undefined;
    const id = form === null ? tab.sessionId : draftOwner(tab);
    if (id === null || (form === null && known.sessions.get(id)?.incognito === true)) return undefined;
    const admin = adminAt(id, form);
    const adminButton = admin.shown && <AdminButton view={adminMode[id]} planned={form !== null} place={admin.place} onToggle={(on) => setAdmin(id, on)} />;
    const warmMenu = (at: { x: number; y: number }): void => askWarm({ kind: 'menu', at });
    if (form !== null) {
      return (
        <>
          <CompactContext
            value={{
              ...compact,
              views: { [id]: askedCompact.over(id, compactPlan(form.compactWindow)) },
              set: (_id, value) => {
                askedCompact.ask(id, compactPlan(form.compactWindow), { own: value });
                changeForm(tab, { compactWindow: value ?? undefined });
              },
            }}
          >
            <AutoCompact sessionId={id} look="chip" />
          </CompactContext>
          {form.incognito !== true && (<>
          <KeepGoingButton planned={form.keepGoing === true} minutes={settings.keepGoingMinutes} onToggle={(on) => changeForm(tab, { keepGoing: on })} />
          {adminButton}
          <KeepWarmButton planned={form.keepWarm !== undefined} hours={form.keepWarm?.hours ?? settings.keepWarmHours} minutes={form.keepWarm?.minutes ?? settings.keepWarmMinutes} onToggle={(on) => changeForm(tab, { keepWarm: on ? {} : undefined })} onMenu={warmMenu} />
          {form.remoteControl !== undefined && <RemoteControlChip planned view={{ state: 'connected', url: null, name: form.remoteControl.name ?? null, detail: null }} onDisconnect={() => changeForm(tab, { remoteControl: undefined })} />}
          </>)}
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
  const row = <PromptRow values={rowValues} defaults={{ ...rowDefaults, ...(form === null ? {} : { effort: effortFor(rowValues.model, rowDefaults, models) }) }} models={models} context={sessionId === null || form !== null ? null : (facts[sessionId]?.context?.size ?? null)} waiting={sessionId !== null && form === null ? facts[sessionId] === undefined : pageFolder !== null && folderViews[knownFolder(pageFolder)] === undefined && !awayOff(form)} after={modeButtons(activeTab, form)} open={rowMenu} onOpen={setRowMenu} onChange={changeRow} />;
  const idleRow = (tab: Tab | undefined) => {
    const other = rowOf(tab);
    return <PromptRow values={other.rowValues} defaults={{ ...other.rowDefaults, ...(other.form === null ? {} : { effort: effortFor(other.rowValues.model, other.rowDefaults, models) }) }} models={models} context={other.tabSession === null || other.form !== null ? null : (facts[other.tabSession]?.context?.size ?? null)} waiting={other.form === null && other.tabSession !== null && sessions.has(other.tabSession) && facts[other.tabSession] === undefined} after={modeButtons(tab, other.form)} open={null} onOpen={() => {}} onChange={changeRow} />;
  };
  const onRowKey = (key: 'nextMode' | RowMenu): void => {
    if (key !== 'nextMode') return setRowMenu(rowMenu === key ? null : key);
    const mode = nextMode(rowValues.permissionMode ?? rowDefaults.permissionMode);
    changeRow({ permissionMode: mode });
    if (activeTab === undefined) return;
    const owner = draftOwner(activeTab);
    const said = `${keyMap.find((row) => row.action === 'prompt.nextMode')?.keys[0] ?? 'The next mode key'} changed the permission mode to `;
    setNotices((current) => ({ ...current, [owner]: (current[owner] ?? []).filter((item) => !item.text.startsWith(said)) }));
    notice(owner, `${said}${modeName(mode)}.`);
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
    onStashOf: (owner: string, parts: DraftPart[] | null) => post({ type: 'stash', owner, ...keptIn, parts }),
    attacher,
    history: promptHistory?.key === historyKey ? promptHistory.entries : null,
    onOlder: () => (promptHistory?.key !== historyKey || promptHistory.more) && post({ type: 'prompt-history', ...historyFor }),
    mentions: mentionList?.key === historyKey ? mentionList.items : null,
    onMentions: () => post({ type: 'mentions', sessionId: historyFor.sessionId, folder: historyFor.project }),
    onUnsent: (draft: Draft) => {
      post({ type: 'unsent', ...keptIn, draft, ...(activeTab === undefined ? {} : { owner: draftOwner(activeTab) }) });
      askHistory();
    },
    row,
    onRowKey,
    drafts,
    saveSoon: activeTab !== undefined && asks[activeTab.id] !== undefined,
    spellCheck,
    pathPreviews: settings.pathPreviews,
    commands: menuCommands,
    menuAll: help,
    menuFooter: onPhone ? undefined : (
      <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => post({ type: 'tab-page', page: { id: settingsPage, state: { section: 'keys' } } })} className="text-acc2 hover:underline">
        Show all keys
      </button>
    ),
    onMenuClose: () => setHelp(false),
    onDefinition: (command: MenuCommand, at: { x: number; y: number } | null, back: () => void) => definitions.open(command, at, { sessionId: activeTab?.page?.id === 'new-session' ? null : sessionId, folder: tabFolder }, back),
    onSend: (draft: Draft) => {
      setUpToEdit(null);
      if (routed(draft) || activeTab === undefined) return;
      if (tabOwnsDraft(activeTab)) ringFrom(document.querySelector('[data-group-focus="true"] [data-testid="new-session-page"] [data-send]'));
      if (sendDraft(activeTab, draft)) askHistory();
    },
    onStop: () => {
      if (sessionId === null) return;
      const shell = (shells[sessionId]?.length ?? 0) > 0;
      if (!shell) setUpToEdit(sessionId);
      askedStop.ask(sessionId, turnOf(sessionId), { turn: 'stopping' });
      post({ type: shell ? 'shell-stop' : 'stop', sessionId });
    },
    onStopKey: () => {
      if (sessionId !== null && (shells[sessionId]?.length ?? 0) === 0) setStopAsk(sessionId);
      else box.onStop();
    },
    onSave: (draft: Draft) => activeTab !== undefined && drafts.save(draftOwner(activeTab), draft),
  };

  const page = activeTab?.page ?? null;
  const phonePages = useRef(new Map<string, unknown>());
  if (onPhone && activeTab?.page != null) phonePages.current.set(activeTab.page.id, activeTab.page.state);
  const pagePlace = activeTab === undefined || page === null ? undefined : pagePlaceOf(activeTab.id, page.id);
  const remoteTop = remoteTabOf(page);
  const openButton = activeTab === undefined || showsSession(activeTab) ? null : remoteTop?.view === 'page' && remoteTop.page !== undefined ? pageIdOf(remoteTop.page) : (page?.id ?? null);
  useImpulse(tabs?.active, () => "[role='tab'][data-testid='tab'].edge");
  useImpulse(tabs === null ? undefined : sessionId, (id) => `[role='option'][data-session="${CSS.escape(id)}"].edge`);
  useImpulse(tabs === null ? undefined : (openButton ?? 'session'), () => "[data-testid='page-buttons'] > [aria-current='page']");
  const unreadCount = extensions.pages.find((item) => item.id === inboxPage)?.useCount;
  const pageTitle = (id: string): string => (id === settingsPage ? 'Settings' : id === devicesPage ? 'Devices' : id === 'new-session' ? 'New Session' : (extensions.pages.find((item) => item.id === id)?.title ?? (extensions === noExtensions ? '…' : id)));
  const hostView = useHostView({ on: tabs?.tabs.some((tab) => remoteTabOf(tab.page) !== null) === true, settings, rail, terminals, issues: extensions.settingIssues, link, post });
  const awayDevice = (tab: Tab): string | null => remoteTabOf(tab.page)?.device ?? (liveForms.current.get(tab.id) ?? newSessionStateOf(tab.page?.state)).away?.device ?? null;
  const sentIn = (tab: Tab): ReactNode => {
    const rows = onPhone || awayDevice(tab) !== null ? sendsIn(sends, tab.id, null) : noSends;
    return rows.length === 0 ? undefined : <ChatContext value={{ ...noChat, files: fileActions }}><SentRows rows={rows} /></ChatContext>;
  };
  const sentName = (tab: Tab): string => firstWords(sendsIn(sends, tab.id, null)[0]);
  const sentForm = (tab: Tab): ReactNode => {
    const rows = sentIn(tab);
    const device = awayDevice(tab);
    if (rows === undefined || onPhone || device === null) return rows;
    const ask = asks[tab.id];
    return (
      <StandIn
        sessionId=""
        name={sentName(tab)}
        project={labelOf(tab).project}
        sent={rows}
        words={ask?.kind === 'wait' ? ask.text : `Starting on ${deviceName.current(device)}…`}
        notice={ask === undefined || ask.kind === 'wait' ? undefined : <AskCard ask={ask} onAnswer={(yes, wait) => post({ type: 'ask-answer', tab: tab.id, yes, ...(wait === true ? { wait } : {}) })} />}
      />
    );
  };
  const remoteTabs = useRemoteTabs(post, keyRows, pageTitle, hostView, {
    sessionLabel: (device, session) => {
      const key = peerKey(device, session);
      const listed = sessionLabel(known.sessions.get(key));
      if (listed !== null) forkLabels.current.delete(key);
      return listed ?? forkLabels.current.get(key) ?? null;
    },
    projectName: (device, folder) => awayProjects.find((project) => project.device === device && project.path.toLowerCase() === folder.toLowerCase())?.name ?? lastPart(folder),
    folderOf: (device, session) => peers.devices?.placeOf(peerKey(device, session))?.path ?? null,
    isOwn: (id) => sessionsNow.current.has(id),
    hasPage: (id) => id === devicesPage || extensions.pages.some((item) => item.id === id),
    activate: (id) => activate(id),
    here: places?.devices[0]?.name ?? 'this PC',
    move: moveInFrame,
    found: (device, session) => (finding?.sessionId === peerKey(device, session) ? finding : undefined),
    sent: (id) => {
      const tab = tabs?.tabs.find((item) => item.id === id);
      return tab === undefined ? undefined : sentIn(tab);
    },
    shown: (id) => setSends((current) => (current.some((send) => send.tab === id) ? current.filter((send) => send.tab !== id) : current)),
    menu: (device, session, at) => setMenu({ sessionId: known.sessions.has(peerKey(device, session)) ? peerKey(device, session) : resolveSession(session), tabId: null, at }),
    openPath: showsKind('path-action') ? (device, ask) => askPath(ask, device) : undefined,
    numbers: (device) => ({ pc: givenPc(devices.state, device), link }),
  });

  const continueRows = (form: NewSessionState): ListedSession[] => {
    const device = form.away?.device ?? null;
    const home = (places === undefined ? undefined : formRowOf(form, places)?.home) ?? form.away?.folder ?? form.folder ?? '';
    return continueSessions([...known.sessions.values()].filter((session) => (parsePeerKey(session.sessionId)?.device ?? null) === device), home, known.marks);
  };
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

  const projectLabel = (folder: string): string => projects.find((project) => project.path === folder)?.name ?? folderLabel(folder);
  const newLabels = useRef(new Map<string, TabLabel>());
  const labelOf = (tab: Tab): TabLabel => {
    const run = terminalPageOf(tab.page);
    if (run !== null) return { project: projectLabel(run.project ?? run.folder), name: run.command === '' ? 'Terminal' : run.command };
    const remoteLabel = remoteTabs.label(tab, newLabels.current.get(tab.id));
    if (remoteLabel !== null) return remoteLabel;
    const filesOf = phonePageOf(tab.page);
    if (filesOf !== null) return { project: devices.state.view?.devices.find((item) => item.deviceId === filesOf.device)?.name ?? null, name: 'Files' };
    if (tab.page !== null && tabKind(tab) === 'page') {
      const before = extensions === noExtensions ? savedNames[pageNameKey(tab)] : undefined;
      if (before !== undefined) return before;
      const detail = extensions.pages.find((item) => item.id === tab.page?.id)?.label?.(tab.page.state) ?? null;
      return detail === null ? { project: null, name: pageTitle(tab.page.id) } : { project: pageTitle(tab.page.id), name: detail };
    }
    if (tab.sessionId === null || tabKind(tab) === 'new-session') {
      const form = newSessionStateOf(tab.page?.state);
      const folder = form.away === undefined ? form.folder : form.away.folder;
      const label = { project: folder === null ? null : ((places === undefined ? undefined : formRowOf(form, places)?.name) ?? projectLabel(folder)), name: form.incognito === true ? incognitoLabel : 'New Session' };
      newLabels.current.set(tab.id, label);
      return label;
    }
    const listed = sessions.get(tab.sessionId);
    if (listed === undefined && !sessionsReady) return savedNames[tab.sessionId] ?? { project: null, name: '…' };
    if (listed === undefined && newLabels.current.has(tab.id)) return newLabels.current.get(tab.id) as TabLabel;
    return sessionLabel(listed) ?? savedNames[tab.sessionId] ?? { project: null, name: engines[tab.sessionId] === undefined ? tab.sessionId.slice(0, 8) : noName };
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
  const activePeer = parsePeerKey(sessionOfTab(activeTab) ?? '');
  const activePlace = activePeer === null ? null : (peers.devices?.placeOf(peerKey(activePeer.device, activePeer.sessionId)) ?? null);
  const activeProject = terminalPageOf(activeTab?.page)?.project ?? newSessionFolder ?? (activePeer !== null && activePlace !== null ? peerKey(activePeer.device, activePlace.path) : sessionId === null ? null : (sessions.get(sessionId)?.project?.path ?? null));
  const newTerminalTab = (folder: string | null): void => {
    const away = folder === null ? null : parsePeerKey(folder);
    if (away !== null) return newTerminalOn(away.device, away.sessionId);
    post({ type: 'tab-new-session', newTab: true, mode: 'terminal', ...(folder === null ? {} : { folder }) });
  };
  const newTerminalOn = (device: string, folder: string, here?: string): void => post({ type: 'open-remote', device, view: 'page', page: 'new-session', folder, terminal: newLinkId(), ...(here === undefined ? {} : { here }) });
  const openPage = (id: string, newTab: boolean): void => {
    const name = pageNameOf(id);
    if (activePeer !== null && name !== null && placePages.has(name)) post({ type: 'open-remote', device: activePeer.device, view: 'page', page: name, session: activePeer.sessionId, newTab });
    else post({ type: 'tab-page', page: { id }, newTab });
  };
  const openPhonePage = (id: string): void => {
    const state = activeTab?.page?.id === id ? undefined : phonePages.current.get(id);
    post({ type: 'tab-page', page: { id, ...(state === undefined ? {} : { state }) } });
  };
  const newSession = (newTab: boolean, command: ClientMessage = { type: 'tab-new-session', newTab }): void => {
    if (activePeer !== null && activePlace !== null) post({ type: 'tab-page', page: { id: 'new-session', state: awayForm(activePeer.device, activePlace.path) }, newTab });
    else post(command);
  };
  const openNewTab = (): void => newSession(true, { type: 'tab-new' });
  const newIncognito = (): void => {
    if (noIncognito !== null && activeTab !== undefined) return notice(draftOwner(activeTab), noIncognito);
    post({ type: 'tab-new-session', newTab: true, incognito: true, ...(activePeer !== null || activeProject === null || parsePeerKey(activeProject) !== null ? {} : { folder: activeProject }) });
  };
  const newMenuGroups = (): MenuItem[][] => [
    [
      { id: 'new-tab', label: 'New Session', hint: 'tab.new', run: () => (openNewTab(), null) },
      { id: 'new-incognito', label: 'New incognito Session', hint: 'tab.newIncognito', ...(noIncognito === null ? {} : { off: noIncognito }), run: () => (newIncognito(), null) },
      ...(showsKind('terminal-new') ? [{ id: 'new-terminal', label: 'New Terminal Tab', hint: 'tab.newTerminal', run: () => (newTerminalTab(activeProject), null) }] : []),
    ],
  ];
  const back = (): void => post({ type: 'history', to: 'back' });
  const searchText = extensions.commands.some((command) => command.name === 'search.open') ? (text: string): void => void extensions.runCommand('search.open', { args: text }) : undefined;

  const lockTab = (id: string, locked: boolean): void => {
    setTabs((current) => current && { ...current, tabs: current.tabs.map((tab) => (tab.id === id ? { ...tab, locked } : tab)) });
    post({ type: 'tab-lock', tab: id, locked });
  };

  const activate = (id: string): void => {
    if (document.activeElement instanceof HTMLIFrameElement) holdKeys(historyMs);
    placingFor.current = null;
    setTabs((current) => current && { ...current, active: id });
    switching.current = { ...switching.current, count: switching.current.count + 1, active: id };
    post({ type: 'tab-activate', tab: id });
    setTimeout(focusPromptBack, 0);
  };

  const onlyLiveTabs = settings.filterTabs && !onPhone;
  const shownIn = (group: TabGroup | undefined): string[] => {
    if (group === undefined || !onlyLiveTabs) return group?.tabs ?? [];
    const live = new Set(tabs?.tabs.filter((tab) => showsLive(tabState(tab))).map((tab) => tab.id));
    return group.tabs.filter((id) => id === group.active || live.has(id));
  };
  function nextShown(tabId: string): { next?: string } {
    if (!onlyLiveTabs || layout === null) return {};
    const shown = shownIn(groupOf(layout, tabId));
    const at = shown.indexOf(tabId);
    const next = shown[at + 1] ?? shown[at - 1];
    return next === undefined ? {} : { next };
  }

  const goTo = (index: number): void => {
    const tab = shownIn(focusGroup).at(index);
    if (tab !== undefined) activate(tab);
  };

  const step = (by: number): void => {
    if (tabs === null) return;
    const shown = shownIn(focusGroup);
    goTo((shown.indexOf(tabs.active) + by + shown.length) % shown.length);
  };

  const engine = sessionId === null ? undefined : engines[sessionId];
  useEffect(() => setStopAsk(null), [sessionId, turnRuns]);
  useEffect(releaseSoon, [tabs]);
  function cacheOf(id: string | null, running: boolean): number | null {
    if (id === null || running || sends.some((send) => send.sessionId === id)) return null;
    const context = facts[id]?.context;
    if (context?.lastReplyAt === null) return null;
    const times = [context?.cacheAt ?? context?.lastReplyAt ?? null, keepWarm[id]?.cacheAt ?? null].filter((time) => time !== null);
    return times.length === 0 ? null : Math.max(...times);
  }
  const cacheAt = cacheOf(sessionId, engine?.state === 'running');
  const wait = engine?.waits[0];
  const lockedBy = sessionId === null ? undefined : elsewhere[sessionId];
  const cannotResume = sessionId === null ? null : (sessions.get(sessionId)?.imported?.resumeFailed ?? null);
  const openSession = (id: string, options: { newTab?: boolean; at?: OpenAt } = {}): void => {
    openKnown(id, options.newTab, options.at === undefined ? undefined : jumpOf(options.at).target);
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
              runDialog({ type: 'dialog-run', kind: 'login', sessionId });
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

  const attachPath = (sessionId: string, file: string): void => {
    post({ type: 'attach-mention', sessionId, path: file });
    if (onPhone) setListNote({ text: `“${file.split(/[\\/]/).at(-1) ?? file}” is in the Prompt box now` });
  };

  const apartOff = (device: RowDevice, path: string): { off?: string } => (!device.online ? { off: `${device.name} is offline` } : seenFrom(null, { device: device.id, path }, networks) === null ? { off: `${device.name} does not share this folder with this PC` } : {});

  const pathItems = (target: NonNullable<typeof pathMenu>, away = target.sessionId === null ? null : (peers.devices?.of(target.sessionId) ?? null)): MenuItem[][] => [
    [
      { id: 'path.attach', label: 'Attach as context', ...(target.sessionId === null ? { off: 'No Session to attach it to' } : away === null ? {} : deviceOff(away)), run: () => (target.sessionId !== null && attachPath(target.sessionId, target.path), null) },
      ...(target.folder ? [] : [{ id: 'path.editor', label: 'Open in editor', run: () => pathAction('open-in-editor', target.path, target.line, away?.id) }]),
      { id: 'path.explorer', label: 'Show in Explorer', ...(away === null ? {} : apartOff(away, target.path)), run: () => pathAction('show-in-explorer', target.path, null, away?.id) },
      { id: 'path.copy', label: 'Copy path', run: () => (copyText(target.path), null) },
    ],
    ...target.extra.map((group) => group.map(entryItem)),
  ];

  const markLabels: Record<MarkName, [string, string]> = { pinned: ['pin', 'Pin'], muted: ['mute', 'Mute notifications'], unimportant: ['unimportant', 'Unimportant'], archived: ['archive', 'Archive'] };
  const putMarks = (ids: readonly string[], mark: MarkName, on: boolean): void => ids.forEach((id) => post({ type: 'set-mark', target: { session: id }, mark, on }));
  const markAll = (ids: readonly string[], mark: MarkName, on: boolean, inChat = false): void => {
    putMarks(ids, mark, on);
    if (!inChat && (!on || mark === 'pinned' || mark === 'muted')) return;
    const what = ids.length === 1 ? `“${known.sessions.get(ids[0] ?? '')?.name ?? rawId(ids[0] ?? '').slice(0, 8)}”` : `${ids.length} Sessions`;
    setListNote({ text: markNotes[mark][on ? 0 : 1].replace('…', () => what), undo: () => putMarks(ids, mark, !on) });
  };
  const markItems = (target: { project: string } | { sessions: readonly string[] }, names: MarkName[], inChat?: boolean): MenuItem[] =>
    names.map((mark) => {
      const sets = 'sessions' in target ? target.sessions.map((id) => known.marks.sessions[id]) : [marks.projects[target.project]];
      const on = sets.every((set) => (set as Record<string, unknown> | undefined)?.[mark] === true);
      const [id, label] = markLabels[mark];
      return { id, label, checked: on, run: () => ('sessions' in target ? markAll(target.sessions, mark, !on, inChat) : post({ type: 'set-mark', target, mark, on: !on }), null) };
    });
  const askDelete = (sessionIds: string[]): void => {
    const id = ++deleteCalls.current;
    setDeleting({ id, sessionIds, plan: null });
    post({ type: 'delete-plan', id, sessionIds });
  };
  const manyItems = (ids: readonly string[]): ShownItem[][] => {
    const unread = ids.some((id) => known.states[id]?.unread === true);
    const homes = new Set(ids.map((id) => parsePeerKey(id)?.device ?? null));
    const off = homes.size > 1 ? 'The Sessions are on more than one PC' : ids.every((id) => !deleteGuard(id).on) ? 'Each Session is busy' : undefined;
    return [
      [
        { id: 'many', label: `${ids.length} Sessions`, heading: true, run: () => null },
        ...markItems({ sessions: ids }, ['pinned']),
        { id: 'mark-read', label: unread ? 'Mark as read' : 'Mark as unread', ...(unread ? { hint: 'session.markRead' } : {}), run: () => (ids.forEach((id) => post({ type: 'session-seen', sessionId: id, action: unread ? 'read' : 'unread' })), null) },
      ],
      markItems({ sessions: ids }, ['muted', 'unimportant', 'archived']),
      [{ id: 'delete', label: `Delete ${ids.length} Sessions`, hint: 'sidebar.delete', danger: true, ...(off === undefined ? {} : { off }), run: () => (askDelete([...ids]), null) }],
    ];
  };

  const startItems = (project: string | null, run: { project: string } | { sessionId: string }): MenuItem[] =>
    project === null || projectSettings[project]?.startCommand == null ? [] : [{ id: 'run-start', label: 'Run the Start command', run: () => (tellNow.current(null, 'Running the Start command…'), post({ type: 'start-command-run', id: ++calls.current, ...run }), null) }];
  const projectNameOf = (project: string): string => awayPlaceOf(project)?.name ?? [...sessions.values()].find((listed) => listed.project?.path === project)?.project?.name ?? project.split(/[/\\]/).filter(Boolean).at(-1) ?? project;

  const runGroup = (action: ProjectGroupAction): void => post({ type: 'project-group', action });
  const newGroup = (project?: string): void => {
    const place = project === undefined ? {} : { project };
    if (onPhone) return setNamingGroup(place);
    const id = newGroupId();
    runGroup({ do: 'new', id, name: newGroupName, ...place });
    setRenamingGroup(id);
  };
  const renameGroup = (id: string, name: string | null): void => {
    setRenamingGroup(null);
    if (name !== null) runGroup({ do: 'rename', id, name });
  };
  const renamingName = renaming === null ? '' : (known.sessions.get(renaming.sessionId)?.name ?? rawId(renaming.sessionId).slice(0, 8));
  const placeOfPeer = (device: string, path: string) => (peers.devices === undefined ? null : ([...new Set([...homes.current.values()].map((home) => home.path))].flatMap((home) => peers.devices?.places(home) ?? []).find((place) => place.device.id === device && place.path === path) ?? null));
  const peerItemsOf = (project: string) => peerProjectItems(project, peers.devices, (places) => mergeBack(places, ownProjects, awayProjects, projectJoins, placeOfPeer), post, setMerging);
  const sidebarBarItem = (): MenuItem => barMenu(scrollBarOf(settings.scrollBars, 'sidebar'), (bar) => barChoices.setBars(withScrollBar(settings.scrollBars, 'sidebar', bar)), 'Scroll bar of the Sidebar');
  const viewProject = (project: string, change: Partial<Omit<ProjectView, 'position'>>): void => {
    setProjectViews((current) => ({ ...current, [project]: { collapsed: false, more: false, ...current[project], ...change } }));
    post({ type: 'project-view', project, ...change });
  };
  const wholeListItems = (): MenuItem[] => {
    const { open, changes } = foldAll([...projectPaths()], projectViews, known.marks.projects);
    const fold = (): null => {
      for (const [project, change] of changes) viewProject(project, change);
      return null;
    };
    return [{ id: 'fold-all-projects', label: open ? 'Fold all Projects' : 'Unfold all Projects', run: fold }, ...(onPhone ? [] : [sidebarBarItem()])];
  };
  const projectMenuGroups = (project: string): MenuItem[][] => [...(peers.devices?.away(project) === true ? awayProjectMenu(project, peerItemsOf(project)) : ownProjectMenu(project, peerItemsOf(project))), wholeListItems()];
  const groupMenuOf = (group: string): MenuItem[][] => {
    const own = groupMenuGroups(group, projectGroups, runGroup, setRenamingGroup);
    return [...own.slice(0, -1), wholeListItems(), ...own.slice(-1)];
  };
  const projectPaths = (): Set<string> => new Set([...known.sessions.values()].flatMap((listed) => (listed.project === null ? [] : [listed.project.path])));
  const awayProjectMenu = (project: string, onPeers: ReturnType<typeof peerProjectItems>): MenuItem[][] => {
    const place = awayPlaceOf(project);
    if (place === undefined) return [];
    const { device, path } = place;
    const key = peerKey(device.id, path);
    return [
      [...onPeers.start, ...peerItems([{ id: 'new-terminal-tab', label: 'New Terminal Tab', run: () => (newTerminalOn(device.id, path), null) }, ...startItems(key, { project: key })], device)],
      [...markItems({ project }, ['pinned', 'unimportant']), ...projectGroupItems(project, projectGroups, projectViews, projectPaths(), runGroup, newGroup), ...onPeers.join],
      peerItems(
        [
          { id: 'open-in-git', label: 'Open in Git', run: () => (post({ type: 'open-remote', device: device.id, view: 'page', page: 'git', folder: path, newTab: false }), null) },
          { id: 'show-project-in-explorer', label: 'Show in Explorer', ...apartOff(device, path), run: () => pathAction('open', path, null, device.id) },
          { id: 'copy-project-path', label: 'Copy path', run: () => (copyText(path), null) },
        ],
        device,
      ),
      peerItems([settingsItem(key, `${place.name} on ${device.name}`)], device),
    ];
  };
  const settingsItem = (project: string, name: string): MenuItem => ({
    id: 'project-settings',
    label: 'Project settings…',
    run: () => (setProjectDialog({ project, name }), null),
  });
  function openInGit(project: string): void {
    if (isPhone() && phoneView !== gitPage) showOnPhone({ title: projectNameOf(project), to: gitPage, nav: true, deep: true });
    void extensions.runCommand(gitOpenFolder, { args: project });
  }
  const ownProjectMenu = (project: string, onPeers: ReturnType<typeof peerProjectItems>): MenuItem[][] => [
    [
      { id: 'new-session-here', label: 'New Session here', run: () => (post({ type: 'tab-new-session', folder: project }), null) },
      { id: 'new-terminal-tab', label: 'New Terminal Tab', run: () => (newTerminalTab(project), null) },
      ...startItems(project, { project }),
      ...onPeers.start,
    ],
    [
      ...markItems({ project }, ['pinned', 'unimportant']),
      ...projectGroupItems(project, projectGroups, projectViews, projectPaths(), runGroup, newGroup),
      ...onPeers.join,
    ],
    [
      ...(extensions.commands.some((command) => command.name === gitOpenFolder) ? [{ id: 'open-in-git', label: 'Open in Git', run: () => (openInGit(project), null) }] : []),
      {
        id: 'show-project-in-explorer',
        label: 'Show in Explorer',
        run: () =>
          showsKind('project-action')
            ? new Promise<string | null>((resolve) => {
                const call = actionResults.current.size + Date.now();
                actionResults.current.set(call, resolve);
                post({ type: 'project-action', id: call, action: 'show-in-explorer', project });
              })
            : pathAction('open', project, null),
      },
      { id: 'copy-project-path', label: 'Copy path', run: () => (copyText(project), null) },
    ],
    [
      settingsItem(project, projectNameOf(project)),
    ],
  ];

  function openRewind(id: string, at: string | null): void {
    const guard = guardOf(id)('rewind');
    if (!guard.on && known.sessions.get(id)?.incognito === true) return notice(id, `${guard.reason}.`);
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
    return engines[id]?.state === 'running' || states[id]?.state === 'running' ? 'A Turn runs. The rewind menu opens when it ends.' : null;
  };

  const seenItems = (id: string): MenuItem[] => {
    const seen = (action: SeenAction) => () => (post({ type: 'session-seen', sessionId: id, action }), null);
    const state = known.states[id];
    const stopped = state?.needs?.kind === 'error' || state?.needs?.kind === 'cut-off';
    return [
      state?.unread === true || stopped ? { id: 'mark-read', label: 'Mark as read', hint: 'session.markRead', run: seen('read') } : { id: 'mark-read', label: 'Mark as unread', run: seen('unread') },
      ...(state?.state === 'needs-you' && !stopped ? [{ id: 'mark-completed', label: 'Mark as completed', run: seen('completed') }] : []),
      ...((engines[id]?.waits.length ?? 0) > 0 || (parsePeerKey(id) !== null && state?.waits === true) ? [{ id: 'stop-turn', label: 'Stop the Turn', run: () => (post({ type: 'stop', sessionId: id }), null) }] : []),
    ];
  };

  const newSessionOn = (device: string, folder: string): void => post({ type: 'tab-page', page: { id: 'new-session', state: awayForm(device, folder === '' ? null : folder) } });
  const folderKeyOf = (id: string, folder: string): string => {
    const peer = parsePeerKey(id);
    return peer === null ? folder : peerKey(peer.device, folder);
  };
  const menuTitle = ({ tabId, sessionId }: NonNullable<typeof menu>): string | undefined => {
    const tab = tabId === null ? undefined : tabs?.tabs.find((each) => each.id === tabId);
    return tab === undefined ? known.sessions.get(sessionId ?? '')?.name ?? undefined : tabLabel(tab).name;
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
            { id: 'open-new-tab', label: 'Open in new Tab', ...(target.inList === true ? { hint: 'sidebar.open-new-tab' } : {}), run: () => (post({ type: 'open-session', sessionId: target.sessionId ?? '', newTab: true }), null) },
            { id: 'rename', label: 'Rename', hint: 'session.rename', ...offOf(guardOf(target.sessionId)('rename')), run: () => (startRename(target.sessionId ?? '', target.tabId), null) },
            ...markItems({ sessions: [target.sessionId] }, ['pinned', 'muted', 'unimportant', 'archived'], onPhone && target.inList !== true),
            ...seenItems(target.sessionId),
            { id: 'keep-going', label: 'Keep going', toggle: true, checked: known.keepGoing[target.sessionId] !== undefined, run: () => (post({ type: 'keep-going', sessionId: target.sessionId ?? '', on: known.keepGoing[target.sessionId ?? ''] === undefined }), null) },
            { id: 'admin-mode', label: 'Admin mode', toggle: true, checked: known.admin[target.sessionId]?.state === 'on', run: () => {
              const on = known.admin[target.sessionId ?? '']?.state !== 'on';
              post({ type: 'admin-mode', sessionId: target.sessionId ?? '', on });
              if (on && away !== null) adminAsked.current.add(target.sessionId ?? '');
              return null;
            } },
            { id: 'keep-warm', label: 'Keep warm', toggle: true, checked: known.keepWarm[target.sessionId] !== undefined, run: () => (post({ type: 'keep-warm', sessionId: target.sessionId ?? '', on: known.keepWarm[target.sessionId ?? ''] === undefined }), null) },
            { id: 'fork', label: 'Fork', run: (event) => fork(target.sessionId ?? '', event, false) },
            {
              id: 'fork-worktree',
              label: 'Fork into a new worktree',
              ...(folderAt !== null && gitFolders[folderAt] === false ? { off: 'The Project is not a git repository' } : {}),
              run: (event) => fork(target.sessionId ?? '', event, true),
            },
            {
              id: 'move-to-terminal',
              label: 'Move to terminal',
              ...(() => {
                const id = target.sessionId ?? '';
                const off = fallbacks.includes(id) ? 'The Session already runs in the terminal pane' : elsewhere[id] !== undefined ? 'Another program has this Session open' : engines[id]?.state === 'running' || (away !== null && known.states[id]?.busy === true) ? 'A Turn runs' : (engines[id]?.waits.length ?? 0) > 0 || (away !== null && known.states[id]?.waits === true) ? 'The Session waits for you' : null;
                return off === null ? {} : { off };
              })(),
              run: () =>
                new Promise<string | null>((resolve) => {
                  const call = ++calls.current;
                  actionResults.current.set(call, (error) => {
                    if (error === null && (away !== null || onPhone)) openSession(target.sessionId ?? '');
                    resolve(error);
                  });
                  post({ type: 'fallback-move', id: call, sessionId: target.sessionId ?? '' });
                }),
            },
            ...startItems(projectKeyOf(target.sessionId), { sessionId: target.sessionId }),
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
                    danger: true,
                    ...(target.inList === true ? { hint: 'sidebar.delete' } : {}),
                    ...offOf(deleteGuard(listed.sessionId)),
                    run: () => (askDelete([listed.sessionId]), null),
                  },
                ]),
          ];
    const extension: MenuItem[] =
      target.sessionId === null
        ? []
        : extensions.commands
            .filter((command) => command.sessionMenu === true)
            .reduce<MenuItem[]>((items, command) => {
              const item: MenuItem = { id: command.name, label: command.title, run: () => (away === null ? void extensions.runCommand(command.name, { sessionId: target.sessionId ?? undefined }) : !placePages.has(command.extension) ? void extensions.runCommand(command.name, { sessionId: rawId(target.sessionId ?? ''), device: away.id }) : post({ type: 'open-remote', device: away.id, view: 'page', page: command.extension, session: rawId(target.sessionId ?? ''), newTab: false }), null) };
              if (command.submenu === undefined) return [...items, item];
              const id = `${command.extension}.${command.submenu.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
              const parent = items.find((entry) => entry.id === id);
              if (parent !== undefined) return items.map((entry) => (entry === parent ? { ...entry, items: [...(entry.items ?? []), item] } : entry));
              return [...items, { id, label: command.submenu, items: [item], run: () => null }];
            }, []);
    const hidden = listed?.incognito === true && target.sessionId !== null ? target.sessionId : null;
    const own =
      hidden === null
        ? menuGroups(core, extension)
        : [
            ...menuGroups([...core, ...extension].filter((item) => incognitoItems.has(item.id.slice(item.id.indexOf('.') + 1))).map((item) => (item.items === undefined ? item : { ...item, items: item.items.filter((part) => !part.id.endsWith('.export-bundle')) })), []),
            [{ id: 'end-incognito', label: 'End the incognito Session…', danger: true, run: () => (setEndingIncognito(hidden), null) }],
          ];
    const awayItems: MenuItem[] =
      away === null
        ? []
        : [
            { id: 'new-session-on', label: `New Session on ${away.name}`, ...deviceOff(away), run: () => (newSessionOn(away.id, peers.devices?.placeOf(target.sessionId ?? '')?.path ?? ''), null) },
            { id: 'open-device', label: `The whole Harness of ${away.name}`, run: () => (post({ type: 'open-remote', device: away.id, view: 'window' }), null) },
          ];
    const groups = away === null ? own : own.map((group) => peerItems(group, away).map((item) => (item.id === 'open-in' && item.items !== undefined && item.off === undefined ? { ...item, groups: [item.items, awayItems] } : item)));
    if (target.tabId === null) return groups;
    const tabId = target.tabId;
    const reopen = tabs?.closed[0];
    const picked = tabs?.tabs.find((tab) => tab.id === tabId);
    const locked = picked?.locked === true;
    const home = layout === null ? undefined : groupOf(layout, tabId);
    const alone = (home?.tabs.length ?? 0) < 2;
    const others = shownIn(home).filter((id) => id !== tabId);
    const closeOthers = (): void => {
      if (!onlyLiveTabs) return post({ type: 'tab-close-others', tab: tabId });
      if (tabId !== tabs?.active) activate(tabId);
      for (const tab of others) post({ type: 'tab-close', tab });
    };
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
        { id: 'tab-close', label: 'Close', ...(terminalPageOf(picked?.page) === null ? { hint: 'tab.close' } : {}), run: () => (closeTab(tabId), null) },
        { id: 'tab-close-others', label: 'Close other Tabs', ...(alone ? { off: split ? 'This is the only Tab of its group' : 'This is the only Tab' } : others.length === 0 ? { off: 'No other Tab shows' } : {}), run: () => (closeAsking(others, closeOthers), null) },
        reopen === undefined
          ? { id: 'tab-reopen', label: 'Reopen closed Tab', off: 'No Tab was closed', run: () => null }
          : { id: 'tab-reopen', label: 'Reopen closed Tab', hint: 'tab.reopen', run: () => (post({ type: 'tab-reopen-last' }), null) },
      ],
      [
        { id: 'tab-lock', label: locked ? 'Unlock Tab' : 'Lock Tab', hint: 'tab.lock', run: () => (lockTab(tabId, !locked), null) },
        ...(onPhone ? [] : [{ id: 'tab-split', label: 'Split and move', items: splitItems, run: () => null }]),
        ...(target.sessionId === null ? [] : [{ id: 'tab-view', label: 'Chat view', run: () => null, items: [{ id: 'tab-wrap', label: 'Wrap text', checked: settings.chatWrap, run: () => (post({ type: 'settings-change', key: 'chatWrap', value: !settings.chatWrap }), null) }, barMenu(scrollBarOf(settings.scrollBars, 'chat'), (bar) => barChoices.setBars(withScrollBar(settings.scrollBars, 'chat', bar)), 'Scroll bar of the chat')] }]),
      ],
      ...tabMenuGroups(groups),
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

  const showMenu = (id: string | null, at: { x: number; y: number }): void => {
    if (id === null || frameLink?.menu(id, at) !== true) setMenu({ sessionId: id, tabId: null, at });
  };
  const activeMenu = (): void => {
    if (activeTab === undefined) return;
    const rect = document.querySelector('[data-testid="main-area"]')?.getBoundingClientRect();
    showMenu(sessionOfTab(activeTab), { x: (rect?.left ?? 0) + 12, y: (rect?.top ?? 0) + 12 });
  };
  const phoneMenu = (): MenuItem[][] => {
    const id = sessionOfTab(activeTab);
    const parts: MenuItem[] = [
      ...(!phoneChat ? [] : [{ id: 'session-panel', label: 'Session panel', run: () => (toggleRail(), null) }]),
      ...(terminalSession === null || terminalOff || !showsKind('terminal-new') ? [] : [{ id: 'terminal', label: paneOpen ? 'Hide the terminals' : 'Terminals', run: () => (paneOpen ? hideTerminals() : openTerminals(), null) }]),
    ];
    return [parts, ...(id === null || activeTab === undefined || !heldTab(activeTab) ? [] : shownItems(menuOf({ sessionId: id, tabId: null, at: { x: 0, y: 0 } })).map((group) => group.filter((item) => item.id !== 'open-new-tab')))];
  };
  const terminalTab = terminalPageOf(activeTab?.page);
  const draftTab = activeTab !== undefined && tabOwnsDraft(activeTab);
  const terminalSession = page?.id === settingsPage ? settingsOwner : activeTab === undefined || terminalTab !== null ? null : activeTab.sessionId !== null && tabKind(activeTab) === 'session' ? activeTab.sessionId : tabOwnsDraft(activeTab) ? draftOwner(activeTab) : null;
  const sessionTerminals = terminals.terminals.filter((terminal) => terminal.sessionId === terminalSession);
  const inFallback = terminalSession !== null && fallbacks.includes(terminalSession);
  const sessionPane = sessionId === null ? undefined : panesHere[sessionId];
  const sidePane = extensions.panes.find((item) => item.id === sessionPane?.pane) ?? null;
  const paneOpen = terminalSession !== null && (inFallback || (onPhone ? phonePanes.terminal === terminalSession : terminals.open.includes(terminalSession)));
  const paneFill = terminals.fill || inFallback;
  const paneLayer = onPhone && !inFallback;
  const terminalOff = terminalSession !== null && (activeForm?.incognito === true || known.sessions.get(terminalSession)?.incognito === true);
  const openTerminals = (): boolean => {
    if (terminalSession === null || !showsKind('terminal-new')) return false;
    if (terminalOff) {
      notice(terminalSession, `${incognitoOff.terminal}.`);
      return true;
    }
    if (activeForm?.away !== undefined) {
      notice(terminalSession, `The Terminal pane runs on this PC. For a shell on ${(places === undefined ? undefined : deviceOf(activeForm, places)?.name) ?? 'the other PC'}, pick Terminal under Start.`);
      return true;
    }
    if (!onPhone) holdKeys(undefined, true);
    if (onPhone) phonePanes.showTerminal(terminalSession);
    else if (!paneOpen) post({ type: 'terminal-pane', sessionId: terminalSession, open: true });
    if (sessionTerminals.length === 0) post({ type: 'terminal-new', sessionId: terminalSession, cols: 80, rows: 24 });
    setTerminalFocus((count) => count + 1);
    return true;
  };
  const hideTerminals = (): void => {
    if (onPhone) phonePanes.showTerminal(null);
    else if (terminalSession !== null) post({ type: 'terminal-pane', sessionId: terminalSession, open: false });
    focusPromptSoon();
  };
  const terminalPane = (
              paneOpen && (
                <TerminalPane
                  key={terminalSession}
                  terminals={sessionTerminals}
                  height={terminals.height}
                  fill={paneFill || paneLayer}
                  layer={paneLayer}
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
  const barHandlers = useHandlers({
    setBars: (bars: ScrollBars) => post({ type: 'settings-change', key: 'scrollBars', value: Object.keys(bars).length === 0 ? undefined : bars }),
    setRail: (tree: RailNode) => post({ type: 'settings-change', key: 'railTree', value: tree }),
  });
  const barChoices = useMemo(() => ({ bars: settings.scrollBars, rail: tidy(railTree), ...barHandlers }), [settings.scrollBars, railTree]);
  useScrollBars();
  useStrayFiles();
  useKeptFocus(homeNow);
  useEffect(() => giveCaretBack(), []);
  useEffect(() => {
    const keeps = [keepCards, keepSideChats, () => storageOf('sessionStorage')?.setItem(filterKey, filterNow.current), ...(bridge()?.leaves === undefined ? [] : [keepCaret])];
    for (const keep of keeps) window.addEventListener('pagehide', keep);
    return () => {
      for (const keep of keeps) window.removeEventListener('pagehide', keep);
    };
  }, []);
  const railColumns = railColumnCount(extensions, railTree);
  const railed = (tab: Tab | undefined): tab is Tab => tab !== undefined && terminalPageOf(tab.page) === null && (tab.page === null || tab.page.id === 'new-session');
  const onPages = railOfPages((layout === null ? [] : groupsOf(layout)).flatMap((group) => tabs?.tabs.find((tab) => tab.id === group.active) ?? []));
  const nothingYet = sessionsReady && sessions.size === 0 && remote === null && (tabs?.tabs ?? []).every((tab) => tab.sessionId === null && remoteTabOf(tab.page) === null);
  const railHidden = (nothingYet && !railWanted) || (onPages ? rail.pageHidden : rail.hidden);
  const remoteState = remoteTabOf(activeTab?.page ?? null);
  const remoteActive = remoteState !== null;
  railPart.current = onPages && remoteState?.view !== 'session' ? 'pageHidden' : 'hidden';
  const remoteSession = remoteState?.sessionId === undefined ? null : peerKey(remoteState.device, remoteState.sessionId);
  const railTab = !split || railed(activeTab) ? activeTab : (layout === null ? [] : groupsOf(layout)).map((group) => tabs?.tabs.find((tab) => tab.id === group.active)).find(railed);
  const heldNow = JSON.stringify((layout === null ? [] : groupsOf(layout)).flatMap((group) => {
    const tab = tabs?.tabs.find((item) => item.id === group.active);
    return railed(tab) && !tabOwnsDraft(tab) && tab.sessionId !== null ? [tab.sessionId] : [];
  }));
  const heldBefore = useRef(heldNow);
  const heldSessions = heldNow === '[]' ? heldBefore.current : heldNow;
  heldBefore.current = heldSessions;
  useEffect(() => link.hold?.(JSON.parse(heldSessions) as string[], onPhone), [link, heldSessions, onPhone]);
  const railPlace = (
              <PanelPcs session={railTab === undefined ? null : awayDevice(railTab)}>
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
              </PanelPcs>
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
  const tabFacts = JSON.stringify([...(tabs?.tabs ?? []), ...(tabs?.closed ?? [])].map((tab) => [labelOf(tab), tab.sessionId === null || tab.page !== null ? null : [states[tab.sessionId] ?? null, elsewhere[tab.sessionId] ?? null, fallbacks.includes(tab.sessionId), keepGoing[tab.sessionId] ?? null, keepWarm[tab.sessionId] ?? null, marks.sessions[tab.sessionId]?.muted ?? null, adminMode[tab.sessionId]?.state ?? null, sessions.get(tab.sessionId)?.incognito ?? null]]));
  const tabLabel = useFresh(labelOf, [tabFacts]);
  const activeLabel = activeTab === undefined ? null : tabLabel(activeTab);
  const phoneView = activeTab === undefined ? '' : phoneViewOf(activeTab);
  const phoneChat = activeTab !== undefined && (tabKind(activeTab) === 'session' || remoteState?.view === 'session');
  const phonePc = remote !== null && remote.view !== 'window' ? devices.state.remote?.device.name : (peers.devices?.others.length ?? 0) === 0 || activeTab === undefined || !(showsSession(activeTab) || remoteSession !== null) ? null : ((remoteState === null ? null : peers.devices?.others.find((device) => device.id === remoteState.device)) ?? (activeForm === null || places === undefined ? null : deviceOf(activeForm, places)) ?? peers.devices?.self)?.name;
  const phoneSub = barSub(activeLabel?.project, phonePc);
  const phonePage = activeTab !== undefined && remoteState === null && tabKind(activeTab) === 'page' && terminalTab === null ? openButton : null;
  const phoneViewKey = activeTab === undefined ? null : `${activeTab.id}|${phoneView}`;
  useLayoutEffect(viewChanged, [phoneViewKey]);
  useEffect(() => {
    if (onPhone) setRailOverlay(false);
  }, [onPhone, activeTab?.id, phoneView]);
  const panelBack = usePanelBack({ open: onPhone && railOverlay, view: phoneViewKey, onOpen: () => setRailOverlay(true) });
  jumpNow.current = (session) => {
    panelBack.jump(session === sessionId);
    setRailOverlay(false);
  };
  useEffect(() => {
    if (railOverlay) return;
    setPanelShown(null);
    setRailFocus(null);
  }, [railOverlay]);
  const phoneOwns = onPhone && frameLink === null && remote?.view === 'window' && settings.devices.ownView['panels'] !== false;
  useEffect(() => {
    const storage = storageOf('localStorage');
    if (!phoneOwns || !extensionsReady || tabs === null || storage === null || storage.getItem(phoneOrderKey) !== null) return;
    const ofPc = new Set(extensions.modules.filter((module) => module.ofPc === true).map((module) => module.id));
    const leaves = leavesOf(railTree);
    const tree = columnOfAll([...leaves.filter((id) => !ofPc.has(id)), ...leaves.filter((id) => ofPc.has(id))]);
    const first = fitRows(phoneStatus(statusLayout), settings.statusLineRows, (ids, count) => placeStatusLine(ids, extensions.modules, settings.moduleSizes, count).placed.length);
    storage.setItem(phoneOrderKey, JSON.stringify({ status: first.layout, rows: first.rows, tree }));
    post({ type: 'settings-change', key: 'railTree', value: tree });
    onStatusLayout(first.layout);
    if (first.rows !== settings.statusLineRows) onStatusRows(first.rows);
  }, [phoneOwns, extensionsReady, tabs === null]);
  const [pageStands, setPageStands] = useState(remote?.view !== 'page');
  useFrameSide(tabs, extensionsReady && pageStands, activeLabel?.name ?? 'Harness', activeLabel?.project ?? null, sessionId === null ? undefined : states[sessionId], post, focusBox);
  const activeIcon = windowIcon(activeTab?.page == null ? null : extensions.pages.find((item) => item.id === activeTab.page?.id)?.icon, presets.find((preset) => preset.id === ownPreset)?.icon);
  const iconKnown = tabs !== null && extensions !== noExtensions;
  const placed = useRef(false);
  const firstPlace = useRef(remote);
  const placing = useRef<Promise<void>>(Promise.resolve());
  const shownLater = useRef<number | null>(null);
  const runPlace = async (target: RemoteTarget): Promise<void> => {
    const command = pageCommandOf(target);
    if (command !== null) await extensions.runCommand(command.name, { ...(command.sessionId === undefined ? {} : { sessionId: command.sessionId }), ...(command.args === undefined ? {} : { args: command.args }) });
  };
  useEffect(() => {
    if (firstPlace.current === null || !iconKnown || placed.current) return;
    placed.current = true;
    placing.current = runPlace(firstPlace.current).catch(() => {});
    void placing.current.then(() => {
      setPageStands(true);
      if (shownLater.current !== null) frameLink?.tellShown(shownLater.current);
    });
  }, [iconKnown, extensions]);
  useEffect(() => (iconKnown ? bridge()?.setWindowIcon?.(activeIcon) : undefined), [iconKnown, activeIcon]);
  const windowTitle = activeTab === undefined || activeLabel === null ? 'Harness' : `${!showsSession(activeTab) && activeLabel.project !== null ? `${activeLabel.project}: ` : ''}${activeLabel.name} - Harness`;
  useEffect(() => {
    document.title = windowTitle;
  }, [windowTitle]);
  const incognitoMarks = ({ warm: _warm, ...marks }: TabMarks): TabMarks => ({ ...marks, words: [...(marks.words ?? []), incognitoLine], from: <IncognitoMark on /> });
  const fromAgent = (id: string | null, marks: TabMarks): TabMarks => {
    const starter = id === null ? undefined : starters.get(id);
    const muted = id !== null && known.marks.sessions[id]?.muted === true;
    if (id !== null && known.sessions.get(id)?.incognito === true) return incognitoMarks(marks);
    if (starter === undefined && !muted) return marks;
    return {
      ...marks,
      words: [...(marks.words ?? []), ...(muted ? ['Muted'] : []), ...(starter === undefined ? [] : [starter.text])],
      ...(starter === undefined ? {} : { from: <AgentMark starter={starter} /> }),
      ...(!muted ? {} : {
        icons: (
          <>
            {marks.icons}
            <MutedMark on />
          </>
        ),
      }),
    };
  };
  const peerMarks = (tab: Tab, marks: TabMarks | null): TabMarks | null => {
    const id = sessionOfTab(tab);
    if (marks === null || id === null || known.sessions.get(id) === undefined || peers.devices?.of(id)?.online !== true) return marks;
    const warm = known.keepWarm[id];
    return {
      ...marks,
      words: [...(marks.words ?? []), ...(known.keepGoing[id] === undefined ? [] : ['Keep going']), ...adminWords(known.admin[id]), ...(warm === undefined ? [] : ['Keep warm'])],
      warm: <TabWarmToggle view={warm} hours={settings.keepWarmHours} minutes={settings.keepWarmMinutes} onToggle={() => post({ type: 'keep-warm', sessionId: id, on: warm === undefined })} />,
      lit: <KeepWarmMark view={warm} />,
      icons: (
        <>
          {marks.icons}
          {known.states[id]?.tasks === true && <TasksIcon />}
          <KeepGoingMark view={known.keepGoing[id]} />
          <AdminMark view={known.admin[id]} />
          <KeepWarmMark view={warm} />
        </>
      ),
    };
  };
  const barMarks = (tab: Tab): ReactNode => {
    const { dot, from } = tabState(tab);
    const state = known.states[sessionOfTab(tab) ?? ''];
    const shown = state === undefined || isBusy(state) ? dot : null;
    return shown == null && from == null ? undefined : <>{shown}{from}</>;
  };
  const tabState = useFresh(
    (tab: Tab): TabMarks =>
      fromAgent(showsSession(tab) || remoteTabOf(tab.page)?.view === 'session' ? sessionOfTab(tab) : null, peerMarks(tab, remoteTabs.marks(tab, (device, session) => linkStateOf(devices.state, device, session))) ??
      (terminalPageOf(tab.page) !== null
        ? {
            icons: (
              <span data-testid="tab-terminal" className="text-faint">
                <Icon name="term" className="size-3" />
              </span>
            ),
          }
        : tab.sessionId === null || tab.page !== null
          ? tabKind(tab) === 'new-session' && newSessionStateOf(tab.page?.state).incognito === true
            ? incognitoMarks({})
            : {}
          : {
              dot: isLive(states[tab.sessionId]) ? <StateDot state={states[tab.sessionId]} tasks={false} /> : null,
              words: [
                ...stateWords(states[tab.sessionId]),
                ...(elsewhere[tab.sessionId] !== undefined ? [`Open in ${programName(elsewhere[tab.sessionId] as Elsewhere)}`] : fallbacks.includes(tab.sessionId) ? ['Runs in the terminal'] : []),
                ...(keepGoing[tab.sessionId] === undefined ? [] : ['Keep going']),
                ...adminWords(adminMode[tab.sessionId]),
                ...(keepWarm[tab.sessionId] === undefined ? [] : ['Keep warm']),
              ],
              warm: <TabWarmToggle view={keepWarm[tab.sessionId]} hours={settings.keepWarmHours} minutes={settings.keepWarmMinutes} onToggle={() => post({ type: 'keep-warm', sessionId: tab.sessionId ?? '', on: keepWarm[tab.sessionId ?? ''] === undefined })} />,
              lit: <KeepWarmMark view={keepWarm[tab.sessionId]} />,
              icons: states[tab.sessionId]?.tasks === true || elsewhere[tab.sessionId] !== undefined || fallbacks.includes(tab.sessionId) || keepGoing[tab.sessionId] !== undefined || adminMode[tab.sessionId] !== undefined || keepWarm[tab.sessionId] !== undefined ? (
                <>
                  {states[tab.sessionId]?.tasks === true && <TasksIcon />}
                  {(elsewhere[tab.sessionId] !== undefined || fallbacks.includes(tab.sessionId)) && (
                    <span data-testid="tab-lock" title={elsewhere[tab.sessionId] === undefined ? 'Runs in the terminal' : `Open in ${programName(elsewhere[tab.sessionId] as Elsewhere)}`} className="text-faint">
                      <Icon name="lock" className="size-3" />
                    </span>
                  )}
                  <KeepGoingMark view={keepGoing[tab.sessionId]} />
                  <AdminMark view={adminMode[tab.sessionId]} />
                  <KeepWarmMark view={keepWarm[tab.sessionId]} />
                </>
              ) : undefined,
            })),
    [tabFacts, settings.keepWarmHours, settings.keepWarmMinutes, remoteTabs.key, devices.state, peers, starters],
  );
  const hiddenTabs = !onlyLiveTabs || layout === null ? 0 : groupsOf(layout).reduce((sum, group) => sum + group.tabs.length - shownIn(group).length, 0);
  const tabHandlers = useHandlers({
    onActivate: activate,
    onClose: (tab: string) => closeTab(tab),
    onNew: openNewTab,
    onNewMenu: (at: { x: number; y: number }) => setNewMenu(at),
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
  const listSessions = useMemo(() => [...listed.sessions.values()], [listed.sessions]);
  const heldKey = JSON.stringify([...held]);
  const listHeld = useMemo(() => held, [heldKey]);
  const inTerminal = useMemo(() => new Set(fallbacks), [fallbacks]);
  const listHandlers = useHandlers({
    onSearch: (text: string) => searchText?.(text),
    onFilterOff: () => {
      setSidebarFilter('');
      if (settings.filterActive) post({ type: 'settings-change', key: 'filterActive', value: false });
      if (settings.filterUnread) post({ type: 'settings-change', key: 'filterUnread', value: false });
    },
    onOpen: (id: string, newTab: boolean) => post({ type: 'open-session', sessionId: id, newTab }),
    onProjectView: viewProject,
    onLeave: () => {
      setSidebarOverlay(false);
      goHome();
    },
    onMarkRead: markRead,
    onMenu: (id: string, at: { x: number; y: number }) => setMenu({ sessionId: id, tabId: null, at, inList: true }),
    onManyMenu: (sessionIds: string[], at: { x: number; y: number }) => setManyMenu({ sessionIds, at }),
    ...(showsKind('delete-run') ? { onDelete: askDelete } : {}),
    onArchive: (ids: string[]) => markAll(ids, 'archived', true),
    onNoteGone: () => setListNote(null),
    onEdit: (id: string) => startRename(id, null),
    onRename: finishRename,
    onPinOrder: (ids: string[]) => post({ type: 'pin-order', sessions: ids }),
    onMoveDrop: (id: string, folder: string) => setMoving({ sessionId: id, folder }),
    onProjectMenu: (project: string, at: { x: number; y: number }) => setProjectMenu({ project, at }),
    onNewSession: () => post({ type: 'tab-new-session' }),
    onNewSessionHere: (project: string) => post({ type: 'tab-new-session', folder: project }),
    onNewSessionOn: newSessionOn,
    onGroup: runGroup,
    onGroupMenu: (group: string, at: { x: number; y: number }) => setGroupMenu({ group, at }),
    onGroupRenamed: renameGroup,
    onProjectOrder: (projects: string[]) => {
      post({ type: 'project-order', projects });
      if (settings.projectSort !== 'drag') post({ type: 'settings-change', key: 'projectSort', value: 'drag' });
    },
  });
  const flip = (part: 'hidden' | 'pageHidden' | 'sidebarHidden' | 'statusHidden'): void => {
    const last = flips.current[part];
    const value = !(last !== undefined && performance.now() - last.at < flipMs ? last.value : rail[part]);
    flips.current[part] = { value, at: performance.now() };
    post({ type: 'rail', [part]: value });
  };
  const toggleRail = (): void => {
    leavePanel('rail');
    if (nothingYet && !railWanted && !onPages) {
      setRailWanted(true);
      if (railRoom && rail.hidden) flip('hidden');
      else if (!railRoom) setRailOverlay(true);
    } else if (railRoom) flip(railPart.current);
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
    const target = remote;
    if (target?.view !== 'session') return;
    let taker = { owner: '', typedOf: typedTaker() };
    frameLink?.onTyped((message) => {
      const owner = message.session ?? target.session;
      if (taker.owner !== owner) taker = { owner, typedOf: typedTaker() };
      const { typedOf } = taker;
      void drafts.load(owner).then((draft) => {
        saveDrafts();
        const next = typedOf(drafts.known(owner) ?? draft, message);
        if (message.text !== '') flushSync(() => drafts.put(owner, next));
        frameLink?.applied(owner);
      });
    });
  }, [drafts]);
  const [inFlushHost, setInFlushHost] = useState(false);
  const placeFrame = useHandlers({
    run: ({ n, session, at, folder, find }: PlaceMessage) => {
      setInFlushHost(true);
      if (session !== undefined && find !== undefined) setFinding({ sessionId: session, ...find, id: Date.now() });
      if (remote?.view === 'page' && (session !== undefined || folder !== undefined)) {
        const target: RemoteTarget = { view: 'page', page: remote.page, ...(session === undefined ? {} : { session }), ...(at === undefined ? {} : { at }), ...(folder === undefined ? {} : { folder }) };
        if (placed.current) placing.current = runPlace(target).catch(() => {});
        else firstPlace.current = target;
      }
      if (remote?.view === 'page' && !placed.current) return void (shownLater.current = n);
      if (remote?.view === 'session' && session !== undefined && session !== remote.session) {
        closeAllPopups();
        saveDrafts();
        takeSession(remote, session);
        holdKeys();
        placingFor.current = { session };
        setTabs((current) => (current === null ? current : placedIn(current, { session })));
        postToHost({ type: 'open-session', sessionId: session, ...(at === undefined ? {} : { at }) });
      } else if (remote?.view !== 'page' && session !== undefined && (at !== undefined || (activeTab !== undefined && (activeTab.sessionId !== session || activeTab.page !== null)))) postToHost({ type: 'open-session', sessionId: session, ...(at === undefined ? {} : { at }) });
      void placing.current.then(() => frameLink?.tellShown(n));
    },
  }).run;
  useEffect(() => frameLink?.onPlace(placeFrame), []);
  const toggleSidebar = (): void => {
    leavePanel('sidebar');
    if (onPhone) pairList.change({ hidden: !pairList.hidden });
    else if (sidebarRoom) flip('sidebarHidden');
    else setSidebarOverlay(!sidebarOverlay);
  };
  const toggleStatus = (): void => {
    leavePanel('status-line');
    flip('statusHidden');
  };
  const onStatusLayout = useHandlers({ run: (next: string[]) => post({ type: 'settings-change', key: 'statusLine', value: next }) }).run;
  const onModuleOptions = useHandlers({ run: (next: Record<string, Record<string, string>>) => post({ type: 'settings-change', key: 'moduleOptions', value: Object.keys(next).length === 0 ? undefined : next }) }).run;
  const lowHandlers = useHandlers({ onKeepRows: () => post({ type: 'settings-change', key: 'statusLineLow', value: false }) });
  const lowLine = useMemo(() => ({ open: statusOpen, onOpen: setStatusOpen, ...lowHandlers }), [statusOpen]);
  const onStatusRows = useHandlers({ run: (next: number) => post({ type: 'settings-change', key: 'statusLineRows', value: next }) }).run;
  const onModuleSizes = useHandlers({ run: (next: Record<string, string>) => post({ type: 'settings-change', key: 'moduleSizes', value: Object.keys(next).length === 0 ? undefined : next }) }).run;
  const chatHandlers = useHandlers({
    notice: (owner: string, id: number) => noticeDone(owner, id),
    turnDiff: (turn: string) => sessionId !== null && void extensions.runCommand(turnDiff, { sessionId, args: turn }),
    branch: () => {
      if (sessionId === null) return;
      if (isPhone()) showOnPhone({ title: sessions.get(sessionId)?.project?.name ?? 'Git', to: gitPage, nav: true, deep: true });
      void extensions.runCommand(gitOpenSession, { sessionId });
    },
    sent: (ids: readonly string[]) => setSends((current) => current.filter((send) => !ids.includes(send.row.id))),
    rewind: (promptId: string) => sessionId !== null && openRewind(sessionId, promptId),
    openSession: (id: string, options?: { newTab?: boolean; at?: OpenAt }) => openSession(id, options),
    sessionMenu: showMenu,
    fork: (start: ForkStart, newTab: boolean) => sessionId !== null && post({ type: 'fork', source: sessionId, start, tab: newTab ? 'new' : 'here' }),
    stop: () => box.onStopKey(),
    shown: (id: string) => frameLink?.chatShown(id),
    showTasks: () => showRail('session-rail.tasks'),
    markRead: () => sessionId !== null && markRead(sessionId),
    tryAgain: () =>
      new Promise<void>((resolve) => {
        if (sessionId === null) return resolve();
        const call = ++calls.current;
        actionResults.current.set(call, (error) => {
          if (error !== null) notice(sessionId, error);
          resolve();
        });
        post({ type: 'session-send', id: call, sessionId, text: 'Continue.' });
      }),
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

  const saveRailTree = useHandlers({ run: (next: RailNode | null) => post({ type: 'settings-change', key: 'railTree', value: next ?? columnOfAll([]) }) }).run;
  const statusProps = {
    extensions,
    layout: statusLayout,
    sessionId: remoteActive ? remoteSession : activeTab !== undefined && tabOwnsDraft(activeTab) ? null : sessionId,
    onLayout: onStatusLayout,
    options: settings.moduleOptions,
    onOptions: onModuleOptions,
    sizes: settings.moduleSizes,
    onSizes: onModuleSizes,
    rows: settings.statusLineRows,
    onRows: onStatusRows,
  };
  const rowLayout = useMemo(() => (phoneOwns ? statusLayout : statusLayout.filter((id) => id !== sessionNameModule)), [phoneOwns, statusLayout]);
  const onRowLayout = useHandlers({ run: (next: string[]) => onStatusLayout(phoneOwns ? next : statusLayout.filter((id) => id === sessionNameModule || next.includes(id))) }).run;
  const statusPc = activeTab === undefined ? null : awayDevice(activeTab);
  const statusLineOf = (more: Partial<ComponentProps<typeof StatusLine>> = {}): ReactNode => (
    <PanelPcs session={statusPc}>
      <StableStatusLine {...statusProps} {...more} />
    </PanelPcs>
  );
  const railPanel = <PhonePanel sub={activeLabel?.name} status={statusLineOf({ face: statusTilesFace })} rail={railPlace} place={panelBack.place} statusOn={!rail.statusHidden} onStatusOn={toggleStatus} onBack={() => setRailOverlay(false)} />;

  return (
    <LiveLooks value={liveLooks}>
    <ListSortsContext value={listSorts}>
    <ModelChipsContext value={modelChips}>
    <AdminRightsContext value={adminRights}>
    <CompactContext value={compact}>
    <SpellCheck value={spellCheck}>
    <BarChoicesContext value={barChoices}>
    <SnippetContext value={snippets}>
    <PanelGoContext value={panelGo}>
    <GlyphWaterLook value={settings.glyphWater && !onPhone ? settings.glyphWaterLook : null}>
    <KeyMap
      rows={keyRows}
      runCommand={runCommand}
      alone={aloneContext}
      home={homeNow}
      handlers={{
        'zoom.in': (event) => zoom(event, 'in'),
        'zoom.out': (event) => zoom(event, 'out'),
        'zoom.reset': () => {
          changePanelZooms(defaultSettings.panelZoom);
          zoomWindow('reset');
        },
        'tab.new': openNewTab,
        'tab.newIncognito': newIncognito,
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
        'sidebar.focus': () => {
          if (listNow || !withSidebar) return focusList();
          listWanted.current = true;
          toggleSidebar();
        },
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
      <DevicesProvider view={devices.state.view} remote={devices.state.remote} peers={devices.state.peers} homes={homes.current} host={hostPc}>
      <StartedContext value={started}>
      <LogoUpdateProvider view={builds} onUpdate={() => post({ type: 'build-update' })} onOpenUpdates={() => post({ type: 'tab-page', page: { id: settingsPage, state: { section: 'updates' } } })} onWhatsNewSeen={() => post({ type: 'whats-new-seen' })}>
      <Window
        logoDot={logoDot}
        logoIcon={activeIcon}
        panelZooms={panelZooms}
        sidebarWidth={onPhone ? pairList.width : rail.sidebarWidth}
        sidebarHidden={onPhone ? pairList.hidden : rail.sidebarHidden}
        sidebarOverlay={sidebarOverlay}
        onSidebarOverlayClose={() => {
          setSidebarOverlay(false);
          setTimeout(() => document.activeElement === document.body && focusPrompt(), 0);
        }}
        mainLeast={mainLeast}
        mainWish={mainWish}
        bare={remote !== null && remote.view !== 'window'}
        flush={inFlushHost && remote?.view !== 'window'}
        onSidebarWidth={(width) => (onPhone ? pairList.change({ width }) : sizePanel({ sidebarWidth: width }))}
        onSidebarToggle={toggleSidebar}
        railHidden={!railRoom ? !railOverlay : remoteState?.view === 'session' ? rail.hidden : railHidden}
        onRailToggle={toggleRail}
        statusHidden={rail.statusHidden || remoteState?.view === 'window' || remote?.view === 'page'}
        statusElsewhere={statusInHost || (remoteState !== null && remoteTabs.statusInFrame(remoteState))}
        statusRows={settings.statusLineRows}
        statusOpen={statusOpen}
        onStatusClose={() => setStatusOpen(false)}
        onStatusToggle={toggleStatus}
        mute={
          <>
            <AdminShield />
            {mutedUntil !== undefined ? <MuteButton until={mutedUntil} /> : (extensions === noExtensions || extensions.pages.some((item) => item.id === inboxPage)) && <span aria-hidden="true" className="w-[var(--panel-button)] flex-none" />}
          </>
        }
        tabFilter={<TabFilterButton on={settings.filterTabs} hidden={hiddenTabs} onChange={(on) => post({ type: 'settings-change', key: 'filterTabs', value: on })} />}
        settings={<TopSettingsButton open={openButton === settingsPage} onOpen={openPage} />}
        merged={merged}
        phone={{
          viewKey: phoneViewKey,
          chat: phoneChat,
          above: panelBack.above,
          page: phonePage,
          title: activeLabel?.name ?? 'Harness',
          sub: phoneSub,
          onBack: (id) => {
            panelBack.back();
            if (activeTab?.id !== id) return tabs?.tabs.some((tab) => tab.id === id) === true && (activate(id), true);
            back();
            return true;
          },
          sift: onPhone ? [listFilter.trim(), settings.filterActive ? 'active' : '', settings.filterUnread ? 'unread' : ''].filter(Boolean).join('|') : '',
          onSiftClear: sidebarFilter === '' ? null : () => setSidebarFilter(''),
          filter: (
            <PhoneFilter text={sidebarFilter} active={settings.filterActive} unread={settings.filterUnread} onText={setSidebarFilter} onActive={(on) => post({ type: 'settings-change', key: 'filterActive', value: on })} onUnread={(on) => post({ type: 'settings-change', key: 'filterUnread', value: on })}>
              <ViewMenu settings={settings} change={(key, value) => post({ type: 'settings-change', key, value })} devices={settings.devices.enabled || otherSessions} onNewGroup={() => newGroup()} />
            </PhoneFilter>
          ),
          always: (
            <>
              <Backgrounds extensions={extensions} main={mainUi} />
              {unreadCount !== undefined && <UnreadCount useCount={unreadCount} onCount={setUnread} />}
            </>
          ),
          off: lineView !== 'up',
          pages: { extensions, onPage: openPhonePage, onSession: () => post({ type: 'history', to: 'session' }), onNew: () => newSession(false), pcs: peers.devices, reconnecting, mutedUntil },
          marks: activeTab === undefined ? undefined : barMarks(activeTab),
          menu: phoneChat || (sessionTerminals.length > 0 && showsKind('terminal-new')) ? phoneMenu : undefined,
          tabs:
            tabs === null
              ? undefined
              : {
                  count: tabs.tabs.length,
                  onNew: openNewTab,
                  onReopen: tabs.closed.length === 0 ? undefined : () => post({ type: 'tab-reopen-last' }),
                  rows: (close) => (
                    <PhoneTabs
                      state={tabs}
                      labelOf={tabLabel}
                      stateOf={tabState}
                      onActivate={(id) => {
                        activate(id);
                        close();
                      }}
                      onClose={closeTab}
                      onMenu={tabHandlers.onMenu}
                    />
                  ),
                },
        }}
        tabStrip={
          tabs !== null && !split && (
            <StableTabStrip state={tabs} labelOf={tabLabel} stateOf={tabState} {...tabHandlers} editing={renaming?.tabId ?? null} design={settings.tabDesign} onlyLive={onlyLiveTabs} />
          )
        }
        bars={
          <>
            {shutdown !== null && <ShutdownBar state={shutdown} sessions={sessions} onOpen={openSession} onNow={() => post({ type: 'shutdown-now' })} onCancel={() => post({ type: 'shutdown-cancel' })} />}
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
          <TopModule onNewSession={newSession} onMenu={setNewMenu} lead={merged && sidebarInPlace && <TitleLead onSidebarToggle={toggleSidebar} drag logoDot={logoDot} logoIcon={activeIcon} />}>
            <PageButtons extensions={extensions} open={tabs === null ? '' : openButton} onOpen={openPage} onSession={() => post({ type: 'history', to: 'session' })} />
            <SidebarFilter
              text={sidebarFilter}
              mode={settings.filterMode}
              active={settings.filterActive}
              unread={settings.filterUnread}
              onText={setSidebarFilter}
              onLeave={goHome}
              onMode={(mode) => post({ type: 'settings-change', key: 'filterMode', value: mode })}
              onActive={(on) => post({ type: 'settings-change', key: 'filterActive', value: on })}
              onUnread={(on) => post({ type: 'settings-change', key: 'filterUnread', value: on })}
              onSearch={searchText}
            >
              <ViewMenu settings={settings} change={(key, value) => post({ type: 'settings-change', key, value })} devices={settings.devices.enabled || otherSessions} onNewGroup={() => newGroup()} />
            </SidebarFilter>
            <Backgrounds extensions={extensions} main={mainUi} />
          </TopModule>
        }
        sidebar={
          <>
            <StableSessionList
              {...listHandlers}
              {...(sidebarPeers.devices === undefined ? {} : { devices: sidebarPeers.devices })}
              loading={!sessionsReady}
              filter={listFilter}
              onSearch={searchText === undefined ? undefined : listHandlers.onSearch}
              sessions={listSessions}
              states={listed.states}
              held={listHeld}
              activeSessionId={(activeTab !== undefined && (onPhone ? tabKind(activeTab) !== 'session' : tabKind(activeTab) === 'new-session') ? null : sessionId) ?? remoteSession}
              projectViews={projectViews}
              now={now}
              onType={focusFilter}
              menuOf={menu?.inList === true ? menu.sessionId : (projectMenu?.project ?? null)}
              note={listNote}
              editing={renaming !== null && renaming.tabId === null && renaming.dialog !== true ? renaming.sessionId : null}
              inTerminal={inTerminal}
              elsewhere={elsewhere}
              keepGoing={listed.keepGoing}
              admin={listed.admin}
              keepWarm={listed.keepWarm}
              view={settings}
              marks={listed.marks}
              groups={projectGroups}
              renamingGroup={renamingGroup}
            />
            <ModulePlace extensions={extensions} place="sidebar" sessionId={null} />
            {unreadCount !== undefined && <UnreadCount useCount={unreadCount} onCount={setUnread} />}
          </>
        }
        statusLine={statusLineOf()}
        statusLow={statusLow ? statusLineOf({ low: lowLine }) : undefined}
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
                  <StableTabStrip state={groupStates.get(group.id) ?? tabs} labelOf={tabLabel} stateOf={tabState} {...tabHandlers} editing={renaming?.tabId ?? null} group={group.id} focused={focused} design={settings.tabDesign} onlyLive={onlyLiveTabs} />
                </div>
              )
            }
            merges={settings.mergeTopBar}
            railAfter={(next, whole) => (railHidden ? 0 : groupRailWidth(next, whole, railColumns, rail.width, railHeld))}
            onPlace={(tab, target) => {
              const dropped = sessionOfDrag(tab);
              post(dropped === null ? { type: 'tab-place', tab, ...target } : { type: 'open-session', sessionId: dropped, newTab: true, target });
            }}
            onResize={(id, ratio) => post({ type: 'tab-resize', split: id, ratio })}
            onFocus={(group) => activate(group.active)}
            aside={
              split && (
                <GroupRail
                  hidden={railHidden}
                  width={rail.width}
                  columns={railColumns}
                  held={railHeld}
                  layout={layout}
                  onWidth={(width) => sizePanel({ width })}
                  overlay={railOverlay}
                  overlayWidth={rail.overlayWidth}
                  onOverlayWidth={(width) => sizePanel({ overlayWidth: width })}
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
              const paneComes = !extensionsReady && !onPhone && sessionPane?.pane != null;
              const railProps = {
                railShown: !railHidden && !split,
                overlay: railOverlay && !split,
                onOverlayClose: () => setRailOverlay(false),
                onRoom: split ? undefined : onRailRoom,
                overlayWidth: rail.overlayWidth,
                onOverlayWidth: (width: number | null) => sizePanel({ overlayWidth: width }),
                railWidth: rail.width,
                railColumns,
                railHeld,
                onRailWidth: (width: number | null) => sizePanel({ width }),
                rail: railPanel,
              };
              const withRail = (node: ReactNode): ReactNode => (split ? node : <SessionLayout main={node} {...railProps} />);
              const remoteChat = remoteTabOf(page);
              const standIn = (): ReactNode => {
                if (activeTab === undefined || remoteChat?.sessionId === undefined) return null;
                const label = labelOf(activeTab);
                const sent = sentIn(activeTab);
                return <SessionLayout {...railProps} overlay={false} onRoom={undefined} rail={<div inert className="stand-in-rail contents">{railPanel}</div>} chat={<StandIn frame={remoteTabs.frameOf(activeTab) ?? ''} sessionId={peerKey(remoteChat.device, remoteChat.sessionId)} name={sent === undefined ? label.name : sentName(activeTab)} project={label.project} sent={sent} />} />;
              };
              return <MainSwitch frame={activeTab === undefined ? null : remoteTabs.frameOf(activeTab)} standIn={remoteChat?.view === 'session' ? standIn : undefined}>{terminalTab !== null && activeTab !== undefined ? withRail(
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
          <PagePart key={pagePlace} section="devices" place={pagePlace} onBack={back}>
            <DevicesPage state={devices.state} shares={settings.devices.shares} ownColor={ownColor} send={devices.send} request={devices.request} copy={settingsCopy} onSettings={() => post({ type: 'tab-page', page: { id: settingsPage, state: { section: 'devices' } } })} onFiles={(device) => post({ type: 'tab-page', page: { id: phoneFilesPage, state: { device, path: null } } })} />
          </PagePart>
        ) : phonePageOf(page) !== null && activeTab !== undefined ? withRail(
          <PagePart key={pagePlace} section="devices" place={`${pagePlace}/${phonePageOf(page)?.path ?? ''}`} onBack={back}>
            <PhoneFilesPlace state={devices.state} page={phonePageOf(page)} files={phoneFiles} onOpen={(device, path) => post({ type: 'tab-page', page: { id: phoneFilesPage, state: { device, path } } })} onReplace={(device, path) => post({ type: 'tab-page-state', tab: activeTab.id, page: phoneFilesPage, state: { device, path } })} />
          </PagePart>
        ) : page !== null && page.id === settingsPage ? withRail(
          <PagePart key={pagePlace} section="settings" place={pagePlace} onBack={back}>
            {extensionsReady && <SettingsPage
              settings={settings}
              picked={settingsPicked}
              pairedPc={devices.state.view?.devices.some((device) => device.kind === 'pc' && device.state === 'trusted') === true}
              rows={keyRows}
              builds={builds}
              extensionSections={extensions.settingsSections}
              section={(page.state as { section?: string } | undefined)?.section ?? null}
              onSection={(section) => activeTab !== undefined && post({ type: 'tab-page-state', tab: activeTab.id, page: settingsPage, state: { section } })}
              find={(page.state as { find?: string } | undefined)?.find}
              onFind={(find) => activeTab !== undefined && !onPhone && post({ type: 'tab-page-state', tab: activeTab.id, page: settingsPage, state: { ...(page.state as object | undefined), find } })}
              onChange={(key, value) => post({ type: 'settings-change', key, value })}
              onApply={(build) => post({ type: 'build-apply', build })}
              onRollBack={() => post({ type: 'build-roll-back' })}
              onUpdate={() => post({ type: 'build-update' })}
              onUpdateCheck={() => post({ type: 'build-update-check' })}
              builtIn={entries.map((entry) => ({ name: entry.name, server: entry.server === true, loaded: extensions.off?.includes(entry.name) !== true, ...(entry.about === undefined ? {} : { about: entry.about }) }))}
              onRestart={(parts) => post({ type: 'restart', parts })}
              onRebuildIndex={() => post({ type: 'search-rebuild' })}
              devices={<DeviceSettings state={devices.state} shares={settings.devices.shares} ownColor={ownColor} promptsFromDevices={settings.devices.promptsFromDevices} alertsFromDevices={settings.devices.alertsFromDevices} agentsReach={settings.devices.agentsReach} onAgentsReach={(on) => post({ type: 'settings-change', key: 'devices', value: { ...settings.devices, agentsReach: on } })} send={devices.send} request={devices.request} onPrompts={(on) => post({ type: 'settings-change', key: 'devices', value: { ...settings.devices, promptsFromDevices: on } })} onAlerts={(on) => post({ type: 'settings-change', key: 'devices', value: { ...settings.devices, alertsFromDevices: on } })} onOpenPage={() => openPage(devicesPage, false)} copy={settingsCopy} sync={settings.devices.sync} onSync={(sync) => post({ type: 'settings-change', key: 'devices', value: { ...settings.devices, sync } })} ownView={settings.devices.ownView} onOwnView={frameLink === null ? (ownView) => post({ type: 'settings-change', key: 'devices', value: { ...settings.devices, ownView } }) : undefined} />}
              windows={<WindowPresets presets={presets} labelOf={(tab) => tabLabel(tab).name} onOpen={(preset) => post({ type: 'window-preset', preset })} onShortcut={setShortcutFor} onRename={(preset, name) => post({ type: 'preset-rename', preset, name })} onIcon={(preset, icon) => post({ type: 'preset-icon', preset, icon })} onDelete={(preset) => post({ type: 'preset-delete', preset })} />}
              engine={engineFacts}
              account={account}
              accountRound={signInRound}
              onAccountRead={() => {
                setAccount(null);
                post({ type: 'account-read' });
              }}
              onDialog={(kind) => runDialog({ type: 'dialog-run', kind, sessionId: null })}
              general={{
                autostart,
                onAutostart: (on) => void bridge()?.setAutostart?.(on).then(setAutostart),
                riderFound,
                models,
                commands: engineCommands,
                adminSessions: <AdminList place="page" empty={<span className="text-sm text-muted">No Session has Admin mode on.</span>} />,
                adminLog: <AdminLog onOpen={adminHandlers.onLog} />,
                panelPcs: hostPc === null && panelPeers(devices.state).length === 0 ? undefined : (place) => panelChoices(extensions, place),
                restartWaits: quietRestart === null ? null : <QuietRestart state={quietRestart} sessions={sessions} onOpen={openSession} />,
                onPickRider: bridge() === undefined ? undefined : () => void bridge()?.pickFiles(riderFound).then((files) => files[0] !== undefined && post({ type: 'settings-change', key: 'riderPath', value: files[0] })),
              }}
            />}
            {sessionTerminals.length > 0 && <TerminalPlace>{terminalPane}</TerminalPlace>}
          </PagePart>
        ) : remoteTabOf(page) !== null && activeTab !== undefined ? (
          split ? <Page plain>{remoteTabs.view(activeTab)}</Page> : <SessionLayout main={<Page plain>{remoteTabs.view(activeTab)}</Page>} {...railProps} railShown={false} overlay={false} />
        ) : page !== null && page.id !== 'new-session' && activeTab !== undefined ? withRail(
          <ExtensionPage
            key={activeTab.id}
            extensions={extensions}
            id={page.id}
            place={pagePlace}
            state={page.state}
            setState={(state) => post({ type: 'tab-page-state', tab: activeTab.id, page: page.id, state })}
            onBack={back}
            notices={<PageNotices notices={notices[draftOwner(activeTab)] ?? []} onAction={(id) => noticeDone(draftOwner(activeTab), id)} onClose={(id) => noticeGone(draftOwner(activeTab), id)} />}
          />
        ) : (
          <SessionLayout
            terminalFill={paneOpen && paneFill && !paneLayer}
            chatCompact={inFallback && !draftTab}
            note={chatNote}
            paneFill={!draftTab && (sidePane !== null || paneComes) && (sessionPane?.fill === true || onPhone)}
            pane={
              !draftTab && paneComes ? <PanePlace width={sessionPane.width} fill={sessionPane.fill} /> :
              !draftTab &&
              sidePane !== null &&
              sessionId !== null && (
                <PaneFrame
                  key={`${sessionId}:${sidePane.id}`}
                  pane={sidePane}
                  sessionId={sessionId}
                  state={sessionPane?.states[sidePane.id]}
                  width={sessionPane?.width ?? null}
                  fill={sessionPane?.fill === true || onPhone}
                  focus={paneFocus}
                  onLeave={goHome}
                  onChange={(change) => {
                    const { width } = change;
                    if (width !== undefined) setPanes((current) => (current[sessionId] === undefined ? current : { ...current, [sessionId]: { ...current[sessionId], width } }));
                    if (change.pane === null) closePane(sessionId);
                    else changePane({ type: 'pane', sessionId, ...(change.width === undefined ? {} : { width: change.width }), ...(change.fill === undefined ? {} : { fill: change.fill }), ...('state' in change ? { state: { pane: sidePane.id, value: change.state } } : {}) });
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
                  live={liveForms.current}
                  onChange={(state) => post({ type: 'tab-page-state', tab: activeTab.id, page: 'new-session', state })}
                  options={(state, change) => (
                    <NewSessionOptions
                      state={state}
                      change={change}
                      projects={projects}
                      places={places}
                      showsPlace={remote !== null && !onPhone}
                      git={(folder) => (folder === null ? null : (gitFolders[shownFolder(folder)] ?? null))}
                      view={(folder) => (folder === null ? null : (folderViews[shownFolder(folder)] ?? null))}
                      round={`${settingsRound} ${settings.defaultModel} ${settings.defaultEffort} ${settings.defaultPermissionMode}`}
                      onFolder={askFolder}
                      onAhead={(folder) => folderViews[folder] === undefined && post({ type: 'folder-facts', folder, ahead: true })}
                      isFolder={isFolder}
                      continueList={(form) => <ContinueList key={formFolder(form)} sessions={continueRows(form)} states={known.states} now={now} onOpen={(id) => (parsePeerKey(id) === null ? post({ type: 'open-session', sessionId: id, draftFrom: draftOwner(activeTab) }) : void continueAway(id, draftOwner(activeTab)))} />}
                      noIncognito={noIncognito}
                      aside={<NewSessionActions actions={extensions.newSessionActions} off={state.away === undefined ? undefined : `This works on ${places?.devices[0]?.name ?? 'this PC'} only`} />}
                    />
                  )}
                  box={(state, change) => (
                    <>
                      {nothingYet && engineFacts?.account === null && (
                        <div role="note" className="flex items-center gap-3 rounded-[3px] border border-line2 bg-raised px-3 py-2">
                          <p className="min-w-0 flex-1">Sign in to your Claude plan first. The Harness runs on it.</p>
                          <button type="button" className="btn btn-secondary h-7 flex-none" onClick={() => runDialog({ type: 'dialog-run', kind: 'login', sessionId: draftOwner(activeTab) })}>
                            Sign in
                          </button>
                        </div>
                      )}
                      {asks[activeTab.id] !== undefined && <AskCard ask={asks[activeTab.id] as Ask} onAnswer={(yes, wait) => post({ type: 'ask-answer', tab: activeTab.id, yes, ...(wait === true ? { wait } : {}) })} />}
                      <LocalNotices notices={notices[draftOwner(activeTab)] ?? []} onAction={(id) => noticeDone(draftOwner(activeTab), id)} />
                      {!continuesSession(state) && state.mode !== 'terminal' && adminLineOf(activeTab, state)}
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
                        <OwnedPromptBox {...box} owner={draftOwner(activeTab)} incognito={state.incognito === true} paths={formPaths(state, draftOwner(activeTab)) ?? framePastes} readOnly={formFrame.waiting > 0 ? 'Send is off until your files are here' : null} sendOff={reconnecting && outbox === null ? 'Reconnecting' : state.away !== undefined && asks[activeTab.id]?.kind === 'wait' ? 'Send is off until the Session started' : null} sendKeepsStash pasteInto={pasteSlot} />
                      )}
                    </>
                  )}
                  files={fileActions}
                  sent={sentForm(activeTab)}
                  summary={!onPhone && !nothingYet && <ModulePlace extensions={extensions} place="new-session" sessionId={null} />}
                  actions={extensions.newSessionActions}
                  water={settings.glyphWater && !onPhone}
                />
              ) : sessionId !== null ? (
                <ChatParts value={{ banner: lockedBy === undefined ? (fallbacks.includes(sessionId) ? <p role="status" data-testid="fallback-banner" className="border-b border-line bg-tint px-4 py-2 text-acc2">Runs in the terminal. Move back to send from the chat view.</p> : cannotResume !== null ? (
                      <div role="status" data-testid="import-banner" className="flex items-center gap-3 border-b border-line bg-tint px-4 py-2 text-acc2">
                        <p className="min-w-0 flex-1">{cannotResume} You can still Fork and export it.</p>
                        <button type="button" className="btn btn-secondary flex-none" onClick={() => post({ type: 'import-retry', sessionId })}>
                          Try again
                        </button>
                      </div>
                    ) : undefined) : <ElsewhereBanner info={lockedBy} onFork={() => post({ type: 'fork', source: sessionId, start: { kind: 'latest' }, tab: 'here' })} onOpenAnyway={() => post({ type: 'open-anyway', sessionId })} />, footer: <div className="relative flex min-h-0 flex-col"><DockedArea
                      card={engine === undefined || lockedBy !== undefined ? null : <WaitCards waits={engine.waits} sent={sentAnswers} project={sessions.get(sessionId)?.project?.name ?? 'this Project'} incognito={sessions.get(sessionId)?.incognito === true} onAnswer={(id, answer) => post({ type: 'answer', sessionId, id, answer })} />}
                      wait={wait === undefined || wait.kind === 'goal' || wait.kind === 'form' ? null : wait.id}
                      handlers={cardHandlers}
                      items={[
                        ...(asks[activeTab.id] === undefined ? [] : [<AskCard key="ask" ask={asks[activeTab.id] as Ask} onAnswer={(yes, wait) => post({ type: 'ask-answer', tab: activeTab.id, yes, ...(wait === true ? { wait } : {}) })} />]),
                        ...[cacheAt ?? (facts[sessionId] === undefined && engine === undefined ? (sessions.get(sessionId)?.lastActivity ?? null) : null)].flatMap((from) => (from === null ? [] : [<CacheNotice key={`cache-${sessionId}`} cacheAt={from} size={facts[sessionId] === undefined ? null : (facts[sessionId]?.context?.size ?? 0)} warm={keepWarm[sessionId]} onKeepWarm={sessions.get(sessionId)?.incognito === true ? undefined : () => post({ type: 'keep-warm', sessionId, on: true })} />])),
                        ...(adminMode[sessionId]?.state === 'asking' ? [adminLineOf(activeTab, null)] : []),
                        ...(cuts[sessionId] === undefined ? [] : [<ContinueBanner key="continue" cutAt={cuts[sessionId]} answer={`${notices[sessionId]?.length ?? 0}|${engine?.state ?? ''}|${asks[activeTab.id]?.kind ?? ''}|${reconnecting}`} onContinue={() => post({ type: 'continue', sessionId })} />]),
                        ...(limitNotices[sessionId]?.asked === true || (states[sessionId]?.limitWait !== undefined && limitNotices[sessionId]?.waited !== states[sessionId]?.limitWait)
                          ? [<LimitNotice key="limit" name={states[sessionId]?.limitName ?? null} resetsAt={states[sessionId]?.limitWait ?? null} onWait={() => setLimitNotices((current) => ({ ...current, [sessionId]: { asked: false, waited: states[sessionId]?.limitWait ?? null } }))} />]
                          : []),
                      ]}
                      notes={engine?.stopReason != null && cuts[sessionId] === undefined ? [{ key: 'stop', text: engine.stopReason, ...(needsSignIn(engine.stopReason) ? { action: { label: 'Sign in', run: () => runDialog({ type: 'dialog-run', kind: 'login', sessionId }) } } : {}) }] : []}
                    >
                      {onPhone && !rail.statusHidden && statusLineOf({ layout: rowLayout, onLayout: onRowLayout, face: statusRowFace })}
                      <OwnedPromptBox
                        {...box}
                        owner={sessionId}
                        paths={framePastes}
                        pasteInto={pasteSlot}
                        card={wait === undefined ? false : wait.kind === 'goal' || wait.kind === 'form' ? true : 'answer'}
                        running={engine?.state === 'running' || (shells[sessionId]?.length ?? 0) > 0}
                        stopping={askedStop.over(sessionId, turnOf(sessionId)).turn === 'stopping'}
                        {...(fallbacks.includes(sessionId) ? { instead: { label: 'Move back', off: (() => {
                          const status = fallbackStates.find((item) => item.sessionId === sessionId)?.status;
                          return status === 'busy' ? 'The CLI works. Move back when it is idle.' : status === 'waiting' ? 'The CLI waits for you. Move back when it is idle.' : null;
                        })(), run: () => post({ type: 'fallback-back', id: ++calls.current, sessionId }) } } : {})}
                        sendOff={reconnecting && outbox === null ? 'Reconnecting' : null}
                        readOnly={!sessionsReady && engine === undefined && !sessions.has(sessionId) ? 'Send is off while the Session opens' : !showsKind('send-prompt') ? `Send is off: ${devices.state.remote?.device.name ?? 'the other PC'} does not share Control with this Device.` : fallbacks.includes(sessionId) ? 'The Session runs in the terminal pane.' : lockedBy !== undefined ? `Send is off while ${programName(lockedBy)} has this Session open` : cannotResume !== null ? 'This imported Session cannot resume here.' : sessions.get(sessionId)?.incognito === true && engine?.state === 'stopped' ? 'This incognito Session is over.' : null}
                        incognito={sessions.get(sessionId)?.incognito === true}
                        onSend={(draft) => {
                          const answer = wait === undefined || holdsPrompt(wait.id) ? undefined : cardHandlers.current?.text;
                          if (answer === undefined) box.onSend(draft);
                          else if (!routed(draft)) answer(draftText(draft.parts));
                        }}
                        onSendNow={(draft) => post({ type: 'send-now', tab: activeTab.id, draft })}
                        onTakeBack={(queues[sessionId]?.length ?? 0) > 0 ? () => {
                          saveDrafts();
                          askQueue(sessionId, queueGone(...(queues[sessionId] ?? []).map((row) => row.uuid)));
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
                      incognito={sessions.get(sessionId)?.incognito === true}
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
                    {onPhone && factsMissing && <ScreenWait most={factsWaitMs} />}
                    {(shells[sessionId] ?? []).map((row) => (
                      <Shell key={row.id} row={{ kind: 'shell', ...row }} running />
                    ))}
                    <QueueRows
                      rows={lockedBy === undefined ? [...queueShown(queues[sessionId] ?? [], askedQueue.over(sessionId, queueOf(queues[sessionId] ?? []))), ...queuedIn(sends, sessionId)] : []}
                      waitsFor={states[sessionId]?.limitWait ?? null}
                      commands={menuCommands}
                      onEdit={(uuid) => {
                        saveDrafts();
                        askQueue(sessionId, queueGone(uuid));
                        post({ type: 'queue-edit', sessionId, uuid });
                      }}
                      onSendNow={(uuid) => {
                        askQueue(sessionId, queueSent(uuid));
                        post({ type: 'queue-send-now', sessionId, uuid });
                      }}
                      onRemove={(uuid) => {
                        askQueue(sessionId, queueGone(uuid));
                        post({ type: 'queue-remove', uuid });
                        askHistory();
                      }}
                      onMove={(order) => {
                        askQueue(sessionId, { order: order.join(' ') });
                        post({ type: 'queue-move', sessionId, order });
                      }}
                    />
                    </>, header: <><IncognitoChip on={known.sessions.get(sessionId)?.incognito} /><ChatHeaderItems extensions={extensions} sessionId={sessionId} /></>, headerEnd: showsKind('terminal-new') && known.sessions.get(sessionId)?.incognito !== true && (
                      <button type="button" aria-label="Terminal" title={paneOpen ? 'Hide the terminal pane' : 'Open the terminal pane (Ctrl+`)'} aria-pressed={paneOpen} onClick={() => (paneOpen ? hideTerminals() : openTerminals())} className="grid size-7 flex-none place-items-center rounded-[3px] text-faint hover:bg-hover hover:text-text aria-pressed:bg-raised aria-pressed:text-text">
                        <Icon name="term" className="size-3.5" />
                      </button>
                    ), cover: focused && stopAsk === sessionId && engine?.state === 'running' && (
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
                  arriving={onPhone && jump?.sessionId === sessionId}
                  renderers={extensions.chatRenderers}
                  turnEnds={extensions.turnEndItems}
                  {...(extensions.commands.some((command) => command.name === turnDiff) ? { onTurnDiff: chatHandlers.turnDiff } : {})}
                  {...(extensions.commands.some((command) => command.name === gitOpenSession) ? { onBranch: chatHandlers.branch } : {})}
                  onRewind={known.sessions.get(sessionId)?.incognito === true ? undefined : chatHandlers.rewind}
                  {...(extensions.modules.some((item) => item.id === 'session-rail.tasks') ? { onTasks: taskHandlers } : {})}
                  {...(states[sessionId]?.needs?.kind === 'error' || states[sessionId]?.needs?.kind === 'cut-off' ? { onMarkRead: chatHandlers.markRead } : {})}
                  {...(states[sessionId]?.needs?.kind === 'error' || states[sessionId]?.completed === true ? { onTryAgain: chatHandlers.tryAgain } : {})}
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
                  note={chatNote}
                  footer={chatSlots.footer}
                  replies={replies}
                  tail={chatSlots.tail}
                  sends={sends.length === 0 ? noSends : sendsIn(sends, activeTab.id, sessionId)}
                  onSent={chatHandlers.sent}
                  queued={queuedSend}
                  away={reconnecting}
                  notices={notices[sessionId] ?? noNotices}
                  onNotice={chatHandlers.notice}
                  onOpenSession={chatHandlers.openSession}
                  onSessionMenu={chatHandlers.sessionMenu}
                  onFork={known.sessions.get(sessionId)?.incognito === true ? undefined : chatHandlers.fork}
                  compact={fallbacks.includes(sessionId)}
                  strip={chatHandlers.strip}
                  name={tabLabel(activeTab).name}
                  headerItems={chatSlots.header}
                  headerEnd={chatSlots.headerEnd}
                  onShown={chatHandlers.shown}
                />
                </ChatParts>
              ) : (
                null
              ))
            }
            {...railProps}
          />
        )}</MainSwitch>;
            }}
          />
        )}
      </Window>
      </LogoUpdateProvider>
      </StartedContext>
      </DevicesProvider>
      {zoomBadge}
      {outbox === null ? reconnecting && <LinkLine text="Reconnecting" /> : lineView !== 'up' && !onPhone && <LinkLine text={lineText(lineView, homeName(), outbox.prompts())} atOnce />}
      {settings.screenFacts && <ScreenFacts build={String(builds.builds.find((build) => build.current)?.number ?? 'unknown')} />}
      {menu !== null && menuOf(menu).length > 0 && <SessionMenu title={menuTitle(menu)} groups={shownItems(menuOf(menu))} at={menu.at} onClose={() => setMenu(null)} />}
      <LargeViewHost zoomSpeed={settings.pictureZoomSpeed} />
      {pathMenu !== null && <SessionMenu title={lastPart(pathMenu.path)} groups={shownItems(pathItems(pathMenu))} at={pathMenu.at} onClose={() => setPathMenu(null)} />}
      {definitions.view}
      <ExtensionMenu />
      <BarMenu />
      {fileView !== null && (
        <FileView
          file={fileView}
          onAttach={() => {
            post({ type: 'attach-mention', sessionId: fileView.sessionId, path: fileView.path });
            setFileView(null);
          }}
          folder={fileView.menu.folder}
          onSave={() => void saveChatFile(fileView.sessionId, fileView.path).then((error) => error !== null && notice(fileView.sessionId, error))}
          onOpen={
            opensHere()
              ? () => {
                  setFileView(null);
                  runPath('open', fileView.path, fileView.line);
                }
              : null
          }
          onNone={() => {
            setFileView(null);
            if (opensHere()) runPath('open', fileView.path, null);
            else setFileMenu(fileView.menu);
          }}
          onClose={() => setFileView(null)}
        />
      )}
      {fileMenu !== null && (
        <SessionMenu
          title={lastPart(fileMenu.path)}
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
              if (shell?.saveImage === undefined || isNetworkPath(file)) return saveFile(previewUrl(file), file), null;
              await shell.saveImage(file);
              return null;
            },
            saveFile: saveChatFile,
            open: (file) => pathAction('open', file, null),
            editor: (file, line) => pathAction('open-in-editor', file, line),
            attach: (id, file) => post({ type: 'attach-mention', sessionId: id, path: file }),
            copy: copyText,
            copyFile: (file) => bridge()?.copyFile?.(file) ?? Promise.resolve('Copy needs the Harness window.'),
            show: (file) => pathAction('show-in-explorer', file, null),
          }, showsKind('path-action') ? null : (awayFrom(devices.state) ?? 'the other PC'), opensHere()))}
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
                if (preset === null) resolve({ error: 'The window was not saved. Try again.' });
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
      {arranging !== null && <ArrangeSheet at={arranging} extensions={extensions} status={statusLayout} sizes={settings.moduleSizes} rows={settings.statusLineRows} tree={railTree} panel={onPhone ? 'Session panel' : 'Session rail'} first={phoneOwns ? firstOrderOf(storageOf('localStorage')?.getItem(phoneOrderKey) ?? null) : null} onStatus={onStatusLayout} onRows={onStatusRows} onTree={saveRailTree} onClose={() => setArranging(null)} />}
      {renaming?.dialog === true && <RenameSheet title="Rename Session" label="Session name" name={renamingName} onDone={(name) => finishRename(renaming.sessionId, name)} />}
      {namingGroup !== null && (
        <RenameSheet
          title="New group"
          label="Group name"
          name=""
          action="Create"
          onDone={(name) => {
            setNamingGroup(null);
            if (name !== null) runGroup({ do: 'new', id: newGroupId(), name, ...namingGroup });
          }}
        />
      )}
      {renamingGroup !== null && onPhone && <RenameSheet title="Rename group" label="Group name" name={projectGroups.find((group) => group.id === renamingGroup)?.name ?? newGroupName} onDone={(name) => renameGroup(renamingGroup, name)} />}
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
      {deleting !== null && <DeleteConfirm plan={deleting.plan} count={deleting.sessionIds.length} name={deleting.sessionIds.length === 1 ? (known.sessions.get(deleting.sessionIds[0] ?? '')?.name ?? null) : null} device={deletingPeer === undefined ? null : deviceName.current(deletingPeer)} onConfirm={() => (goneOnPhone(deleting.sessionIds), setDeleting({ ...deleting, sent: true }), post({ type: 'delete-run', id: deleting.id, sessionIds: deleting.sessionIds }))} onClose={() => setDeleting(null)} />}
      {rewindMenu !== null && (
        <RewindMenu
          key={`${rewindMenu.sessionId}:${rewindMenu.at ?? ''}`}
          targets={rewindTargets?.sessionId === rewindMenu.sessionId ? rewindTargets.targets : null}
          folder={sessions.get(rewindMenu.sessionId)?.folder ?? null}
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
      {manyMenu !== null && <SessionMenu label="Menu of the selected Sessions" groups={shownItems(manyItems(manyMenu.sessionIds))} at={manyMenu.at} onClose={() => setManyMenu(null)} />}
      {projectMenu !== null && <SessionMenu label="Project menu" title={projectNameOf(projectMenu.project)} groups={shownItems(projectMenuGroups(projectMenu.project))} at={projectMenu.at} onClose={() => setProjectMenu(null)} />}
      {merging !== null && <MergeDialog places={peers.devices?.places(merging) ?? []} projects={projects} onMerge={(path) => (peers.devices?.places(merging) ?? []).forEach((place) => post({ type: 'project-join', device: place.device.id, project: place.path, to: 'with', path }))} onClose={() => setMerging(null)} />}
      {newMenu !== null && <SessionMenu label="New Tab menu" groups={shownItems(newMenuGroups())} at={newMenu} onClose={() => setNewMenu(null)} />}
      {endingIncognito !== null && known.sessions.get(endingIncognito)?.incognito === true && (
        <EndIncognitoDialog
          busy={known.states[endingIncognito]?.busy === true}
          onEnd={() => {
            post({ type: 'incognito-end', sessionId: endingIncognito });
            setEndingIncognito(null);
          }}
          onClose={() => setEndingIncognito(null)}
        />
      )}
      {groupMenu !== null && <SessionMenu label="Group menu" title={projectGroups.find((group) => group.id === groupMenu.group)?.name} groups={groupMenuOf(groupMenu.group)} at={groupMenu.at} onClose={() => setGroupMenu(null)} />}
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
      {info !== null && infoSession !== undefined && <SessionInfo session={infoSession} now={now} words={infoWords?.sessionId === info ? infoWords.words : null} size={infoSize?.sessionId === info && infoSize.size !== null ? (infoSize.size === 'unknown' ? 'unknown' : formatSize(infoSize.size)) : null} marks={known.marks.sessions[info]} starter={starters.get(info) ?? null} onOpen={(id) => (setInfo(null), void openKnown(id, undefined, undefined))} onClose={() => setInfo(null)} />}
    </KeyMap>
    </GlyphWaterLook>
    </PanelGoContext>
    </SnippetContext>
    </BarChoicesContext>
    </SpellCheck>
    </CompactContext>
    </AdminRightsContext>
    </ModelChipsContext>
    </ListSortsContext>
    </LiveLooks>
  );
}
