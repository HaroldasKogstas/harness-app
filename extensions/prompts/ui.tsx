import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { ago, defineUi, formSpans, fullTime, markParts, parseQuery, type ListSort, type PageProps, type PeerAnswer } from '@harness/extension-api';
import { mergePrompts, ownRow, peerRow, type PlacedRow, type Source } from './merge.ts';
import { defaultFilters, defaultSort, PageState, sessionLabel, shared, shows, type Filters, type Group, type ListAnswer, type Row } from './shared.ts';

export const pageSize = 100;

export const rowHeight = 76;

export const groupHeight = 28;

export const filterDelayMs = 160;

const overscan = 8;

const fallbackHeight = 800;

const throttleMs = 1000;

const listId = 'prompts.list';

const showNames: Record<Filters['show'], string> = { all: 'All', sent: 'Sent', drafts: 'Drafts' };

const sortColumns = [
  { id: 'date', name: 'Date', first: 'desc' as const },
  { id: 'project', name: 'Project', first: 'asc' as const },
  { id: 'session', name: 'Session', first: 'desc' as const },
  { id: 'length', name: 'Length', first: 'desc' as const },
];

const whereNames: Record<Exclude<Row['place'], 'sent'>, { text: string; hint: string }> = {
  tab: { text: 'in an open Tab', hint: 'The Draft of the New Session page of an open Tab' },
  'closed-tab': { text: 'in a closed Tab', hint: 'The Draft of the New Session page of a Tab that is closed now' },
  session: { text: 'in its Session', hint: 'The Draft in the Prompt box of the Session' },
  stash: { text: 'in the stash', hint: 'A Draft that you set aside with Ctrl+S' },
  kept: { text: 'kept', hint: 'The Harness kept this Draft when it left the Prompt box' },
};

const minute = 60_000;

const marked = (text: string, terms: readonly string[]): ReactNode[] =>
  markParts(text, formSpans(text, terms.map((term) => ({ text: term, stem: null })))).map((part) =>
    part.marked ? (
      <mark key={part.at} className="bg-tint text-text">
        {part.text}
      </mark>
    ) : (
      part.text
    ),
  );

export function previewFrom(text: string, terms: readonly string[]): number {
  const hit = formSpans(text, terms.map((term) => ({ text: term, stem: null })))[0]?.[0];
  if (hit === undefined || (hit < 120 && text.slice(0, hit).split('\n').length <= 2)) return 0;
  const line = text.lastIndexOf('\n', hit) + 1;
  const word = text.indexOf(' ', hit - 80);
  return Math.max(line, word < 0 || word >= hit ? line : word + 1);
}

export const isLong = (text: string): boolean => text.length > 200 || text.split('\n').length > 2;

export function layout(total: number, groups: ReadonlyMap<number, Group>, extra: ReadonlyMap<number, number>): Float64Array {
  const tops = new Float64Array(total + 1);
  for (let index = 0; index < total; index++) tops[index + 1] = (tops[index] ?? 0) + rowHeight + (groups.has(index) ? groupHeight : 0) + (extra.get(index) ?? 0);
  return tops;
}

export function rowAt(tops: Float64Array, y: number): number {
  let low = 0;
  let high = tops.length - 2;
  if (high < 0) return 0;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if ((tops[middle] ?? 0) <= y) low = middle;
    else high = middle - 1;
  }
  return low;
}

export function pageLabel(state: unknown): string | null {
  const page = PageState.safeParse(state ?? {}).data;
  if (page === undefined) return null;
  const text = page.text.trim();
  return text !== '' ? text : page.show === 'all' ? null : showNames[page.show];
}

function useThrottled<T>(value: T, ms: number): T {
  const [shown, setShown] = useState(value);
  const last = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    clearTimeout(timer.current);
    if (Object.is(value, shown)) return;
    const show = (): void => {
      last.current = Date.now();
      setShown(value);
    };
    const wait = last.current + ms - Date.now();
    if (wait <= 0) show();
    else timer.current = setTimeout(show, wait);
  }, [value]);
  useEffect(() => () => clearTimeout(timer.current), []);
  return shown;
}

type Meta = Omit<ListAnswer, 'rows' | 'from'>;

const longestPart = 500;

export default defineUi(shared, (api) => {
  const openers = new Set<() => void>();

  const openRow = (row: PlacedRow, newTab: boolean): void => {
    if (row.sessionId !== null) api.openSession(row.sessionId, { newTab, ...(row.device === null ? {} : { device: row.device }), ...(row.uuid === null ? {} : { at: { kind: 'prompt' as const, uuid: row.uuid } }) });
  };

  const useRow = (row: PlacedRow): void => api.openNewSessionPage({ ...(row.folder === null ? {} : { folder: row.folder }), text: row.text, newTab: true });

  function Actions({ row }: { row: PlacedRow }) {
    const [copied, setCopied] = useState(false);
    useEffect(() => {
      if (!copied) return;
      const timer = setTimeout(() => setCopied(false), 1500);
      return () => clearTimeout(timer);
    }, [copied]);
    const open = (event: MouseEvent, newTab: boolean): void => {
      event.stopPropagation();
      openRow(row, newTab);
    };
    return (
      <span className="flex flex-none items-center gap-0.5">
        <button
          type="button"
          title="Copy the text"
          className="btn btn-plain h-6 w-[52px] px-1.5 text-[11.5px]"
          onClick={(event) => {
            event.stopPropagation();
            api.copy(row.text);
            setCopied(true);
          }}
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
        <button
          type="button"
          title={row.folder === null ? 'Open a new Tab with this text as its Draft' : `Open a new Tab with this text as its Draft, in ${row.folder}`}
          className="btn btn-plain h-6 px-1.5 text-[11.5px]"
          onClick={(event) => {
            event.stopPropagation();
            useRow(row);
          }}
        >
          Use
        </button>
        {row.sessionId === null ? (
          <span aria-hidden="true" className="btn btn-plain invisible h-6 px-1.5 text-[11.5px]">
            Open
          </span>
        ) : (
          <button
            type="button"
            disabled={!row.listed}
            title={!row.listed ? 'The Session list does not hold this Session' : row.place === 'sent' ? 'Open the Session at this Prompt. Ctrl+click: in a new Tab.' : 'Open the Session. Ctrl+click: in a new Tab.'}
            className="btn btn-plain h-6 px-1.5 text-[11.5px]"
            onClick={(event) => open(event, event.ctrlKey)}
            onMouseDown={(event) => event.button === 1 && event.preventDefault()}
            onAuxClick={(event) => {
              if (event.button === 1) open(event, true);
            }}
          >
            Open
          </button>
        )}
      </span>
    );
  }

  function PromptRow({ row, index, total, top, group, open, active, terms, now, onPick, onToggle, onMeasure }: { row: PlacedRow; index: number; total: number; top: number; group: Group | undefined; open: boolean; active: boolean; terms: readonly string[]; now: number; onPick(): void; onToggle(): void; onMeasure(key: string, height: number | null): void }) {
    const sent = row.place === 'sent';
    const where = row.place === 'sent' ? null : whereNames[row.place];
    const measure = useCallback(
      (element: HTMLDivElement | null) => {
        if (element === null || !open) return;
        const report = (): void => onMeasure(row.key, element.getBoundingClientRect().height);
        report();
        if (typeof ResizeObserver === 'undefined') return;
        const observer = new ResizeObserver(report);
        observer.observe(element);
        return () => observer.disconnect();
      },
      [open, row.key],
    );
    useEffect(() => () => onMeasure(row.key, null), [row.key]);
    const [cut, setCut] = useState(false);
    const from = open ? 0 : previewFrom(row.text, terms);
    const textBox = useRef<HTMLParagraphElement>(null);
    useLayoutEffect(() => {
      const element = textBox.current;
      if (element === null || open) return;
      const check = (): void => setCut(element.clientHeight === 0 ? isLong(row.text) : element.scrollHeight > element.clientHeight + 1);
      check();
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(check);
      observer.observe(element);
      return () => observer.disconnect();
    }, [open, row.text]);
    const long = open || cut || from > 0;
    return (
      <div role="listitem" aria-posinset={index + 1} aria-setsize={total} aria-current={active || undefined} data-testid="prompt-row" data-key={row.key} data-place={row.place} style={{ top }} className="absolute inset-x-0">
        {group !== undefined && (
          <div data-testid="prompt-group" style={{ height: groupHeight }} className="flex items-end gap-2 px-2 pb-1 font-mono text-[11px] text-faint">
            <span className="truncate text-muted">{group.label}</span>
            <span className="flex-none">{group.count}</span>
          </div>
        )}
        <div
          ref={measure}
          style={open ? undefined : { height: rowHeight }}
          onClick={() => {
            onPick();
            if (long && !open && window.getSelection()?.isCollapsed !== false) onToggle();
          }}
          onContextMenu={(event) => {
            if (row.sessionId === null || !row.listed) return;
            event.preventDefault();
            api.openSessionMenu(row.sessionId, { x: event.clientX, y: event.clientY }, { device: row.device });
          }}
          className={`flex cursor-default flex-col gap-1 border-b border-line px-2 py-2 ${active ? 'bg-hover shadow-[inset_2px_0_0_var(--acc)]' : 'hover:bg-hover'} ${open ? '' : 'overflow-hidden'}`}
        >
          <div className="flex h-[18px] min-w-0 items-center gap-1.5 text-[12px]">
            {row.device !== null && <api.DeviceIcon device={row.device} />}
            <span className={`flair ${sent ? '' : 'flair-harness'}`}>{sent ? 'Sent' : 'Draft'}</span>
            {row.first && (
              <span className="flair" title="The first Prompt of its Session">
                First
              </span>
            )}
            {where !== null && (
              <span className="flex-none text-[11.5px] text-faint" title={where.hint}>
                {where.text}
              </span>
            )}
            <span data-testid="prompt-project" className="min-w-0 flex-none truncate text-muted" title={row.project?.path}>
              {row.project?.name ?? 'No Project'}
            </span>
            <span className="flex-none text-faint">·</span>
            <span data-testid="prompt-session" className="min-w-0 truncate" title={row.listed || row.sessionId === null ? undefined : 'The Session list does not hold this Session'}>
              {sessionLabel(row)}
            </span>
            <span className="ml-auto flex-none font-mono text-[11px] text-faint" title={row.time === null ? 'No time is known' : fullTime(row.time)}>
              {row.time === null ? '–' : ago(row.time, now)}
            </span>
            {long ? (
              <button
                type="button"
                aria-expanded={open}
                onClick={(event) => {
                  event.stopPropagation();
                  onToggle();
                }}
                className="btn btn-plain h-6 w-[44px] px-1.5 text-[11.5px]"
              >
                {open ? 'Less' : 'More'}
              </button>
            ) : (
              <span aria-hidden="true" className="w-[44px] flex-none" />
            )}
            <Actions row={row} />
          </div>
          <p ref={textBox} data-testid="prompt-text" className={`cursor-text text-[12.5px] leading-[18px] break-words whitespace-pre-wrap ${open ? '' : 'line-clamp-2'}`}>
            {from > 0 && '… '}
            {marked(row.text.slice(from), terms)}
          </p>
        </div>
      </div>
    );
  }

  function Placeholder({ top, group }: { top: number; group: Group | undefined }) {
    return (
      <div data-testid="prompt-placeholder" aria-hidden="true" style={{ top, height: rowHeight + (group === undefined ? 0 : groupHeight) }} className="absolute inset-x-0 border-b border-line" />
    );
  }

  function PromptsPage({ state, setState }: PageProps) {
    const parsed = PageState.safeParse(state ?? {});
    const page: PageState = parsed.success ? parsed.data : { ...defaultFilters, scroll: 0 };
    const latest = useRef(page);
    latest.current = page;
    const sort: ListSort = api.useListSort(listId) ?? defaultSort;
    const [text, setText] = useState(page.text);
    const searchBox = api.useSearchBox();
    const filterBox = useRef<HTMLInputElement | null>(null);
    const [now, setNow] = useState(Date.now);
    const [meta, setMeta] = useState<Meta | null>(null);
    const pages = useRef(new Map<number, PlacedRow[]>());
    const sources = useRef(new Map<string, Source>());
    const failed = useRef(new Map<string, string>());
    const short = useRef<Array<string | null>>([]);
    const reads = useRef(0);
    const pcs = api.usePeerDevices();
    const peers = pcs.filter((peer) => peer.online).map((peer) => peer.deviceId);
    const joined = peers.length > 0;
    const projects = api.usePeerProjects();
    const loading = useRef(new Set<number>());
    const reading = useRef(new Set<string>());
    const [loaded, setLoaded] = useState(0);
    const [problem, setProblem] = useState<string | null>(null);
    const [stale, setStale] = useState(false);
    const [refresh, setRefresh] = useState(0);
    const [view, setView] = useState({ top: page.scroll, height: 0 });
    const [active, setActive] = useState(0);
    const [measured, setMeasured] = useState<ReadonlyMap<string, number>>(new Map());
    const scroller = useRef<HTMLDivElement>(null);
    const restored = useRef(false);
    const run = useRef(0);
    const open = useMemo(() => new Set(page.open ?? []), [page.open]);
    const filters: Filters = { show: page.show, first: page.first, commands: page.commands, offProjects: page.offProjects, noProjects: page.noProjects, text: page.text };
    const key = JSON.stringify([filters, sort]);
    const online = JSON.stringify(peers);
    const topsNow = useRef<Float64Array>(new Float64Array(1));
    const terms = parseQuery(page.text).include;

    const change = (next: Partial<PageState>): void => {
      latest.current = { ...latest.current, ...next };
      setState(latest.current);
    };

    useEffect(() => {
      const opener = (): void => filterBox.current?.focus();
      openers.add(opener);
      if (document.activeElement?.closest('input, textarea, [contenteditable="true"]') == null) filterBox.current?.focus({ preventScroll: true });
      return () => void openers.delete(opener);
    }, []);

    const sentText = useRef(page.text);
    useEffect(() => {
      if (page.text === sentText.current) return;
      sentText.current = page.text;
      setText(page.text);
    }, [page.text]);

    useEffect(() => {
      if (text === latest.current.text) return;
      const timer = setTimeout(() => {
        sentText.current = text;
        change({ text, scroll: 0 });
      }, filterDelayMs);
      return () => clearTimeout(timer);
    }, [text]);

    const fetchPage = (index: number, mine: number, fresh: boolean): void => {
      if (loading.current.has(index) || (!fresh && pages.current.has(index))) return;
      loading.current.add(index);
      void api.call('list', { filters, sort, from: index * pageSize, count: pageSize, fresh }).then(
        (answer) => {
          if (mine !== run.current) return;
          loading.current.delete(index);
          if (!fresh && meta !== null && answer.version !== meta.version) {
            setRefresh((count) => count + 1);
            return;
          }
          const { rows, from: _from, ...rest } = answer;
          if (fresh) {
            pages.current = new Map();
            setMeta(rest);
            setNow(Date.now());
          }
          pages.current.set(index, rows.map(ownRow));
          setLoaded((count) => count + 1);
        },
        (error: unknown) => {
          if (mine !== run.current) return;
          loading.current.delete(index);
          setProblem(`The Prompts could not be read: ${error instanceof Error ? error.message : String(error)}`);
        },
      );
    };

    const topRow = (): { key: string; at: number } | null => {
      const element = scroller.current;
      if (element === null || element.scrollTop < rowHeight) return null;
      const index = rowAt(topsNow.current, element.scrollTop);
      const row = pages.current.get(Math.floor(index / pageSize))?.[index % pageSize];
      return row === undefined ? null : { key: row.key, at: element.scrollTop - (topsNow.current[index] ?? 0) };
    };
    const held = useRef<{ key: string; at: number } | null>(null);

    const publish = (): void => {
      const { rows, short: starved, ...rest } = mergePrompts([...sources.current.values()], sort);
      held.current = topRow();
      short.current = starved;
      pages.current = new Map(Array.from({ length: Math.ceil(rows.length / pageSize) }, (_, index) => [index, rows.slice(index * pageSize, (index + 1) * pageSize)]));
      setMeta({ ...rest, version: ++reads.current });
      setLoaded((count) => count + 1);
      setNow(Date.now());
    };

    const readPart = (device: string | null, from: number, count: number, mine: number): void => {
      const place = device ?? '';
      if (reading.current.has(place)) return;
      reading.current.add(place);
      const fresh = from === 0;
      const off = filters.offProjects;
      const asked = device === null ? filters : { ...filters, offProjects: [...projects.folders(device, off), ...(off.includes('') ? [''] : [])] };
      const homeOf = (project: { path: string; name: string }) => (device === null ? { ...project, here: true } : projects.home(device, project));
      void api.call('list', { filters: asked, sort, from, count, fresh }, { device }).then(
        ({ rows, from: _from, ...rest }) => {
          if (mine !== run.current) return;
          reading.current.delete(place);
          failed.current.delete(place);
          const placed = rows.map((row) => (device === null ? ownRow(row) : peerRow(device, row, homeOf)));
          const known = sources.current.get(place);
          if (!fresh && known?.version !== rest.version) return setRefresh((times) => times + 1);
          sources.current.set(place, { ...rest, device, total: rows.length === 0 ? (fresh ? 0 : (known?.rows.length ?? 0)) : rest.total, projects: rest.projects.map((project) => ({ ...project, ...(project.path === '' ? {} : { path: homeOf(project).path, name: homeOf(project).name }) })), rows: fresh ? placed : [...(known?.rows ?? []), ...placed] });
          publish();
        },
        (error: unknown) => {
          if (mine !== run.current) return;
          reading.current.delete(place);
          sources.current.delete(place);
          const text = error instanceof Error ? error.message : String(error);
          if (device === null) setProblem(`The Prompts could not be read: ${text}`);
          else failed.current.set(place, text);
          publish();
        },
      );
    };

    const viewKey = useRef(key);
    useEffect(() => {
      const mine = ++run.current;
      loading.current = new Set();
      reading.current = new Set();
      setProblem(null);
      setStale(false);
      if (viewKey.current !== key) {
        setActive(0);
        if (scroller.current !== null) scroller.current.scrollTop = 0;
      }
      for (const place of sources.current.keys()) if (viewKey.current !== key || (place !== '' && !peers.includes(place))) sources.current.delete(place);
      viewKey.current = key;
      if (joined) for (const device of [null, ...peers]) readPart(device, 0, pageSize, mine);
      else fetchPage(0, mine, true);
    }, [key, online, refresh]);

    useEffect(() => {
      const timer = setInterval(() => setNow(Date.now()), minute);
      return () => clearInterval(timer);
    }, []);

    const changes = useThrottled(api.useData('changes'), throttleMs);
    const seenChanges = useRef(changes);
    useEffect(() => {
      if (changes === seenChanges.current) return;
      const first = seenChanges.current === undefined;
      seenChanges.current = changes;
      if (first) return;
      if ((scroller.current?.scrollTop ?? 0) < rowHeight) setRefresh((count) => count + 1);
      else setStale(true);
    }, [changes]);

    const peerAnswers = api.usePeerData('changes', pcs);
    const peerChanges = useThrottled(JSON.stringify(peerAnswers.map((answer) => [answer.device, answer.state === 'ok' ? answer.value : null])), throttleMs);
    const seenPeers = useRef(new Map<string, number>());
    useEffect(() => {
      let moved = false;
      for (const [device, value] of JSON.parse(peerChanges) as Array<[string, number | null]>) {
        if (value === null) continue;
        const before = seenPeers.current.get(device);
        seenPeers.current.set(device, value);
        if ((before !== undefined && before !== value) || failed.current.has(device)) moved = true;
      }
      if (!moved) return;
      if ((scroller.current?.scrollTop ?? 0) < rowHeight) setRefresh((count) => count + 1);
      else setStale(true);
    }, [peerChanges]);
    const answers = pcs.map((peer): PeerAnswer<unknown> => {
      const place = { device: peer.deviceId, name: peer.name };
      const text = failed.current.get(peer.deviceId);
      if (!peer.online) return { ...place, state: 'missing', off: true, text: `${peer.name} is offline` };
      if (text !== undefined) return { ...place, state: 'missing', off: false, text };
      return sources.current.has(peer.deviceId) ? { ...place, state: 'ok', value: null, late: false } : { ...place, state: 'asking' };
    });

    const groups = useMemo(() => new Map((meta?.groups ?? []).map((group) => [group.at, group])), [meta]);
    const total = meta?.total ?? 0;
    const extra = useMemo(() => {
      const found = new Map<number, number>();
      if (open.size === 0) return found;
      for (const [number, rows] of pages.current) {
        rows.forEach((row, offset) => {
          if (open.has(row.key)) found.set(number * pageSize + offset, Math.max(0, (measured.get(row.key) ?? rowHeight) - rowHeight));
        });
      }
      return found;
    }, [open, measured, loaded]);
    const tops = useMemo(() => layout(total, groups, extra), [total, groups, extra]);
    topsNow.current = tops;
    const height = view.height > 0 ? view.height : fallbackHeight;
    const first = total === 0 ? 0 : Math.max(0, rowAt(tops, view.top) - overscan);
    const last = total === 0 ? -1 : Math.min(total - 1, rowAt(tops, view.top + height) + overscan);

    useEffect(() => {
      if (meta === null || last < first) return;
      if (joined) {
        const have = [...pages.current.values()].reduce((sum, rows) => sum + rows.length, 0);
        if (have <= last) for (const device of short.current) readPart(device, sources.current.get(device ?? '')?.rows.length ?? 0, Math.min(longestPart, Math.max(pageSize, last + 1 - have)), run.current);
        return;
      }
      for (let index = Math.floor(first / pageSize); index <= Math.floor(last / pageSize); index++) fetchPage(index, run.current, false);
    }, [meta, first, last]);

    useLayoutEffect(() => {
      const element = scroller.current;
      if (element === null) return;
      const read = (): void => setView({ top: element.scrollTop, height: element.clientHeight });
      read();
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(read);
      observer.observe(element);
      return () => observer.disconnect();
    }, [meta === null, total === 0]);

    useLayoutEffect(() => {
      const { current: place } = held;
      held.current = null;
      if (place === null || scroller.current === null) return;
      for (const [number, rows] of pages.current) {
        const at = rows.findIndex((row) => row.key === place.key);
        if (at < 0) continue;
        scroller.current.scrollTop = (tops[number * pageSize + at] ?? 0) + place.at;
        return;
      }
    }, [meta]);

    useLayoutEffect(() => {
      if (meta === null || restored.current || scroller.current === null) return;
      restored.current = true;
      scroller.current.scrollTop = latest.current.scroll;
      setView({ top: scroller.current.scrollTop, height: scroller.current.clientHeight });
    }, [meta]);

    const onMeasure = useCallback((rowKey: string, value: number | null) => {
      setMeasured((current) => {
        if ((value === null && !current.has(rowKey)) || current.get(rowKey) === value) return current;
        const next = new Map(current);
        if (value === null) next.delete(rowKey);
        else next.set(rowKey, value);
        return next;
      });
    }, []);

    const toggle = (rowKey: string): void => {
      const now = latest.current.open ?? [];
      change({ open: now.includes(rowKey) ? now.filter((item) => item !== rowKey) : [...now, rowKey] });
    };

    const move = (to: number): void => {
      const element = scroller.current;
      const index = Math.min(Math.max(to, 0), total - 1);
      if (element === null || index < 0) return;
      setActive(index);
      const top = tops[index] ?? 0;
      const bottom = tops[index + 1] ?? top;
      if (top < element.scrollTop) element.scrollTop = top;
      else if (bottom > element.scrollTop + element.clientHeight) element.scrollTop = Math.min(top, bottom - element.clientHeight);
    };

    const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
      const target = event.target as HTMLElement;
      if (event.altKey || event.shiftKey || event.metaKey || (target !== filterBox.current && target.closest('button, input, [role="menu"], [role="listbox"]') !== null)) return;
      if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && !event.ctrlKey) {
        event.preventDefault();
        move(active + (event.key === 'ArrowDown' ? 1 : -1));
      } else if (event.key === 'Enter') {
        const row = pages.current.get(Math.floor(active / pageSize))?.[active % pageSize];
        if (row === undefined || text !== page.text) return;
        event.preventDefault();
        if (row.sessionId !== null && row.listed) openRow(row, event.ctrlKey);
        else useRow(row);
      }
    };

    const pick = (next: Partial<PageState>): void => change({ ...next, scroll: 0 });

    const filterChip = (label: string, title: string, on: boolean, set: (on: boolean) => void) => (
      <api.Checkbox checked={on} onChange={set} title={title} className={`chip ${on ? 'bg-raised text-text' : 'text-faint'}`}>
        {label}
      </api.Checkbox>
    );

    const narrowed = page.show !== 'all' || page.first || page.noProjects || page.offProjects.length > 0 || page.text.trim() !== '';
    const shown: ReactNode[] = [];
    for (let index = first; index <= last; index++) {
      const row = pages.current.get(Math.floor(index / pageSize))?.[index % pageSize];
      const top = tops[index] ?? 0;
      const group = groups.get(index);
      if (row === undefined) shown.push(<Placeholder key={`wait ${index}`} top={top} group={group} />);
      else shown.push(<PromptRow key={row.key} row={row} index={index} total={total} top={top} group={group} open={open.has(row.key)} active={index === active} terms={terms} now={now} onPick={() => setActive(index)} onToggle={() => toggle(row.key)} onMeasure={onMeasure} />);
    }

    return (
      <div onKeyDown={onKeyDown} className="flex min-h-0 flex-1 flex-col gap-3 p-6">
        <h1 className="text-xl">Prompts</h1>
        <input
          ref={(element) => {
            filterBox.current = element;
            searchBox(element);
          }}
          type="search"
          aria-label="Filter box"
          placeholder={'Filter: word "exact phrase" -without'}
          value={text}
          onChange={(event) => setText(event.target.value)}
          className="field"
        />
        <div role="group" aria-label="Filters" className="flex flex-wrap items-center gap-1.5">
          <div role="group" aria-label="Show" className="flex h-7 flex-none overflow-hidden rounded-[3px] border border-line2">
            {shows.map((show) => (
              <button key={show} type="button" aria-pressed={page.show === show} onClick={() => pick({ show })} className={`flex-none px-2.5 text-xs whitespace-nowrap ${page.show === show ? 'bg-raised text-text shadow-[inset_0_-2px_0_var(--acc)]' : 'text-muted hover:text-text'}`}>
                {showNames[show]}
              </button>
            ))}
          </div>
          {filterChip('First Prompts only', 'Show only the first Prompt of each Session', page.first, (on) => pick({ first: on }))}
          {filterChip('Bare commands', 'Show the slash commands with no text after them, such as /clear', page.commands, (on) => pick({ commands: on }))}
          <api.ProjectFilter projects={meta?.projects ?? []} off={page.offProjects} none={page.noProjects} onChange={(off, none) => pick({ offProjects: off, noProjects: none })} />
          <api.SortMenu list={listId} own={defaultSort} columns={sortColumns} />
        </div>
        <div className="flex items-start gap-3">
          <div data-testid="count-line" className="min-h-5 min-w-0 flex-1 font-mono text-[11px] leading-5 text-faint">
            {meta === null ? '' : `${meta.sent.toLocaleString('en-US')} ${meta.sent === 1 ? 'Prompt' : 'Prompts'} · ${meta.drafts.toLocaleString('en-US')} ${meta.drafts === 1 ? 'Draft' : 'Drafts'}`}
          </div>
          {stale && (
            <button type="button" data-testid="changed-bar" onClick={() => setRefresh((count) => count + 1)} className="btn btn-secondary -my-1 h-7 flex-none">
              The list changed · refresh
            </button>
          )}
        </div>
        {problem !== null && (
          <p role="alert" className="text-red">
            {problem}
          </p>
        )}
        <api.DeviceLines answers={answers} missing="Prompts" />
        {meta === null || (total === 0 && answers.some((answer) => answer.state === 'asking')) ? (
          problem === null && <api.Wait text="Reading the Prompts…" />
        ) : total === 0 ? (
          <div data-testid="no-prompts" className="relative grid min-h-40 flex-1 place-items-center overflow-hidden">
            <api.GlyphWater still ring className="opacity-50" />
            <div className="water-veil relative flex flex-col items-center gap-3 px-4 py-1 text-muted">
              <p>{narrowed ? 'No Prompts match' : 'No Prompts'}</p>
              {narrowed && (
                <button
                  type="button"
                  className="btn btn-secondary h-7"
                  onClick={() => {
                    setText('');
                    pick(defaultFilters);
                    filterBox.current?.focus();
                  }}
                >
                  Turn all filters off
                </button>
              )}
            </div>
          </div>
        ) : (
          <div
            ref={scroller}
            tabIndex={-1}
            data-testid="prompt-list"
            onScroll={(event) => {
              const element = event.currentTarget;
              setView({ top: element.scrollTop, height: element.clientHeight });
              change({ scroll: element.scrollTop });
            }}
            className="min-h-0 flex-1 overflow-y-auto outline-none"
          >
            <div role="list" aria-label="Prompts" style={{ height: tops[total] ?? 0 }} className="relative">
              {shown}
            </div>
          </div>
        )}
      </div>
    );
  }

  return {
    pages: [{ id: 'main', title: 'Prompts', component: PromptsPage, label: pageLabel }],
    commands: [{ name: 'open', title: 'Open the Prompts page', keys: { keys: ['Ctrl+Alt+P'], context: 'Whole window', terminal: 'kept' }, run: () => (openers.size === 0 ? api.openPage(`${api.name}.main`) : openers.forEach((opener) => opener())) }],
  };
});
