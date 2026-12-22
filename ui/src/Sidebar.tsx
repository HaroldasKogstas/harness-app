import { Fragment, memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { RenameField } from './RenameField.tsx';
import type { ProjectGroupAction } from '@harness/protocol';
import { showsRunning, type Elsewhere, type KeepGoingView, type ListedSession, type MarksView, type ProjectGroup, type ProjectView, type SessionMarks, type SessionState } from '@harness/protocol/sessions';
import { defaultSettings, flairOn, type PageSettings } from '@harness/protocol/settings';
import { ago, day, fullTime, stamp } from '@harness/protocol/when';
import { programName } from './ElsewhereBanner.tsx';
import { GroupHeader } from './GroupHeader.tsx';
import { Icon } from './icons.tsx';
import { KeepGoingMark } from './KeepGoingMark.tsx';
import { KeepWarmMark } from './KeepWarmMark.tsx';
import type { KeepWarmView } from '@harness/protocol/keep-warm';
import { useKeyPart } from './keys.tsx';
import { isLive, StateDot } from './StateDot.tsx';
import { compareSessions, deviceSections, dropOrder, filterByState, filterSessions, filterWords, originNames, projectName, projectSections, rowName, stateKinds, twinFolders, wordRanges, type ProjectSections, type SessionKeys } from './sidebarView.ts';
import { DeviceIcon } from './devices/icons.tsx';
import { deviceRank, offWhy, type PeerPlace, type RowDevice, type SidebarDevices } from './devices/sidebar.ts';
import { useActiveRow } from './activeRow.ts';
import { Wait } from './Wait.tsx';

export type SidebarView = Pick<PageSettings, 'grouping' | 'sessionSort' | 'projectSort' | 'flairs' | 'sessionsPerProject' | 'showArchived' | 'filterMode' | 'filterActive' | 'filterUnread'>;

const defaultView: SidebarView = defaultSettings;

const noMarks: MarksView = { sessions: {}, projects: {} };

const noKeepGoing: Readonly<Record<string, KeepGoingView>> = {};

const noKeepWarm: Readonly<Record<string, KeepWarmView>> = {};

const noElsewhere: Readonly<Record<string, Elsewhere>> = {};

const noMark: SessionMarks = { pinned: false, unimportant: false, archived: false };

type FlairView = { name: string; text: string; harness?: boolean };

const lastPart = (folder: string): string => folder.split(/[\\/]/).filter(Boolean).at(-1) ?? folder;

function flairsOf(session: ListedSession, view: SidebarView, flat: boolean, archived: boolean, device: string | null): FlairView[] {
  const on = (flair: Parameters<typeof flairOn>[1]): boolean => flairOn(view, flair);
  return [
    ...(on('worktree') && session.worktree !== null ? [{ name: 'worktree', text: lastPart(session.worktree) }] : []),
    ...(on('origin') ? [{ name: 'origin', text: originNames[session.origin], harness: session.origin === 'harness' }] : []),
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
  keepWarm?: Readonly<Record<string, KeepWarmView>>;
  loading?: boolean;
  filter?: string;
  groups?: readonly ProjectGroup[];
  onGroup?(action: ProjectGroupAction): void;
  onGroupMenu?(group: string, at: { x: number; y: number }): void;
  renamingGroup?: string | null;
  onGroupRenamed?(group: string, name: string | null): void;
  devices?: SidebarDevices;
};

type Group = { path: string; name: string; near?: string; sessions: ListedSession[]; newest: number; flat: boolean; device?: RowDevice };

export const nestKey = (sessionId: string): string => `nest:${sessionId}`;

const noGroupingKey = 'grouping:none';

function familiesOf(sessions: readonly ListedSession[]): Map<string, ListedSession[]> {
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
  pinnedProject: boolean;
  device?: RowDevice;
  remote?: readonly PeerPlace[];
  hover?: string;
};

function useStableKeys(sessions: readonly ListedSession[], states: Props['states']): SessionKeys {
  const keys = useRef(new Map<string, { activity: number | null; length: number; running: boolean }>());
  for (const session of sessions) {
    const running = states[session.sessionId]?.state === 'running';
    const known = keys.current.get(session.sessionId);
    if (known === undefined || known.running !== running) keys.current.set(session.sessionId, { activity: session.lastActivity ?? session.created, length: session.length, running });
  }
  return {
    activity: (session) => keys.current.get(session.sessionId)?.activity ?? null,
    length: (session) => keys.current.get(session.sessionId)?.length ?? 0,
    viewed: (session) => states[session.sessionId]?.lastViewed ?? null,
  };
}

const ownDevice: RowDevice = { id: 'self', name: 'This Device', icon: 'desktop', color: '', kind: 'pc', online: true, self: true };

export const deviceModuleKey = (device: string): string => `device:${device}`;

function groupsOf(sessions: readonly ListedSession[], view: SidebarView, projectViews: Props['projectViews'], projectGroups: readonly ProjectGroup[], marks: MarksView, devices: SidebarDevices | undefined): ProjectSections<Group> {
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
    group.newest = Math.max(group.newest, session.lastActivity ?? session.created ?? 0);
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
      className={`flex h-5 flex-none items-center gap-2 px-1 font-mono text-[10.5px] tracking-[0.06em] uppercase ${over ? 'text-acc' : 'text-faint'}`}
    >
      <span>{label}</span>
      <span className={`h-px flex-1 ${over ? 'bg-acc' : 'bg-line2'}`} />
    </div>
  );
}

function Header({ name, near, urgent, title, hover = title, count, open, dim, pinned = false, icon, note, onClick, onContextMenu, onNew, newLabel = 'New Session here', drag }: { name: ReactNode; near?: string | undefined; urgent?: SessionState | undefined; title?: string; hover?: string; count: number; open: boolean; dim: boolean; pinned?: boolean; icon?: ReactNode; note?: ReactNode; onClick(): void; onContextMenu?(at: { x: number; y: number }): void; onNew?(): void; newLabel?: string; drag?: { start(): void; end(): void } }) {
  return (
    <div className="flex items-center">
      <button
        type="button"
        tabIndex={-1}
        draggable={drag !== undefined}
        aria-expanded={open}
        onDragStart={(event) => {
          event.dataTransfer.setData('text/plain', title ?? '');
          drag?.start();
        }}
        onDragEnd={() => drag?.end()}
        onMouseDown={(event) => {
          if (event.button === 2) event.preventDefault();
        }}
        onClick={onClick}
        onContextMenu={(event) => {
          if (onContextMenu === undefined) return;
          event.preventDefault();
          onContextMenu({ x: event.clientX, y: event.clientY });
        }}
        className="module-head flex h-[34px] min-w-0 flex-1 items-center gap-[9px] px-0.5 text-left"
      >
        {icon ?? (
          <span className="grid size-[22px] flex-none place-items-center rounded-[3px] bg-tint text-acc">
            <Icon name="folder" className="size-3" />
          </span>
        )}
        <span title={hover} className={`min-w-0 flex-1 truncate ${dim ? 'text-faint' : open ? '' : 'text-muted'}`}>
          {name}
          {near !== undefined && <span className="ml-2 font-mono text-[11px] text-faint">{near}</span>}
        </span>
        {urgent !== undefined && <StateDot state={urgent} tasks={false} />}
        {note}
        {pinned && (
          <span data-testid="project-pin" title="Pinned Project" className="flex-none text-acc">
            <Icon name="pin" className="size-3" />
          </span>
        )}
        <span data-testid="project-count" className="flex-none font-mono text-[11px] text-faint">
          {count}
        </span>
        <span className={`flex-none text-faint ${open ? '' : '-rotate-90'}`}>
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
  if (device.self) return <span className="flex-none font-mono text-[10.5px] text-faint">this Device</span>;
  return device.online ? null : <span className="flex-none font-mono text-[10.5px] text-faint">offline</span>;
}

const noTerminal: ReadonlySet<string> = new Set();

const noGroups: readonly ProjectGroup[] = [];

type RowActions = { open(sessionId: string, newTab: boolean): void; menu(sessionId: string, at: { x: number; y: number }): void; rename(sessionId: string, name: string | null): void; dragPin(sessionId: string | null): void; dropPin(sessionId: string): void; dragSession(session: ListedSession | null): void; press(): void };

type RowProps = {
  session: ListedSession;
  state: SessionState | undefined;
  view: SidebarView;
  now: number;
  active: boolean;
  otherTab: boolean;
  selected: boolean;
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
  keepWarm: KeepWarmView | undefined;
  actions: RowActions;
  device: RowDevice | null;
  remote: boolean;
  deviceName: string | null;
};

const SessionRow = memo(function SessionRow({ session, state, view, now, active, otherTab, selected, editing, terminal, lock, flat, archived, dim, pin, pinDrag, inNest, mark, keepGoing, keepWarm, actions, device, remote, deviceName }: RowProps) {
  const flairs = flairsOf(session, view, flat, archived, deviceName);
  const offline = remote && device !== null && !device.online;
  const limit = state?.limitWait === undefined ? [] : [`Waits for the ${state.limitName ?? 'Limit'}, which resets at ${stamp(state.limitWait)}`];
  const facts = [...limit, ...flairs.filter((flair) => flair.name !== 'device' || !remote).map((flair) => flair.text)];
  const hint = `${session.longName ?? rowName(session)}${remote && device !== null ? ` · on ${device.name}${offline ? ' · offline' : ''}` : ''}${facts.length === 0 ? '' : `\n${facts.join(' · ')}`}`;
  const flairView = (flair: FlairView): ReactNode => (
    <span key={flair.name} data-testid={`flair-${flair.name}`} title={flair.text} className={`flair flair-${flair.name} ${flair.harness === true ? 'flair-harness' : ''}`}>
      <span>{flair.text}</span>
    </span>
  );
  return (
    <div
      role="option"
      aria-selected={selected}
      data-session={session.sessionId}
      data-remote={remote || undefined}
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
        if (event.button === 1 || event.button === 2) event.preventDefault();
        if (!pin) actions.press();
      }}
      onClick={(event) => actions.open(session.sessionId, event.ctrlKey)}
      onContextMenu={(event) => {
        event.preventDefault();
        actions.menu(session.sessionId, { x: event.clientX, y: event.clientY });
      }}
      onAuxClick={(event) => {
        if (event.button === 1) actions.open(session.sessionId, true);
      }}
      className={`flex h-[30px] cursor-default items-center gap-2.5 rounded-[3px] border ${inNest ? 'pr-[9px] pl-[31px]' : 'px-[9px]'} ${active ? 'edge shadow-[var(--glow-row)]' : 'border-transparent hover:bg-hover'} ${selected && !active ? 'bg-hover' : ''} ${isLive(state) || active ? 'text-text' : dim ? 'text-faint' : 'text-muted'}`}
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
      {editing ? (
        <RenameField name={rowName(session)} onDone={(name) => actions.rename(session.sessionId, name)} />
      ) : (
        <span data-testid="row-name" title={hint} className="min-w-0 flex-[0_1_auto] truncate">
          {marked(rowName(session), mark)}
        </span>
      )}
      <KeepGoingMark view={keepGoing} />
      <KeepWarmMark view={keepWarm} />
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
        <span data-testid="row-ago" title={`Last activity: ${fullTime(session.lastActivity)}`} className="w-7 flex-none text-right font-mono text-[11px] text-faint">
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
  keepWarm = noKeepWarm,
  loading = false,
  filter = '',
  groups: projectGroups = noGroups,
  onGroup = () => {},
  onGroupMenu,
  renamingGroup = null,
  onGroupRenamed = () => {},
  devices,
}: Props) {
  const stableKeys = useStableKeys(sessions, states);
  const keys: SessionKeys = { ...stableKeys, device: (session) => deviceRank(devices, session.sessionId) };
  const wanted = filter.trim();
  const stateOn = sidebarView.filterActive || sidebarView.filterUnread;
  const filtering = wanted !== '' || stateOn;
  const sessionMark = sidebarView.filterMode === 'projects' ? '' : wanted;
  const projectMark = sidebarView.filterMode === 'sessions' ? '' : wanted;
  const stuck = useRef<string | null>(null);
  const byText = filterSessions(sessions, filter, sidebarView.filterMode);
  const passing = filterByState(byText, states, sidebarView.filterActive, sidebarView.filterUnread, null);
  if (!stateOn || activeSessionId === null) stuck.current = null;
  else if (passing.some((session) => session.sessionId === activeSessionId)) stuck.current = activeSessionId;
  else if (stuck.current !== activeSessionId) stuck.current = null;
  const listed = filterByState(byText, states, sidebarView.filterActive, sidebarView.filterUnread, stuck.current);
  const [selected, setSelected] = useState<string | null>(null);
  const [dragged, setDragged] = useState<string | null>(null);
  const [draggedPin, setDraggedPin] = useState<string | null>(null);
  const [draggedSession, setDraggedSession] = useState<ListedSession | null>(null);
  const [moveOver, setMoveOver] = useState<string | null>(null);
  const [draggedGroup, setDraggedGroup] = useState<string | null>(null);
  const [dropOver, setDropOver] = useState<string | null>(null);
  const pressed = useRef(false);
  const keptRow = useRef<string | null>(null);
  const latest = useRef({ onOpen, onMenu, onRename, dropPin: (_target: string): void => {} });
  const limit = sidebarView.sessionsPerProject === 'all' ? Infinity : sidebarView.sessionsPerProject;
  const compare = compareSessions(sidebarView.sessionSort, keys);
  const markOf = (session: ListedSession): SessionMarks => marks.sessions[session.sessionId] ?? noMark;
  const always = (session: ListedSession): boolean => isLive(states[session.sessionId]) || held.has(session.sessionId);
  const nested = new Map<string, ListedSession[]>();
  const alwaysFamily = (session: ListedSession): boolean => [session, ...(nested.get(session.sessionId) ?? [])].some(always);
  const nestOpen = (session: ListedSession): boolean => filtering || projectViews[nestKey(session.sessionId)]?.fold === true;
  const nestRows = (session: ListedSession): ListedSession[] => (nested.get(session.sessionId) ?? []).filter((member) => nestOpen(session) || always(member));
  const archived = listed.filter((session) => markOf(session).archived);
  const pinned = listed.filter((session) => markOf(session).pinned && !markOf(session).archived).sort((a, b) => (markOf(a).position ?? Infinity) - (markOf(b).position ?? Infinity) || compare(a, b));
  const rest = listed.filter((session) => !markOf(session).pinned && !markOf(session).archived);
  const sections = groupsOf(rest, sidebarView, projectViews, projectGroups, marks, devices);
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
  latest.current = { onOpen, onMenu, onRename, dropPin };
  const actions = useMemo<RowActions>(
    () => ({
      open: (sessionId, newTab) => latest.current.onOpen(sessionId, newTab),
      menu: (sessionId, at) => latest.current.onMenu(sessionId, at),
      rename: (sessionId, name) => latest.current.onRename(sessionId, name),
      dragPin: setDraggedPin,
      dropPin: (sessionId) => latest.current.dropPin(sessionId),
      dragSession: (session) => {
        setDraggedSession(session);
        if (session === null) setMoveOver(null);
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
  const box = useRef<HTMLDivElement | null>(null);
  const move = (by: number): void => {
    const index = selected === null ? -1 : visible.indexOf(selected);
    const next = visible[Math.min(Math.max(index + by, 0), visible.length - 1)];
    if (next !== undefined) setSelected(next);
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
  useActiveRow(box, activeSessionId);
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
    'sidebar.first': () => move(-visible.length),
    'sidebar.last': () => move(visible.length),
    'sidebar.pageUp': () => move(page(-1)),
    'sidebar.pageDown': () => move(page(1)),
    'sidebar.open': () => (selected === null ? false : onOpen(selected, false)),
    'sidebar.open-new-tab': () => (selected === null ? false : onOpen(selected, true)),
    'sidebar.leave': () => onLeave(),
    'sidebar.rename': () => {
      if (selected === null) return false;
      keptRow.current = selected;
      onEdit(selected);
    },
    'session.markRead': () => (selected === null || onMarkRead === undefined ? false : onMarkRead(selected)),
    'sidebar.menu': () => {
      if (selected === null) return false;
      const rect = box.current?.querySelector(`[data-session="${selected}"]`)?.getBoundingClientRect();
      keptRow.current = selected;
      onMenu(selected, { x: rect?.left ?? 0, y: rect?.bottom ?? 0 });
    },
  });

  const row = (session: ListedSession, module: Module, inNest = false) => {
    const active = session.sessionId === activeSessionId;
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
        otherTab={held.has(session.sessionId) && !active}
        selected={session.sessionId === selected}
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
        keepWarm={keepWarm[session.sessionId]}
        actions={actions}
        device={shownDevice}
        remote={remote !== null}
        deviceName={module.device !== undefined ? '' : (remote?.name ?? devices?.self.name ?? null)}
      />
    );
  };

  const small = 'pt-0.5 pr-[9px] pl-[27px] text-left font-mono text-[11px] text-faint hover:text-muted';

  const family = (session: ListedSession, module: Module) => {
    const members = nested.get(session.sessionId) ?? [];
    if (members.length === 0) return row(session, module);
    const open = nestOpen(session);
    return (
      <Fragment key={session.sessionId}>
        {row(session, module)}
        <button type="button" tabIndex={-1} aria-expanded={open} disabled={filtering} onClick={() => onProjectView(nestKey(session.sessionId), { fold: projectViews[nestKey(session.sessionId)]?.fold !== true })} className={small}>
          {open ? '▾' : '▸'} {members.length} nested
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
          <div className="flex h-[30px] items-center px-0.5 font-mono text-[11px] text-faint">{module.name}</div>
        ) : (
          path !== null && (
            <Header
              name={marked(module.name, projectMark)}
              title={path}
              {...(module.hover === undefined ? {} : { hover: module.hover })}
              count={module.count}
              open={module.open === true}
              near={module.near}
              urgent={module.urgent}
              dim={module.dim}
              pinned={module.pinnedProject}
              {...(module.device === undefined ? {} : { icon: <DeviceIcon icon={module.device.icon} color={module.device.color} kind={module.device.kind} seed={module.device.id} size={22} tile offline={!module.device.online} />, note: <DeviceNote device={module.device} /> })}
              {...(remote === undefined ? {} : { note: [...new Set(remote.map((place) => place.device))].map((device) => <DeviceIcon key={device.id} icon={device.icon} color={device.color} kind={device.kind} seed={device.id} size={13} offline={!device.online} label={`On ${device.name}`} />) })}
              onClick={() => !filtering && onProjectView(path, module.dim && module.device === undefined ? { opened: view.opened !== true } : { collapsed: !view.collapsed })}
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
            className={`${small} sticky bottom-0 z-[1] -mx-1.5 block w-[calc(100%+12px)] bg-glass pr-[15px] pb-1 pl-[33px] after:absolute after:inset-x-0 after:top-[calc(100%-2px)] after:h-3 after:bg-glass`}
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
          setTimeout(() => (back instanceof HTMLElement ? back.focus() : list.blur()));
          return;
        }
        const kept = keptRow.current;
        keptRow.current = null;
        setSelected(kept !== null && visible.includes(kept) ? kept : wanted === '' && activeSessionId !== null && visible.includes(activeSessionId) ? activeSessionId : (visible[0] ?? null));
      }}
      onBlur={() => setSelected(null)}
      className="flex flex-col gap-2 outline-none"
    >
      {pinnedModule.map(moduleView)}
      {pinnedProjects.length > 0 && <Divider label="Pinned Projects" drop={false} over={false} onOver={() => {}} onLeave={() => {}} onDrop={() => {}} />}
      {pinnedProjects.map(moduleView)}
      {grouped.map(({ group, modules: members }) => (
        <div key={`group:${group.id}`} role="group" aria-label={group.name} data-testid="project-group" className="flex flex-none flex-col gap-2">
          <GroupHeader
            group={group}
            count={members.length}
            open={groupOpen(group)}
            urgent={groupOpen(group) ? undefined : urgentOf(rest.filter((session) => projectViews[session.project?.path ?? '']?.group === group.id), states)}
            renaming={renamingGroup === group.id}
            over={dropOver === `group:${group.id}`}
            drop={!filtering && (dragged !== null || (draggedGroup !== null && draggedGroup !== group.id))}
            line={draggedGroup !== null && draggedGroup !== group.id && dropOver === `group:${group.id}` ? (projectGroups.findIndex((item) => item.id === draggedGroup) < projectGroups.findIndex((item) => item.id === group.id) ? 'bottom' : 'top') : null}
            onFold={() => !filtering && onGroup({ do: 'fold', id: group.id, folded: !group.folded })}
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
        <p data-testid="filter-empty" className="px-2.5 py-1 text-faint">
          {!stateOn ? 'No Session or Project matches the filter.' : wanted === '' ? `No Session is ${stateKinds(sidebarView.filterActive, sidebarView.filterUnread)} now. The funnel button turns this filter off.` : `No ${stateKinds(sidebarView.filterActive, sidebarView.filterUnread)} Session matches the filter.`}
        </p>
      )}
      {!loading && !filtering && sessions.length === 0 && <p className="px-2.5 py-1 text-faint">No Sessions yet. New Session starts one.</p>}
      {loading && <Wait text="Reading the Session list…" className="px-2.5 py-1" />}
    </div>
  );
}
