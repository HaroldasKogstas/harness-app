import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { clock, defineUi, fullTime, sameDay, stamp, type ListSort, type OpenAt, type PageProps, type PeerAnswer, type SelectOption } from '@harness/extension-api';
import { mergeLists, type Merged, type PlacedRow } from './merge.ts';
import { catchUpMs, createAlertQueue, notifies, soundDecision } from './alerts.ts';
import { audioTypes, blockKinds, chipNames, chips, defaultFilters, Filters, kindNames, muteForever, PageState, peerNotice, shared, soundKinds, waitKinds, type Alert, type AlertResult, type BuiltInSound, type Kind, type List, type Marked, type Row, type SoundKind } from './shared.ts';

const kindViews: Record<Kind, { glyph: string; color: string }> = {
  permission: { glyph: '!', color: 'text-acc' },
  question: { glyph: '?', color: 'text-acc' },
  plan: { glyph: '≡', color: 'text-acc2' },
  finished: { glyph: '✓', color: 'text-green' },
  error: { glyph: '✕', color: 'text-red' },
  prompt: { glyph: '›', color: 'text-faint' },
  limit: { glyph: '◔', color: 'text-red' },
  forecast: { glyph: '◔', color: 'text-faint' },
  harness: { glyph: '◆', color: 'text-muted' },
};

const eventColumns = [
  { id: 'time', name: 'Time', first: 'desc' as const },
  { id: 'session', name: 'Session' },
  { id: 'project', name: 'Project' },
  { id: 'kind', name: 'Kind' },
];

const pageSize = 200;
const dayMs = 24 * 60 * 60 * 1000;
const undoMs = 12_000;
const minuteMs = 60_000;

const dayStart = (at: number): number => new Date(new Date(at).toDateString()).getTime();

export function dayLabel(at: number, now: number): string {
  const day = dayStart(at);
  if (day === dayStart(now)) return 'Today';
  if (day === dayStart(dayStart(now) - dayMs / 2)) return 'Yesterday';
  const sameYear = new Date(at).getFullYear() === new Date(now).getFullYear();
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', ...(sameYear ? {} : { year: 'numeric' }) }).format(at);
}

export function openAt(row: Pick<Row, 'kind' | 'open' | 'target'>): OpenAt | undefined {
  if (row.open && blockKinds.includes(row.kind) && row.kind !== 'error') return { kind: 'card' };
  if (row.target === null) return row.kind === 'error' ? { kind: 'card' } : undefined;
  if (row.kind === 'finished') return { kind: 'turn', uuid: row.target };
  if (row.kind === 'prompt') return { kind: 'prompt', uuid: row.target };
  if (row.kind === 'error') return { kind: 'notice', uuid: row.target };
  return { kind: 'tool', toolUseId: row.target };
}

const filtersOf = (state: unknown): Filters | null => {
  const parsed = Filters.safeParse(state);
  return parsed.success ? parsed.data : null;
};

const rowsIn = (element: HTMLElement): HTMLElement[] => [...element.querySelectorAll<HTMLElement>('[data-testid="inbox-row"]')];

function moveFocus(event: KeyboardEvent<HTMLElement>): void {
  if (event.ctrlKey || event.altKey || event.shiftKey || event.metaKey || (event.target instanceof HTMLElement && event.target.closest('input, [role="menu"], [role="listbox"]') !== null)) return;
  const rows = rowsIn(event.currentTarget);
  const at = rows.findIndex((row) => row.contains(document.activeElement));
  const to = event.key === 'ArrowDown' ? Math.min(at + 1, rows.length - 1) : event.key === 'ArrowUp' ? Math.max(at - 1, 0) : event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1 : -1;
  if (to < 0) return;
  event.preventDefault();
  rows[to]?.focus();
}

const rowKey = (row: PlacedRow): string => `${row.device ?? ''}:${row.id}`;

const randomPick = ':random';

const choosePick = ':choose';

const fileName = (file: string): string => file.split(/[\\/]/).pop() ?? file;

function randomDetail(files: readonly string[], builtIn: readonly BuiltInSound[]): string {
  if (files.length === 0) return 'No files';
  const shipped = files.every((file) => builtIn.some((sound) => sound.file === file));
  return shipped ? `${files.length} built-in` : `${files.length} ${files.length === 1 ? 'file' : 'files'}`;
}

export default defineUi(shared, (api) => {
  function openPlace(place: string): void {
    if (/^https?:\/\//.test(place)) window.open(place, '_blank');
    else if (place === 'builds' || place === 'updates') api.openSettings(place);
    else if (place === 'settings') api.openPage('settings');
    else api.openPath(place);
  }

  const markCopies = (row: PlacedRow, read: boolean): Promise<unknown> => Promise.all(row.copies.map(({ device, id }) => api.call('markEvent', { id, read }, { device })));

  function open(row: PlacedRow, newTab: boolean): void {
    if (row.sessionId === null) {
      if (row.kind === 'harness') {
        if (row.target === null) return;
        if (row.device === null || /^https?:\/\//.test(row.target)) openPlace(row.target);
        else api.openRemote(row.device, null);
        return;
      }
      void markCopies(row, true);
      void api.runCommand('stats.open');
      return;
    }
    const at = openAt(row);
    api.openSession(row.sessionId, { newTab, ...(at === undefined ? {} : { at }), ...(row.device === null ? {} : { device: row.device }) });
  }

  let peerLists = { key: '', lists: new Map<string, List>() };

  const own = { home: (project: { path: string; name: string }) => project };

  function useLists(filters: Filters, limit: number, sort: ListSort | null): { list: Merged | null; answered: { key: string; limit: number } | null; problem: string | null; answers: ReadonlyArray<PeerAnswer<unknown>> } {
    const changes = api.useData('changes');
    const [list, setList] = useState<List | null>(null);
    const [answered, setAnswered] = useState<{ key: string; limit: number } | null>(null);
    const [problem, setProblem] = useState<string | null>(null);
    const key = JSON.stringify([filters, sort]);
    useEffect(() => {
      let current = true;
      api.call('list', { filters, limit, sort }).then(
        (next) => {
          if (!current) return;
          setProblem(null);
          setList(next);
          setAnswered({ key, limit });
        },
        (error: unknown) => {
          if (!current) return;
          setProblem(`The events could not be read: ${error instanceof Error ? error.message : String(error)}`);
          setList((old) => old ?? { waiting: [], list: [], more: false, projects: [] });
          setAnswered({ key, limit });
        },
      );
      return () => {
        current = false;
      };
    }, [key, limit, changes]);
    const peers = api.usePeerDevices();
    const projects = api.usePeerProjects();
    const lists = api.usePeerData('view', peers, (device) => JSON.stringify({ filters: { ...filters, offProjects: projects.folders(device, filters.offProjects) }, limit, sort }));
    const merged = useMemo(() => {
      if (peerLists.key !== key) peerLists = { key, lists: new Map() };
      const theirs = lists.flatMap((answer) => {
        if (answer.state === 'ok') peerLists.lists.set(answer.device, answer.value);
        const value = answer.state === 'missing' ? undefined : peerLists.lists.get(answer.device);
        return value === undefined ? [] : [{ device: answer.device, list: value, home: (project: { path: string; name: string }) => projects.home(answer.device, project) }];
      });
      return list === null ? null : mergeLists([{ device: null, list, ...own }, ...theirs], limit, sort);
    }, [list, lists, limit, key, projects]);
    return { list: merged, answered, problem, answers: lists };
  }

  function EventRow({ row, inBlock, dated = false }: { row: PlacedRow; inBlock: boolean; dated?: boolean }) {
    const kind = kindViews[row.kind];
    const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
    api.usePopup(menu === null ? null : () => setMenu(null));
    const sessionId = row.sessionId;
    const mark = (event: MouseEvent, action: 'read' | 'unread' | 'completed'): Promise<unknown> => {
      event.stopPropagation();
      setMenu(null);
      if (sessionId === null) return markCopies(row, action === 'read');
      return api.call('mark', { sessionId, action }, { device: row.device });
    };
    const markable = sessionId !== null || row.kind === 'limit';
    const hasPeers = api.usePeerDevices().length > 0;
    return (
      <li
        data-testid="inbox-row"
        data-unread={row.unread}
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.target !== event.currentTarget) return;
          event.preventDefault();
          open(row, event.ctrlKey);
        }}
        onClick={(event) => open(row, event.ctrlKey)}
        onMouseDown={(event) => event.button === 1 && event.preventDefault()}
        onAuxClick={(event) => {
          if (event.button === 1) open(row, true);
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          if (sessionId !== null) api.openSessionMenu(sessionId, { x: event.clientX, y: event.clientY }, { device: row.device });
          else if (row.kind === 'limit') setMenu({ x: event.clientX, y: event.clientY });
        }}
        className={`group flex min-h-[42px] cursor-default items-center gap-3 rounded-md px-3 py-1.5 hover:bg-hover ${row.unread ? 'font-semibold' : ''}`}
      >
        <span className="flex w-2 flex-none justify-center">{row.unread && <span data-testid="unread-dot" className="dot dot-unread" title="Unread" />}</span>
        <span role="img" aria-label={kindNames[row.kind]} title={kindNames[row.kind]} className={`w-4 flex-none text-center font-mono ${kind.color}`}>
          {kind.glyph}
        </span>
        {hasPeers && <span className="flex w-3 flex-none">{row.device !== null && <api.DeviceIcon device={row.device} />}</span>}
        <span title={fullTime(row.at)} className={`${dated ? 'w-24 whitespace-nowrap' : 'w-10'} flex-none font-mono text-[11.5px] text-faint`}>
          {dated ? stamp(row.at) : clock(row.at)}
        </span>
        <span className="flex w-[clamp(7rem,24%,26rem)] min-w-0 flex-none flex-col leading-tight">
          {row.project !== null && <span className="truncate text-[11px] font-normal text-faint">{row.project.name}</span>}
          <span className="truncate" title={row.name}>
            {row.name}
          </span>
        </span>
        <span data-testid="inbox-text" className="min-w-0 flex-1 truncate" title={row.text}>
          {row.text}
        </span>
        {markable && (
          <span className="hidden flex-none gap-1 font-normal group-focus-within:flex group-hover:flex">
            <api.BusyButton className="btn btn-secondary h-7 px-2 text-[12px]" onClick={(event) => mark(event, row.unread ? 'read' : 'unread')}>
              {row.unread ? 'Mark as read' : 'Mark as unread'}
            </api.BusyButton>
            {inBlock && (
              <api.BusyButton className="btn btn-secondary h-7 px-2 text-[12px]" onClick={(event) => mark(event, 'completed')}>
                Mark as completed
              </api.BusyButton>
            )}
          </span>
        )}
        {row.moreUnread !== undefined && (
          <span data-testid="inbox-more" className="chip flex-none text-muted" title={`${row.moreUnread} more unread ${row.moreUnread === 1 ? 'event' : 'events'} of this Session`}>
            +{row.moreUnread}
          </span>
        )}
        {row.sessions.length > 0 && <span className="max-w-[30%] min-w-0 flex-none truncate text-muted">{row.sessions.join(', ')}</span>}
        {row.counts !== null && row.counts.files > 0 && row.target !== null && sessionId !== null && api.hasCommand('diff-review.open') && (
          <button
            type="button"
            data-testid="inbox-counts"
            className="flex-none text-acc2 hover:underline"
            onClick={(event) => {
              event.stopPropagation();
              if (row.device !== null) return open(row, event.ctrlKey);
              api.openSession(sessionId, { newTab: event.ctrlKey });
              void api.runCommand('diff-review.open', { sessionId, args: row.target ?? '' });
            }}
          >
            {`${row.counts.files} ${row.counts.files === 1 ? 'file' : 'files'} +${row.counts.added} −${row.counts.removed}`}
          </button>
        )}
        {row.outcome !== null && <span className="chip flex-none text-muted">{row.outcome}</span>}
        <span className="flex min-w-2 flex-none items-center gap-1">{row.state !== null && <api.StateDot state={{ ...row.state, unread: false }} />}</span>
        {menu !== null && (
          <ul role="menu" aria-label="Limit menu" style={{ left: menu.x, top: menu.y }} className="pane unzoom fixed z-50 p-1 font-normal" onMouseLeave={() => setMenu(null)}>
            <li role="menuitem" tabIndex={-1} className="cursor-default rounded px-3 py-1 hover:bg-hover" onClick={(event) => void mark(event, row.unread ? 'read' : 'unread')}>
              {row.unread ? 'Mark as read' : 'Mark as unread'}
            </li>
          </ul>
        )}
      </li>
    );
  }

  function DayList({ rows, flat }: { rows: readonly PlacedRow[]; flat: boolean }) {
    const [now, setNow] = useState(Date.now);
    useEffect(() => {
      const timer = setInterval(() => setNow((old) => (sameDay(old, Date.now()) ? old : Date.now())), minuteMs);
      return () => clearInterval(timer);
    }, []);
    if (flat)
      return (
        <ul aria-label="Events" className="flex flex-col">
          {rows.map((row) => (
            <EventRow key={rowKey(row)} row={row} inBlock={false} dated />
          ))}
        </ul>
      );
    const days: Array<{ label: string; rows: PlacedRow[] }> = [];
    for (const row of rows) {
      const label = dayLabel(row.at, now);
      if (days.at(-1)?.label === label) days.at(-1)?.rows.push(row);
      else days.push({ label, rows: [row] });
    }
    return (
      <ul aria-label="Events" className="flex flex-col">
        {days.map((day) => (
          <li key={day.label} className="flex flex-col">
            <h3 data-testid="day-line" className="type-module-title px-3 pt-3 pb-1">
              {day.label}
            </h3>
            <ul className="flex flex-col">
              {day.rows.map((row) => (
                <EventRow key={rowKey(row)} row={row} inBlock={false} />
              ))}
            </ul>
          </li>
        ))}
      </ul>
    );
  }

  function MarkAll({ size = '' }: { size?: string }) {
    const [marked, setMarked] = useState<ReadonlyArray<Marked & { device: string | null }> | null>(null);
    const peers = api.usePeerDevices();
    const places = (): Array<string | null> => [null, ...peers.filter((peer) => peer.online).map((peer) => peer.deviceId)];
    const markAll = async (): Promise<void> => {
      const done = await Promise.allSettled(places().map(async (device) => ({ ...(await api.call('markAll', {}, { device })), device })));
      setMarked(done.flatMap((item) => (item.status === 'fulfilled' ? [item.value] : [])));
      const failed = done.find((item) => item.status === 'rejected');
      if (failed !== undefined) throw failed.reason;
    };
    useEffect(() => {
      if (marked === null) return;
      const timer = setTimeout(() => setMarked(null), undoMs);
      return () => clearTimeout(timer);
    }, [marked]);
    const count = (marked ?? []).reduce((sum, item) => sum + item.sessions.length + item.events.length, 0);
    if (marked !== null && count > 0)
      return (
        <api.BusyButton className={`btn btn-secondary ${size}`} title={`${count} marked as read. Click to make ${count === 1 ? 'it' : 'them'} unread again.`} onClick={() => Promise.all(marked.map(({ device, ...item }) => api.call('undoMarkAll', item, { device }))).then(() => setMarked(null))}>
          {`Undo: ${count} marked as read`}
        </api.BusyButton>
      );
    return (
      <api.BusyButton busyText="Marking…" className={`btn btn-secondary ${size}`} onClick={markAll}>
        Mark all as read
      </api.BusyButton>
    );
  }

  function InboxPage({ state, setState }: PageProps) {
    const last = api.useData('last');
    const filters = filtersOf(state) ?? last ?? defaultFilters;
    const place = PageState.safeParse(state).data ?? null;
    const [limit, setLimit] = useState(place?.limit ?? pageSize);
    const projectBox = useRef<HTMLSpanElement>(null);
    const searchBox = api.useSearchBox();
    const sort = api.useListSort('inbox.events');
    const key = JSON.stringify([filters, sort]);
    const { list, answered, problem, answers } = useLists(filters, limit, sort);
    const scroller = useRef<HTMLDivElement>(null);
    const restored = useRef(false);
    const shownKey = useRef(key);
    const keep = useRef<{ filters: Filters; scroll: number; limit: number }>({ filters, scroll: place?.scroll ?? 0, limit });
    keep.current.filters = filters;

    useEffect(() => {
      if (document.activeElement?.closest('input, textarea, [contenteditable="true"]') == null) scroller.current?.focus({ preventScroll: true });
    }, []);

    useLayoutEffect(() => {
      const element = scroller.current;
      if (element === null || answered === null || answered.key !== key) return;
      if (!restored.current) {
        restored.current = true;
        element.scrollTop = keep.current.scroll;
      } else if (shownKey.current !== key) element.scrollTop = 0;
      shownKey.current = key;
    }, [answered, key]);

    const remember = (scroll: number, size: number): void => {
      if (!restored.current || (keep.current.scroll === scroll && keep.current.limit === size)) return;
      keep.current = { filters: keep.current.filters, scroll, limit: size };
      setState({ ...keep.current.filters, scroll, limit: size });
    };

    useEffect(() => {
      searchBox({ focus: () => projectBox.current?.querySelector('button')?.focus() });
      return () => searchBox(null);
    }, []);

    const change = (next: Partial<Filters>): void => {
      const value = { ...filters, ...next };
      keep.current = { filters: value, scroll: 0, limit: pageSize };
      setState(value);
      setLimit(pageSize);
      void api.call('remember', value);
    };

    const narrowed = filters.chip !== 'all' || filters.unread || filters.noProjects || filters.offProjects.length > 0;
    return (
      <div
        ref={scroller}
        tabIndex={-1}
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-6 outline-none"
        onKeyDown={moveFocus}
        onScroll={(event) => {
          const element = event.currentTarget;
          const more = list?.more === true && element.scrollHeight - element.scrollTop - element.clientHeight < 1200 && list.list.length >= limit;
          if (more) setLimit(limit + pageSize);
          remember(element.scrollTop, more ? limit + pageSize : limit);
        }}
      >
        <div className="flex items-center gap-3">
          <h1 className="text-xl">Inbox</h1>
          {list !== null && answered?.key !== key && <api.Wait text="Reading the events…" className="text-muted" />}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Filters" className="flex gap-1.5">
            {chips.map((chip) => (
              <button key={chip} type="button" aria-pressed={filters.chip === chip} onClick={() => change({ chip })} className={`chip ${filters.chip === chip ? 'text-text' : 'text-faint'}`}>
                {chipNames[chip]}
              </button>
            ))}
          </div>
          <api.Checkbox checked={filters.unread} onChange={(unread) => change({ unread })} className="text-muted">
            Unread only
          </api.Checkbox>
          <span ref={projectBox}>
            <api.ProjectFilter projects={list?.projects ?? []} off={filters.offProjects} none={filters.noProjects} onChange={(offProjects, noProjects) => change({ offProjects, noProjects })} />
          </span>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <api.SortMenu list="inbox.events" own={{ by: 'time', direction: 'desc' }} columns={eventColumns} />
            <MarkAll size="h-7" />
            <MuteButton size="h-7" />
          </div>
        </div>
        {problem !== null && (
          <p role="alert" className="text-red">
            {problem}
          </p>
        )}
        <api.DeviceLines answers={answers} missing="events" />
        {list === null && <api.Wait text="Reading the events…" />}
        {list !== null && list.waiting.length > 0 && (
          <section aria-label="Waiting for you" className="pane flex flex-none flex-col gap-1 p-2">
            <h2 className="type-module-title px-3 py-1">Waiting for you</h2>
            <ul className="flex flex-col">
              {list.waiting.map((row) => (
                <EventRow key={rowKey(row)} row={row} inBlock />
              ))}
            </ul>
          </section>
        )}
        {list !== null && filters.chip !== 'needs-you' && <DayList rows={list.list} flat={sort !== null && sort.by !== 'time'} />}
        {list !== null && answered?.key === key && answered.limit !== limit ? <api.Wait text="Reading more events…" /> : null}
        {list !== null && answered?.key === key && list.waiting.length === 0 && list.list.length === 0 && answers.some((answer) => answer.state === 'asking') && <api.Wait text="Reading the events…" />}
        {list !== null && answered?.key === key && problem === null && list.waiting.length === 0 && list.list.length === 0 && !answers.some((answer) => answer.state === 'asking') && (
          <p className="flex items-center gap-3 text-muted">
            {filters.chip === 'needs-you' ? 'Nothing waits for you.' : filters.unread ? 'Nothing unread.' : 'No events.'}
            {narrowed && (
              <button type="button" className="btn btn-secondary h-7" onClick={() => change(defaultFilters)}>
                Show all events
              </button>
            )}
          </p>
        )}
      </div>
    );
  }

  const unreadFilters: Filters = { ...defaultFilters, unread: true };

  function PreviewRow({ row, onClose }: { row: PlacedRow; onClose(): void }) {
    const kind = kindViews[row.kind];
    const sessionId = row.sessionId;
    const markRead = (): Promise<unknown> => (sessionId === null ? markCopies(row, true) : api.call('mark', { sessionId, action: 'read' }, { device: row.device }));
    return (
      <li data-testid="inbox-preview-row" className="flex min-w-0 items-center gap-2 rounded-[3px] px-2 py-1.5 hover:bg-hover">
        <button
          type="button"
          onClick={(event) => {
            onClose();
            open(row, event.ctrlKey);
            if (sessionId !== null) void markRead();
          }}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <span role="img" aria-label={kindNames[row.kind]} className={`w-4 flex-none text-center font-mono ${kind.color}`}>
            {kind.glyph}
          </span>
          <span className="flex w-44 min-w-0 flex-none flex-col leading-tight">
            <span className="truncate text-[11px] text-faint">{row.project?.name ?? ''}</span>
            <span className="flex min-w-0 items-center gap-1.5 text-text">
              {row.device !== null && <api.DeviceIcon device={row.device} />}
              <span className="min-w-0 truncate">{row.name}</span>
            </span>
          </span>
          <span className="flex min-w-0 flex-1 flex-col leading-tight">
            <span className="font-mono text-[11px] text-faint" title={fullTime(row.at)}>
              {stamp(row.at)}
            </span>
            <span data-testid="inbox-text" className="truncate text-muted">
              {row.text}
            </span>
          </span>
          {row.moreUnread !== undefined && <span className="chip flex-none text-muted">+{row.moreUnread}</span>}
        </button>
        <api.BusyButton title="Mark as read" className="btn btn-secondary h-7 flex-none px-2 text-[12px]" onClick={markRead}>
          Mark as read
        </api.BusyButton>
      </li>
    );
  }

  function Preview({ onClose }: { onClose(): void }) {
    const { list, problem, answers } = useLists(unreadFilters, pageSize, null);
    const rows = list === null ? [] : [...list.waiting, ...list.list];
    return (
      <div className="flex w-[540px] max-w-[90vw] min-h-0 flex-col">
        <h2 className="type-module-title px-3 pt-2.5 pb-1">New in the Inbox</h2>
        {list === null && problem === null && <api.Wait text="Reading the events…" className="px-3 py-2" />}
        {problem !== null && (
          <p role="alert" className="px-3 py-2 text-red">
            {problem}
          </p>
        )}
        <api.DeviceLines answers={answers} missing="events" className="px-3 pb-1" />
        {list !== null && rows.length === 0 && problem === null && <p className="px-3 py-2 text-muted">Nothing new needs you.</p>}
        {rows.length > 0 && (
          <ul aria-label="Unread events" className="flex min-h-0 flex-col overflow-y-auto px-1">
            {rows.map((row) => (
              <PreviewRow key={rowKey(row)} row={row} onClose={onClose} />
            ))}
          </ul>
        )}
        <div className="flex items-center gap-1.5 border-t border-line px-2 py-2">
          {list !== null && <MarkAll />}
          <button
            type="button"
            className="btn btn-secondary ml-auto"
            onClick={() => {
              onClose();
              api.openPage(`${api.name}.main`);
            }}
          >
            Open the Inbox
          </button>
        </div>
      </div>
    );
  }

  function MuteButton({ size = '' }: { size?: string }) {
    const muted = api.useData('muted') ?? null;
    return (
      <api.BusyButton aria-pressed={muted !== null} className={`btn btn-secondary ${size} ${muted === null ? '' : 'text-acc2'}`} title={muted === null ? 'Mute the sounds until you turn them on' : muted >= muteForever ? 'Muted until you turn the sounds on' : `Muted until ${stamp(muted)}`} onClick={() => api.call('mute', { on: muted === null })}>
        Mute sounds
      </api.BusyButton>
    );
  }

  function openAlert(alert: Alert): void {
    if (alert.device !== undefined) {
      api.openRemote(alert.device, alert.sessionId);
      return;
    }
    if (alert.sessionId === null) {
      void api.call('markEvent', { id: alert.id, read: true });
      void api.runCommand('stats.open');
      return;
    }
    const at = openAt(alert);
    api.openSession(alert.sessionId, at === undefined ? {} : { at });
  }

  function MuteLink() {
    const muted = api.useData('muted') ?? null;
    const current = useRef(muted);
    current.current = muted;
    useEffect(() => {
      api.setMuted(muted);
    }, [muted]);
    useEffect(
      () =>
        api.onMuteToggle((request) => {
          if (request === 'toggle') void api.call('mute', { on: current.current === null });
          else if (request === 'off') void api.call('mute', { on: false });
          else void api.call('mute', { on: true, minutes: request.minutes });
        }),
      [],
    );
    return null;
  }

  function AlertPlayer() {
    const list = api.useData('alerts');
    const heard = api.useData('heard');
    const muted = api.useData('muted') ?? null;
    const viewing = api.useData('viewing');
    const folder = api.useSetting('soundFolder');
    const volume = api.useSetting('volume');
    const sounds = api.useSetting('sounds');
    const notifications = api.useSetting('notifications');
    const picks = api.useSetting('soundPicks');
    const settings = useRef({ folder, volume, sounds, notifications, picks, muted });
    settings.current = { folder, volume, sounds, notifications, picks, muted };
    const shown = useRef(new Map<string, Alert>());
    useEffect(
      () =>
        api.onNotificationClick((id) => {
          const alert = shown.current.get(id);
          shown.current.delete(id);
          if (alert !== undefined) openAlert(alert);
          else if (id === 'limits') {
            void api.call('readNewestLimit', {});
            void api.runCommand('stats.open');
          } else if (id.includes(':')) {
            const cut = id.lastIndexOf(':');
            const sessionId = id.slice(cut + 1);
            api.openRemote(id.slice(0, cut), sessionId === 'limits' ? null : sessionId);
          } else api.openSession(id, {});
        }),
      [],
    );
    useEffect(() => {
      for (const sessionId of viewing ?? []) {
        if (!shown.current.has(sessionId)) continue;
        shown.current.delete(sessionId);
        api.closeNotification(sessionId);
      }
    }, [viewing]);
    const done = useRef<number | null>(null);
    const run = useRef<string | null>(null);
    const queue = useMemo(
      () =>
        createAlertQueue({
          files: async (kind) => (await api.call('soundFiles', { folder: settings.current.folder ?? null, kind, pick: settings.current.picks?.[kind] ?? null })).files,
          play: (file) => api.playSound(file, (settings.current.volume ?? 100) / 100),
        }),
      [],
    );
    useEffect(() => {
      if (list === undefined || heard === undefined) return;
      const top = list.at(-1)?.seq ?? 0;
      const listRun = list.at(-1)?.run ?? run.current ?? heard.run;
      const catchUp = done.current === null;
      if (catchUp) {
        if (listRun !== heard.run) return;
        done.current = heard.seq;
      } else if (listRun !== run.current) done.current = 0;
      run.current = listRun;
      const report = (alert: Alert, result: AlertResult, file?: string): void => void api.call('alerted', { run: alert.run, seq: alert.seq, result, ...(file === undefined ? {} : { file }) }).catch(() => {});
      for (const alert of list) {
        if (alert.seq <= (done.current ?? 0)) continue;
        if (catchUp && alert.at < Date.now() - catchUpMs) {
          report(alert, 'stale');
          continue;
        }
        const muteNow = settings.current.muted !== null && settings.current.muted > Date.now();
        const result = soundDecision(alert, (kind) => settings.current.sounds?.[kind] !== false, muteNow);
        const queued = result === 'queued' && queue.enqueue(alert.kind, (played) => report(alert, played.result, played.file));
        report(alert, result === 'queued' && !queued ? 'merged' : result);
        if (notifies(alert, (kind) => settings.current.notifications?.[kind] !== false)) {
          const id = alert.device === undefined ? (alert.sessionId ?? 'limits') : peerNotice(alert.device, alert.sessionId);
          shown.current.set(id, alert);
          api.notify({ id, title: alert.project === null ? alert.name : `${alert.name} · ${alert.project}`, body: alert.text });
        }
      }
      done.current = Math.max(done.current ?? 0, top);
    }, [list, heard]);
    return null;
  }

  function KindRow({ kind }: { kind: SoundKind }) {
    const folder = api.useSetting('soundFolder') ?? null;
    const sounds = api.useSetting('sounds');
    const notifications = api.useSetting('notifications');
    const picks = api.useSetting('soundPicks');
    const volume = api.useSetting('volume') ?? 100;
    const pick = picks?.[kind] ?? null;
    const [choices, setChoices] = useState<{ builtIn: BuiltInSound[]; files: string[]; random: string[]; picked: { files: string[]; missing: boolean } } | null>(null);
    useEffect(() => {
      api.call('soundChoices', { folder, kind, pick }).then(setChoices, () => setChoices({ builtIn: [], files: [], random: [], picked: { files: [], missing: false } }));
    }, [folder, kind, pick]);
    const setPick = (next: string | null): void => {
      const others = Object.fromEntries(Object.entries(picks ?? {}).filter(([name]) => name !== kind));
      const value = next === null ? others : { ...others, [kind]: next };
      api.setSetting('soundPicks', Object.keys(value).length === 0 ? undefined : value);
    };
    const choose = (): void => void api.openDialog({ filters: [{ name: 'Audio files', extensions: [...audioTypes] }] }).then((file) => file !== null && setPick(file));
    const options: Array<SelectOption> =
      choices === null
        ? []
        : [
            { value: randomPick, label: 'Random', detail: randomDetail(choices.random, choices.builtIn) },
            ...choices.builtIn.map((sound, index) => ({ value: sound.id, label: sound.name, detail: 'Built-in', line: index === 0 })),
            ...choices.files.map((file, index) => ({ value: file, label: fileName(file), detail: 'Sound folder', line: index === 0 })),
            ...(pick === null || choices.builtIn.some((sound) => sound.id === pick) || choices.files.includes(pick) ? [] : [{ value: pick, label: fileName(pick), detail: choices.picked.missing ? 'Missing' : 'Your file', line: true }]),
            { value: choosePick, label: 'Choose a file…', line: true },
          ];
    const playable = choices?.picked.files ?? [];
    return (
      <tr data-testid="sound-kind" data-kind={kind}>
        <td className="py-1 pr-3 whitespace-nowrap">{kindNames[kind]}</td>
        <td className="pr-3">
          <api.Checkbox label={`${kindNames[kind]} sound`} checked={sounds?.[kind] !== false} onChange={(on) => api.setSetting('sounds', { ...sounds, [kind]: on })} />
        </td>
        <td className="py-1 pr-3">
          {choices === null ? (
            <api.Wait text="Reading the files…" />
          ) : (
            <div className="flex flex-col gap-0.5">
              <api.Select label={`${kindNames[kind]} sound file`} value={pick ?? randomPick} options={options} onChange={(value) => (value === choosePick ? choose() : setPick(value === randomPick ? null : value))} className="w-[clamp(8.5rem,7.5vw,14rem)]" />
              {choices.picked.missing && <span className="text-red">The file is missing, so Random plays.</span>}
            </div>
          )}
        </td>
        <td className="py-1 pr-3">
          <span className="flex flex-wrap gap-1.5">
            <button type="button" className="btn btn-secondary h-7 px-2 text-[12px]" disabled={playable.length === 0} onClick={() => playable.length > 0 && void api.playSound(playable[Math.floor(Math.random() * playable.length)] ?? '', volume / 100)}>
              Play
            </button>
            <api.BusyButton className="btn btn-secondary h-7 px-2 text-[12px]" onClick={() => api.call('openFolder', { folder, kind }).then((answer) => api.openPath(answer.path))}>
              Open folder
            </api.BusyButton>
          </span>
        </td>
        <td>
          <api.Checkbox label={`${kindNames[kind]} Windows notification`} checked={notifications?.[kind] !== false} onChange={(on) => api.setSetting('notifications', { ...notifications, [kind]: on })} />
        </td>
      </tr>
    );
  }

  function SoundSection() {
    const folder = api.useSetting('soundFolder');
    const volume = api.useSetting('volume') ?? 100;
    const saveFolder = (text: string): void => {
      const next = text.trim().replace(/^"(.*)"$/, '$1');
      if (next !== (folder ?? '')) api.setSetting('soundFolder', next === '' ? undefined : next);
    };
    return (
      <>
        <api.SettingRow name="Sound folder" changed={folder !== undefined} onReset={() => api.setSetting('soundFolder', undefined)} note="Random plays a file of the folder of the kind in the sound folder, else a file at the top of the sound folder, else a built-in sound.">
          <input key={folder ?? ''} className="field h-7 w-[26rem]" aria-label="Sound folder" spellCheck={false} placeholder="sounds in the Claude folder" defaultValue={folder ?? ''} onBlur={(event) => saveFolder(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && saveFolder(event.currentTarget.value)} />
          <button type="button" className="btn btn-secondary" onClick={() => void api.pickFolder(folder ?? null).then((picked) => picked !== null && saveFolder(picked))}>
            Browse…
          </button>
        </api.SettingRow>
        <api.SettingRow name="Volume" setting="volume" changed={volume !== 100} onReset={() => api.setSetting('volume', undefined)}>
          <api.Range slow label="Volume" min={0} max={100} value={volume} onChange={(next) => api.setSetting('volume', next)} />
          <span className="w-10 text-muted">{volume}%</span>
          <MuteButton />
        </api.SettingRow>
        <table className="ml-3 w-max">
          <thead>
            <tr className="text-left text-muted">
              <th className="pr-3 font-normal whitespace-nowrap">Alert</th>
              <th className="pr-3 font-normal whitespace-nowrap">Sound</th>
              <th className="pr-3 font-normal">File</th>
              <th className="pr-3 font-normal" />
              <th className="font-normal [overflow-wrap:normal]">Windows notification</th>
            </tr>
          </thead>
          <tbody>
            {soundKinds.map((kind) => (
              <KindRow key={kind} kind={kind} />
            ))}
          </tbody>
        </table>
      </>
    );
  }

  return {
    background: AlertPlayer,
    windowBackground: MuteLink,
    settings: { title: 'Audio', group: 'app', names: ['Audio', 'Sound folder', 'Volume', 'Sound', 'Built-in sound', 'Random', 'Choose a file', 'Windows notification', 'Play', 'Open folder', 'Mute sounds'], component: SoundSection },
    pages: [{ id: 'main', title: 'Inbox', component: InboxPage, button: { count: 'unread', peerCount: (state) => state.unread === true || (state.state === 'needs-you' && state.viewing !== true && state.waitRead !== true && waitKinds.some((kind) => kind === state.needs?.kind)), preview: Preview }, label: (state: unknown) => chipNames[(filtersOf(state) ?? defaultFilters).chip] }],
  };
});
