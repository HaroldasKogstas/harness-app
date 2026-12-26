import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { clock, defineUi, fullTime, sameDay, stamp, type IconName, type ListSort, type OpenAt, type PageProps, type PeerAnswer, type SelectOption } from '@harness/extension-api';
import { mergeLists, type Merged, type PlacedRow } from './merge.ts';
import { catchUpMs, createAlertQueue, notifies, soundDecision } from './alerts.ts';
import { audioTypes, blockKinds, chipNames, chips, countsOnPeer, defaultFilters, Filters, kindNames, muteForever, PageState, peerNotice, shared, soundKinds, waitKinds, type Alert, type AlertResult, type BuiltInSound, type Kind, type List, type Marked, type Row, type SoundKind } from './shared.ts';

const kindViews: Record<Kind, { icon: IconName; color: string }> = {
  permission: { icon: 'shield', color: 'text-acc' },
  question: { icon: 'ask', color: 'text-acc' },
  plan: { icon: 'tasks', color: 'text-acc' },
  finished: { icon: 'check', color: 'text-green' },
  error: { icon: 'alert', color: 'text-red' },
  prompt: { icon: 'message', color: 'text-faint' },
  limit: { icon: 'hour', color: 'text-red' },
  forecast: { icon: 'hour', color: 'text-faint' },
  harness: { icon: 'info', color: 'text-muted' },
};

const alphabet = ['A to Z', 'Z to A'] as const;

const eventSort = {
  list: 'inbox.events',
  own: { by: 'time', direction: 'desc' as const },
  columns: [
    { id: 'time', name: 'Time', first: 'desc' as const, ways: ['Oldest first', 'Newest first'] as const },
    { id: 'session', name: 'Session', ways: alphabet },
    { id: 'project', name: 'Project', ways: alphabet },
    { id: 'kind', name: 'Kind', ways: alphabet },
  ],
};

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

const rowsIn = (element: HTMLElement): HTMLElement[] => [...element.querySelectorAll<HTMLElement>('[data-testid="inbox-row"], [data-testid="inbox-preview-row"]')];

const keepsArrows = (target: EventTarget): boolean => target instanceof HTMLElement && ((target instanceof HTMLInputElement && target.type !== 'checkbox') || target.closest('[role="menu"], [role="listbox"]') !== null);

function moveFocus(event: KeyboardEvent<HTMLElement>): void {
  if (event.ctrlKey || event.altKey || event.shiftKey || event.metaKey || keepsArrows(event.target)) return;
  const rows = rowsIn(event.currentTarget);
  const at = rows.findIndex((row) => row.contains(document.activeElement));
  const to = event.key === 'ArrowDown' ? Math.min(at + 1, rows.length - 1) : event.key === 'ArrowUp' ? Math.max(at - 1, 0) : event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1 : -1;
  if (to < 0) return;
  event.preventDefault();
  rows[to]?.focus();
}

const rowKey = (row: PlacedRow): string => `${row.device ?? ''}:${row.id}`;

const deskSounds = ['Sound folder', 'Volume', 'Sound', 'Built-in sound', 'Random', 'Choose a file', 'Windows notification', 'Play', 'Open folder', 'Mute sounds'];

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

  type Answer<L> = { key: string; limit: number; sort: ListSort | null; list: L };

  function useLists(filters: Filters, limit: number, sort: ListSort | null): { shown: Answer<Merged> | null; problem: string | null; answers: ReadonlyArray<PeerAnswer<unknown>> } {
    const changes = api.useData('changes');
    const [ours, setOurs] = useState<Answer<List> | null>(null);
    const [problem, setProblem] = useState<string | null>(null);
    const key = JSON.stringify([filters, sort]);
    useEffect(() => {
      let current = true;
      api.call('list', { filters, limit, sort }).then(
        (list) => {
          if (!current) return;
          setProblem(null);
          setOurs({ key, limit, sort, list });
        },
        (error: unknown) => {
          if (!current) return;
          setProblem(`The events could not be read: ${error instanceof Error ? error.message : String(error)}`);
          setOurs((old) => ({ sort, list: { waiting: [], list: [], more: false, projects: [] }, ...old, key, limit }));
        },
      );
      return () => {
        current = false;
      };
    }, [key, limit, changes]);
    const peers = api.usePeerDevices();
    const projects = api.usePeerProjects();
    const lists = api.usePeerData('view', peers, (device) => JSON.stringify({ filters: { ...filters, offProjects: projects.folders(device, filters.offProjects) }, limit, sort }));
    const hold = api.usePeerHold(ours?.key === key && lists.some((answer) => answer.state === 'asking' && !(peerLists.key === key && peerLists.lists.has(answer.device))));
    const last = useRef<Answer<Merged> | null>(null);
    const shown = useMemo(() => {
      if (peerLists.key !== key) peerLists = { key, lists: new Map() };
      const theirs = lists.flatMap((answer) => {
        if (answer.state === 'ok') peerLists.lists.set(answer.device, answer.value);
        const value = answer.state === 'missing' ? undefined : peerLists.lists.get(answer.device);
        return value === undefined ? [] : [{ device: answer.device, list: value, home: (project: { path: string; name: string }) => projects.home(answer.device, project) }];
      });
      if (ours?.key === key && !hold) last.current = { ...ours, list: mergeLists([{ device: null, list: ours.list, ...own }, ...theirs], limit, ours.sort) };
      return last.current;
    }, [ours, lists, limit, key, projects, hold]);
    return { shown, problem, answers: lists };
  }

  const sessionMark = (row: PlacedRow, action: 'read' | 'unread' | 'completed'): Promise<unknown> => (row.sessionId === null ? markCopies(row, action === 'read') : api.call('mark', { sessionId: row.sessionId, action }, { device: row.device }));

  const countsOf = (row: PlacedRow): string | null => (row.counts === null || row.counts.files === 0 || row.target === null || row.sessionId === null || !api.hasCommand('diff-review.open') ? null : `${row.counts.files} ${row.counts.files === 1 ? 'file' : 'files'} +${row.counts.added} −${row.counts.removed}`);

  function MarkButton({ row, action, className }: { row: PlacedRow; action: 'read' | 'unread' | 'completed'; className: string }) {
    const name = action === 'completed' ? 'Mark as completed' : action === 'read' ? 'Mark as read' : 'Mark as unread';
    return (
      <api.BusyButton
        aria-label={name}
        title={name}
        className={className}
        onClick={(event) => {
          event.stopPropagation();
          return sessionMark(row, action);
        }}
      >
        <api.Icon name={action === 'completed' ? 'check' : action === 'read' ? 'mailOpen' : 'mail'} className="size-4" />
      </api.BusyButton>
    );
  }

  function EventRow({ row, inBlock = false, dated = false, preview = false, onOpen }: { row: PlacedRow; inBlock?: boolean; dated?: boolean; preview?: boolean; onOpen(newTab: boolean): void }) {
    const phone = api.usePhone();
    const kind = kindViews[row.kind];
    const { sessionId } = row;
    const markable = sessionId !== null || row.kind === 'limit';
    const counts = countsOf(row);
    const toggle = row.unread ? 'read' : 'unread';
    const name = (
      <>
        {row.device !== null && <api.DeviceIcon device={row.device} />}
        {sessionId !== null && <api.StartedMark sessionId={sessionId} device={row.device} />}
        <span className={`min-w-0 truncate ${row.unread ? 'font-semibold' : ''}`} title={row.name}>
          {row.name}
        </span>
      </>
    );
    const text = (
      <span className={`min-w-0 text-faint ${phone && inBlock ? 'line-clamp-2' : 'truncate'}`} title={row.text}>
        {row.project !== null && <span className="mr-2">{row.project.name}</span>}
        <span data-testid="inbox-text" className="text-muted">
          {row.text}
        </span>
        {row.sessions.length > 0 && <span className="ml-2">{row.sessions.join(', ')}</span>}
      </span>
    );
    const side = (
      <>
        {row.moreUnread !== undefined && (
          <span data-testid="inbox-more" className="flex-none rounded-[3px] border border-line2 px-1 text-xs tabular-nums text-muted" title={`${row.moreUnread} more unread ${row.moreUnread === 1 ? 'event' : 'events'} of this Session`}>
            +{row.moreUnread}
          </span>
        )}
        {counts !== null && phone && row.counts !== null && <span className="flex-none text-sm text-faint tabular-nums">{`+${row.counts.added} −${row.counts.removed}`}</span>}
        {counts !== null && !phone && !preview && sessionId !== null && (
          <button
            type="button"
            data-testid="inbox-counts"
            className="flex-none text-sm text-acc2 hover:underline"
            onClick={(event) => {
              event.stopPropagation();
              if (row.device !== null) return onOpen(event.ctrlKey);
              api.openSession(sessionId, { newTab: event.ctrlKey });
              void api.runCommand('diff-review.open', { sessionId, args: row.target ?? '' });
            }}
          >
            {counts}
          </button>
        )}
        {row.outcome !== null && <span className="flex-none text-sm text-faint">{row.outcome}</span>}
        {row.state !== null && row.state.state !== 'idle' && !(phone && inBlock) && <api.StateDot state={{ ...row.state, unread: false }} />}
      </>
    );
    const time = (className: string): ReactNode => (
      <span title={fullTime(row.at)} className={`flex-none text-sm whitespace-nowrap text-faint tabular-nums ${className}`}>
        {dated || preview ? stamp(row.at) : clock(row.at)}
      </span>
    );
    return (
      <li
        data-testid={preview ? 'inbox-preview-row' : 'inbox-row'}
        data-unread={row.unread}
        data-row={rowKey(row)}
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.target !== event.currentTarget) return;
          event.preventDefault();
          onOpen(event.ctrlKey);
        }}
        onClick={(event) => onOpen(event.ctrlKey)}
        onMouseDown={(event) => event.button === 1 && event.preventDefault()}
        onAuxClick={(event) => {
          if (event.button === 1) onOpen(true);
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          const at = { x: event.clientX, y: event.clientY };
          if (preview) return;
          if (sessionId !== null) api.openSessionMenu(sessionId, at, { device: row.device });
          else if (markable) api.openMenu({ label: 'Limit menu', at, groups: [[{ id: toggle, label: row.unread ? 'Mark as read' : 'Mark as unread', run: () => sessionMark(row, toggle) }]] });
        }}
        className={`group relative flex cursor-default gap-3 rounded-[3px] px-3 focus-within:bg-hover hover:bg-hover active:bg-active ${phone ? 'py-[11px]' : 'items-start py-1.5'}`}
      >
        {row.unread && <span data-testid="unread-dot" className={`dot dot-unread absolute left-0.5 scale-75 ${phone ? 'top-4' : 'top-[11px]'}`} title="Unread" />}
        <span role="img" aria-label={kindNames[row.kind]} title={kindNames[row.kind]} className={`flex h-[18px] flex-none items-center ${kind.color}`}>
          <api.Icon name={kind.icon} className="size-4" />
        </span>
        {phone ? (
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="flex min-w-0 items-center gap-1.5 text-md">
              {name}
              {time('ml-auto pl-1')}
            </span>
            <span className="flex min-w-0 items-end gap-1.5 text-sm">
              {text}
              <span className="ml-auto flex flex-none items-center gap-1.5 pl-1">
                {side}
                {markable && row.unread && <MarkButton row={row} action={inBlock && row.kind === 'error' ? 'completed' : 'read'} className="inbox-mark" />}
              </span>
            </span>
          </span>
        ) : (
          <>
            {!preview && time(`leading-[18px] ${dated ? 'w-[88px]' : 'w-9'}`)}
            <span className="relative flex min-w-0 flex-1 flex-col">
              <span className="flex h-[18px] min-w-0 items-center gap-1.5">
                {name}
                {preview && time('ml-auto pl-3')}
              </span>
              <span className="flex h-4 min-w-0 items-center gap-1.5 text-sm">
                {text}
                {preview && <span className="ml-auto flex flex-none items-center gap-1.5 pl-1">{side}</span>}
              </span>
              {markable && !preview && (
                <span className="absolute inset-y-0 right-0 hidden items-center gap-1 bg-[linear-gradient(to_right,transparent,var(--hover)_20px)] pl-7 group-focus-within:flex group-hover:flex">
                  <MarkButton row={row} action={toggle} className="btn btn-secondary h-7 w-7 bg-raised px-0 text-muted" />
                  {inBlock && <MarkButton row={row} action="completed" className="btn btn-secondary h-7 w-7 bg-raised px-0 text-muted" />}
                </span>
              )}
            </span>
            <span className="flex flex-none items-center gap-2 self-center">
              {!preview && side}
              {preview && row.unread && <MarkButton row={row} action="read" className="btn btn-plain h-7 w-7 px-0" />}
            </span>
          </>
        )}
      </li>
    );
  }

  function DayList({ rows, flat, onOpen }: { rows: readonly PlacedRow[]; flat: boolean; onOpen(row: PlacedRow, newTab: boolean): void }) {
    const [now, setNow] = useState(Date.now);
    useEffect(() => {
      const timer = setInterval(() => setNow((old) => (sameDay(old, Date.now()) ? old : Date.now())), minuteMs);
      return () => clearInterval(timer);
    }, []);
    if (flat)
      return (
        <ul aria-label="Events" className="flex flex-col">
          {rows.map((row) => (
            <EventRow key={rowKey(row)} row={row} dated onOpen={(newTab) => onOpen(row, newTab)} />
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
            <h3 data-testid="day-line" className="page-sticky page-group">
              {day.label}
            </h3>
            <ul className="flex flex-col">
              {day.rows.map((row) => (
                <EventRow key={rowKey(row)} row={row} onOpen={(newTab) => onOpen(row, newTab)} />
              ))}
            </ul>
          </li>
        ))}
      </ul>
    );
  }

  function useMarkAll(): { count: number; markAll(): Promise<void>; undo(): Promise<void> } {
    const [marked, setMarked] = useState<ReadonlyArray<Marked & { device: string | null }>>([]);
    const peers = api.usePeerDevices();
    const places = (): Array<string | null> => [null, ...peers.filter((peer) => peer.online).map((peer) => peer.deviceId)];
    useEffect(() => {
      if (marked.length === 0) return;
      const timer = setTimeout(() => setMarked([]), undoMs);
      return () => clearTimeout(timer);
    }, [marked]);
    return {
      count: marked.reduce((sum, item) => sum + (item.count ?? item.sessions.length + item.events.length), 0),
      async markAll() {
        const done = await Promise.allSettled(places().map(async (device) => ({ ...(await api.call('markAll', {}, { device })), device })));
        setMarked(done.flatMap((item) => (item.status === 'fulfilled' ? [item.value] : [])));
        const failed = done.find((item) => item.status === 'rejected');
        if (failed !== undefined) throw failed.reason;
      },
      async undo() {
        await Promise.all(marked.map(({ device, ...item }) => api.call('undoMarkAll', item, { device })));
        setMarked([]);
      },
    };
  }

  function MarkAll({ off = false }: { off?: boolean }) {
    const { count, markAll, undo } = useMarkAll();
    if (count > 0)
      return (
        <api.BusyButton className="btn btn-secondary h-7 px-3" title={`Make ${count === 1 ? 'it' : 'them'} unread again`} onClick={(event) => (event.detail > 1 ? undefined : undo())}>
          {`Undo: ${count} marked as read`}
        </api.BusyButton>
      );
    return (
      <api.BusyButton busyText="Marking…" disabled={off} className="btn btn-secondary h-7 px-3" onClick={markAll}>
        Mark all as read
      </api.BusyButton>
    );
  }

  function PhoneMarkAll({ off }: { off: boolean }) {
    const { count, markAll, undo } = useMarkAll();
    return (
      <>
        <api.PhoneActions>
          <button type="button" aria-label="Mark all as read" disabled={off} onClick={() => void markAll().catch(() => {})}>
            <api.Icon name="checkAll" />
          </button>
        </api.PhoneActions>
        {count > 0 && (
          <div role="status" className="phone-snack">
            <span className="min-w-0 flex-1 truncate">{`${count} marked as read`}</span>
            <button type="button" onClick={() => void undo().catch(() => {})}>
              Undo
            </button>
          </div>
        )}
      </>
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
    const { shown, problem, answers } = useLists(filters, limit, sort);
    const list = shown?.list ?? null;
    const scroller = useRef<HTMLDivElement>(null);
    const phone = api.usePhone();
    const sortEntries = api.useSortEntries(eventSort);
    const muted = api.useData('muted') ?? null;
    const unread = api.useData('unread');
    const held = useRef<{ row: HTMLElement; at: number } | null>(null);
    const restored = useRef(false);
    const shownKey = useRef(key);
    const [waitsAway, setWaitsAway] = useState(false);
    const waitsBox = useCallback((element: HTMLElement | null) => {
      if (element === null || typeof IntersectionObserver === 'undefined') return;
      const watch = new IntersectionObserver((entries) => setWaitsAway(entries.at(-1)?.isIntersecting === false), { root: scroller.current });
      watch.observe(element);
      return () => {
        watch.disconnect();
        setWaitsAway(false);
      };
    }, []);
    const keep = useRef<{ filters: Filters; scroll: number; limit: number; row?: string | undefined }>({ filters, scroll: place?.scroll ?? 0, limit, row: place?.row });
    keep.current.filters = filters;

    useEffect(() => {
      if (last !== undefined && filtersOf(state) === null) setState(filters);
    }, [last]);

    useEffect(() => {
      if (document.activeElement?.closest('input, textarea, [contenteditable="true"]') == null) scroller.current?.focus({ preventScroll: true });
    }, []);

    useLayoutEffect(() => {
      const element = scroller.current;
      if (element === null || shown?.key !== key) return;
      if (!restored.current) {
        restored.current = true;
        element.scrollTop = keep.current.scroll;
        if (element === document.activeElement) rowsIn(element).find((row) => row.dataset['row'] === keep.current.row)?.focus({ preventScroll: true });
      } else if (shownKey.current !== key) element.scrollTop = 0;
      shownKey.current = key;
    }, [shown, key]);

    useLayoutEffect(() => {
      const element = scroller.current;
      const last = held.current;
      if (element === null || last === null || last.row.isConnected || (document.activeElement !== null && document.activeElement !== document.body)) return;
      const rows = rowsIn(element);
      held.current = null;
      (rows[Math.min(last.at, rows.length - 1)] ?? element).focus({ preventScroll: true });
    }, [list]);

    const showWaits = (): void => {
      const element = scroller.current;
      if (element === null) return;
      rowsIn(element)[0]?.focus({ preventScroll: true });
      element.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    };

    const holdFocus = (event: FocusEvent<HTMLElement>): void => {
      const rows = rowsIn(event.currentTarget);
      const at = rows.findIndex((row) => row.contains(event.target));
      const row = rows[at];
      held.current = row === undefined ? null : { row, at };
    };

    const remember = (next: { scroll?: number; limit?: number; row?: string }): void => {
      const { filters: kept, ...place } = { ...keep.current, ...next };
      if (!restored.current || (keep.current.scroll === place.scroll && keep.current.limit === place.limit && keep.current.row === place.row)) return;
      keep.current = { filters: kept, ...place };
      setState({ ...kept, ...place });
    };

    const openRow = (row: PlacedRow, newTab: boolean): void => {
      if (!newTab) remember({ row: rowKey(row) });
      open(row, newTab);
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
    const settled = shown?.key === key;
    const asking = answers.some((answer) => answer.state === 'asking');
    const none = list !== null && list.waiting.length === 0 && list.list.length === 0;
    const allRead = unread === 0 && list !== null && ![...list.waiting, ...list.list].some((row) => row.unread);
    const kinds = chips.map((chip) => ({ value: chip, label: chipNames[chip] }));
    const projectFilter = (
      <span ref={projectBox} className="inline-flex min-w-0">
        <api.ProjectFilter projects={list?.projects ?? []} off={filters.offProjects} none={filters.noProjects} onChange={(offProjects, noProjects) => change({ offProjects, noProjects })} />
      </span>
    );
    return (
      <div className="page-frame" onKeyDown={moveFocus}>
        {phone ? (
          <>
            <api.PhoneTitle title="Inbox" />
            <PhoneMarkAll off={allRead} />
            <api.PhoneMenu
              items={[
                [{ id: 'mute', label: 'Mute sounds', checked: muted !== null, toggle: true, run: () => api.call('mute', { on: muted === null }) }],
                [
                  { id: 'sort', label: 'Sort', groups: sortEntries },
                  { id: 'alerts', label: 'Alert settings', run: () => api.openSettings(api.name) },
                ],
              ]}
            />
            <div role="group" aria-label="Filters" className="page-tools">
              <api.Select label="Events" value={filters.chip} shown={filters.chip === 'all' ? 'All events' : chipNames[filters.chip]} options={kinds} onChange={(chip) => change({ chip })} />
              <button type="button" aria-pressed={filters.unread} onClick={() => change({ unread: !filters.unread })} className="chip">
                Unread
              </button>
              {projectFilter}
            </div>
          </>
        ) : (
          <>
            <header className="page-head">
              <h1 className="text-xl">Inbox</h1>
              {list !== null && !settled && <api.Wait text="Reading the events…" className="text-muted" />}
              <div className="ml-auto flex items-center gap-2">
                <MarkAll off={allRead} />
                <MuteButton icon />
              </div>
            </header>
            <div className="@container flex-none">
              <div className="flex h-7 items-center gap-2">
                <api.Segments label="Filters" value={filters.chip} options={kinds} onChange={(chip) => change({ chip })} className="@max-[610px]:hidden" />
                <api.Select label="Events" value={filters.chip} shown={filters.chip === 'all' ? 'All events' : chipNames[filters.chip]} options={kinds} onChange={(chip) => change({ chip })} className="@min-[610px]:hidden" />
                <api.Checkbox checked={filters.unread} onChange={(unread) => change({ unread })} className="ml-1 whitespace-nowrap text-muted">
                  Unread only
                </api.Checkbox>
                <span className="ml-auto" />
                {projectFilter}
                <api.SortMenu {...eventSort} className="@max-[760px]:hidden" />
                <api.SortMenu {...eventSort} icon className="@min-[760px]:hidden" />
              </div>
            </div>
          </>
        )}
        {problem !== null && (
          <p role="alert" className="text-red">
            {problem}
          </p>
        )}
        <api.DeviceLines answers={answers} missing="events" className={phone ? 'px-3 pt-1 pb-2' : ''} />
        <div
          ref={scroller}
          tabIndex={-1}
          data-testid="inbox-list"
          onFocus={holdFocus}
          onScroll={(event) => {
            const element = event.currentTarget;
            const more = list?.more === true && element.scrollHeight - element.scrollTop - element.clientHeight < 1200 && list.list.length >= limit;
            if (more) setLimit(limit + pageSize);
            remember({ scroll: element.scrollTop, limit: more ? limit + pageSize : limit });
          }}
          className="page-list"
        >
          {list === null && <api.Wait text="Reading the events…" className="px-3" />}
          {list !== null && list.waiting.length > 0 && waitsAway && (
            <div className="pointer-events-none sticky top-0 z-10 h-0">
              <button type="button" data-testid="inbox-waits-away" onClick={showWaits} className="edge-pill">
                <api.Icon name="down" className="size-3 rotate-180" />
                {list.waiting.length === 1 ? '1 waits for you' : `${list.waiting.length} wait for you`}
              </button>
            </div>
          )}
          {list !== null && list.waiting.length > 0 && (
            <section ref={waitsBox} aria-label="Waiting for you" className="inbox-waits">
              <h2 className="px-3 pt-2.5 pb-1 font-semibold text-acc2">
                Waiting for you <span className="text-faint">{list.waiting.length}</span>
              </h2>
              <ul className="flex flex-col">
                {list.waiting.map((row) => (
                  <EventRow key={rowKey(row)} row={row} inBlock dated={list.waiting.some((item) => !sameDay(item.at, Date.now()))} onOpen={(newTab) => openRow(row, newTab)} />
                ))}
              </ul>
            </section>
          )}
          {list !== null && filters.chip !== 'needs-you' && <DayList rows={list.list} flat={shown?.sort != null && shown.sort.by !== 'time'} onOpen={openRow} />}
          {settled && shown.limit !== limit && <api.Wait text="Reading more events…" className="px-3 py-2" />}
          {settled && none && asking && <api.Wait text="Reading the events…" className="px-3" />}
          {settled && none && !asking && problem === null && (
            <p className="flex min-h-9 items-center gap-3 px-3 text-muted">
              {filters.chip === 'needs-you' ? 'Nothing waits for you.' : filters.unread ? 'Nothing unread.' : narrowed ? 'No event matches the filters.' : 'No events yet. Questions for you, finished Turns, and errors show here.'}
              {narrowed && (
                <button type="button" className="btn btn-secondary h-7" onClick={() => change(defaultFilters)}>
                  Show all events
                </button>
              )}
            </p>
          )}
        </div>
      </div>
    );
  }

  const unreadFilters: Filters = { ...defaultFilters, unread: true };

  function Preview({ onClose }: { onClose(): void }) {
    const { shown, problem, answers } = useLists(unreadFilters, pageSize, null);
    const list = shown?.list ?? null;
    const rows = list === null ? [] : [...list.waiting, ...list.list];
    return (
      <div onKeyDown={moveFocus} className="flex w-[540px] max-w-[90vw] min-h-0 flex-col">
        <h2 className="px-3 pt-2.5 pb-1 font-semibold">New in the Inbox</h2>
        {list === null && problem === null && <api.Wait text="Reading the events…" className="px-3 py-2" />}
        {problem !== null && (
          <p role="alert" className="px-3 py-2 text-red">
            {problem}
          </p>
        )}
        <api.DeviceLines answers={answers} missing="events" className="px-3 pb-1" />
        {list !== null && rows.length === 0 && problem === null && <p className="px-3 py-2 text-muted">Nothing new needs you.</p>}
        {rows.length > 0 && (
          <ul aria-label="Waiting and unread events" className="flex min-h-0 flex-col overflow-y-auto px-1">
            {rows.map((row) => (
              <EventRow
                key={rowKey(row)}
                row={row}
                preview
                onOpen={(newTab) => {
                  onClose();
                  open(row, newTab);
                  if (row.sessionId !== null) void sessionMark(row, 'read');
                }}
              />
            ))}
          </ul>
        )}
        <div className="flex items-center gap-1.5 border-t border-line px-2 py-2">
          {list !== null && <MarkAll off={!rows.some((row) => row.unread)} />}
          <button
            type="button"
            className="btn btn-secondary ml-auto h-7 px-3"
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

  function MuteButton({ icon = false }: { icon?: boolean }) {
    const muted = api.useData('muted') ?? null;
    const title = muted === null ? 'Mute the sounds until you turn them on' : muted >= muteForever ? 'The sounds are off. Click to turn them on.' : `The sounds are off until ${stamp(muted)}. Click to turn them on.`;
    return (
      <api.BusyButton aria-pressed={muted !== null} {...(icon ? { 'aria-label': 'Mute sounds' } : {})} className={`btn btn-secondary ${icon ? 'h-7 w-7 px-0' : ''} ${muted === null ? '' : 'text-acc2'}`} title={title} onClick={() => api.call('mute', { on: muted === null })}>
        {icon ? <api.Icon name={muted === null ? 'speaker' : 'speakerOff'} className="size-4" /> : 'Mute sounds'}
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
    api.useData('last');
    const muted = api.useData('muted');
    const volume = api.useSetting('volume') ?? 100;
    const current = useRef<number | null>(null);
    current.current = muted ?? null;
    useEffect(() => {
      if (muted !== undefined) api.setMuted(muted);
    }, [muted]);
    useEffect(() => api.setVolume(volume / 100), [volume]);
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
      <tr data-testid="sound-kind" data-kind={kind} className="border-t border-line">
        <td className="py-1 pr-3 whitespace-nowrap">{kindNames[kind]}</td>
        <td data-label="Sound" className="pr-3">
          <api.Checkbox label={`${kindNames[kind]} sound`} checked={sounds?.[kind] !== false} onChange={(on) => api.setSetting('sounds', { ...sounds, [kind]: on })} />
        </td>
        <td className="py-1 pr-3">
          {choices === null ? (
            <api.Wait text="Reading the files…" />
          ) : (
            <div className="flex flex-col gap-0.5">
              <api.Select label={`${kindNames[kind]} sound file`} value={pick ?? randomPick} options={options} onChange={(value) => (value === choosePick ? choose() : setPick(value === randomPick ? null : value))} className="w-full" />
              {choices.picked.missing && <span className="text-red">The file is missing, so Random plays.</span>}
            </div>
          )}
        </td>
        <td className="py-1 pr-3">
          <span className="flex gap-1.5">
            <button type="button" className="btn btn-secondary h-7 px-2 text-sm" disabled={playable.length === 0} onClick={() => playable.length > 0 && void api.playSound(playable[Math.floor(Math.random() * playable.length)] ?? '', volume / 100)}>
              Play
            </button>
            <api.BusyButton aria-label="Open folder" title="Open the folder of these sounds" className="btn btn-secondary h-7 px-2 text-sm" onClick={() => api.call('openFolder', { folder, kind }).then((answer) => api.openPath(answer.path))}>
              Folder
            </api.BusyButton>
          </span>
        </td>
        <td data-label="Notify" className="text-right">
          <api.Checkbox label={`${kindNames[kind]} Windows notification`} checked={notifications?.[kind] !== false} onChange={(on) => api.setSetting('notifications', { ...notifications, [kind]: on })} />
        </td>
      </tr>
    );
  }

  function SoundSection() {
    const folder = api.useSetting('soundFolder');
    const volume = api.useSetting('volume') ?? 100;
    const agentSessions = api.useSetting('agentSessions') !== false;
    const handheld = api.useHandheld();
    const saveFolder = (text: string): void => {
      const next = text.trim().replace(/^"(.*)"$/, '$1');
      if (next !== (folder ?? '')) api.setSetting('soundFolder', next === '' ? undefined : next);
    };
    return (
      <>
        <api.SettingRow name="Sound folder" desk changed={folder !== undefined} onReset={() => api.setSetting('soundFolder', undefined)} note="Random picks from the folder with the name of the Alert, then from the sound folder. With no file there, a built-in sound plays.">
          <input key={folder ?? ''} className="field h-7 w-[18rem]" aria-label="Sound folder" spellCheck={false} placeholder="sounds in the Claude folder" defaultValue={folder ?? ''} onBlur={(event) => saveFolder(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && saveFolder(event.currentTarget.value)} />
          <button type="button" className="btn btn-secondary h-7" onClick={() => void api.pickFolder(folder ?? null).then((picked) => picked !== null && saveFolder(picked))}>
            Browse…
          </button>
        </api.SettingRow>
        <api.SettingRow name="Volume" setting="volume" desk changed={volume !== 100} onReset={() => api.setSetting('volume', undefined)}>
          <api.Range slow label="Volume" min={0} max={100} value={volume} onChange={(next) => api.setSetting('volume', next)} />
          <span className="w-10 text-right text-muted">{volume}%</span>
          <MuteButton />
        </api.SettingRow>
        <api.SettingRow name="Notifications of Sessions that an agent started" setting="agentSessions" changed={!agentSessions} onReset={() => api.setSetting('agentSessions', undefined)} note="Off: such a Session is muted from its start. Its menu turns the notifications of one Session on or off.">
          <api.Switch label="Notifications of Sessions that an agent started" checked={agentSessions} onChange={(on) => api.setSetting('agentSessions', on ? undefined : false)} />
        </api.SettingRow>
        {handheld ? (
          <p className="setting-line pt-2">The sounds and the Windows notifications belong to the PC. For this phone, turn on "Alerts on this phone" in the menu of the app: the tab at the right edge of the screen.</p>
        ) : (
          <table className="sound-table mt-4 ml-3.5 w-[calc(100%-14px)]">
            <thead>
              <tr className="text-left text-sm text-muted">
                <th className="pr-3 pb-1 font-normal whitespace-nowrap">Alert</th>
                <th className="pr-3 pb-1 font-normal whitespace-nowrap">Sound</th>
                <th className="w-1/2 pr-3 pb-1 font-normal">File</th>
                <th className="pr-3 pb-1 font-normal" />
                <th title="Windows notification" className="pb-1 text-right font-normal [overflow-wrap:normal]">Notify</th>
              </tr>
            </thead>
            <tbody>
              {soundKinds.map((kind) => (
                <KindRow key={kind} kind={kind} />
              ))}
            </tbody>
          </table>
        )}
      </>
    );
  }

  return {
    background: AlertPlayer,
    windowBackground: MuteLink,
    settings: { title: 'Audio', line: 'Sounds and Windows notifications', phoneLine: 'Notifications', group: 'app', names: ['Audio', ...deskSounds, 'Notifications of Sessions that an agent started'], words: { Sound: 'alert bell beep ping', Volume: 'loud quiet mute silence', 'Windows notification': 'alert toast popup' }, deskNames: deskSounds, component: SoundSection },
    pages: [{ id: 'main', title: 'Inbox', component: InboxPage, button: { count: 'unread', peerCount: (state) => countsOnPeer(state, Date.now()), preview: Preview }, label: (state: unknown) => { const filters = filtersOf(state); return filters === null ? null : chipNames[filters.chip]; } }],
  };
});
