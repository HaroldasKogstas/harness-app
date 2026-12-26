import { Fragment, memo, use, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { showsRunning, type AdminView, type KeepGoingView, type ListedSession, type SessionState } from '@harness/protocol/sessions';
import type { KeepWarmView } from '@harness/protocol/keep-warm';
import { defaultSettings, flairOn } from '@harness/protocol/settings';
import { useActiveRow } from '../activeRow.ts';
import { DeviceIcon } from '../devices/icons.tsx';
import type { RowDevice } from '../devices/sidebar.ts';
import { programName } from '../ElsewhereBanner.tsx';
import { Icon } from '../icons.tsx';
import { AdminMark } from '../AdminRights.tsx';
import { IncognitoMark } from '../Incognito.tsx';
import { KeepGoingMark } from '../KeepGoingMark.tsx';
import { KeepWarmMark } from '../KeepWarmMark.tsx';
import { MutedMark, StartedMark } from '../StartedMark.tsx';
import { useKeyPart } from '../keys.tsx';
import { formatAgo, nestKey, Sidebar } from '../Sidebar.tsx';
import { filterByState, filterSessions, filterWords, rowName, stateKinds, wordRanges, type SessionKeys } from '../sidebarView.ts';
import { isBusy, isLive, StateDot } from '../StateDot.tsx';
import { Wait } from '../Wait.tsx';
import { useLayoutMode, usePhone } from './mode.ts';
import { barSub, formView, PhoneGoContext, searchPage } from './nav.ts';
import { PhoneNote } from './PhoneNote.tsx';
import { allFoldKey, doingNow, factsOf, originOf, phoneParts, phoneSessions, type PhoneHead, type PhonePart, type PhoneRow } from './phoneList.ts';

type Props = ComponentProps<typeof Sidebar> & { onNewSession?: () => void; onSearch?: ((text: string) => void) | undefined; onFilterOff?: (() => void) | undefined };

export function SessionList(props: Props) {
  return usePhone() ? <PhoneList {...props} /> : <Sidebar {...props} />;
}

function marked(name: string, text: string): ReactNode {
  const ranges = wordRanges(name, filterWords(text));
  if (ranges.length === 0) return name;
  return (
    <>
      {ranges.map(([from, to], index) => [name.slice(ranges[index - 1]?.[1] ?? 0, from), <mark key={from} className="match">{name.slice(from, to)}</mark>])}
      {name.slice(ranges.at(-1)?.[1])}
    </>
  );
}

const holdMs = 3000;

type StableKey = { activity: number | null; length: number; viewed: number | null; running: boolean };

function useHeldOrder(sessions: readonly ListedSession[], states: Props['states']): { keys: SessionKeys; onTouch(): void } {
  const known = useRef(new Map<string, StableKey>());
  const held = useRef<ReadonlyMap<string, StableKey> | null>(null);
  const timer = useRef(0);
  const [, renew] = useReducer((count: number) => count + 1, 0);
  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      held.current = null;
    },
    [],
  );
  const onTouch = useCallback(() => {
    window.clearTimeout(timer.current);
    held.current ??= new Map(known.current);
    timer.current = window.setTimeout(() => {
      held.current = null;
      renew();
    }, holdMs);
  }, []);
  for (const session of sessions) {
    const state = states[session.sessionId];
    const running = state?.state === 'running';
    const viewed = state?.lastViewed ?? null;
    const before = known.current.get(session.sessionId);
    if (before !== undefined && before.running === running && before.viewed === viewed) continue;
    const last = session.lastActivity ?? session.created;
    const turned = before === undefined || before.running !== running;
    known.current.set(session.sessionId, { activity: !turned ? before.activity : running && before !== undefined ? Math.max(last ?? 0, Date.now()) : last, length: turned ? session.length : before.length, viewed, running });
  }
  const keyOf = (session: ListedSession): StableKey | undefined => held.current?.get(session.sessionId) ?? known.current.get(session.sessionId);
  return { keys: { activity: (session) => keyOf(session)?.activity ?? null, length: (session) => keyOf(session)?.length ?? 0, viewed: (session) => keyOf(session)?.viewed ?? null }, onTouch };
}

type RowActions = { open(session: ListedSession, newTab: boolean): void; menu(sessionId: string, at: { x: number; y: number }): void; nest(sessionId: string, open: boolean): void };

type RowProps = {
  session: ListedSession;
  state: SessionState | undefined;
  facts: string;
  origin: string | null;
  ago: string | null;
  mark: string;
  members: number;
  open: boolean;
  nested: boolean;
  dim: boolean;
  active: boolean;
  selected: boolean;
  otherTab: boolean;
  terminal: boolean;
  lock: string | null;
  device: RowDevice | null;
  keepGoing: KeepGoingView | undefined;
  admin: AdminView | undefined;
  keepWarm: KeepWarmView | undefined;
  muted: boolean;
  actions: RowActions;
};

const factLine = '\n';

const Row = memo(function Row({ session, state, facts, origin, ago, mark, members, open, nested, dim, active, selected, otherTab, terminal, lock, device, keepGoing, admin, keepWarm, muted, actions }: RowProps) {
  const name = rowName(session);
  const doing = doingNow(state);
  const id = session.sessionId;
  const under = doing !== null || facts !== '';
  return (
    <div
      role="option"
      aria-selected={selected}
      data-session={id}
      data-active={active || undefined}
      data-nested={nested || undefined}
      data-dim={dim || undefined}
      data-live={isLive(state) || undefined}
      data-under={under || undefined}
      data-unread={(state?.unread === true && !showsRunning(state)) || state?.state === 'needs-you' || undefined}
      onClick={(event) => actions.open(session, event.ctrlKey)}
      onAuxClick={(event) => {
        if (event.button === 1) actions.open(session, true);
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        actions.menu(id, { x: event.clientX, y: event.clientY });
      }}
      className="phone-row"
    >
      <span className="phone-row-text">
        <span className="phone-row-line">
          <span className="phone-row-dot">{nested && !isLive(state) ? <Icon name="nest" className="size-3 text-faint" /> : <StateDot state={state} tasks={false} />}</span>
          {device !== null && <DeviceIcon icon={device.icon} color={device.color} kind={device.kind} seed={device.id} size={15} offline={!device.online} label={device.online ? device.name : `${device.name}, offline`} />}
          <StartedMark sessionId={id} />
          <IncognitoMark on={session.incognito} className="size-3.5" />
          <span data-testid="row-name" className="phone-row-name">
            {marked(name, mark)}
          </span>
          {lock !== null && <Icon name="lock" className="size-3 flex-none text-faint" />}
          {terminal && <Icon name="term" className="size-3 flex-none text-faint" />}
          <KeepGoingMark view={keepGoing} />
          <AdminMark view={admin} />
          <KeepWarmMark view={keepWarm} />
          <MutedMark on={muted} />
          {otherTab && <Icon name="tab" className="size-3 flex-none text-faint" />}
          {(origin !== null || ago !== null) && (
            <span className="phone-row-end">
              {origin !== null && <span className="flair">{origin}</span>}
              {ago !== null && (
                <span data-testid="row-ago" className="phone-row-ago">
                  {ago}
                </span>
              )}
            </span>
          )}
        </span>
        {under && (
          <span data-testid="row-under" className="phone-row-under">
            {doing !== null && <span data-tone={doing.tone}>{doing.text}</span>}
            {facts !== '' &&
              facts.split(factLine).map((fact) => (
                <span key={fact} className="flair">
                  {fact}
                </span>
              ))}
          </span>
        )}
      </span>
      {members > 0 && (
        <button
          type="button"
          aria-label={`${members} nested`}
          aria-expanded={open}
          onClick={(event) => {
            event.stopPropagation();
            actions.nest(id, !open);
          }}
          className="phone-row-nest"
        >
          {members}
          <Icon name="down" className={`size-3.5 ${open ? '' : '-rotate-90'}`} />
        </button>
      )}
    </div>
  );
});

function Head({ head, mark, onFold, onMenu, onNew }: { head: PhoneHead; mark: string; onFold: (() => void) | null; onMenu?: ((at: { x: number; y: number }) => void) | undefined; onNew?: { label: string; run(): void } | undefined }) {
  return (
    <div data-testid="project-head" data-dim={head.dim || undefined} className="phone-project">
      <button
        type="button"
        aria-expanded={onFold === null ? undefined : head.open}
        onClick={() => onFold?.()}
        onContextMenu={(event) => {
          if (onMenu === undefined) return;
          event.preventDefault();
          onMenu({ x: event.clientX, y: event.clientY });
        }}
        className="phone-project-name"
      >
        {head.device === undefined ? (
          <span data-gone={(head.gone && head.away.length === 0) || undefined} className="phone-folder">
            <Icon name="folder" className="size-3" />
          </span>
        ) : (
          <DeviceIcon icon={head.device.icon} color={head.device.color} kind={head.device.kind} seed={head.device.id} size={22} tile offline={!head.device.online} />
        )}
        <span className="min-w-0 flex-1 truncate">
          {marked(head.name, mark)}
          {head.near !== undefined && <span className="ml-2 font-mono text-xs text-faint">{head.near}</span>}
        </span>
        {head.urgent !== undefined && <StateDot state={head.urgent} tasks={false} />}
        {head.device !== undefined && !head.device.self && !head.device.online && <span className="phone-mono">offline</span>}
        {head.gone && head.away.length === 0 && <span className="phone-mono">folder gone</span>}
        {[...new Map(head.away.map((place) => [place.device.id, place.device])).values()].map((device) => (
          <DeviceIcon key={device.id} icon={device.icon} color={device.color} kind={device.kind} seed={device.id} size={14} offline={!device.online} label={`On ${device.name}`} />
        ))}
        {head.pinned && <Icon name="pin" className="size-3 flex-none text-acc" />}
        <span data-testid="project-count" className="phone-mono">
          {head.count}
        </span>
        <span className={`flex-none text-faint ${onFold === null ? 'invisible' : head.open ? '' : '-rotate-90'}`}>
          <Icon name="down" className="size-3.5" />
        </span>
      </button>
      {onNew !== undefined && (
        <button type="button" aria-label={onNew.label} onClick={onNew.run} className="phone-button">
          <Icon name="plus" className="size-4.5" />
        </button>
      )}
    </div>
  );
}

const noStates: Props['states'] = {};

export function PhoneList({ sessions, states = noStates, held, activeSessionId, projectViews, now, onOpen, onProjectView, onLeave, onMarkRead, onMenu, onEdit = () => {}, view = defaultSettings, marks = { sessions: {}, projects: {} }, onProjectMenu, onNewSession, onNewSessionHere, onNewSessionOn, inTerminal, elsewhere, keepGoing, admin, keepWarm, loading = false, filter = '', groups = [], onGroup = () => {}, onGroupMenu, devices, note = null, onNoteGone, onSearch, onFilterOff }: Props) {
  const go = use(PhoneGoContext);
  const pair = useLayoutMode() === 'pair';
  const { keys, onTouch } = useHeldOrder(sessions, states);
  const box = useRef<HTMLDivElement | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const wanted = filter.trim();
  const stateOn = view.filterActive || view.filterUnread;
  const filtering = wanted !== '' || stateOn;
  const [archive, setArchive] = useState(false);
  if (archive && wanted === '') setArchive(false);
  const keep = useRef<string | null>(null);
  if (!stateOn || activeSessionId === null) keep.current = null;
  else if (filterByState(filterSessions(sessions, filter, view.filterMode), states, view.filterActive, view.filterUnread, null).some((session) => session.sessionId === activeSessionId)) keep.current = activeSessionId;
  else if (keep.current !== activeSessionId) keep.current = null;
  const parts = phoneParts({ sessions, states, held, projectViews, view: archive ? { ...view, showArchived: true } : view, marks, groups, devices, filter, keys, keep: keep.current });
  const inArchive = parts.some((item) => item.kind === 'archive');
  const ids = phoneSessions(parts);
  const sessionMark = view.filterMode === 'projects' ? '' : wanted;
  const projectMark = view.filterMode === 'sessions' ? '' : wanted;
  const severalPcs = (devices?.others.length ?? 0) > 0;
  useActiveRow(box, activeSessionId, sessions, pair);
  const latest = useRef({ onOpen, onMenu, onProjectView, go, states, devices });
  latest.current = { onOpen, onMenu, onProjectView, go, states, devices };
  const actions = useMemo<RowActions>(
    () => ({
      open(session, newTab) {
        const { sessionId, project } = session;
        const { states: live, devices: pcs } = latest.current;
        const pc = (pcs?.others.length ?? 0) === 0 ? null : (pcs?.of(sessionId) ?? pcs?.self)?.name;
        const marks = (
          <>
            {isBusy(live[sessionId]) && <StateDot state={live[sessionId]} tasks={false} />}
            <StartedMark sessionId={sessionId} />
          </>
        );
        latest.current.go?.open({ title: rowName(session), sub: barSub(project?.name, pc), to: sessionId, marks });
        latest.current.onOpen(sessionId, newTab);
      },
      menu: (sessionId, at) => latest.current.onMenu(sessionId, at),
      nest: (sessionId, open) => latest.current.onProjectView(nestKey(sessionId), { fold: open }),
    }),
    [],
  );
  const move = (by: number): void => {
    const at = selected === null ? -1 : ids.indexOf(selected);
    const next = ids[Math.min(Math.max(at + by, 0), ids.length - 1)];
    if (next !== undefined) setSelected(next);
  };
  const openSelected = (newTab: boolean): boolean | void => {
    const session = sessions.find((item) => item.sessionId === selected);
    return session === undefined ? false : actions.open(session, newTab);
  };
  const part = useKeyPart('Sidebar', {
    'sidebar.up': () => move(-1),
    'sidebar.down': () => move(1),
    'sidebar.first': () => move(-ids.length),
    'sidebar.last': () => move(ids.length),
    'sidebar.open': () => openSelected(false),
    'sidebar.open-new-tab': () => openSelected(true),
    'sidebar.leave': () => onLeave(),
    'sidebar.rename': () => (selected === null ? false : onEdit(selected)),
    'session.markRead': () => (selected === null || onMarkRead === undefined ? false : onMarkRead(selected)),
    'sidebar.menu': () => {
      if (selected === null) return false;
      const at = box.current?.querySelector(`[data-session="${CSS.escape(selected)}"]`)?.getBoundingClientRect();
      onMenu(selected, { x: at?.left ?? 0, y: at?.bottom ?? 0 });
    },
  });
  useEffect(() => {
    if (selected !== null) void box.current?.querySelector(`[data-session="${CSS.escape(selected)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [selected]);
  const shrunk = useRef<string | null>(null);
  useLayoutEffect(() => {
    const path = shrunk.current;
    if (path === null) return;
    shrunk.current = null;
    const section = [...(box.current?.querySelectorAll<HTMLElement>('section[data-path]') ?? [])].find((item) => item.dataset['path'] === path);
    void section?.scrollIntoView({ block: 'nearest' });
  }, [projectViews]);
  const rowView = ({ session, nested, dim, members, open }: PhoneRow, place: Extract<PhonePart, { kind: 'rows' }>['place']): ReactNode => {
    const id = session.sessionId;
    const away = elsewhere?.[id];
    const active = id === activeSessionId;
    return (
      <Row
        key={id}
        session={session}
        state={states[id]}
        facts={factsOf(session, view, place === 'pinned' || place === 'archived' || (place !== 'project' && flairOn(view, 'project'))).join(factLine)}
        origin={originOf(session, view)}
        ago={session.lastActivity === null || !flairOn(view, 'activity') ? null : formatAgo(session.lastActivity, now)}
        mark={sessionMark}
        members={members}
        open={open}
        nested={nested}
        dim={dim}
        active={active}
        selected={selected === id}
        otherTab={held.has(id) && !active}
        terminal={inTerminal?.has(id) === true}
        lock={away === undefined ? null : programName(away)}
        device={place === 'device' || devices === undefined || !(severalPcs || flairOn(view, 'device')) ? null : (devices.of(id) ?? devices.self)}
        keepGoing={keepGoing?.[id]}
        admin={admin?.[id]}
        keepWarm={keepWarm?.[id]}
        muted={marks.sessions[id]?.muted === true}
        actions={actions}
      />
    );
  };
  const newHere = (head: PhoneHead): { label: string; run(): void } | undefined => {
    const place = head.newOn;
    const open = (run: () => void) => () => {
      go?.open({ title: 'New Session', sub: head.name, to: formView });
      run();
    };
    if (place !== undefined && onNewSessionOn !== undefined) return { label: `New Session on ${place.device.name}`, run: open(() => onNewSessionOn(place.device.id, place.path)) };
    return head.local && onNewSessionHere !== undefined ? { label: 'New Session here', run: open(() => onNewSessionHere(head.path)) } : undefined;
  };
  const partView = (item: PhonePart): ReactNode => {
    if (item.kind === 'title')
      return (
        <h2 key={item.key} className="phone-list-title">
          {item.text}
        </h2>
      );
    if (item.kind === 'archive')
      return (
        <button key={item.key} type="button" onClick={() => setArchive(true)} className="phone-list-more">
          <Icon name="archive" className="size-3.5" />
          {item.count} in the Archive
        </button>
      );
    if (item.kind === 'group')
      return (
        <Fragment key={item.key}>
          <button
            type="button"
            data-testid="group-header"
            aria-expanded={filtering ? undefined : item.open}
            onClick={() => !filtering && onGroup({ do: 'fold', id: item.group.id, folded: !item.group.folded })}
            onContextMenu={(event) => {
              event.preventDefault();
              onGroupMenu?.(item.group.id, { x: event.clientX, y: event.clientY });
            }}
            className="phone-group"
          >
            {!filtering && (
              <span className={`text-faint ${item.open ? '' : '-rotate-90'}`}>
                <Icon name="down" className="size-3.5" />
              </span>
            )}
            <span className="min-w-0 truncate">{item.group.name}</span>
            <span className="phone-mono">{item.count}</span>
            {item.urgent !== undefined && <StateDot state={item.urgent} tasks={false} />}
          </button>
          {item.open && item.count === 0 && <p className="phone-group-empty">Hold a Project, then tap Move to group.</p>}
        </Fragment>
      );
    const { head, path } = item;
    const fold = item.fold;
    const kept = projectViews[path ?? allFoldKey];
    return (
      <section key={item.key} role="group" aria-label={item.label} data-path={path ?? undefined} className="phone-card">
        {(item.place === 'pinned' || item.place === 'archived') && <h2 className="phone-card-title">{item.label}</h2>}
        {head !== null && (
          <Head
            head={head}
            mark={projectMark}
            onFold={() => {
              if (filtering) return;
              if (head.open) shrunk.current = path;
              onProjectView(head.path, head.dim && head.device === undefined ? { opened: kept?.opened !== true } : { collapsed: kept?.collapsed !== true });
            }}
            onMenu={onProjectMenu === undefined || head.path === '' || head.device !== undefined ? undefined : (at) => onProjectMenu(head.path, at)}
            onNew={newHere(head)}
          />
        )}
        {item.rows.map((row) => rowView(row, item.place))}
        {item.hidden > 0 && path !== null && (
          <button type="button" onClick={() => onProjectView(path, { more: true })} className="phone-list-more">
            Show {item.hidden} more
          </button>
        )}
        {item.less && path !== null && (
          <button
            type="button"
            onClick={() => {
              shrunk.current = path;
              onProjectView(path, { more: false });
            }}
            className="phone-list-more"
          >
            Show less
          </button>
        )}
        {fold !== null && (
          <button type="button" aria-expanded={fold.open} disabled={filtering} onClick={() => onProjectView(path ?? allFoldKey, { fold: !fold.open })} className="phone-list-more">
            <Icon name="down" className={`size-3.5 ${fold.open ? '' : '-rotate-90'}`} />
            {fold.count} unimportant
          </button>
        )}
        {fold?.rows.map((row) => rowView(row, item.place))}
      </section>
    );
  };
  const empty = !loading && ids.length === 0 && !parts.some((item) => item.kind === 'group' || (item.kind === 'rows' && item.head !== null));
  const list = (
    <div
      ref={(element) => {
        box.current = element;
        return part(element);
      }}
      data-testid="sidebar-list"
      role="listbox"
      aria-label="Sessions"
      tabIndex={0}
      onPointerDown={onTouch}
      onTouchMove={onTouch}
      onWheel={onTouch}
      onKeyDown={(event) => {
        if (event.target === event.currentTarget && selected === null && ids.length > 0 && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) setSelected(activeSessionId !== null && ids.includes(activeSessionId) ? activeSessionId : (ids[0] ?? null));
      }}
      onBlur={() => setSelected(null)}
      className="flex flex-col pb-16 outline-none"
    >
      {parts.map(partView)}
      {loading && <Wait text="Reading the Session list…" className="px-3 py-4" />}
      {empty && (
        <div data-testid={filtering ? 'filter-empty' : 'list-empty'} className="phone-empty">
          <p>{!filtering ? 'No Sessions yet. Start one, and it shows here.' : wanted === '' ? `No ${stateKinds(view.filterActive, view.filterUnread)} Session now.` : inArchive ? 'Nothing else matches.' : 'No Session or Project matches.'}</p>
          {!filtering && onNewSession !== undefined && (
            <button
              type="button"
              onClick={() => {
                go?.open({ title: 'New Session', to: formView });
                onNewSession();
              }}
              className="btn btn-primary"
            >
              New Session
            </button>
          )}
          {wanted !== '' && onSearch !== undefined && (
            <button
              type="button"
              onClick={() => {
                go?.open({ title: 'Search', to: searchPage, nav: true });
                onSearch(wanted);
              }}
              className="btn btn-secondary"
            >
              Search in all text
            </button>
          )}
          {filtering && onFilterOff !== undefined && (
            <button type="button" onClick={onFilterOff} className="btn btn-secondary">
              Show all Sessions
            </button>
          )}
        </div>
      )}
    </div>
  );
  return (
    <>
      {list}
      {note !== null && <PhoneNote note={note} onGone={onNoteGone} />}
    </>
  );
}
