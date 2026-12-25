import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { RenameField } from './RenameField.tsx';
import type { ProjectGroupAction } from '@harness/protocol';
import { showsRunning, type AdminView, type Elsewhere, type KeepGoingView, type ListedSession, type MarksView, type ProjectGroup, type ProjectView, type SessionMarks, type SessionState } from '@harness/protocol/sessions';
import { defaultSettings, flairOn, type PageSettings } from '@harness/protocol/settings';
import { ago, day, fullTime, stamp } from '@harness/protocol/when';
import { programName } from './ElsewhereBanner.tsx';
import { GroupHeader } from './GroupHeader.tsx';
import { Icon } from './icons.tsx';
import { AdminMark } from './AdminRights.tsx';
import { IncognitoMark } from './Incognito.tsx';
import { KeepGoingMark } from './KeepGoingMark.tsx';
import { KeepWarmMark } from './KeepWarmMark.tsx';
import { AgentMark, MutedMark, useStarter } from './StartedMark.tsx';
import type { KeepWarmView } from '@harness/protocol/keep-warm';
import { KeyHint, useKeyPart } from './keys.tsx';
import { isLive, StateDot } from './StateDot.tsx';
import { compareSessions, deviceSections, dropOrder, filterByState, filterSessions, filterWords, foldAll, originNames, projectName, projectSections, rowName, stateKinds, twinFolders, wordRanges, type ProjectSections, type SessionKeys } from './sidebarView.ts';
import { DeviceIcon } from './devices/icons.tsx';
import { ListBar, type ListNote } from './ListBar.tsx';
import { StillList, type Point } from './StillList.tsx';
import { EdgeNote, type Urgent } from './EdgeNote.tsx';
import { deviceRank, offWhy, type PeerPlace, type RowDevice, type SidebarDevices } from './devices/sidebar.ts';
import { useActiveRow } from './activeRow.ts';
import { Wait } from './Wait.tsx';
import { rowDragEnded, rowDragStarted } from './TabStrip.tsx';
import { holding as keysHeld } from './typeAhead.ts';

export type SidebarView = Pick<PageSettings, 'grouping' | 'sessionSort' | 'projectSort' | 'flairs' | 'sessionsPerProject' | 'showArchived' | 'filterMode' | 'filterActive' | 'filterUnread'>;

const defaultView: SidebarView = defaultSettings;

const noMarks: MarksView = { sessions: {}, projects: {} };

const noKeepGoing: Readonly<Record<string, KeepGoingView>> = {};

const noKeepWarm: Readonly<Record<string, KeepWarmView>> = {};

const noAdmin: Readonly<Record<string, AdminView>> = {};

const noElsewhere: Readonly<Record<string, Elsewhere>> = {};

const noMark: SessionMarks = { pinned: false, unimportant: false, archived: false };

type FlairView = { name: string; text: string };

const lastPart = (folder: string): string => folder.split(/[\\/]/).filter(Boolean).at(-1) ?? folder;

function flairsOf(session: ListedSession, view: SidebarView, flat: boolean, archived: boolean, device: string | null): FlairView[] {
  const on = (flair: Parameters<typeof flairOn>[1]): boolean => flairOn(view, flair);
  return [
    ...(on('worktree') && session.worktree !== null ? [{ name: 'worktree', text: lastPart(session.worktree) }] : []),
    ...(on('origin') && session.origin !== 'harness' ? [{ name: 'origin', text: originNames[session.origin] }] : []),
    ...((on('project') && flat) || archived ? [{ name: 'project', text: session.project?.name ?? 'No Project' }] : []),
    ...(on('device') && device !== '' && (device ?? session.device) !== null ? [{ name: 'device', text: device ?? session.device ?? '' }] : []),
    ...(on('created') && session.created !== null ? [{ name: 'created', text: day(session.created) }] : []),
    ...(on('imported') && session.imported != null ? [{ name: 'imported', text: 'Imported' }] : []),
  ];
}

function marked(name: string, text: string): ReactNode {
  const ranges = wordRanges(name, filterWords(text));
  if (ranges.length === 0) return name;
  return (
    <>
      {ranges.map(([from, to], index) => (
        <Fragment key={from}>
          {name.slice(ranges[index - 1]?.[1] ?? 0, from)}
          <mark className="match">{name.slice(from, to)}</mark>
        </Fragment>
      ))}
      {name.slice(ranges.at(-1)?.[1])}
    </>
  );
}

export const formatAgo = (time: number, now: number): string => ago(time, now);

type Props = {
  sessions: readonly ListedSession[];
  states: Readonly<Record<string, SessionState>>;
  held: ReadonlyMap<string, string>;
  activeSessionId: string | null;
  projectViews: Readonly<Record<string, ProjectView>>;
  now: number;
  onOpen(sessionId: string, newTab: boolean): void;
  onProjectView(project: string, change: Partial<Omit<ProjectView, 'position'>>): void;
  onLeave(): void;
  onMarkRead?(sessionId: string): void;
  editing?: string | null;
  onEdit?(sessionId: string): void;
  onRename?(sessionId: string, name: string | null): void;
  onMenu(sessionId: string, at: { x: number; y: number }): void;
  onManyMenu?(sessionIds: string[], at: { x: number; y: number }): void;
  onDelete?: ((sessionIds: string[]) => void) | undefined;
  onArchive?(sessionIds: string[]): void;
  onType?(): void;
  menuOf?: string | null;
  note?: ListNote | null;
  onNoteGone?(): void;
  view?: SidebarView;
  onProjectOrder?(projects: string[]): void;
  marks?: MarksView;
  onPinOrder?(sessionIds: string[]): void;
  onMoveDrop?(sessionId: string, folder: string): void;
  onProjectMenu?(project: string, at: { x: number; y: number }): void;
  onNewSessionHere?(project: string): void;
  onNewSessionOn?(device: string, project: string): void;
  inTerminal?: ReadonlySet<string>;
  elsewhere?: Readonly<Record<string, Elsewhere>>;
  keepGoing?: Readonly<Record<string, KeepGoingView>>;
  admin?: Readonly<Record<string, AdminView>>;
  keepWarm?: Readonly<Record<string, KeepWarmView>>;
  loading?: boolean;
  filter?: string;
  onSearch?: ((text: string) => void) | undefined;
  onFilterOff?(): void;
  groups?: readonly ProjectGroup[];
  onGroup?(action: ProjectGroupAction): void;
  onGroupMenu?(group: string, at: { x: number; y: number }): void;
  renamingGroup?: string | null;
  onGroupRenamed?(group: string, name: string | null): void;
  devices?: SidebarDevices;
};

type Group = { path: string; name: string; near?: string; gone?: boolean; sessions: ListedSession[]; newest: number; flat: boolean; device?: RowDevice };

export const nestKey = (sessionId: string): string => `nest:${sessionId}`;

function nestLabel(members: readonly ListedSession[]): string {
  const forks = members.filter((member) => member.link?.kind === 'fork').length;
  const children = members.length - forks;
  return [...(forks === 0 ? [] : [forks === 1 ? '1 Fork' : `${forks} Forks`]), ...(children === 0 ? [] : [children === 1 ? '1 child Session' : `${children} child Sessions`])].join(', ');
}

const noGroupingKey = 'grouping:none';

export function familiesOf(sessions: readonly ListedSession[]): Map<string, ListedSession[]> {
  const byId = new Map(sessions.map((session) => [session.sessionId, session]));
  const rootOf = (session: ListedSession): ListedSession => {
    let current = session;
    const seen = new Set([session.sessionId]);
    for (;;) {
      const link = current.link;
      const next = link === null ? undefined : byId.get(link.kind === 'fork' ? link.source : link.parent);
      if (next === undefined || seen.has(next.sessionId)) return current;
      seen.add(next.sessionId);
      current = next;
    }
  };
  const families = new Map<string, ListedSession[]>();
  for (const session of sessions) {
    const root = rootOf(session);
    const members = families.get(root.sessionId) ?? [];
    if (root !== session) members.push(session);
    families.set(root.sessionId, members);
  }
  return families;
}

type Module = {
  key: string;
  name: string;
  near?: string;
  gone?: boolean;
  path: string | null;
  count: number;
  rows: ListedSession[];
  fold: ListedSession[];
  hidden: number;
  less: boolean;
  dim: boolean;
  flat: boolean;
  open?: boolean;
  urgent?: SessionState | undefined;
  waits?: Waits | undefined;
  pinnedProject: boolean;
  device?: RowDevice;
  remote?: readonly PeerPlace[];
  hover?: string;
};

type StableKey = { activity: number | null; length: number; viewed: number | null; running: boolean };

const holdMs = 10_000;

const openingMs = 1500;

function useStableKeys(sessions: readonly ListedSession[], states: Props['states'], inMenu: boolean) {
  const keys = useRef(new Map<string, StableKey>());
  const kept = useRef<ReadonlyMap<string, StableKey> | null>(null);
  const [, renew] = useReducer((count: number) => count + 1, 0);
  const moved = useRef(0);
  const timer = useRef<number | undefined>(undefined);
  const point = useRef<Point | null>(null);
  const release = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    point.current = null;
    if (kept.current !== null) renew();
  }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const hold = useCallback(() => {
    moved.current = performance.now();
    const wait = (): void => {
      const rest = moved.current + holdMs - performance.now();
      if (rest <= 0) release();
      else timer.current = window.setTimeout(wait, rest);
    };
    if (timer.current === undefined) wait();
  }, [release]);
  const onPointerMove = useCallback(
    (event: { pointerType: string; clientX: number; clientY: number }) => {
      if (event.pointerType === 'touch') return;
      point.current = { x: event.clientX, y: event.clientY };
      hold();
    },
    [hold],
  );
  const holding = timer.current !== undefined || inMenu;
  if (!holding) kept.current = null;
  else kept.current ??= new Map(keys.current);
  for (const session of sessions) {
    const state = states[session.sessionId];
    const running = state?.state === 'running';
    const viewed = state?.lastViewed ?? null;
    const known = keys.current.get(session.sessionId);
    if (known !== undefined && known.running === running && known.viewed === viewed) continue;
    const last = session.lastActivity ?? session.created;
    const turned = known === undefined || known.running !== running;
    keys.current.set(session.sessionId, { activity: !turned ? known.activity : running && known !== undefined ? Math.max(last ?? 0, Date.now()) : last, length: turned ? session.length : known.length, viewed, running });
  }
  const keyOf = (session: ListedSession): StableKey | undefined => kept.current?.get(session.sessionId) ?? keys.current.get(session.sessionId);
  const stable: SessionKeys = { activity: (session) => keyOf(session)?.activity ?? null, length: (session) => keyOf(session)?.length ?? 0, viewed: (session) => keyOf(session)?.viewed ?? null };
  return { stable, holding, point, holdKeys: hold, holdOrder: { onPointerMove, onPointerLeave: release } };
}

const ownDevice: RowDevice = { id: 'self', name: 'This Device', icon: 'desktop', color: '', kind: 'pc', online: true, self: true };

export const deviceModuleKey = (device: string): string => `device:${device}`;

export function groupsOf(sessions: readonly ListedSession[], view: SidebarView, projectViews: Props['projectViews'], projectGroups: readonly ProjectGroup[], marks: MarksView, devices: SidebarDevices | undefined, activity: SessionKeys['activity'] = (session) => session.lastActivity ?? session.created): ProjectSections<Group> {
  if (view.grouping === 'device') {
    const sections = deviceSections(sessions, (session) => devices?.of(session.sessionId)?.id ?? null, devices?.self ?? ownDevice, devices?.others ?? []);
    return { pinned: [], groups: [], rest: sections.map(({ device, sessions: members }) => ({ path: deviceModuleKey(device.id), name: device.name, sessions: members, newest: 0, flat: false, device })) };
  }
  if (view.grouping === 'none') return { pinned: [], groups: [], rest: [{ path: '', name: 'All Sessions', sessions: [...sessions], newest: 0, flat: true }] };
  const groups = new Map<string, Group>();
  for (const session of sessions) {
    const path = session.project?.path ?? '';
    const group = groups.get(path) ?? { path, name: projectName(session), sessions: [], newest: 0, flat: false };
    group.sessions.push(session);
    group.newest = Math.max(group.newest, activity(session) ?? 0);
    if (session.project?.folderGone === true) group.gone = true;
    groups.set(path, group);
  }
  for (const [path, near] of twinFolders([...groups.values()])) {
    const group = groups.get(path);
    if (group !== undefined && path !== '') group.near = near;
  }
  return projectSections([...groups.values()], view.projectSort, projectViews, projectGroups, marks.projects);
}

export const urgentOf = (sessions: readonly ListedSession[], states: Props['states']): SessionState | undefined => {
  const live = sessions.map((session) => states[session.sessionId]).filter((state) => isLive(state));
  return live.find((state) => state?.state === 'needs-you') ?? live.find((state) => showsRunning(state)) ?? live[0];
};

type Waits = { kind: Urgent; count: number };

const freshMs = 24 * 60 * 60 * 1000;

const waitOf = (session: ListedSession, state: SessionState | undefined, now: number): Urgent | undefined => (state?.state === 'needs-you' ? 'needs' : state?.unread === true && !showsRunning(state) && now - (session.lastActivity ?? 0) < freshMs ? 'unread' : undefined);

function waitsOf(sessions: readonly ListedSession[], states: Props['states'], now: number): Waits | undefined {
  const kinds = sessions.map((session) => waitOf(session, states[session.sessionId], now));
  const kind = kinds.includes('needs') ? 'needs' : 'unread';
  const count = kinds.filter((item) => item === kind).length;
  return count === 0 ? undefined : { kind, count };
}

function Divider({ label, drop, over, onOver, onLeave, onDrop }: { label: string; drop: boolean; over: boolean; onOver(): void; onLeave(): void; onDrop(): void }) {
  return (
    <div
      data-testid="project-divider"
      onDragOver={(event) => {
        if (!drop) return;
        event.preventDefault();
        onOver();
      }}
      onDragLeave={onLeave}
      onDrop={(event) => {
        if (!drop) return;
        event.preventDefault();
        onDrop();
      }}
      className={`flex h-5 flex-none items-center gap-2 px-1 font-mono text-xs tracking-[0.06em] uppercase ${over ? 'text-acc' : 'text-faint'}`}
    >
      <span>{label}</span>
      <span className={`h-px flex-1 ${over ? 'bg-acc' : 'bg-line2'}`} />
    </div>
  );
}

const stuck = 'stuck-head sticky top-0 z-[2] -mx-1.5 px-1.5';

function Header({ name, near, gone = false, urgent, title, hover = title, count, open, dim, pinned = false, pointed = false, icon, note, onClick, onContextMenu, onNew, newLabel = 'New Session here', drag }: { name: ReactNode; near?: string | undefined; gone?: boolean | undefined; urgent?: SessionState | undefined; title?: string; hover?: string; count: number; open: boolean; dim: boolean; pinned?: boolean; pointed?: boolean; icon?: ReactNode; note?: ReactNode; onClick: ((all: boolean) => void) | null; onContextMenu?(at: { x: number; y: number }): void; onNew?(): void; newLabel?: string; drag?: { start(): void; end(): void } }) {
  return (
    <div data-head className={`flex items-center ${open ? stuck : ''}`}>
      <button
        type="button"
        tabIndex={-1}
        draggable={drag !== undefined}
        aria-expanded={onClick === null ? undefined : open}
        onDragStart={(event) => {
          event.dataTransfer.setData('text/plain', title ?? '');
          drag?.start();
        }}
        onDragEnd={() => drag?.end()}
        onMouseDown={(event) => {
          if (event.button === 2) event.preventDefault();
        }}
        onClick={(event) => onClick?.(event.altKey)}
        onContextMenu={(event) => {
          if (onContextMenu === undefined) return;
          event.preventDefault();
          onContextMenu({ x: event.clientX, y: event.clientY });
        }}
        className={`module-head flex h-[34px] min-w-0 flex-1 items-center gap-[9px] px-0.5 text-left ${pointed ? 'rounded-[3px] bg-hover' : ''}`}
      >
        {icon ?? (
          <span className={`grid size-[22px] flex-none place-items-center rounded-[3px] ${gone ? 'border border-dashed border-line2 text-faint' : 'bg-tint text-acc'}`}>
            <Icon name="folder" className="size-3" />
          </span>
        )}
        <span title={hover} className={`head-name min-w-0 flex-1 truncate ${dim ? 'text-faint' : open ? '' : 'text-muted'}`}>
          {name}
          {near !== undefined && <span className="ml-2 font-mono text-xs text-faint">{near}</span>}
        </span>
        {urgent !== undefined && <StateDot state={urgent} tasks={false} />}
        {note}
        {pinned && (
          <span data-testid="project-pin" title="Pinned Project" className="flex-none text-acc">
            <Icon name="pin" className="size-3" />
          </span>
        )}
        <span data-testid="project-count" className="flex-none font-mono text-xs text-faint">
          {count}
        </span>
        <span className={`flex-none text-faint ${onClick === null ? 'invisible' : open ? '' : '-rotate-90'}`}>
          <Icon name="down" className="size-[13px]" />
        </span>
      </button>
      {onNew !== undefined && (
        <button type="button" tabIndex={-1} aria-label={newLabel} title={newLabel} onClick={onNew} className="ml-1 grid size-[22px] flex-none place-items-center rounded-[3px] text-faint hover:bg-hover hover:text-text">
          <Icon name="plus" className="size-[13px]" />
        </button>
      )}
    </div>
  );
}

function DeviceNote({ device }: { device: RowDevice }) {
  if (device.self) return <span className="flex-none font-mono text-xs text-faint">this Device</span>;
  return device.online ? null : <span className="flex-none font-mono text-xs text-faint">offline</span>;
}

const noTerminal: ReadonlySet<string> = new Set();

const noPicks: ReadonlySet<string> = new Set();

const noChosen: string[] = [];

const rowAt = (target: EventTarget): string | null => (target instanceof Element ? (target.closest('[data-session]')?.getAttribute('data-session') ?? null) : null);

const noGroups: readonly ProjectGroup[] = [];

type RowActions = { open(sessionId: string, newTab: boolean): void; pick(sessionId: string): void; menu(sessionId: string, at: { x: number; y: number }): void; rename(sessionId: string, name: string | null): void; dragPin(sessionId: string | null): void; dropPin(sessionId: string): void; dragSession(session: ListedSession | null): void; press(): void };

type RowProps = {
  session: ListedSession;
  state: SessionState | undefined;
  view: SidebarView;
  now: number;
  active: boolean;
  otherTab: boolean;
  selected: boolean;
  picked: boolean;
  editing: boolean;
  terminal: boolean;
  lock: string | null;
  flat: boolean;
  archived: boolean;
  dim: boolean;
  pin: boolean;
  pinDrag: boolean;
  inNest: boolean;
  mark: string;
  keepGoing: KeepGoingView | undefined;
  admin: AdminView | undefined;
  keepWarm: KeepWarmView | undefined;
  muted: boolean;
  actions: RowActions;
  device: RowDevice | null;
  remote: boolean;
  deviceName: string | null;
  waits: Urgent | undefined;
};

const SessionRow = memo(function SessionRow({ session, state, view, now, active, otherTab, selected, picked, editing, terminal, lock, flat, archived, dim, pin, pinDrag, inNest, mark, keepGoing, admin, keepWarm, muted, actions, device, remote, deviceName, waits }: RowProps) {
  const starter = useStarter(session.sessionId);
  const flairs = flairsOf(session, view, flat, archived, deviceName);
  const offline = remote && device !== null && !device.online;
  const limit = state?.limitWait === undefined ? [] : [`Waits for the ${state.limitName ?? 'Limit'}, which resets at ${stamp(state.limitWait)}`];
  const facts = [...limit, ...flairs.filter((flair) => flair.name !== 'device' || !remote).map((flair) => flair.text)];
  const hint = `${session.longName ?? rowName(session)}${remote && device !== null ? ` · on ${device.name}${offline ? ' · offline' : ''}` : ''}${facts.length === 0 ? '' : `\n${facts.join(' · ')}`}${starter === null ? '' : `\n${starter.text}`}`;
  const flairView = (flair: FlairView): ReactNode => (
    <span key={flair.name} data-testid={`flair-${flair.name}`} title={flair.text} className={`flair flair-${flair.name}`}>
      <span>{flair.text}</span>
    </span>
  );
  return (
    <div
      role="option"
      aria-selected={selected || picked}
      data-session={session.sessionId}
      data-remote={remote || undefined}
      data-urgent={active ? undefined : waits}
      title={editing ? undefined : hint}
      draggable={!editing}
      onDragStart={(event) => {
        event.dataTransfer.setData('application/x-harness-session', session.sessionId);
        if (pin) actions.dragPin(session.sessionId);
        actions.dragSession(session);
      }}
      onDragEnd={() => {
        actions.dragPin(null);
        actions.dragSession(null);
      }}
      onDragOver={(event) => {
        if (pinDrag) event.preventDefault();
      }}
      onDrop={(event) => {
        if (!pin) return;
        event.preventDefault();
        event.stopPropagation();
        actions.dropPin(session.sessionId);
        actions.dragPin(null);
      }}
      onMouseDown={(event) => {
        if (event.button === 1 || event.button === 2 || event.shiftKey) event.preventDefault();
        if (!event.shiftKey) actions.press();
      }}
      onClick={(event) => (event.shiftKey ? actions.pick(session.sessionId) : actions.open(session.sessionId, event.ctrlKey))}
      onContextMenu={(event) => {
        event.preventDefault();
        actions.menu(session.sessionId, { x: event.clientX, y: event.clientY });
      }}
      onAuxClick={(event) => {
        if (event.button === 1) actions.open(session.sessionId, true);
      }}
      className={`flex h-[30px] scroll-mt-9 scroll-mb-6 cursor-default items-center gap-2.5 rounded-[3px] border [&>.dot]:mr-[5px] ${inNest ? 'pr-[9px] pl-[31px]' : 'px-[9px]'} ${active ? `edge shadow-[var(--glow-row)] ${picked ? 'edge-picked' : ''} ${selected ? 'outline outline-1 outline-offset-1 outline-faint' : ''}` : selected ? 'border-faint' : `border-transparent ${picked ? '' : 'hover:bg-hover'}`} ${picked ? 'bg-tint' : selected ? 'bg-hover' : ''} ${isLive(state) || active ? 'text-text' : dim ? 'text-faint' : 'text-muted'}`}
    >
      {inNest && (
        <span data-testid="nest-arrow" className="-ml-[22px] w-[11px] flex-none text-faint">
          <Icon name="nest" className="size-[11px]" />
        </span>
      )}
      <StateDot state={state} />
      {terminal && (
        <span data-testid="terminal-icon" title="Runs in the terminal" className="flex-none text-faint">
          <Icon name="term" className="size-3" />
        </span>
      )}
      {lock !== null && (
        <span data-testid="lock-icon" title={lock} className="flex-none text-faint">
          <Icon name="lock" className="size-3" />
        </span>
      )}
      {device !== null && <DeviceIcon icon={device.icon} color={device.color} kind={device.kind} seed={device.id} size={13} offline={offline} label={offline ? `${device.name}, offline` : device.name} />}
      {starter !== null && <AgentMark starter={starter} />}
      <IncognitoMark on={session.incognito} />
      {editing ? (
        <RenameField name={rowName(session)} onDone={(name) => actions.rename(session.sessionId, name)} />
      ) : (
        <span data-testid="row-name" className="min-w-0 flex-[0_1_auto] truncate">
          {marked(rowName(session), mark)}
        </span>
      )}
      <KeepGoingMark view={keepGoing} />
      <AdminMark view={admin} />
      <KeepWarmMark view={keepWarm} />
      <MutedMark on={muted} />
      {!editing && (
        <span className="flair-room">
          <span />
          {flairs.filter((flair) => flair.name !== 'project').map(flairView)}
        </span>
      )}
      {flairs.filter((flair) => flair.name === 'project').map(flairView)}
      {otherTab && (
        <span data-testid="tab-icon" title="Open in another Tab" className="flex-none text-faint">
          <Icon name="tab" className="size-3" />
        </span>
      )}
      {session.lastActivity !== null && flairOn(view, 'activity') && (
        <span data-testid="row-ago" title={`Last activity: ${fullTime(session.lastActivity)}`} className="w-7 flex-none text-right font-mono text-xs text-faint">
          {formatAgo(session.lastActivity, now)}
        </span>
      )}
    </div>
  );
});

export function Sidebar({
  sessions,
  states,
  held,
  activeSessionId,
  projectViews,
  now,
  onOpen,
  onProjectView,
  onLeave,
  onMarkRead,
  onMenu,
  onManyMenu,
  onDelete,
  onArchive = () => {},
  onType,
  menuOf = null,
  note = null,
  onNoteGone = () => {},
  editing = null,
  onEdit = () => {},
  onRename = () => {},
  view: sidebarView = defaultView,
  onProjectOrder = () => {},
  marks = noMarks,
  onPinOrder = () => {},
  onMoveDrop,
  onProjectMenu,
  onNewSessionHere,
  onNewSessionOn,
  inTerminal = noTerminal,
  elsewhere = noElsewhere,
  keepGoing = noKeepGoing,
  admin = noAdmin,
  keepWarm = noKeepWarm,
  loading = false,
  filter = '',
  onSearch,
  onFilterOff,
  groups: projectGroups = noGroups,
  onGroup = () => {},
  onGroupMenu,
  renamingGroup = null,
  onGroupRenamed = () => {},
  devices,
}: Props) {
  const { stable, holding, point, holdKeys, holdOrder } = useStableKeys(sessions, states, menuOf !== null);
  const keys: SessionKeys = { ...stable, device: (session) => deviceRank(devices, session.sessionId) };
  const wanted = filter.trim();
  const stateOn = sidebarView.filterActive || sidebarView.filterUnread;
  const filtering = wanted !== '' || stateOn;
  const sessionMark = sidebarView.filterMode === 'projects' ? '' : wanted;
  const projectMark = sidebarView.filterMode === 'sessions' ? '' : wanted;
  const stuck = useRef<string | null>(null);
  const byText = filterSessions(sessions, filter, sidebarView.filterMode);
  const seen = useRef<{ views: unknown; view: unknown; marks: unknown; filter: string; rows: ReadonlySet<string> } | null>(null);
  const same = seen.current !== null && seen.current.views === projectViews && seen.current.view === sidebarView && seen.current.marks === marks && seen.current.filter === filter;
  const stays = holding && same ? (seen.current?.rows ?? noPicks) : noPicks;
  const passing = filterByState(byText, states, sidebarView.filterActive, sidebarView.filterUnread, null);
  if (!stateOn || activeSessionId === null) stuck.current = null;
  else if (passing.some((session) => session.sessionId === activeSessionId)) stuck.current = activeSessionId;
  else if (stuck.current !== activeSessionId) stuck.current = null;
  const passed = new Set(filterByState(byText, states, sidebarView.filterActive, sidebarView.filterUnread, stuck.current));
  const listed = byText.filter((session) => passed.has(session) || stays.has(session.sessionId));
  const [selected, setSelected] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [dragged, setDragged] = useState<string | null>(null);
  const [draggedPin, setDraggedPin] = useState<string | null>(null);
  const [draggedSession, setDraggedSession] = useState<ListedSession | null>(null);
  const [moveOver, setMoveOver] = useState<string | null>(null);
  const [draggedGroup, setDraggedGroup] = useState<string | null>(null);
  const [dropOver, setDropOver] = useState<string | null>(null);
  const pressed = useRef(false);
  const pressedRow = useRef<string | null>(null);
  const keptRow = useRef<string | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(noPicks);
  const anchor = useRef<string | null>(null);
  const latest = useRef({ held, onOpen, onMenu, onRename, dropPin: (_target: string): void => {}, pick: (_sessionId: string): void => {} });
  const limit = sidebarView.sessionsPerProject === 'all' ? Infinity : sidebarView.sessionsPerProject;
  const compare = compareSessions(sidebarView.sessionSort, keys);
  const markOf = (session: ListedSession): SessionMarks => marks.sessions[session.sessionId] ?? noMark;
  const always = (session: ListedSession): boolean => isLive(states[session.sessionId]) || held.has(session.sessionId) || stays.has(session.sessionId);
  const nested = new Map<string, ListedSession[]>();
  const alwaysFamily = (session: ListedSession): boolean => [session, ...(nested.get(session.sessionId) ?? [])].some(always);
  const nestOpen = (session: ListedSession): boolean => filtering || projectViews[nestKey(session.sessionId)]?.fold === true;
  const nestRows = (session: ListedSession): ListedSession[] => (nested.get(session.sessionId) ?? []).filter((member) => nestOpen(session) || always(member));
  const archived = listed.filter((session) => markOf(session).archived);
  const pinned = listed.filter((session) => markOf(session).pinned && !markOf(session).archived).sort((a, b) => (markOf(a).position ?? Infinity) - (markOf(b).position ?? Infinity) || compare(a, b));
  const rest = listed.filter((session) => !markOf(session).pinned && !markOf(session).archived);
  const sections = groupsOf(rest, sidebarView, projectViews, projectGroups, marks, devices, stable.activity);
  const remoteOf = (session: ListedSession): RowDevice | null => devices?.of(session.sessionId) ?? null;
  const placeFacts = (path: string): Pick<Module, 'remote' | 'hover'> => {
    const places = devices?.places(path) ?? [];
    if (places.length === 0) return {};
    const away = devices?.away(path) === true;
    return { ...(away ? { remote: places } : {}), hover: [...(away ? [] : [path]), ...places.map((place) => `${place.path} on ${place.device.name}`)].join('\n') };
  };
  const toModule = (group: Group): Module => {
    const view = projectViews[group.path] ?? { collapsed: false, more: false };
    const projectMarks = marks.projects[group.path];
    const dimProject = !group.flat && projectMarks?.unimportant === true;
    const open = filtering || group.flat || (dimProject ? view.opened === true : !view.collapsed);
    const families = familiesOf(group.sessions);
    for (const [rootId, members] of families) {
      members.sort(compare);
      nested.set(rootId, members);
    }
    const newest = (session: ListedSession): number | null => {
      const times = [session, ...(families.get(session.sessionId) ?? [])].map(keys.activity).filter((time) => time !== null);
      return times.length === 0 ? null : Math.max(...times);
    };
    const sorted = group.sessions.filter((session) => families.has(session.sessionId)).sort(compareSessions(sidebarView.sessionSort, { ...keys, activity: newest }));
    const important = sorted.filter((session) => !markOf(session).unimportant);
    const unimportant = sorted.filter((session) => markOf(session).unimportant);
    const shown = filtering || view.more || group.flat ? important : important.filter((session, index) => index < limit || alwaysFamily(session));
    return {
      key: `project:${group.path}`,
      name: group.name,
      ...(group.near === undefined ? {} : { near: group.near }),
      ...(group.gone === true ? { gone: true, hover: `This folder is gone:\n${group.path}` } : {}),
      path: group.flat ? null : group.path,
      count: group.sessions.length,
      rows: open ? shown : [],
      fold: open ? unimportant : [],
      hidden: open ? important.length - shown.length : 0,
      less: open && !filtering && !group.flat && view.more && important.length > limit,
      dim: dimProject || (group.device !== undefined && !group.device.online),
      flat: group.flat,
      open,
      urgent: open ? undefined : urgentOf(group.sessions, states),
      waits: open ? undefined : waitsOf(group.sessions, states, now),
      pinnedProject: projectMarks?.pinned === true,
      ...(group.device === undefined ? {} : { device: group.device }),
      ...(group.device !== undefined || group.flat ? {} : placeFacts(group.path)),
    };
  };
  const pinnedProjects = sections.pinned.map(toModule);
  const grouped = sections.groups.map(({ group, projects }) => ({ group, modules: projects.map(toModule) })).filter(({ modules }) => !filtering || modules.length > 0);
  const groupOpen = (group: ProjectGroup): boolean => filtering || !group.folded;
  const restModules = sections.rest.map(toModule).filter((module) => module.count > 0);
  const projectModules: Module[] = [...pinnedProjects, ...grouped.flatMap(({ group, modules }) => (groupOpen(group) ? modules : [])), ...restModules];
  const foldOpen = (module: Module): boolean => filtering || projectViews[module.path ?? noGroupingKey]?.fold === true;
  const foldRows = (module: Module): ListedSession[] => (foldOpen(module) ? module.fold : module.fold.filter(alwaysFamily));
  const pinnedModule: Module[] = pinned.length === 0 ? [] : [{ key: 'pinned', name: 'Pinned', path: null, count: pinned.length, rows: pinned, fold: [], hidden: 0, less: false, dim: false, flat: true, pinnedProject: false }];
  const archivedModule: Module[] =
    sidebarView.showArchived && archived.length > 0
      ? [{ key: 'archived', name: 'Archived', path: null, count: archived.length, rows: [...archived].sort((a, b) => (b.lastActivity ?? 0) - (a.lastActivity ?? 0)), fold: [], hidden: 0, less: false, dim: false, flat: true, pinnedProject: false }]
      : [];
  const modules: Module[] = [...pinnedModule, ...projectModules, ...archivedModule];
  const pathsOf = (list: readonly Module[]): string[] => list.flatMap((module) => (module.path === null ? [] : [module.path]));
  const foldShown = (): void => {
    for (const [path, change] of foldAll(pathsOf([...pinnedProjects, ...grouped.flatMap((item) => item.modules), ...restModules]), projectViews, marks.projects).changes) onProjectView(path, change);
  };
  const placeOf = (path: string): string | null => grouped.find(({ modules }) => modules.some((module) => module.path === path))?.group.id ?? null;
  const listOf = (group: string | null): string[] => (group === null ? pathsOf([...pinnedProjects, ...restModules]) : pathsOf(grouped.find((item) => item.group.id === group)?.modules ?? []));
  const dropProject = (target: string): void => {
    if (dragged === null || dragged === target) return;
    const from = placeOf(dragged);
    const to = placeOf(target);
    const order = dropOrder(listOf(to), dragged, target);
    if (to !== null) return onGroup({ do: 'place', project: dragged, group: to, order });
    if (from !== null) onGroup({ do: 'place', project: dragged, group: null, order: [] });
    onProjectOrder(order);
  };
  const dropLine = (path: string): 'top' | 'bottom' | null => {
    if (dragged === null || dragged === path || dropOver !== `project:${path}`) return null;
    const list = listOf(placeOf(path));
    const from = list.indexOf(dragged);
    return from !== -1 && from < list.indexOf(path) ? 'bottom' : 'top';
  };
  const endDrag = (): void => {
    setDragged(null);
    setDraggedGroup(null);
    setDropOver(null);
  };
  const dragging = dragged !== null || draggedGroup !== null || draggedPin !== null || draggedSession !== null;
  useEffect(() => {
    if (!dragging) return;
    const lost = (event: PointerEvent): void => {
      if (event.buttons !== 0) return;
      endDrag();
      setDraggedPin(null);
      setDraggedSession(null);
      setMoveOver(null);
    };
    window.addEventListener('pointermove', lost, true);
    return () => window.removeEventListener('pointermove', lost, true);
  }, [dragging]);
  const moveFolder = (path: string | null): string | null => {
    if (draggedSession === null || onMoveDrop === undefined || path === null || path === '' || path === (draggedSession.project?.path ?? '')) return null;
    const device = remoteOf(draggedSession);
    if (device !== null) return device.online && device.older !== true ? (devices?.places(path).find((place) => place.device.id === device.id && !place.gone)?.path ?? null) : null;
    return devices?.away(path) === true ? null : path;
  };
  const dropPin = (target: string): void => {
    if (draggedPin === null || draggedPin === target) return;
    const order = pinned.map((session) => session.sessionId);
    const ids = order.filter((id) => id !== draggedPin);
    ids.splice(ids.indexOf(target) + (order.indexOf(draggedPin) < order.indexOf(target) ? 1 : 0), 0, draggedPin);
    onPinOrder(ids);
  };
  const actions = useMemo<RowActions>(
    () => ({
      open: (sessionId, newTab) => latest.current.onOpen(sessionId, newTab),
      pick: (sessionId) => latest.current.pick(sessionId),
      menu: (sessionId, at) => latest.current.onMenu(sessionId, at),
      rename: (sessionId, name) => latest.current.onRename(sessionId, name),
      dragPin: setDraggedPin,
      dropPin: (sessionId) => latest.current.dropPin(sessionId),
      dragSession: (session) => {
        setDraggedSession(session);
        if (session !== null) return rowDragStarted(session.sessionId, latest.current.held.get(session.sessionId));
        setMoveOver(null);
        rowDragEnded();
      },
      press: () => {
        pressed.current = true;
        setTimeout(() => (pressed.current = false));
      },
    }),
    [],
  );
  const rowsOfModule = (module: Module): ListedSession[] => [...module.rows, ...foldRows(module)].flatMap((root) => [root, ...nestRows(root)]);
  const visible = modules.flatMap((module) => rowsOfModule(module).map((row) => row.sessionId));
  if (!holding || !same) seen.current = { views: projectViews, view: sidebarView, marks, filter, rows: new Set(visible) };
  const box = useRef<HTMLDivElement | null>(null);
  const chosen = picked.size === 0 ? noChosen : visible.filter((id) => picked.has(id));
  const many = chosen.length > 1;
  const pickTo = (sessionId: string): void => {
    const start = [anchor.current, selected, activeSessionId].find((id) => id !== null && visible.includes(id)) ?? sessionId;
    anchor.current = start;
    const [from, to] = [visible.indexOf(start), visible.indexOf(sessionId)].sort((a, b) => a - b) as [number, number];
    setPicked(new Set(visible.slice(from, to + 1)));
  };
  const step = (by: number): string | undefined => visible[Math.min(Math.max((selected === null ? -1 : visible.indexOf(selected)) + by, 0), visible.length - 1)];
  const move = (by: number): void => {
    const next = step(by);
    if (next === undefined) return;
    anchor.current = null;
    setPicked(noPicks);
    setSelected(next);
  };
  const extend = (by: number): void => {
    const next = step(by);
    if (next === undefined) return;
    if (!many) anchor.current = selected;
    pickTo(next);
    setSelected(next);
  };
  const openRow = (sessionId: string, newTab: boolean): void => {
    setOpening(sessionId);
    onOpen(sessionId, newTab);
  };
  latest.current = {
    held,
    onOpen: (sessionId, newTab) => {
      anchor.current = sessionId;
      setPicked(noPicks);
      openRow(sessionId, newTab);
    },
    onMenu: (sessionId, at) => {
      if (many && picked.has(sessionId) && onManyMenu !== undefined) return onManyMenu(chosen, at);
      setPicked(noPicks);
      onMenu(sessionId, at);
    },
    onRename,
    dropPin,
    pick: (sessionId) => {
      pickTo(sessionId);
      keptRow.current = sessionId;
      if (document.activeElement === box.current) setSelected(sessionId);
      else box.current?.focus({ preventScroll: true });
    },
  };
  const page = (by: 1 | -1): number => {
    const height = box.current?.closest('[data-testid="sidebar-modules"]')?.getBoundingClientRect().height ?? 0;
    const tops = visible.map((id) => box.current?.querySelector(`[data-session="${id}"]`)?.getBoundingClientRect() ?? null);
    const from = Math.max(0, selected === null ? 0 : visible.indexOf(selected));
    const start = tops[from];
    if (start == null || height === 0) return by;
    let to = from;
    for (let next = tops[to + by]; next != null && Math.abs(next.top - start.top) <= height - start.height; next = tops[to + by]) to += by;
    return to === from ? by : to - from;
  };
  const showRow = (sessionId: string | null): void => {
    if (sessionId !== null) box.current?.querySelector(`[data-session="${sessionId}"]`)?.scrollIntoView?.({ block: 'nearest' });
  };
  useEffect(() => showRow(selected), [selected]);
  useActiveRow(box, activeSessionId, sessions);
  useEffect(() => setOpening(null), [activeSessionId]);
  useEffect(() => {
    if (opening === null) return;
    const timer = setTimeout(() => setOpening(null), openingMs);
    return () => clearTimeout(timer);
  }, [opening]);
  const shrunk = useRef<string | null>(null);
  useLayoutEffect(() => {
    const path = shrunk.current;
    if (path === null || projectViews[path]?.more === true) return;
    shrunk.current = null;
    [...(box.current?.querySelectorAll<HTMLElement>('section[data-path]') ?? [])].find((section) => section.dataset['path'] === path)?.scrollIntoView?.({ block: 'nearest' });
  }, [projectViews]);
  const part = useKeyPart('Sidebar', {
    'sidebar.up': () => move(-1),
    'sidebar.down': () => move(1),
    'sidebar.pickUp': () => extend(-1),
    'sidebar.pickDown': () => extend(1),
    'sidebar.first': () => move(-visible.length),
    'sidebar.last': () => move(visible.length),
    'sidebar.pageUp': () => move(page(-1)),
    'sidebar.pageDown': () => move(page(1)),
    'sidebar.open': () => (selected === null ? false : openRow(selected, false)),
    'sidebar.open-new-tab': () => (selected === null ? false : openRow(selected, true)),
    'sidebar.leave': () => (many ? setPicked(noPicks) : onLeave()),
    'sidebar.delete': () => (selected === null || onDelete === undefined ? false : onDelete(many ? chosen : [selected])),
    'sidebar.rename': () => {
      if (selected === null) return false;
      keptRow.current = selected;
      onEdit(selected);
    },
    'session.markRead': () => (selected === null || onMarkRead === undefined ? false : (many ? chosen : [selected]).forEach(onMarkRead)),
    'sidebar.menu': () => {
      if (selected === null) return false;
      const rect = box.current?.querySelector(`[data-session="${selected}"]`)?.getBoundingClientRect();
      keptRow.current = selected;
      latest.current.onMenu(selected, { x: rect?.left ?? 0, y: rect?.bottom ?? 0 });
    },
  });

  const row = (session: ListedSession, module: Module, inNest = false) => {
    const active = session.sessionId === (opening ?? activeSessionId);
    const pin = module.key === 'pinned' && !filtering;
    const away = elsewhere[session.sessionId];
    const remote = remoteOf(session);
    const shownDevice = module.device !== undefined ? null : (remote ?? (flairOn(sidebarView, 'device') ? (devices?.self ?? null) : null));
    return (
      <SessionRow
        key={session.sessionId}
        session={session}
        state={states[session.sessionId]}
        view={sidebarView}
        now={session.lastActivity !== null && flairOn(sidebarView, 'activity') ? now : 0}
        active={active}
        otherTab={held.has(session.sessionId) && !active && session.sessionId !== activeSessionId}
        selected={session.sessionId === selected || session.sessionId === menuOf}
        picked={many && picked.has(session.sessionId)}
        editing={editing === session.sessionId}
        terminal={inTerminal.has(session.sessionId)}
        lock={away === undefined ? null : `Open in ${programName(away)}`}
        flat={module.device !== undefined || (module.flat && module.key === 'project:')}
        archived={module.key === 'archived'}
        dim={module.dim || markOf(session).unimportant || (remote !== null && !remote.online)}
        pin={pin}
        pinDrag={pin && draggedPin !== null}
        inNest={inNest}
        mark={sessionMark}
        keepGoing={keepGoing[session.sessionId]}
        admin={admin[session.sessionId]}
        keepWarm={keepWarm[session.sessionId]}
        muted={markOf(session).muted === true}
        actions={actions}
        device={shownDevice}
        remote={remote !== null}
        deviceName={module.device !== undefined ? '' : (remote?.name ?? devices?.self.name ?? null)}
        waits={waitOf(session, states[session.sessionId], now)}
      />
    );
  };

  const nextStep = '-mt-1 flex h-[30px] flex-none items-center gap-2.5 rounded-[3px] px-2.5 text-left text-muted hover:bg-hover hover:text-text';

  const small = 'flex h-6 w-full flex-none items-center rounded-[3px] pr-[9px] pl-[33px] text-left text-sm text-faint hover:bg-hover hover:text-text';

  const family = (session: ListedSession, module: Module) => {
    const members = nested.get(session.sessionId) ?? [];
    if (members.length === 0) return row(session, module);
    const open = nestOpen(session);
    return (
      <Fragment key={session.sessionId}>
        {row(session, module)}
        <button type="button" tabIndex={-1} aria-expanded={open} disabled={filtering} onClick={() => onProjectView(nestKey(session.sessionId), { fold: projectViews[nestKey(session.sessionId)]?.fold !== true })} className={small}>
          <Icon name="down" className={`mr-1.5 size-[11px] flex-none ${open ? '' : '-rotate-90'}`} />
          {nestLabel(members)}
        </button>
        {nestRows(session).map((member) => row(member, module, true))}
      </Fragment>
    );
  };

  const moduleView = (module: Module) => {
    const path = module.path;
    const view = projectViews[path ?? noGroupingKey] ?? { collapsed: false, more: false };
    const remote = module.remote;
    const own = module.device === undefined;
    const local = own && remote === undefined;
    const target = own ? moveFolder(path) : null;
    const newOn = remote?.find((place) => offWhy(place.device) === undefined);
    return (
      <section
        key={module.key}
        role="region"
        aria-label={module.name}
        data-path={path ?? undefined}
        data-pinned-project={module.pinnedProject || undefined}
        data-urgent={module.waits?.kind}
        data-urgent-count={module.waits?.count}
        onDragOver={(event) => {
          if (dragged !== null && path !== null && path !== '' && own) {
            event.preventDefault();
            setDropOver(`project:${path}`);
          }
          if (target === null) return;
          event.preventDefault();
          setMoveOver(path);
        }}
        onDragLeave={(event) => {
          if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
          setMoveOver((over) => (over === path ? null : over));
          setDropOver((over) => (over === `project:${path}` ? null : over));
        }}
        onDrop={(event) => {
          if (path === null) return;
          event.preventDefault();
          if (draggedSession !== null) {
            if (target !== null) onMoveDrop?.(draggedSession.sessionId, target);
            setDraggedSession(null);
            setMoveOver(null);
            return;
          }
          if (own) dropProject(path);
          endDrag();
        }}
        className={`pane relative flex-none overflow-clip px-1.5 pb-1.5 ${module.flat && module.key === 'project:' ? 'pt-1.5' : 'pt-0.5'}`}
      >
        {moveOver === path && path !== null && <div data-testid="move-drop" className="pointer-events-none absolute inset-0 z-10 rounded-[3px] border border-acc bg-acc/15" />}
        {path !== null && dropLine(path) !== null && <div data-testid="drop-line" className={`pointer-events-none absolute inset-x-0 z-10 h-0.5 bg-acc ${dropLine(path) === 'top' ? 'top-0' : 'bottom-0'}`} />}
        {module.key === 'pinned' || module.key === 'archived' ? (
          <div data-head className={`${stuck} flex h-[30px] items-center font-mono text-xs tracking-[0.06em] text-faint uppercase`}>
            <span className="px-0.5">{module.name}</span>
          </div>
        ) : (
          path !== null && (
            <Header
              name={marked(module.name, projectMark)}
              title={path}
              {...(module.hover === undefined ? {} : { hover: module.hover })}
              count={module.count}
              open={module.open === true}
              near={module.near}
              gone={module.gone}
              urgent={module.urgent}
              dim={module.dim}
              pinned={module.pinnedProject}
              pointed={path === menuOf}
              {...(module.device === undefined ? {} : { icon: <DeviceIcon icon={module.device.icon} color={module.device.color} kind={module.device.kind} seed={module.device.id} size={22} tile offline={!module.device.online} />, note: <DeviceNote device={module.device} /> })}
              {...(remote === undefined ? {} : { note: [...new Set(remote.map((place) => place.device))].map((device) => <DeviceIcon key={device.id} icon={device.icon} color={device.color} kind={device.kind} seed={device.id} size={13} offline={!device.online} label={`On ${device.name}`} />) })}
              onClick={
                filtering
                  ? null
                  : (all) => {
                      if (all) foldShown();
                      else onProjectView(path, module.dim && module.device === undefined ? { opened: view.opened !== true } : { collapsed: !view.collapsed });
                    }
              }
              {...(onProjectMenu === undefined || path === '' || module.device !== undefined ? {} : { onContextMenu: (at: { x: number; y: number }) => onProjectMenu(path, at) })}
              {...(onNewSessionHere === undefined || path === '' || !local ? {} : { onNew: () => onNewSessionHere(path) })}
              {...(onNewSessionOn === undefined || path === '' || newOn === undefined ? {} : { onNew: () => onNewSessionOn(newOn.device.id, newOn.path), newLabel: `New Session on ${newOn.device.name}` })}
              {...(filtering || !own ? {} : { drag: { start: () => setDragged(path), end: endDrag } })}
            />
          )
        )}
        {module.rows.map((session) => family(session, module))}
        {module.hidden > 0 && path !== null && (
          <button type="button" tabIndex={-1} onClick={() => onProjectView(path, { more: true })} className={small}>
            Show {module.hidden} more
          </button>
        )}
        {module.less && path !== null && (
          <button
            type="button"
            tabIndex={-1}
            onClick={() => {
              shrunk.current = path;
              onProjectView(path, { more: false });
            }}
            className={`${small} sticky bottom-0 z-[1] bg-glass after:absolute after:-inset-x-1.5 after:top-full after:h-2 after:bg-glass`}
          >
            Show less
          </button>
        )}
        {module.fold.length > 0 && (
          <button type="button" tabIndex={-1} aria-expanded={foldOpen(module)} disabled={filtering} onClick={() => onProjectView(path ?? noGroupingKey, { fold: !(view.fold === true) })} className={small}>
            {foldOpen(module) ? '▾' : '▸'} {module.fold.length} unimportant
          </button>
        )}
        {foldRows(module).map((session) => family(session, module))}
      </section>
    );
  };
  return (
    <div
      ref={(element) => {
        box.current = element;
        return part(element);
      }}
      data-testid="sidebar-list"
      role="listbox"
      aria-label="Sessions"
      tabIndex={0}
      onFocus={(event) => {
        if (event.target !== event.currentTarget) return;
        if (pressed.current) {
          const back = event.relatedTarget;
          const list = event.currentTarget;
          setTimeout(() => {
            if (document.activeElement !== list) return;
            if (back instanceof HTMLElement && !(back instanceof HTMLIFrameElement && keysHeld())) back.focus();
            else list.blur();
          });
          return;
        }
        const kept = keptRow.current;
        keptRow.current = null;
        setSelected(kept !== null && visible.includes(kept) ? kept : wanted === '' && activeSessionId !== null && visible.includes(activeSessionId) ? activeSessionId : (visible[0] ?? null));
      }}
      onBlur={(event) => {
        setSelected(null);
        if (document.hasFocus() && event.relatedTarget?.closest('[role="menu"], [role="dialog"]') == null) setPicked(noPicks);
      }}
      onKeyDown={(event) => {
        if (event.target === event.currentTarget) holdKeys();
        if (onType === undefined || event.target !== event.currentTarget || event.key.length !== 1 || event.key === ' ' || event.ctrlKey || event.altKey || event.metaKey) return;
        onType();
      }}
      {...holdOrder}
      onMouseDownCapture={(event) => {
        pressedRow.current = event.button === 0 ? rowAt(event.target) : null;
      }}
      onClick={(event) => {
        const row = pressedRow.current;
        pressedRow.current = null;
        if (row === null || rowAt(event.target) !== null) return;
        if (event.shiftKey) actions.pick(row);
        else actions.open(row, event.ctrlKey);
      }}
      className="@container flex flex-col gap-2 outline-none"
    >
      <StillList list={box} point={point} row={menuOf ?? selected} own={projectViews}>
      <EdgeNote list={box} side="above" off={filtering} fade={sidebarView.grouping === 'none'} />
      {pinnedModule.map(moduleView)}
      {pinnedProjects.length > 0 && <Divider label="Pinned Projects" drop={false} over={false} onOver={() => {}} onLeave={() => {}} onDrop={() => {}} />}
      {pinnedProjects.map(moduleView)}
      {grouped.map(({ group, modules: members }) => (
        <div key={`group:${group.id}`} role="group" aria-label={group.name} data-testid="project-group" className="flex flex-none flex-col gap-2">
          <GroupHeader
            waits={groupOpen(group) ? undefined : waitsOf(rest.filter((session) => projectViews[session.project?.path ?? '']?.group === group.id), states, now)}
            group={group}
            count={members.length}
            open={groupOpen(group)}
            urgent={groupOpen(group) ? undefined : urgentOf(rest.filter((session) => projectViews[session.project?.path ?? '']?.group === group.id), states)}
            renaming={renamingGroup === group.id}
            over={dropOver === `group:${group.id}`}
            drop={!filtering && (dragged !== null || (draggedGroup !== null && draggedGroup !== group.id))}
            line={draggedGroup !== null && draggedGroup !== group.id && dropOver === `group:${group.id}` ? (projectGroups.findIndex((item) => item.id === draggedGroup) < projectGroups.findIndex((item) => item.id === group.id) ? 'bottom' : 'top') : null}
            onFold={filtering ? null : () => onGroup({ do: 'fold', id: group.id, folded: !group.folded })}
            onMenu={(at) => onGroupMenu?.(group.id, at)}
            onRenamed={(name) => onGroupRenamed(group.id, name)}
            onOver={() => setDropOver(`group:${group.id}`)}
            onLeave={() => setDropOver((over) => (over === `group:${group.id}` ? null : over))}
            onDrop={() => {
              if (draggedGroup !== null) onGroup({ do: 'order', ids: dropOrder(projectGroups.map((item) => item.id), draggedGroup, group.id) });
              else if (dragged !== null) onGroup({ do: 'place', project: dragged, group: group.id, order: [] });
              endDrag();
            }}
            {...(filtering ? {} : { drag: { start: () => setDraggedGroup(group.id), end: endDrag } })}
          />
          {groupOpen(group) && members.length > 0 && <div className="flex flex-col gap-2 border-l border-line2 pl-1.5">{members.map(moduleView)}</div>}
        </div>
      ))}
      {(pinnedProjects.length > 0 || grouped.length > 0) && (restModules.length > 0 || (dragged !== null && placeOf(dragged) !== null)) && (
        <Divider
          label="Projects"
          drop={dragged !== null && placeOf(dragged) !== null}
          over={dropOver === 'rest'}
          onOver={() => setDropOver('rest')}
          onLeave={() => setDropOver((over) => (over === 'rest' ? null : over))}
          onDrop={() => {
            if (dragged !== null) onGroup({ do: 'place', project: dragged, group: null, order: [] });
            endDrag();
          }}
        />
      )}
      {restModules.map(moduleView)}
      {archivedModule.map(moduleView)}
      {filtering && modules.length === 0 && !loading && (
        <p data-testid="filter-empty" className="px-2.5 py-1 text-faint [overflow-wrap:anywhere]">
          {!stateOn ? `No name has “${wanted}”.` : wanted === '' ? `No Session is ${stateKinds(sidebarView.filterActive, sidebarView.filterUnread)} now.` : `No ${stateKinds(sidebarView.filterActive, sidebarView.filterUnread)} Session has “${wanted}” in its name.`}
        </p>
      )}
      {wanted !== '' && onSearch !== undefined && !loading && (
        <button type="button" tabIndex={-1} data-testid="search-text" onClick={() => onSearch(wanted)} className={nextStep}>
          <Icon name="search" className="size-3.5 flex-none text-faint" />
          <span className="min-w-0 flex-1 truncate">Search all text for “{wanted}”</span>
          <KeyHint action={modules.length === 0 ? 'filter.open' : 'filter.search'} />
        </button>
      )}
      {filtering && modules.length === 0 && onFilterOff !== undefined && !loading && (
        <button type="button" tabIndex={-1} onClick={onFilterOff} className={nextStep}>
          <Icon name="x" className="size-3.5 flex-none text-faint" />
          <span className="min-w-0 flex-1 truncate">Show all Sessions</span>
        </button>
      )}
      {!loading && !filtering && sessions.length === 0 && <p className="px-2.5 py-1 text-faint">No Sessions yet. New Session starts one.</p>}
      {loading && <Wait text="Reading the Session list…" className="px-2.5 py-1" />}
      <EdgeNote list={box} side="below" off={filtering || many || note !== null} fade />
      <ListBar
        count={chosen.length}
        note={note}
        onArchive={() => {
          onArchive(chosen);
          setPicked(noPicks);
        }}
        onDelete={onDelete === undefined ? undefined : () => onDelete(chosen)}
        onMenu={(at) => onManyMenu?.(chosen, at)}
        onClear={() => setPicked(noPicks)}
        onNoteGone={onNoteGone}
      />
      </StillList>
    </div>
  );
}
