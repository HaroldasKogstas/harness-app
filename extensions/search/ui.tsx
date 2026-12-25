import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { ago, allSearchFilters, allTime, day, defineUi, formSpans, fullTime, idleAgentSearch, keyTerms, markParts, peerWaitMs, plainMarkdown, queryTerms, rangeBounds, searchPartSize, searchKinds, withoutTerms, type AgentSearchHit, type AgentSearchRun, type OpenAt, type PageProps, type SearchFilters, type SearchKind, type SearchList, type SearchListRequest, type SearchResult, type SearchSort, type Snippet } from '@harness/extension-api';
import { defaultChoices, PageState, shared, upgraded, type Choices, type DeviceAnswer } from './shared.ts';
import { mergeSources, resultOrder, type Placed, type Source } from './merge.ts';

const rowKey = (device: string | null, sessionId: string): string => (device === null ? sessionId : `${device}:${sessionId}`);

type Remote = Exclude<DeviceAnswer, { state: 'ok' }> | { state: 'asking' } | (Extract<DeviceAnswer, { state: 'ok' }>['list'] & { state: 'ok'; parts: number });

const sumOf = (values: readonly number[]): number => values.reduce((all, value) => all + value, 0);

type KeptList = Pick<SearchList, 'results' | 'total'> & {
  near: number;
  weak: number;
  typos: NonNullable<SearchList['typos']>;
  nearOpen: boolean;
  nearRows: SearchResult[];
  resultProjects: number;
  projects: SearchList['projects'];
  top: number | null;
  devices: Readonly<Record<string, Remote>>;
  parts: number;
};

const keptLists = 8;

export const searchDelayMs = 160;

export const searchingAfterMs = 400;

const kindNames: Record<SearchKind, string> = {
  name: 'Names',
  prompt: 'My messages',
  reply: "Claude's replies",
  thinking: 'Thinking',
  'tool-call': 'Tool calls',
  'tool-output': 'Tool output',
  subagent: 'Subagents',
};

const kindLabels: Record<SearchKind, string> = { name: 'Other name', prompt: 'You', reply: 'Claude', thinking: 'Thinking', 'tool-call': 'Tool call', 'tool-output': 'Output', subagent: 'Subagent' };

const scopeRow: Array<SearchKind | 'all'> = ['all', 'prompt', 'reply', 'name', 'thinking', 'tool-call', 'tool-output', 'subagent'];

const scopeFrom = 566;

const scopeFirst = 4;

const isAll = (scope: readonly SearchKind[]): boolean => searchKinds.every((kind) => scope.includes(kind));

export function pickScope(scope: readonly SearchKind[], pick: SearchKind | 'all', add: boolean): SearchKind[] {
  if (pick === 'all') return [...searchKinds];
  if (!add || isAll(scope)) return [pick];
  if (!scope.includes(pick)) return searchKinds.filter((kind) => kind === pick || scope.includes(kind));
  return scope.length === 1 ? [...scope] : scope.filter((kind) => kind !== pick);
}

function askOf(page: PageState, main: string, name: string, now: number) {
  const query = { main, name, scope: page.scope, typos: page.typos !== false };
  const filters: SearchFilters = { ...page.filters, projects: page.noProjects ? [] : null, ...rangeBounds(page.date, now) };
  return { query, filters, askKey: JSON.stringify([query, page.sort, page.reversed, filters]) };
}

const originNames = { app: 'App', cli: 'CLI', rider: 'Rider', harness: 'Harness' } as const;

const originKinds = ['app', 'cli', 'rider', 'harness'] as const;

const tableFrom = 700;

const columns: Array<{ sort: SearchSort; label: string; width: string; from: number }> = [
  { sort: 'name', label: 'Name', width: '', from: 0 },
  { sort: 'project', label: 'Project', width: 'w-[144px]', from: 0 },
  { sort: 'origin', label: 'Origin', width: 'w-[84px]', from: 0 },
  { sort: 'activity', label: 'Last activity', width: 'w-[122px]', from: 0 },
  { sort: 'created', label: 'Created', width: 'w-[92px]', from: 1160 },
  { sort: 'length', label: 'Messages', width: 'w-[92px] text-right', from: 980 },
  { sort: 'size', label: 'Size', width: 'w-[84px] text-right', from: 1070 },
  { sort: 'hits', label: 'Hits', width: 'w-[64px] text-right', from: 880 },
  { sort: 'match', label: 'Best match', width: 'w-[108px]', from: 760 },
];

const matchSorts: readonly SearchSort[] = ['hits', 'match'];

const columnsAt = (width: number, asks: boolean): ReadonlySet<SearchSort> => new Set(columns.flatMap((column) => ((width === 0 || width >= column.from) && (asks || !matchSorts.includes(column.sort)) ? [column.sort] : [])));

const sortRow: readonly SearchSort[] = ['match', 'activity', 'created', 'name', 'project', 'origin', 'length', 'size', 'hits'];

const sortNames = Object.fromEntries(columns.map(({ sort, label }) => [sort, label])) as Record<SearchSort, string>;

const textSorts: readonly SearchSort[] = ['origin', 'name', 'project'];

const confidenceColors: Record<AgentSearchHit['confidence'], string> = { high: 'text-green', medium: 'text-acc2', low: 'text-faint' };

const minute = 60_000;

function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), minute);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const marked = (text: string, marks: ReadonlyArray<readonly [number, number]>, clean = (part: string): string => part): ReactNode[] =>
  markParts(text, marks).map((part) =>
    part.marked ? (
      <mark key={part.at} className="bg-tint text-text">
        {clean(part.text)}
      </mark>
    ) : (
      clean(part.text)
    ),
  );

const plainKinds: readonly SearchKind[] = ['reply', 'thinking'];

const tableEdge = (run: string): string => (run.includes('|') && (run.includes('---') || /\| +\|/.test(run)) ? ' | ' : run);

export const plainPart = (text: string): string => text.replace(/\*\*|`{3}\w*|`|(?<![^\s…])#{1,6} /g, '').replace(/[ |:-]{3,}/g, tableEdge);

type Terms = ReturnType<typeof queryTerms>['include'];

const termMarks = (text: string, terms: Terms): Array<[number, number]> =>
  marksOf(
    text,
    terms.map((term) => term.text),
    terms.flatMap((term) => (term.stem === null ? [] : [term.stem])),
  );

export function askAtOnce(page: { main: string; name: string }, run: { state: AgentSearchRun['state']; prompt: string }): { ask?: string; find: boolean } {
  const query = page.main.trim() === '' ? page.name.trim() : page.main.trim();
  if (query === '') return { find: false };
  return { ask: query, find: run.prompt !== query || (run.state !== 'running' && run.state !== 'done') };
}

export function marksOf(text: string, terms: readonly string[], stems: readonly string[] = []): Array<[number, number]> {
  return formSpans(text, [...terms.map((term) => ({ text: term, stem: null })), ...stems.map((stem) => ({ text: '', stem }))]);
}

type Controller = { move(by: number): void; open(newTab: boolean): void };

const throttleMs = 1000;
const checkPause = 4;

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

const framePad = 48;

function useRoom(frame: RefObject<HTMLElement | null>): number {
  const [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    const element = frame.current;
    if (element === null || typeof ResizeObserver === 'undefined') return;
    const measure = (): void => setRoom(element.clientWidth - framePad);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return room;
}

function useLate(key: string | null, ms: number): boolean {
  const [late, setLate] = useState<string | null>(null);
  useEffect(() => {
    if (key === null) return;
    const timer = setTimeout(() => setLate(key), ms);
    return () => clearTimeout(timer);
  }, [key]);
  return key !== null && late === key;
}

export default defineUi(shared, (api) => {
  let pending: Partial<PageState> | null = null;
  const kept = new Map<string, KeptList>();
  let active: Controller | null = null;
  const openers = new Set<() => void>();

  const openWith = (change: Partial<PageState>): void => {
    pending = { ...change, agent: false };
    if (openers.size === 0) api.openPage(`${api.name}.main`);
    for (const opener of openers) opener();
  };

  function KindLabel({ kind }: { kind: SearchKind }) {
    return <span className="w-[60px] flex-none text-xs text-faint">{kindLabels[kind]}</span>;
  }

  function SnippetLine({ snippet, onOpen }: { snippet: Snippet; onOpen: ((newTab: boolean) => void) | null }) {
    const mark = snippet.marks[0]?.[0] ?? 0;
    const first = mark > 0 && snippet.text[mark - 1] === ' ' ? mark - 1 : mark;
    const lead = snippet.text.slice(0, first);
    const rest = snippet.marks.map(([start, end]): [number, number] => [start - first, end - first]);
    const clean = plainKinds.includes(snippet.kind) ? plainPart : undefined;
    return (
      <p
        data-testid="snippet"
        title={onOpen === null ? undefined : 'Open the Session at this message'}
        onClick={(event) => {
          if (onOpen === null) return;
          event.stopPropagation();
          onOpen(event.ctrlKey);
        }}
        onAuxClick={(event) => {
          if (onOpen === null || event.button !== 1) return;
          event.stopPropagation();
          onOpen(true);
        }}
        className={`flex min-w-0 items-baseline rounded-[3px] py-px text-sm leading-[18px] text-muted ${onOpen === null ? '' : 'hover:text-text'}`}
      >
        <KindLabel kind={snippet.kind} />
        {snippet.sidePath && <span className="mr-1.5 flex-none text-xs text-faint">side path</span>}
        {lead !== '' && (
          <span dir="rtl" className="max-w-[45%] min-w-0 flex-none overflow-hidden text-ellipsis whitespace-pre">
            <bdi dir="ltr">{clean === undefined ? lead : clean(lead)}</bdi>
          </span>
        )}
        <span className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-pre">{marked(snippet.text.slice(first), rest, clean)}</span>
      </p>
    );
  }

  type RowProps = { result: SearchResult; device?: string | null; selected: boolean; shown: ReadonlySet<SearchSort>; sort: SearchSort; nameTerms: Terms; now: number; nested?: boolean; forks?: ReactNode; onPick(): void; onOpen(newTab: boolean): void; onOpenAt?(uuid: string, newTab: boolean): void };

  const rowEvents = ({ result, device = null, onPick, onOpen }: RowProps) => ({
    onClick: (event: React.MouseEvent) => {
      onPick();
      onOpen(event.ctrlKey);
    },
    onMouseDown: (event: React.MouseEvent) => event.button === 1 && event.preventDefault(),
    onAuxClick: (event: React.MouseEvent) => {
      if (event.button === 1) onOpen(true);
    },
    onContextMenu: (event: React.MouseEvent) => {
      event.preventDefault();
      api.openSessionMenu(result.sessionId, { x: event.clientX, y: event.clientY }, device === null ? {} : { device });
    },
  });

  function RowName({ result, device = null, nameTerms }: RowProps) {
    const name = result.name ?? result.sessionId.slice(0, 8);
    return (
      <>
        {device !== null && (
          <span className="flex-none self-center">
            <api.DeviceIcon device={device} />
          </span>
        )}
        <span className="flex-none self-center empty:hidden">
          <api.StartedMark sessionId={result.sessionId} device={device} />
        </span>
        <span data-testid="result-name" className="result-name truncate" title={name}>
          {marked(name, termMarks(name, nameTerms))}
        </span>
        {result.archived && <span className="flair flex-none">Archived</span>}
        {result.unimportant && <span className="flair flex-none">Unimportant</span>}
      </>
    );
  }

  function RowText({ result, onPick, onOpenAt, forks }: RowProps) {
    return (
      <>
        {result.snippets.map((snippet, index) => {
          const uuid = snippet.uuid;
          return <SnippetLine key={index} snippet={snippet} onOpen={uuid === undefined || onOpenAt === undefined ? null : (newTab) => (onPick(), onOpenAt(uuid, newTab))} />;
        })}
        {result.lacks !== undefined && result.lacks.length > 0 && (
          <p data-testid="lacks" className="truncate text-sm text-faint">
            Missing: {result.lacks.join(', ')}
          </p>
        )}
        {forks}
      </>
    );
  }

  const sortValue = (result: SearchResult, sort: SearchSort, now: number): string => {
    if (sort === 'length') return `${result.length.toLocaleString('en-US')} ${result.length === 1 ? 'message' : 'messages'}`;
    if (sort === 'size') return size(result.size);
    if (sort === 'hits') return `${result.hits.toLocaleString('en-US')} ${result.hits === 1 ? 'hit' : 'hits'}`;
    if (sort === 'created' && result.created !== null) return `Created ${day(result.created, now)}`;
    return '';
  };

  function ListRow(props: RowProps) {
    const { result, device = null, selected, sort, now, nested = false } = props;
    const facts = [result.project?.name ?? 'No Project', result.origin === 'harness' ? '' : result.origin === 'app' ? 'Claude app' : originNames[result.origin], sortValue(result, sort, now)].filter((fact) => fact !== '');
    return (
      <div
        role="listitem"
        data-testid="search-result"
        data-session={result.sessionId}
        data-device={device ?? undefined}
        data-fork={nested || undefined}
        aria-current={selected || undefined}
        {...rowEvents(props)}
        className={`result-row ${nested ? 'result-nested' : ''}`}
      >
        <div className="flex items-baseline gap-1.5">
          <RowName {...props} />
          <span className="ml-auto flex-none pl-2 text-sm text-faint tabular-nums" title={result.lastActivity === null ? undefined : fullTime(result.lastActivity)}>
            {result.lastActivity === null ? '' : ago(result.lastActivity, now)}
          </span>
        </div>
        <p className="truncate text-sm text-muted">{facts.join(' · ')}</p>
        <RowText {...props} />
      </div>
    );
  }

  function TableRow(props: RowProps) {
    const { result, device = null, selected, shown, now, nested = false } = props;
    const cell = 'px-2 pt-2 pb-0.5';
    const fact = `${cell} text-sm whitespace-nowrap text-muted tabular-nums`;
    const count = `${fact} text-right`;
    return (
      <tbody data-testid="search-result" data-session={result.sessionId} data-device={device ?? undefined} data-fork={nested || undefined} aria-current={selected || undefined} {...rowEvents(props)} className={`result-row ${nested ? 'result-nested' : ''}`}>
        <tr>
          <td className={`max-w-0 pt-2 pr-2 pb-0.5 ${nested ? 'pl-8' : 'pl-3'}`}>
            <div className="flex items-baseline gap-1.5">
              <RowName {...props} />
            </div>
          </td>
          <td className={`truncate ${fact}`} title={result.project?.path}>
            {result.project?.name ?? 'No Project'}
          </td>
          <td className={fact}>{originNames[result.origin]}</td>
          <td className={fact} title={result.lastActivity === null ? undefined : fullTime(result.lastActivity)}>
            {result.lastActivity === null ? '' : ago(result.lastActivity, now)}
          </td>
          {shown.has('created') && (
            <td className={fact} title={result.created === null ? undefined : fullTime(result.created)}>
              {result.created === null ? '' : day(result.created, now)}
            </td>
          )}
          {shown.has('length') && <td className={count}>{result.length.toLocaleString('en-US')}</td>}
          {shown.has('size') && <td className={count}>{size(result.size)}</td>}
          {shown.has('hits') && <td className={count}>{result.hits.toLocaleString('en-US')}</td>}
          {shown.has('match') && (
            <td className={`${cell} align-middle`} title={result.match?.why}>
              {result.match !== undefined && (
                <span data-testid="match-meter" className="meter" aria-label={`Match ${Math.round(result.match.score * 100)}%`}>
                  <span className="meter-fill" style={{ width: `${Math.round(result.match.score * 100)}%` }} />
                </span>
              )}
            </td>
          )}
        </tr>
        <tr>
          <td colSpan={shown.size} className={`max-w-0 pr-3 pb-2 ${nested ? 'pl-8' : 'pl-3'}`}>
            <RowText {...props} />
          </td>
        </tr>
      </tbody>
    );
  }

  function AgentRow({ hit, now }: { hit: AgentSearchHit; now: number }) {
    const { device } = hit;
    const open = (newTab: boolean): void => api.openSession(hit.sessionId, { newTab, ...(device === undefined ? {} : { device }), ...(hit.uuid === null ? {} : { at: { kind: 'message' as const, uuid: hit.uuid } }) });
    return (
      <div
        role="listitem"
        data-testid="agent-result"
        data-session={hit.sessionId}
        onClick={(event) => open(event.ctrlKey)}
        onMouseDown={(event) => event.button === 1 && event.preventDefault()}
        onAuxClick={(event) => {
          if (event.button === 1) open(true);
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          api.openSessionMenu(hit.sessionId, { x: event.clientX, y: event.clientY }, device === undefined ? {} : { device });
        }}
        className="result-row"
      >
        <div className="flex items-baseline gap-1.5">
          {device !== undefined && (
            <span className="flex-none self-center">
              <api.DeviceIcon device={device} />
            </span>
          )}
          <span className="flex-none self-center empty:hidden">
            <api.StartedMark sessionId={hit.sessionId} device={device ?? null} />
          </span>
          <span className="result-name truncate" title={hit.name ?? undefined}>
            {hit.name ?? hit.sessionId.slice(0, 8)}
          </span>
          {hit.time !== null && (
            <span className="ml-auto flex-none pl-2 text-sm text-faint tabular-nums" title={fullTime(hit.time)}>
              {day(hit.time, now)} · {ago(hit.time, now)}
            </span>
          )}
        </div>
        <p className="truncate text-sm text-muted">
          {hit.project?.name ?? 'No Project'} · <span className={confidenceColors[hit.confidence]}>{hit.confidence} confidence</span>
        </p>
        <p className="py-0.5 text-text">{hit.reason}</p>
        {hit.quote !== null && (
          <p className="flex min-w-0 items-baseline text-sm text-muted">
            <KindLabel kind={hit.role === 'assistant' ? 'reply' : 'prompt'} />
            <span className="min-w-0 flex-1 truncate">{plainMarkdown(hit.quote)}</span>
          </p>
        )}
      </div>
    );
  }

  const since = Date.now();
  let seenAnswer: number | null = null;
  const answerWaits = (run: AgentSearchRun): boolean => (run.state === 'done' || run.state === 'failed') && (run.startedAt ?? 0) >= since && run.startedAt !== seenAnswer;

  function AgentPart({ ask, onAsk, onBack }: { ask: string | undefined; onAsk(ask: string): void; onBack(): void }) {
    const phone = api.usePhone();
    const run = api.useData('agent') ?? idleAgentSearch;
    const now = useNow();
    const text = ask ?? run.prompt;
    const running = run.state === 'running';
    useEffect(() => {
      if (!running) seenAnswer = run.startedAt;
    }, [running, run.startedAt]);
    const box = useRef<HTMLTextAreaElement>(null);
    useLayoutEffect(() => {
      const element = box.current;
      if (element === null || (phone && text !== '')) return;
      element.focus();
      element.setSelectionRange(element.value.length, element.value.length);
    }, []);
    const find = (): void => {
      if (text.trim() !== '') void api.call('agentFind', { prompt: text.trim() });
    };
    return (
      <>
        <div className="page-ask">
          <textarea
            ref={box}
            data-own-keys
            aria-label="Describe what you are looking for"
            placeholder="Describe what you are looking for: what was said, about when, in which Project"
            rows={3}
            value={text}
            onChange={(event) => onAsk(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') onBack();
              else if (event.key === 'Enter' && event.ctrlKey) find();
              else return;
              event.preventDefault();
            }}
            className="field resize-none"
          />
          <div className="flex items-center gap-2">
            {running && text.trim() === run.prompt ? null : (
              <button type="button" disabled={text.trim() === ''} onClick={find} title="Ctrl+Enter" className="btn btn-primary h-7">
                Find
              </button>
            )}
            {running && (
              <button type="button" onClick={() => void api.call('agentStop', {})} className="btn btn-secondary h-7">
                Stop
              </button>
            )}
            {phone && (
              <span className="ml-auto min-w-0">
                <api.ModelChips setting="agentSearch" />
              </span>
            )}
          </div>
        </div>
        <div data-testid="agent-results" className="page-list">
          {running && (
            <p role="status" className="searching flex items-center gap-2 px-3 pb-2 text-muted">
              <api.Spinner />
              The agent searches
            </p>
          )}
          {run.queries.length > 0 && (
            <ul aria-label="Agent searches" className="px-3 pb-2 text-sm text-faint">
              {running ? run.queries.map((query, index) => <li key={index}>{query}</li>) : <li title={run.queries.join('\n')} className="truncate">Searched: {run.queries.join(' · ')}</li>}
            </ul>
          )}
          {run.state === 'failed' && (
            <p role="alert" className="px-3 text-red">
              {run.error}
            </p>
          )}
          {run.state === 'stopped' && <p className="px-3 text-muted">Stopped.</p>}
          {run.state === 'done' && run.results.length === 0 && <p className="px-3 text-muted">The agent found no place that fits. Describe it in other words.</p>}
          {run.state === 'done' && run.results.length > 0 && (
            <div role="list" aria-label="Agent results">
              {run.results.map((hit) => (
                <AgentRow key={`${hit.sessionId} ${hit.uuid ?? ''}`} hit={hit} now={now} />
              ))}
            </div>
          )}
        </div>
      </>
    );
  }

  function SearchPage({ state, setState }: PageProps) {
    const last = api.useData('last');
    const progress = api.useData('progress');
    const parsed = PageState.safeParse(state);
    const choices: Choices = upgraded(last ?? defaultChoices);
    const loaded: PageState = parsed.success ? upgraded(parsed.data) : { ...choices, main: '', name: '', scroll: 0, parts: 1 };
    const page: PageState = loaded.scope.length === 0 ? { ...loaded, scope: [...searchKinds] } : loaded;
    const now = useNow();
    const [main, setMain] = useState(page.main);
    const [name, setName] = useState(page.name);
    const { query, filters, askKey } = askOf(page, main, name, now);
    const keptKey = `${page.device ?? 'all'} ${askKey}`;
    const [held] = useState(() => (pending === null ? kept.get(keptKey) : undefined));
    const [results, setResults] = useState<SearchResult[]>(held?.results ?? []);
    const [total, setTotal] = useState<number | null>(held?.total ?? null);
    const [near, setNear] = useState(held?.near ?? 0);
    const [weak, setWeak] = useState(held?.weak ?? 0);
    const [typoWords, setTypoWords] = useState<NonNullable<SearchList['typos']>>(held?.typos ?? []);
    const [nearOpen, setNearOpen] = useState(held?.nearOpen ?? false);
    const [nearRows, setNearRows] = useState<SearchResult[]>(held?.nearRows ?? []);
    const agentRun = api.useData('agent') ?? idleAgentSearch;
    const [projects, setProjects] = useState(held?.resultProjects ?? 0);
    const [atRow, setAtRow] = useState<string | null>(page.row ?? null);
    const scroller = useRef<HTMLDivElement>(null);
    const back = useRef<number | null>(page.scroll);
    const asked = useRef(0);
    const loading = useRef(false);
    const [loadingMore, setLoadingMore] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const phone = api.usePhone();
    const frame = useRef<HTMLDivElement>(null);
    const room = useRoom(frame);
    const table = !phone && (room === 0 || room >= tableFrom);
    const lane = useRef(crypto.randomUUID());
    const scrolled = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    useEffect(() => () => clearTimeout(scrolled.current), []);
    const mainBox = useRef<HTMLInputElement>(null);
    const searchBox = api.useSearchBox();
    const latest = useRef(page);
    latest.current = page;
    const [opened, setOpened] = useState(0);
    const agentOn = page.agent === true;
    const peers = api.usePeerDevices();
    const peerProjects = api.usePeerProjects();
    const askDevice = async (device: string, request: SearchListRequest): Promise<DeviceAnswer> => {
      if (api.canCall('device')) return api.call('device', { device, request });
      const there = { ...request, lane: lane.current, filters: { ...request.filters, offProjects: [...peerProjects.folders(device, request.filters.offProjects), ...request.filters.offProjects.filter((path) => path === '')] } };
      const list = await api.call('list', there, { device }).catch((error: unknown) => (error instanceof Error && error.message.includes('does not share') ? null : Promise.reject(error)));
      if (list === null) return { state: 'refused' };
      const results = list.results.map(({ forks: _forks, ...result }) => (result.project === null ? result : { ...result, project: { ...result.project, name: peerProjects.home(device, result.project).name } }));
      return { state: 'ok', list: { results, total: list.total, weak: list.weak ?? 0, near: list.near ?? 0, top: list.top ?? null, resultProjects: list.resultProjects } };
    };
    const deviceChoice = page.device === 'this' || peers.some((peer) => peer.deviceId === page.device) ? (page.device as string) : 'all';
    const localOn = deviceChoice === 'all' || deviceChoice === 'this';
    const askedPeers = peers.filter((peer) => deviceChoice === 'all' || deviceChoice === peer.deviceId);
    const [remote, setRemote] = useState<Readonly<Record<number, Readonly<Record<string, Remote>>>>>(held === undefined ? {} : { 0: held.devices });
    const [shownRun, setShownRun] = useState(0);
    const [localTop, setLocalTop] = useState<number | null>(held?.top ?? null);
    const remoteLoading = useRef(new Set<string>());
    const ownParts = useRef(held?.parts ?? 1);
    const enter = useRef<boolean | null>(null);

    useEffect(() => {
      const opener = (): void => setOpened((count) => count + 1);
      openers.add(opener);
      return () => void openers.delete(opener);
    }, []);

    useLayoutEffect(() => {
      if (pending === null) {
        if (opened === 0 && !phone && !agentOn) mainBox.current?.focus({ preventScroll: true });
        return;
      }
      const change = pending;
      pending = null;
      latest.current = opened === 0 ? { ...page, ...change, main: change.main ?? '', name: '', scroll: 0, parts: 1 } : { ...latest.current, ...change, scroll: 0, parts: 1 };
      back.current = null;
      setAtRow(null);
      setMain(latest.current.main);
      setName(latest.current.name);
      setState(latest.current);
      if (phone && change.main !== undefined) return;
      const focus = (): void => {
        mainBox.current?.focus();
        if (change.main === undefined) mainBox.current?.select();
      };
      if (agentOn) requestAnimationFrame(focus);
      else focus();
    }, [opened]);

    const change = (next: Partial<PageState>): void => {
      latest.current = { ...latest.current, ...next };
      setState(latest.current);
    };
    const remember = (next: Partial<Choices>): void => {
      change({ ...next, scroll: 0, parts: 1 });
      const { scope, sort, reversed, filters, noProjects, date, typos, device } = { ...latest.current, ...next };
      void api.call('remember', { scope, sort, reversed, filters, noProjects, date, typos, ranked: true, best: true, ...(device === undefined ? {} : { device }) });
    };

    const [refresh, setRefresh] = useState(0);
    const [fresh, setFresh] = useState(0);
    const [projectList, setProjectList] = useState<SearchList['projects']>(held?.projects ?? []);
    const filterProjects = useMemo(() => {
      const found = new Map<string, SearchList['projects'][number]>();
      for (const project of [...(localOn ? projectList : []), ...askedPeers.flatMap((peer) => peerProjects.list(peer.deviceId))]) found.set(project.path, { ...project, sessions: (found.get(project.path)?.sessions ?? 0) + project.sessions });
      return [...found.values()];
    }, [projectList, deviceChoice, peers, peerProjects]);
    const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
    const changes = useThrottled(api.useData('changes'), throttleMs);
    const built = useThrottled(progress?.building === true ? progress.done : -1, throttleMs);
    const key = JSON.stringify([query, page.sort, page.reversed, filters, refresh, built, deviceChoice, askedPeers.map((peer) => [peer.deviceId, peer.online])]);
    const typedKey = JSON.stringify([main, name]);
    const lastTyped = useRef(typedKey);
    const [answered, setAnswered] = useState<string | null>(held === undefined ? null : askKey);
    const searching = answered !== askKey;
    const asks = `${main}${name}`.trim() !== '';
    const asksShown = useRef(asks);
    if (!searching) asksShown.current = asks;
    const shown = columnsAt(room, asksShown.current);
    const slow = useLate(searching ? askKey : null, searchingAfterMs);

    useEffect(() => {
      const delay = lastTyped.current === typedKey ? 0 : searchDelayMs;
      lastTyped.current = typedKey;
      const run = ++asked.current;
      const asking = askKey;
      const before = shownRun;
      const timer = setTimeout(() => {
        remoteLoading.current.clear();
        const wanted = latest.current.parts;
        const put = (device: string, next: Remote): void => setRemote((current) => (run === asked.current ? { [before]: current[before] ?? {}, [run]: { ...current[run], [device]: next } } : current));
        const answers = askedPeers.map((peer) => {
          put(peer.deviceId, { state: 'asking' });
          const read = async (): Promise<Remote> => {
            const first = await askDevice(peer.deviceId, { query, filters, sort: page.sort, reversed: page.reversed, part: 0 });
            if (first.state !== 'ok') return first;
            const found = [...first.list.results];
            let parts = 1;
            for (; parts < wanted && found.length < first.list.total; parts++) {
              const next = await askDevice(peer.deviceId, { query, filters, sort: page.sort, reversed: page.reversed, part: parts });
              if (next.state !== 'ok' || run !== asked.current) break;
              found.push(...next.list.results);
            }
            return { ...first.list, results: found, state: 'ok', parts };
          };
          const answer = read().then(
            (next) => put(peer.deviceId, next),
            () => put(peer.deviceId, { state: 'silent' }),
          );
          return peer.online && devicesShown[peer.deviceId]?.state !== 'silent' ? answer : null;
        });
        void (async () => {
          const found: SearchResult[] = [];
          let last: SearchList | null = null;
          setProblem(null);
          let parts = 0;
          while (parts < wanted) {
            const list = await api.call('list', { query, filters, sort: page.sort, reversed: page.reversed, part: parts, lane: lane.current }).catch((error: unknown) => {
              if (run === asked.current) {
                setProblem(`The search failed: ${error instanceof Error ? error.message : String(error)}`);
                setAnswered(asking);
              }
              return null;
            });
            if (run !== asked.current || list === null) return;
            parts++;
            found.push(...list.results);
            last = list;
            if (found.length >= list.total) break;
          }
          if (last === null) return;
          const { total, resultProjects, projects: projectsNow, near: nearCount = 0, weak: weakCount = 0, top = null, typos = [] } = last;
          const nearFirst = found.length === 0 && nearCount > 0 ? await api.call('list', { query, filters, sort: page.sort, reversed: page.reversed, part: 0, near: true, lane: lane.current }).catch(() => null) : null;
          await Promise.race([Promise.all(answers), new Promise((done) => setTimeout(done, peerWaitMs))]);
          if (run !== asked.current) return;
          ownParts.current = parts;
          setTotal(total);
          setProjects(resultProjects);
          setProjectList(projectsNow);
          setFresh(0);
          setNear(nearCount);
          setWeak(weakCount);
          setTypoWords(typos);
          setNearOpen(nearFirst !== null);
          setNearRows(nearFirst?.results ?? []);
          setResults(found);
          setLocalTop(top);
          setShownRun(run);
          setAnswered(asking);
          if (shownKey.current !== null && shownKey.current !== asking) {
            back.current = null;
            setAtRow(null);
            if (scroller.current !== null) scroller.current.scrollTop = 0;
          }
          shownKey.current = asking;
        })();
      }, delay);
      return () => clearTimeout(timer);
    }, [key]);

    const shownKey = useRef(held === undefined ? null : askKey);

    const devicesShown = remote[shownRun] ?? {};
    const okDevices = Object.entries(devicesShown).flatMap(([device, entry]) => (entry.state === 'ok' ? [{ device, entry }] : []));
    const sources: Source[] = [...(localOn ? [{ device: null, results, total: total ?? 0, top: localTop }] : []), ...okDevices.map(({ device, entry }) => ({ device, results: entry.results, total: entry.total, top: entry.top }))];
    const merged = mergeSources(sources, resultOrder(page.sort, page.reversed));
    const shownTotal = (localOn ? (total ?? 0) : 0) + sumOf(okDevices.map(({ entry }) => entry.total));
    const shownWeak = (localOn ? weak : 0) + sumOf(okDevices.map(({ entry }) => entry.weak));
    const shownProjects = (localOn ? projects : 0) + sumOf(okDevices.map(({ entry }) => entry.resultProjects));
    const shownNear = localOn ? near : 0;
    const allRead = merged.rows.length >= shownTotal;
    const late = askedPeers.filter((peer) => peer.online && devicesShown[peer.deviceId]?.state === 'asking').map((peer) => peer.name);
    const remoteAsking = late.length > 0;

    useEffect(() => {
      if (total === null || searching || remoteAsking) return;
      kept.delete(keptKey);
      kept.set(keptKey, { results, total, near, weak, typos: typoWords, nearOpen, nearRows, resultProjects: projects, projects: projectList, top: localTop, devices: devicesShown, parts: ownParts.current });
      for (const old of [...kept.keys()].slice(0, -keptLists)) kept.delete(old);
    });

    useLayoutEffect(() => {
      if (answered === null || back.current === null || scroller.current === null) return;
      scroller.current.scrollTop = back.current;
      if (!remoteAsking) back.current = null;
    }, [answered, remoteAsking, agentOn]);

    const deviceLines = askedPeers.flatMap((peer) => {
      const entry = devicesShown[peer.deviceId];
      if (entry?.state === 'ok') return [];
      if (entry?.state === 'refused') return [`${peer.name} does not share Search, so its Sessions are missing.`];
      if (!peer.online) return [`${peer.name} is offline, so its Sessions are missing.`];
      if (entry?.state === 'silent') return [`${peer.name} does not answer, so its Sessions are missing.`];
      return [];
    });

    const moreFrom = (device: string): void => {
      const entry = devicesShown[device];
      if (entry?.state !== 'ok' || remoteLoading.current.has(device)) return;
      remoteLoading.current.add(device);
      const run = shownRun;
      void askDevice(device, { query, filters, sort: page.sort, reversed: page.reversed, part: entry.parts })
        .then(
          (answer) => (answer.state === 'ok' ? answer.list.results : []),
          () => [],
        )
        .then((added) => {
          remoteLoading.current.delete(device);
          if (run !== asked.current) return;
          change({ parts: Math.max(latest.current.parts, entry.parts + 1) });
          setRemote((current) => {
            const known = current[run]?.[device];
            if (known?.state !== 'ok') return current;
            return { ...current, [run]: { ...current[run], [device]: { ...known, results: [...known.results, ...added], parts: known.parts + 1, ...(added.length === 0 ? { total: known.results.length } : {}) } } };
          });
        });
    };

    async function more(): Promise<void> {
      const shortDevices = merged.short.flatMap((device) => (device === null ? [] : [device]));
      for (const device of shortDevices) moreFrom(device);
      if (!localOn || (shortDevices.length > 0 && !merged.short.includes(null))) return;
      const full = total === null || results.length >= total;
      if (total === null || loading.current || (full && (!nearOpen || nearRows.length >= near))) return;
      loading.current = true;
      setLoadingMore(true);
      const run = asked.current;
      try {
        const list = await api.call('list', { query, filters, sort: page.sort, reversed: page.reversed, part: full ? Math.ceil(nearRows.length / searchPartSize) : ownParts.current, ...(full ? { near: true } : {}), lane: lane.current });
        if (run !== asked.current) return;
        if (full) {
          setNearRows((current) => [...current, ...list.results]);
          return;
        }
        setResults((current) => [...current, ...list.results]);
        ownParts.current++;
        change({ parts: Math.max(latest.current.parts, ownParts.current) });
      } catch (error) {
        setProblem(`The next results could not be read: ${error instanceof Error ? error.message : String(error)}`);
      } finally {
        loading.current = false;
        setLoadingMore(false);
      }
    }

    const seenChanges = useRef(changes);
    const checking = useRef(false);
    const [checks, setChecks] = useState(0);
    useEffect(() => {
      if (checking.current) return;
      if (changes === undefined || seenChanges.current === undefined || changes === seenChanges.current || total === null) {
        seenChanges.current = changes;
        return;
      }
      seenChanges.current = changes;
      const known = new Set(results.map((result) => result.sessionId));
      const run = asked.current;
      const started = performance.now();
      checking.current = true;
      void api
        .call('list', { query, filters, sort: page.sort, reversed: page.reversed, part: 0, lane: lane.current })
        .then(
          (list) => {
            if (run === asked.current) setFresh(Math.max(list.total - total, list.results.filter((result) => !known.has(result.sessionId)).length));
          },
          () => {},
        )
        .then(() =>
          setTimeout(() => {
            checking.current = false;
            setChecks((count) => count + 1);
          }, checkPause * (performance.now() - started)),
        );
    }, [changes, checks]);

    const openAt = (sessionId: string, newTab: boolean, device: string | null, at: OpenAt | null): void => {
      change({ row: rowKey(device, sessionId), scroll: scroller.current?.scrollTop ?? 0 });
      api.openSession(sessionId, { newTab, ...(device === null ? {} : { device }), ...(at === null ? {} : { at }) });
    };

    const openResult = ({ sessionId, lacks, snippets }: SearchResult, newTab: boolean, device: string | null): void => {
      const find = withoutTerms(main, lacks ?? []);
      const uuid = device === null ? undefined : snippets.find((snippet) => snippet.uuid !== undefined)?.uuid;
      const hit = find.trim() !== '' && (device === null || snippets.some(({ kind }) => kind !== 'name'));
      openAt(sessionId, newTab, device, hit ? { kind: 'hit', query: find, ...(uuid === undefined ? {} : { uuid }) } : uuid === undefined ? null : { kind: 'message', uuid });
    };

    const openNear = (): void => {
      setNearOpen(true);
      const run = asked.current;
      void api.call('list', { query, filters, sort: page.sort, reversed: page.reversed, part: 0, near: true, lane: lane.current }).then(
        (list) => {
          if (run === asked.current) setNearRows(list.results);
        },
        (error: unknown) => setProblem(`The near matches could not be read: ${error instanceof Error ? error.message : String(error)}`),
      );
    };
    const leaveAgent = (): void => {
      back.current = latest.current.scroll;
      change({ agent: false });
      if (!phone) requestAnimationFrame(() => mainBox.current?.focus({ preventScroll: true }));
    };
    const askAgent = (): void => {
      clearTimeout(scrolled.current);
      const { ask, find } = askAtOnce(latest.current, agentRun);
      change({ agent: true, scroll: scroller.current?.scrollTop ?? 0, ...(ask === undefined ? {} : { ask }) });
      if (find && ask !== undefined) void api.call('agentFind', { prompt: ask });
    };
    const agentKnown = !askAtOnce({ main, name }, agentRun).find;
    const agentRuns = agentKnown && agentRun.state === 'running';
    const agentDone = agentKnown && answerWaits(agentRun);
    const agentWords = agentRuns ? 'The agent searches' : agentDone ? 'The agent is done' : 'Ask an agent';
    const nearShown = nearOpen && localOn && allRead;
    const rows: Placed[] = nearShown ? [...merged.rows, ...nearRows.map((result) => ({ device: null, result }))] : merged.rows;
    const selected = Math.max(0, atRow === null ? 0 : rows.findIndex((row) => rowKey(row.device, row.result.sessionId) === atRow));
    const pick = (row: Placed | undefined): void => {
      back.current = null;
      if (row !== undefined) setAtRow(rowKey(row.device, row.result.sessionId));
    };
    const titleTerms: Terms = [...queryTerms(name).include, ...(page.scope.includes('name') ? keyTerms(queryTerms(main).include) : [])];
    const ranking = queryTerms(main).include.length + queryTerms(name).include.length > 0;
    const shownSort: SearchSort = page.sort === 'match' && !ranking ? 'activity' : page.sort;
    const ascending = (sort: SearchSort): boolean => textSorts.includes(sort) !== page.reversed;
    const sortBy = (sort: SearchSort): void => remember({ sort, reversed: shownSort === sort && !page.reversed });

    const controller: Controller = {
      move: (by) => {
        if (latest.current.agent === true) return;
        const next = Math.min(Math.max(selected + by, 0), Math.max(rows.length - 1, 0));
        pick(rows[next]);
        scroller.current?.querySelectorAll('[data-testid="search-result"]:not([data-fork])')[next]?.scrollIntoView?.({ block: 'nearest' });
      },
      open: (newTab) => {
        if (latest.current.agent === true) return;
        if (searching) {
          enter.current = newTab;
          return;
        }
        const row = rows[selected];
        if (row !== undefined) openResult(row.result, newTab, row.device);
      },
    };
    useLayoutEffect(() => {
      active = controller;
    });
    useLayoutEffect(() => {
      if (enter.current === null || searching) return;
      const newTab = enter.current;
      enter.current = null;
      controller.open(newTab);
    }, [searching]);
    useLayoutEffect(() => {
      enter.current = null;
    }, [askKey]);
    useEffect(
      () => () => {
        active = null;
      },
      [],
    );

    const searchingLine = (
      <p role="status" data-testid="searching" className="searching flex items-center gap-2 text-muted">
        <api.Spinner />
        Searching
      </p>
    );
    const placesOff = page.noProjects || page.filters.offProjects.length > 0;
    const changed = [page.filters.origins.length < originKinds.length, !page.filters.archived, !page.filters.unimportant, page.typos === false].filter(Boolean).length;
    const narrowed = placesOff || page.date.range !== 'all' || page.filters.origins.length < originKinds.length || !page.filters.archived || !page.filters.unimportant || deviceChoice !== 'all';
    const clearFilters = (): void => {
      remember({ filters: allSearchFilters, noProjects: false, date: allTime, device: 'all' });
      if (!phone) mainBox.current?.focus();
    };
    const setNameText = (text: string): void => {
      setName(text);
      change({ name: text, scroll: 0, parts: 1 });
    };

    const projectFilter = <api.ProjectFilter projects={filterProjects} off={page.filters.offProjects} none={page.noProjects} onChange={(off, none) => remember({ filters: { ...page.filters, offProjects: off }, noProjects: none })} />;
    const dateFilter = <api.DateFilter value={page.date} onChange={(date) => remember({ date })} />;
    const deviceFilter = peers.length > 0 && <api.DeviceFilter all value={deviceChoice} onChange={(device) => remember({ device })} />;
    const filterGroups = [
      {
        name: 'Origin',
        items: originKinds.map((origin) => ({ id: origin, label: phone && origin === 'app' ? 'Claude app' : originNames[origin], on: page.filters.origins.includes(origin), set: (on: boolean) => remember({ filters: { ...page.filters, origins: on ? [...page.filters.origins, origin] : page.filters.origins.filter((item) => item !== origin) } }) })),
      },
      {
        name: 'Also show',
        items: [
          { id: 'archived', label: 'Archived Sessions', on: page.filters.archived, set: (on: boolean) => remember({ filters: { ...page.filters, archived: on } }) },
          { id: 'unimportant', label: 'Unimportant Sessions', hint: 'The Session or its Project has the Mark', on: page.filters.unimportant, set: (on: boolean) => remember({ filters: { ...page.filters, unimportant: on } }) },
        ],
      },
      { items: [{ id: 'typos', label: 'Fix typos', hint: '"recieve" also finds "receive"', on: page.typos !== false, set: (on: boolean) => remember({ typos: on }) }] },
    ];

    const picked = (kind: SearchKind | 'all'): boolean => (kind === 'all' ? isAll(page.scope) : !isAll(page.scope) && page.scope.includes(kind));
    const kindName = (kind: SearchKind | 'all'): string => (kind === 'all' ? 'All' : kindNames[kind]);
    const shownKinds = phone || room === 0 || room >= scopeFrom ? scopeRow : scopeRow.slice(0, scopeFirst);
    const moreKinds = scopeRow.slice(shownKinds.length);
    const morePicked = moreKinds.filter(picked);
    const scopeButtons = shownKinds.map((kind) => (
      <button key={kind} type="button" aria-pressed={picked(kind)} onClick={(event) => remember({ scope: pickScope(page.scope, kind, event.ctrlKey) })} className={phone ? 'chip' : undefined}>
        {kindName(kind)}
      </button>
    ));

    const mainField = (
      <label className="page-find">
        <api.Icon name="search" />
        <input
          ref={(element) => {
            mainBox.current = element;
            searchBox(element !== null && agentOn ? { focus: leaveAgent, select: () => void requestAnimationFrame(() => mainBox.current?.select()) } : element);
          }}
          type="search"
          aria-label="Main box"
          placeholder={phone ? 'Search all Sessions' : 'Text: word "exact phrase" -without'}
          value={main}
          data-own-keys={phone || undefined}
          enterKeyHint="search"
          onKeyDown={(event) => phone && event.key === 'Enter' && event.currentTarget.blur()}
          onChange={(event) => {
            setMain(event.target.value);
            change({ main: event.target.value, scroll: 0, parts: 1 });
          }}
        />
      </label>
    );

    const Row = table ? TableRow : ListRow;
    const band = (testId: string, content: ReactNode): ReactNode =>
      table ? (
        <tbody>
          <tr data-testid={testId}>
            <td colSpan={shown.size} className="px-3 pt-4 pb-1.5">
              {content}
            </td>
          </tr>
        </tbody>
      ) : (
        <div data-testid={testId} className="px-3 pt-4 pb-1.5">
          {content}
        </div>
      );
    const rowOf = (result: SearchResult, index: number, device: string | null) => ({
      result,
      device,
      selected: !phone && index === selected,
      shown,
      sort: shownSort,
      nameTerms: titleTerms,
      now,
      onPick: () => pick({ device, result }),
      onOpen: (newTab: boolean) => openResult(result, newTab, device),
      onOpenAt: (uuid: string, newTab: boolean) => {
        const query = withoutTerms(main, result.lacks ?? []).trim();
        openAt(result.sessionId, newTab, device, query === '' ? { kind: 'message', uuid } : { kind: 'hit', query, uuid });
      },
    });
    const nearText = `${near.toLocaleString('en-US')} ${shownTotal === 0 ? '' : 'more '}${near === 1 ? 'Session has' : 'Sessions have'} some of the words`;
    const rowList = (
      <>
        {merged.rows.map(({ device, result }, index) => {
          const forks = result.forks ?? [];
          const forksOpen = open.has(result.sessionId);
          return (
            <Fragment key={`${device ?? ''}:${result.sessionId}`}>
              {result.weak === true &&
                merged.rows[index - 1]?.result.weak !== true &&
                band(
                  'weak-row',
                  <span className="text-sm text-faint" title="The words are far apart, only in tool calls or tool output, or only inside longer words">
                    {shownWeak.toLocaleString('en-US')} weaker {shownWeak === 1 ? 'match' : 'matches'}
                  </span>,
                )}
              <Row
                {...rowOf(result, index, device)}
                forks={
                  forks.length === 0 ? undefined : (
                    <button
                      type="button"
                      aria-expanded={forksOpen}
                      onClick={(event) => {
                        event.stopPropagation();
                        setOpen((current) => (current.has(result.sessionId) ? new Set([...current].filter((id) => id !== result.sessionId)) : new Set([...current, result.sessionId])));
                      }}
                      className="result-forks"
                    >
                      +{forks.length} {forks.length === 1 ? 'Fork' : 'Forks'}
                    </button>
                  )
                }
              />
              {forksOpen && forks.map((fork) => <Row key={fork.sessionId} {...rowOf(fork, index, null)} selected={false} nested />)}
            </Fragment>
          );
        })}
        {shownNear > 0 &&
          allRead &&
          band(
            'near-row',
            nearOpen ? (
              <span className="text-sm text-faint">{nearText}</span>
            ) : (
              <button type="button" data-testid="near-open" onClick={openNear} className="btn btn-secondary h-7">
                {nearText}
              </button>
            ),
          )}
        {nearShown && nearRows.map((result, index) => <Row key={`near ${result.sessionId}`} {...rowOf(result, merged.rows.length + index, null)} />)}
      </>
    );

    const reverse = { id: 'reverse', label: 'Reverse the order', checked: page.reversed, run: () => remember({ reversed: !page.reversed }) };
    const tools = phone ? (
      <>
        <div className="page-tools">
          {mainField}
          <api.FilterMenu groups={filterGroups} count={changed + (placesOff ? 1 : 0) + (page.date.range === 'all' ? 0 : 1) + (deviceChoice === 'all' ? 0 : 1) + (name.trim() === '' ? 0 : 1)} onReset={() => (setNameText(''), clearFilters(), remember({ typos: true }))} className="filter-icon">
            <label className="sheet-setting">
              Name
              <input type="search" aria-label="Name box" placeholder="word -without" enterKeyHint="done" value={name} onChange={(event) => setNameText(event.target.value)} className="field sheet-field" />
            </label>
            <div className="sheet-setting">Projects {projectFilter}</div>
            <div className="sheet-setting">Last activity {dateFilter}</div>
            {deviceFilter !== false && <div className="sheet-setting">PC {deviceFilter}</div>}
          </api.FilterMenu>
        </div>
        <div role="group" aria-label="Search scope" className="page-tools page-chips">
          {scopeButtons}
        </div>
      </>
    ) : (
      <>
        <div className="flex flex-none gap-2">
          {mainField}
          <input type="search" aria-label="Name box" placeholder="Name: word -without" value={name} onChange={(event) => setNameText(event.target.value)} className={`field flex-none ${room > 0 && room < tableFrom ? 'w-[176px]' : 'w-[200px]'}`} />
        </div>
        <div className="flex flex-none flex-wrap items-center gap-x-3 gap-y-2">
          <div role="group" aria-label="Search scope" title="Click picks one kind. Ctrl+click adds a kind to the picked ones or removes it." onMouseDown={(event) => event.preventDefault()} className="segments">
            {scopeButtons}
            {moreKinds.length > 0 && (
              <button
                type="button"
                aria-haspopup="menu"
                aria-pressed={morePicked.length > 0}
                onClick={(event) => {
                  const box = event.currentTarget.getBoundingClientRect();
                  api.openMenu({ label: 'More kinds of text', at: { x: box.left, y: box.bottom + 4 }, groups: [moreKinds.map((kind) => ({ id: kind, label: kindName(kind), checked: picked(kind), run: () => remember({ scope: pickScope(page.scope, kind, false) }) }))] });
                }}
              >
                {morePicked.length === 0 ? 'More' : morePicked.length === 1 ? kindName(morePicked[0] ?? 'all') : `${morePicked.length} more`}
                <api.Icon name="down" className="ml-1 inline size-3 text-faint" />
              </button>
            )}
          </div>
          <div role="group" aria-label="Filters" className="flex min-w-0 flex-wrap items-center gap-2">
            {projectFilter}
            {dateFilter}
            <api.FilterMenu groups={filterGroups} count={changed} onReset={() => remember({ filters: { ...allSearchFilters, offProjects: page.filters.offProjects }, typos: true })} />
          </div>
        </div>
      </>
    );

    return (
      <div ref={frame} className="page-frame">
        {phone ? (
          <>
            <api.PhoneTitle title={agentOn ? 'Ask an agent' : 'Search'} back={agentOn ? leaveAgent : undefined} />
            {!agentOn && (
              <>
                <api.PhoneActions>
                  <button type="button" aria-label={agentWords} onClick={askAgent} className={agentDone ? 'text-acc' : ''}>
                    {agentRuns ? <api.Spinner /> : <api.Icon name="bot" />}
                  </button>
                </api.PhoneActions>
                <api.PhoneMenu items={[[reverse]]} />
              </>
            )}
          </>
        ) : (
          <header className="page-head">
            {agentOn && (
              <button type="button" aria-label="Back to the results" title="Back to the results (Esc)" onClick={leaveAgent} className="btn btn-plain -mr-2 -ml-2 h-7 w-7 px-0">
                <api.Icon name="right" className="rotate-180" />
              </button>
            )}
            <h1 className="text-xl">{agentOn ? 'Ask an agent' : 'Search'}</h1>
            {!agentOn && deviceFilter}
            <div className="ml-auto flex min-w-0 items-center gap-2">
              {!agentOn && (
                <button
                  type="button"
                  onClick={askAgent}
                  title={agentRuns || agentDone ? `Show what the agent found for: ${agentRun.prompt}` : 'An agent finds the Session and the message of the text in the search box. With an empty box, describe it first.'}
                  className={`btn btn-secondary h-7 flex-none ${agentDone ? 'text-acc' : ''}`}
                >
                  {agentRuns ? <api.Spinner /> : <api.Icon name="bot" />}
                  {agentWords}
                </button>
              )}
              <api.ModelChips setting="agentSearch" />
            </div>
          </header>
        )}
        <div className={agentOn ? 'hidden' : 'contents'}>{tools}</div>
        {agentOn ? (
          <AgentPart ask={page.ask} onAsk={(ask) => change({ ask })} onBack={leaveAgent} />
        ) : (
          <>
            <div className="page-count">
              <div data-testid="count-line" className="min-w-0 flex-1 text-sm text-muted tabular-nums">
                {progress?.building === true
                  ? <api.Wait text={`Building the index: ${progress.done} of ${progress.total} transcripts. Search works on the built part.`} delay={0} className="text-faint" />
                  : total === null || slow || (searching && total === 0)
                    ? ''
                    : [
                        shownTotal === 0 ? (shownNear > 0 ? 'No Session has all the words' : '') : `${shownTotal.toLocaleString('en-US')} ${shownTotal === 1 ? 'Session' : 'Sessions'}${phone && remoteAsking ? '' : ` in ${shownProjects} ${shownProjects === 1 ? 'Project' : 'Projects'}`}`,
                        remoteAsking ? `asking ${late.join(' and ')}` : '',
                      ]
                        .filter((part) => part !== '')
                        .join(' · ')}
                {slow && progress?.building !== true && merged.rows.length > 0 && searchingLine}
                {typoWords.length > 0 && !slow && progress?.building !== true && <span data-testid="typo-line">{typoWords.map(({ term, words }) => ` · "${term}" also finds ${words.map((word) => `"${word}"`).join(', ')}`).join('')}</span>}
              </div>
              {fresh > 0 && (
                <button type="button" data-testid="new-bar" onClick={() => setRefresh((count) => count + 1)} className="btn btn-secondary h-7 flex-none">
                  {fresh} new · refresh
                </button>
              )}
              <span className="flex flex-none items-center gap-1">
                <api.Select
                  label="Sort"
                  value={shownSort}
                  shown={phone ? sortNames[shownSort] : `Sort: ${sortNames[shownSort]}`}
                  options={sortRow.map((sort) => ({ value: sort, label: sortNames[sort], ...(sort === 'match' && !ranking ? { off: 'Type a word first' } : {}) }))}
                  onChange={(sort) => sort !== shownSort && remember({ sort, reversed: false })}
                />
                {!phone && shownSort !== 'match' && (
                  <button type="button" aria-label={ascending(shownSort) ? 'Ascending, click to invert' : 'Descending, click to invert'} title="Invert the order" onClick={() => sortBy(shownSort)} className="btn btn-plain h-7 px-1.5">
                    {ascending(shownSort) ? '↑' : '↓'}
                  </button>
                )}
              </span>
            </div>
            {deviceLines.map((line) => (
              <p key={line} data-testid="device-line" className={`flex-none text-sm text-faint ${phone ? 'px-3 pb-2' : ''}`}>
                {line}
              </p>
            ))}
            <div
              ref={scroller}
              data-testid="search-results"
              onScroll={(event) => {
                const element = event.currentTarget;
                clearTimeout(scrolled.current);
                if (back.current !== null) return;
                scrolled.current = setTimeout(() => change({ scroll: element.scrollTop }), 150);
                if (element.scrollTop + element.clientHeight > element.scrollHeight - 300) void more();
              }}
              onWheel={() => (back.current = null)}
              onTouchStart={() => (back.current = null)}
              onPointerDown={() => (back.current = null)}
              className="page-list"
            >
              {problem !== null && (
                <p role="alert" className="px-3 py-1.5 text-red">
                  {problem}
                </p>
              )}
              {slow && (merged.rows.length === 0 || progress?.building === true) ? (
                <div className="px-3 py-1.5">{searchingLine}</div>
              ) : (searching && (total ?? 0) === 0) || (shownTotal === 0 && shownNear === 0 && remoteAsking) ? null : shownTotal === 0 && shownNear === 0 ? (
                progress?.down === true ? (
                  <p role="alert" className="px-3 py-1.5 text-red">
                    Search stopped. It starts again by itself.
                  </p>
                ) : (
                  <div data-testid="no-matches" className="relative grid h-full min-h-40 place-items-center overflow-hidden">
                    {!phone && <api.GlyphWater still ring className="opacity-50" />}
                    <div className="water-veil relative flex flex-col items-center gap-3 px-4 py-1 text-muted">
                      <p className="text-center">{progress?.building === true ? 'No matches yet. The index is still being built.' : main.trim() === '' && !narrowed ? 'Nothing to search yet. This page finds each word of your Sessions.' : 'No matches'}</p>
                      <div className="flex flex-wrap justify-center gap-2">
                        {narrowed && (
                          <button type="button" onClick={clearFilters} className="btn btn-secondary h-7">
                            Turn all filters off
                          </button>
                        )}
                        {!isAll(page.scope) && main.trim() !== '' && (
                          <button type="button" onClick={() => remember({ scope: [...searchKinds] })} className="btn btn-secondary h-7">
                            Search all kinds of text
                          </button>
                        )}
                        {main.trim() !== '' && (
                          <button type="button" onClick={askAgent} className="btn btn-secondary h-7">
                            Ask an agent
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )
              ) : table ? (
                <table aria-busy={slow} className={`w-full table-fixed ${slow ? 'opacity-50' : ''}`}>
                  <thead className="page-sticky text-left text-sm text-muted">
                    <tr>
                      {columns.filter(({ sort }) => shown.has(sort)).map(({ sort, label, width }) => (
                        <th key={sort} className={`py-1.5 pr-2 font-normal whitespace-nowrap ${sort === 'name' ? 'pl-3' : 'pl-2'} ${width}`} aria-sort={shownSort === sort ? (ascending(sort) ? 'ascending' : 'descending') : undefined}>
                          <button type="button" onClick={() => sortBy(sort)} className="sort-head hover:text-text">
                            {label}
                            <span aria-hidden="true" className="sort-arrow">
                              {shownSort === sort ? (ascending(sort) ? '↑' : '↓') : ''}
                            </span>
                          </button>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  {rowList}
                </table>
              ) : (
                <div role="list" aria-label="Results" aria-busy={slow} className={slow ? 'opacity-50' : undefined}>
                  {rowList}
                </div>
              )}
              {loadingMore && !slow ? <api.Wait text="Reading more results…" className="px-3 py-1.5" /> : null}
            </div>
          </>
        )}
      </div>
    );
  }

  function LastFilters() {
    api.useData('last');
    return null;
  }

  return {
    windowBackground: LastFilters,
    pages: [{ id: 'main', title: 'Search', component: SearchPage, keyContext: 'Search page', label: (state) => (PageState.safeParse(state).data?.main ?? '') || null }],
    commands: [
      {
        name: 'open',
        title: 'Open the Search page with the text of the Session filter',
        run: ({ args }) => openWith({ main: args ?? '', name: '' }),
      },
      { name: 'everything', title: 'Open the Search page with the Search scope All', keys: { keys: ['Ctrl+Shift+F'], context: 'Whole window' }, run: () => openWith({ scope: [...searchKinds] }) },
      { name: 'names', title: 'Open the Search page with the Search scope Names', keys: { keys: ['Ctrl+,'], context: 'Whole window' }, run: () => openWith({ scope: ['name'] }) },
      { name: 'down', title: 'Move down in the results', keys: { keys: ['Down'], context: 'Search page' }, run: () => active?.move(1) },
      { name: 'up', title: 'Move up in the results', keys: { keys: ['Up'], context: 'Search page' }, run: () => active?.move(-1) },
      { name: 'openSelected', title: 'Open the selected result', keys: { keys: ['Enter'], context: 'Search page' }, run: () => active?.open(false) },
      { name: 'openSelectedNewTab', title: 'Open the selected result in a new Tab', keys: { keys: ['Ctrl+Enter'], context: 'Search page' }, run: () => active?.open(true) },
    ],
  };
});
