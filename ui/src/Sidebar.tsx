import { Fragment, memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { RenameField } from './RenameField.tsx';
import type { KeepGoingView, ListedSession, MarksView, Origin, ProjectView, SessionMarks, SessionState } from '@harness/protocol/sessions';
import { defaultSettings, flairOn, type PageSettings } from '@harness/protocol/settings';
import { Icon } from './icons.tsx';
import { KeepGoingMark } from './KeepGoingMark.tsx';
import { KeepWarmMark } from './KeepWarmMark.tsx';
import type { KeepWarmView } from '@harness/protocol/keep-warm';
import { useKeyPart } from './keys.tsx';
import { isLive, StateDot } from './StateDot.tsx';
import { compareSessions, filterByState, filterSessions, filterText, projectName, rowName, sortProjects, stateKinds, type SessionKeys } from './sidebarView.ts';
import { Wait } from './Wait.tsx';

const minute = 60_000;

export type SidebarView = Pick<PageSettings, 'grouping' | 'sessionSort' | 'projectSort' | 'flairs' | 'sessionsPerProject' | 'showArchived' | 'filterMode' | 'filterActive' | 'filterUnread'>;

const defaultView: SidebarView = defaultSettings;

const noMarks: MarksView = { sessions: {}, projects: {} };

const noKeepGoing: Readonly<Record<string, KeepGoingView>> = {};

const noKeepWarm: Readonly<Record<string, KeepWarmView>> = {};

const noMark: SessionMarks = { pinned: false, unimportant: false, archived: false };

const originNames: Record<Origin, string> = { app: 'App', cli: 'CLI', rider: 'Rider', harness: 'Harness' };

type FlairView = { name: string; text: string; harness?: boolean };

const lastPart = (folder: string): string => folder.split(/[\\/]/).filter(Boolean).at(-1) ?? folder;

function flairsOf(session: ListedSession, view: SidebarView, flat: boolean, archived: boolean): FlairView[] {
  const on = (flair: Parameters<typeof flairOn>[1]): boolean => flairOn(view, flair);
  return [
    ...(on('worktree') && session.worktree !== null ? [{ name: 'worktree', text: lastPart(session.worktree) }] : []),
    ...(on('origin') ? [{ name: 'origin', text: originNames[session.origin], harness: session.origin === 'harness' }] : []),
    ...((on('project') && flat) || archived ? [{ name: 'project', text: session.project?.name ?? 'No Project' }] : []),
    ...(on('device') && session.device !== null ? [{ name: 'device', text: session.device }] : []),
    ...(on('created') && session.created !== null ? [{ name: 'created', text: new Date(session.created).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) }] : []),
    ...(on('imported') && session.imported != null ? [{ name: 'imported', text: 'Imported' }] : []),
  ];
}

function marked(name: string, text: string): ReactNode {
  const at = text === '' ? -1 : name.toLowerCase().indexOf(text);
  if (at === -1) return name;
  return (
    <>
      {name.slice(0, at)}
      <mark className="match">{name.slice(at, at + text.length)}</mark>
      {name.slice(at + text.length)}
    </>
  );
}

export function formatAgo(time: number, now: number): string {
  const minutes = Math.floor((now - time) / minute);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h`;
  if (minutes < 7 * 24 * 60) return `${Math.floor(minutes / (24 * 60))}d`;
  return `${Math.floor(minutes / (7 * 24 * 60))}w`;
}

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
  inTerminal?: ReadonlySet<string>;
  keepGoing?: Readonly<Record<string, KeepGoingView>>;
  keepWarm?: Readonly<Record<string, KeepWarmView>>;
  loading?: boolean;
  filter?: string;
};

type Group = { path: string; name: string; sessions: ListedSession[]; newest: number; flat: boolean };

export const nestKey = (sessionId: string): string => `nest:${sessionId}`;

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
  path: string | null;
  count: number;
  rows: ListedSession[];
  fold: ListedSession[];
  hidden: number;
  less: boolean;
  dim: boolean;
  flat: boolean;
  pinnedProject: boolean;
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

function groupsOf(sessions: readonly ListedSession[], view: SidebarView, projectViews: Props['projectViews'], marks: MarksView): Group[] {
  if (view.grouping === 'none') return [{ path: '', name: 'All Sessions', sessions: [...sessions], newest: 0, flat: true }];
  const groups = new Map<string, Group>();
  for (const session of sessions) {
    const path = session.project?.path ?? '';
    const group = groups.get(path) ?? { path, name: projectName(session), sessions: [], newest: 0, flat: false };
    group.sessions.push(session);
    group.newest = Math.max(group.newest, session.lastActivity ?? session.created ?? 0);
    groups.set(path, group);
  }
  const positions = Object.fromEntries(Object.entries(projectViews).flatMap(([path, item]) => (item.position === undefined ? [] : [[path, item.position]])));
  const sorted = sortProjects([...groups.values()], view.projectSort, positions);
  const rank = (group: Group): number => (marks.projects[group.path]?.pinned === true ? 0 : marks.projects[group.path]?.unimportant === true ? 2 : 1);
  return sorted.map((group, index) => ({ group, index })).sort((a, b) => rank(a.group) - rank(b.group) || a.index - b.index).map(({ group }) => group);
}

function Header({ name, title, count, open, dim, onClick, onContextMenu, onNew, drag }: { name: ReactNode; title?: string; count: number; open: boolean; dim: boolean; onClick(): void; onContextMenu?(at: { x: number; y: number }): void; onNew?(): void; drag?: { start(): void; end(): void } }) {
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
        onClick={onClick}
        onContextMenu={(event) => {
          if (onContextMenu === undefined) return;
          event.preventDefault();
          onContextMenu({ x: event.clientX, y: event.clientY });
        }}
        className="module-head flex h-[34px] min-w-0 flex-1 items-center gap-[9px] px-0.5 text-left"
      >
        <span className="grid size-[22px] flex-none place-items-center rounded-[3px] bg-tint text-acc">
          <Icon name="folder" className="size-3" />
        </span>
        <span title={title} className={`min-w-0 flex-1 truncate ${dim ? 'text-faint' : open ? '' : 'text-muted'}`}>
          {name}
        </span>
        <span data-testid="project-count" className="flex-none font-mono text-[11px] text-faint">
          {count}
        </span>
        <span className={`flex-none text-faint ${open ? '' : '-rotate-90'}`}>
          <Icon name="down" className="size-[13px]" />
        </span>
      </button>
      {onNew !== undefined && (
        <button type="button" tabIndex={-1} aria-label="New Session here" title="New Session here" onClick={onNew} className="ml-1 grid size-[22px] flex-none place-items-center rounded-[3px] text-faint hover:bg-hover hover:text-text">
          <Icon name="plus" className="size-[13px]" />
        </button>
      )}
    </div>
  );
}

const noTerminal: ReadonlySet<string> = new Set();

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
};

const SessionRow = memo(function SessionRow({ session, state, view, now, active, otherTab, selected, editing, terminal, flat, archived, dim, pin, pinDrag, inNest, mark, keepGoing, keepWarm, actions }: RowProps) {
  const flairs = flairsOf(session, view, flat, archived);
  return (
    <div
      role="option"
      aria-selected={selected}
      data-session={session.sessionId}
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
      onMouseDown={() => {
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
      {editing ? (
        <RenameField name={rowName(session)} onDone={(name) => actions.rename(session.sessionId, name)} />
      ) : (
        <span data-testid="row-name" title={session.longName ?? rowName(session)} className="min-w-0 flex-[1_1_auto] truncate">
          {marked(rowName(session), mark)}
        </span>
      )}
      <KeepGoingMark view={keepGoing} />
      <KeepWarmMark view={keepWarm} />
      {flairs.map((flair) => (
        <span key={flair.name} data-testid={`flair-${flair.name}`} title={flair.text} className={`flair flair-${flair.name} ${flair.harness === true ? 'flair-harness' : ''}`}>
          {flair.text}
        </span>
      ))}
      {otherTab && (
        <span data-testid="tab-icon" title="Open in another Tab" className="flex-none text-faint">
          <Icon name="tab" className="size-3" />
        </span>
      )}
      {session.lastActivity !== null && flairOn(view, 'activity') && (
        <span data-testid="row-ago" className="w-7 flex-none text-right font-mono text-[11px] text-faint">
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
  inTerminal = noTerminal,
  keepGoing = noKeepGoing,
  keepWarm = noKeepWarm,
  loading = false,
  filter = '',
}: Props) {
  const keys = useStableKeys(sessions, states);
  const wanted = filterText(filter);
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
  const pressed = useRef(false);
  const latest = useRef({ onOpen, onMenu, onRename, dropPin: (_target: string): void => {} });
  const limit = sidebarView.sessionsPerProject === 'all' ? Infinity : sidebarView.sessionsPerProject;
  const compare = compareSessions(sidebarView.sessionSort, keys);
  const markOf = (session: ListedSession): SessionMarks => marks.sessions[session.sessionId] ?? noMark;
  const always = (session: ListedSession): boolean => isLive(states[session.sessionId]) || held.has(session.sessionId);
  const nested = new Map<string, ListedSession[]>();
  const alwaysFamily = (session: ListedSession): boolean => [session, ...(nested.get(session.sessionId) ?? [])].some(always);
  const nestOpen = (session: ListedSession): boolean => (nested.get(session.sessionId) ?? []).length > 0 && (filtering || projectViews[nestKey(session.sessionId)]?.fold === true || (nested.get(session.sessionId) ?? []).some(always));
  const archived = listed.filter((session) => markOf(session).archived);
  const pinned = listed.filter((session) => markOf(session).pinned && !markOf(session).archived).sort((a, b) => (markOf(a).position ?? Infinity) - (markOf(b).position ?? Infinity) || compare(a, b));
  const rest = listed.filter((session) => !markOf(session).pinned && !markOf(session).archived);
  const projectModules: Module[] = groupsOf(rest, sidebarView, projectViews, marks).map((group) => {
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
      path: group.flat ? null : group.path,
      count: group.sessions.length,
      rows: open ? shown : [],
      fold: open ? unimportant : [],
      hidden: open ? important.length - shown.length : 0,
      less: open && !filtering && !group.flat && view.more && important.length > limit,
      dim: dimProject,
      flat: group.flat,
      pinnedProject: projectMarks?.pinned === true,
    };
  });
  const foldShown = (module: Module): boolean => module.fold.length > 0 && (filtering || projectViews[module.path ?? '']?.fold === true || module.fold.some(alwaysFamily));
  const modules: Module[] = [
    ...(pinned.length === 0 ? [] : [{ key: 'pinned', name: 'Pinned', path: null, count: pinned.length, rows: pinned, fold: [], hidden: 0, less: false, dim: false, flat: true, pinnedProject: false }]),
    ...projectModules.filter((module) => module.count > 0),
    ...(sidebarView.showArchived && archived.length > 0
      ? [{ key: 'archived', name: 'Archived', path: null, count: archived.length, rows: [...archived].sort((a, b) => (b.lastActivity ?? 0) - (a.lastActivity ?? 0)), fold: [], hidden: 0, less: false, dim: false, flat: true, pinnedProject: false }]
      : []),
  ];
  const projectPaths = projectModules.flatMap((module) => (module.path === null ? [] : [module.path]));
  const dropProject = (target: string): void => {
    if (dragged === null || dragged === target) return;
    const paths = projectPaths.filter((path) => path !== dragged);
    paths.splice(paths.indexOf(target) + (projectPaths.indexOf(dragged) < projectPaths.indexOf(target) ? 1 : 0), 0, dragged);
    onProjectOrder(paths);
  };
  const moveTarget = (path: string | null): path is string => draggedSession !== null && onMoveDrop !== undefined && path !== null && path !== '' && path !== (draggedSession.project?.path ?? '');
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
  const rowsOfModule = (module: Module): ListedSession[] => [...module.rows, ...(foldShown(module) ? module.fold : [])].flatMap((root) => [root, ...(nestOpen(root) ? (nested.get(root.sessionId) ?? []) : [])]);
  const visible = modules.flatMap((module) => rowsOfModule(module).map((row) => row.sessionId));
  const box = useRef<HTMLDivElement | null>(null);
  const move = (by: number): void => {
    const index = selected === null ? -1 : visible.indexOf(selected);
    const next = visible[Math.min(Math.max(index + by, 0), visible.length - 1)];
    if (next !== undefined) setSelected(next);
  };
  const page = (): number => Math.max(1, Math.floor((box.current?.closest('[data-testid="sidebar-modules"]')?.clientHeight ?? 0) / 30) - 1);
  const showRow = (sessionId: string | null): void => {
    if (sessionId !== null) box.current?.querySelector(`[data-session="${sessionId}"]`)?.scrollIntoView?.({ block: 'nearest' });
  };
  useEffect(() => showRow(selected), [selected]);
  useEffect(() => showRow(activeSessionId), [activeSessionId]);
  const part = useKeyPart('Sidebar', {
    'sidebar.up': () => move(-1),
    'sidebar.down': () => move(1),
    'sidebar.first': () => move(-visible.length),
    'sidebar.last': () => move(visible.length),
    'sidebar.pageUp': () => move(-page()),
    'sidebar.pageDown': () => move(page()),
    'sidebar.open': () => (selected === null ? false : onOpen(selected, false)),
    'sidebar.open-new-tab': () => (selected === null ? false : onOpen(selected, true)),
    'sidebar.leave': () => onLeave(),
    'sidebar.rename': () => (selected === null ? false : onEdit(selected)),
    'session.markRead': () => (selected === null || onMarkRead === undefined ? false : onMarkRead(selected)),
    'sidebar.menu': () => {
      if (selected === null) return false;
      const rect = document.querySelector(`[data-session="${selected}"]`)?.getBoundingClientRect();
      onMenu(selected, { x: rect?.left ?? 0, y: rect?.bottom ?? 0 });
    },
  });

  const row = (session: ListedSession, module: Module, inNest = false) => {
    const active = session.sessionId === activeSessionId;
    const pin = module.key === 'pinned' && !filtering;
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
        flat={module.flat && module.key === 'project:'}
        archived={module.key === 'archived'}
        dim={module.dim || markOf(session).unimportant}
        pin={pin}
        pinDrag={pin && draggedPin !== null}
        inNest={inNest}
        mark={sessionMark}
        keepGoing={keepGoing[session.sessionId]}
        keepWarm={keepWarm[session.sessionId]}
        actions={actions}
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
        <button type="button" tabIndex={-1} aria-expanded={open} onClick={() => onProjectView(nestKey(session.sessionId), { fold: projectViews[nestKey(session.sessionId)]?.fold !== true })} className={small}>
          {open ? '▾' : '▸'} {members.length} nested
        </button>
        {open && members.map((member) => row(member, module, true))}
      </Fragment>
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
        setSelected(activeSessionId !== null && visible.includes(activeSessionId) ? activeSessionId : (visible[0] ?? null));
      }}
      onBlur={() => setSelected(null)}
      className="flex flex-col gap-2 outline-none"
    >
      {modules.map((module) => {
        const path = module.path;
        const view = projectViews[path ?? ''] ?? { collapsed: false, more: false };
        const showFold = foldShown(module);
        return (
          <section
            key={module.key}
            role="region"
            aria-label={module.name}
            data-pinned-project={module.pinnedProject || undefined}
            onDragOver={(event) => {
              if (dragged !== null && path !== null) event.preventDefault();
              if (!moveTarget(path)) return;
              event.preventDefault();
              setMoveOver(path);
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setMoveOver((over) => (over === path ? null : over));
            }}
            onDrop={(event) => {
              if (path === null) return;
              event.preventDefault();
              if (draggedSession !== null) {
                if (moveTarget(path)) onMoveDrop?.(draggedSession.sessionId, path);
                setDraggedSession(null);
                setMoveOver(null);
                return;
              }
              dropProject(path);
              setDragged(null);
            }}
            className={`pane relative flex-none px-1.5 pb-1.5 ${module.flat && module.key === 'project:' ? 'pt-1.5' : 'pt-0.5'}`}
          >
            {moveOver === path && path !== null && <div data-testid="move-drop" className="pointer-events-none absolute inset-0 z-10 rounded-[3px] border border-acc bg-acc/15" />}
            {module.key === 'pinned' || module.key === 'archived' ? (
              <div className="flex h-[30px] items-center px-0.5 font-mono text-[11px] text-faint">{module.name}</div>
            ) : (
              path !== null && (
                <Header
                  name={marked(module.name, projectMark)}
                  title={path}
                  count={module.count}
                  open={module.rows.length > 0 || module.fold.length > 0}
                  dim={module.dim}
                  onClick={() => onProjectView(path, module.dim ? { opened: view.opened !== true } : { collapsed: !view.collapsed })}
                  {...(onProjectMenu === undefined || path === '' ? {} : { onContextMenu: (at: { x: number; y: number }) => onProjectMenu(path, at) })}
                  {...(onNewSessionHere === undefined || path === '' ? {} : { onNew: () => onNewSessionHere(path) })}
                  {...(filtering ? {} : { drag: { start: () => setDragged(path), end: () => setDragged(null) } })}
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
              <button type="button" tabIndex={-1} onClick={() => onProjectView(path, { more: false })} className={small}>
                Show less
              </button>
            )}
            {module.fold.length > 0 && (
              <button type="button" tabIndex={-1} aria-expanded={showFold} onClick={() => onProjectView(path ?? '', { fold: !(view.fold === true) })} className={small}>
                {module.fold.length} unimportant
              </button>
            )}
            {showFold && module.fold.map((session) => family(session, module))}
          </section>
        );
      })}
      {filtering && modules.length === 0 && !loading && (
        <p data-testid="filter-empty" className="px-2.5 py-1 text-faint">
          {stateOn ? `No ${stateKinds(sidebarView.filterActive, sidebarView.filterUnread)} Session matches the filter.` : 'No Session or Project matches the filter.'}
        </p>
      )}
      {loading && <Wait text="Reading the Session list…" className="px-2.5 py-1" />}
    </div>
  );
}
