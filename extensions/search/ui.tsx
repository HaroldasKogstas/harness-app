import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { defineUi, formSpans, idleAgentSearch, queryTerms, rangeBounds, searchPartSize, searchKinds, withoutTerms, type AgentSearchHit, type AgentSearchRun, type PageProps, type SearchFilters, type SearchKind, type SearchList, type SearchResult, type SearchSort, type Snippet } from '@harness/extension-api';
import { defaultChoices, PageState, shared, upgraded, type Choices, type DeviceAnswer } from './shared.ts';
import { mergeSources, resultOrder, type Placed, type Source } from './merge.ts';

type Remote = Exclude<DeviceAnswer, { state: 'ok' }> | { state: 'asking' } | (Extract<DeviceAnswer, { state: 'ok' }>['list'] & { state: 'ok'; parts: number });

const sumOf = (values: readonly number[]): number => values.reduce((all, value) => all + value, 0);

export const searchDelayMs = 160;

export const searchingAfterMs = 250;

const kindNames: Record<SearchKind, string> = {
  name: 'Names',
  prompt: 'My messages',
  reply: "Claude's replies",
  thinking: 'Thinking',
  'tool-call': 'Tool calls',
  'tool-output': 'Tool output',
  subagent: 'Subagents',
};

const scopeRow: Array<SearchKind | 'all'> = ['all', 'prompt', 'reply', 'name', 'thinking', 'tool-call', 'tool-output', 'subagent'];

const isAll = (scope: readonly SearchKind[]): boolean => searchKinds.every((kind) => scope.includes(kind));

export function pickScope(scope: readonly SearchKind[], pick: SearchKind | 'all', add: boolean): SearchKind[] {
  if (pick === 'all') return [...searchKinds];
  if (!add || isAll(scope)) return [pick];
  if (!scope.includes(pick)) return searchKinds.filter((kind) => kind === pick || scope.includes(kind));
  return scope.length === 1 ? [...scope] : scope.filter((kind) => kind !== pick);
}

const originNames = { app: 'App', cli: 'CLI', rider: 'Rider', harness: 'Harness' } as const;

const originHints = { app: 'the Claude app', cli: 'the CLI', rider: 'Rider', harness: 'the Harness' } as const;

const originKinds = ['app', 'cli', 'rider', 'harness'] as const;

const columns: Array<[SearchSort, string, string]> = [
  ['origin', 'Origin', 'w-[72px]'],
  ['name', 'Name', ''],
  ['project', 'Project', 'w-[140px]'],
  ['activity', 'Last activity', 'w-[96px]'],
  ['created', 'Created', 'w-[84px]'],
  ['length', 'Messages', 'w-[84px] text-right'],
  ['size', 'Size', 'w-[72px] text-right'],
  ['hits', 'Hits', 'w-[56px] text-right'],
  ['match', 'Best match', 'w-[96px]'],
];

const textSorts: readonly SearchSort[] = ['origin', 'name', 'project'];

const confidenceColors: Record<AgentSearchHit['confidence'], string> = { high: 'text-green', medium: 'text-acc2', low: 'text-faint' };

const minute = 60_000;

function ago(time: number, now: number): string {
  const minutes = Math.floor((now - time) / minute);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h`;
  if (minutes < 7 * 24 * 60) return `${Math.floor(minutes / (24 * 60))}d`;
  return `${Math.floor(minutes / (7 * 24 * 60))}w`;
}

function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function marked(text: string, marks: ReadonlyArray<readonly [number, number]>): ReactNode[] {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const [start, end] of marks) {
    if (start > at) parts.push(text.slice(at, start));
    parts.push(
      <mark key={start} className="bg-tint text-text">
        {text.slice(start, end)}
      </mark>,
    );
    at = end;
  }
  if (at < text.length) parts.push(text.slice(at));
  return parts;
}

export function askAtOnce(page: { main: string; name: string }, run: { state: AgentSearchRun['state']; prompt: string }): { ask?: string; find: boolean } {
  const query = page.main.trim() === '' ? page.name.trim() : page.main.trim();
  if (query === '') return { find: false };
  return { ask: query, find: run.prompt !== query || (run.state !== 'running' && run.state !== 'done') };
}

export function marksOf(text: string, terms: readonly string[], stems: readonly string[] = []): Array<[number, number]> {
  return formSpans(text, [...terms.map((term) => ({ text: term, stem: null })), ...stems.map((stem) => ({ text: '', stem }))]);
}

type Controller = { move(by: number): void; open(newTab: boolean): void; type(text: string): void };

const throttleMs = 1000;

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
  let active: Controller | null = null;
  const openers = new Set<() => void>();

  const openWith = (change: Partial<PageState>): void => {
    pending = { ...change, agent: false };
    if (openers.size === 0) api.openPage(`${api.name}.main`);
    for (const opener of openers) opener();
  };

  function SnippetLine({ snippet }: { snippet: Snippet }) {
    return (
      <p data-testid="snippet" className="truncate text-[12px] text-muted">
        <span className="chip mr-1.5">{kindNames[snippet.kind]}</span>
        {snippet.sidePath && <span className="mr-1.5 text-faint">side path</span>}
        {marked(snippet.text, snippet.marks)}
      </p>
    );
  }

  function Row({ result, device = null, room = false, selected, nameTerms, now, nested = false, onPick, onOpen }: { result: SearchResult; device?: string | null; room?: boolean; selected: boolean; nameTerms: ReturnType<typeof queryTerms>['include']; now: number; nested?: boolean; onPick(): void; onOpen(newTab: boolean): void }) {
    const name = result.name ?? result.sessionId.slice(0, 8);
    const flair = <span className={`flair ${result.origin === 'harness' ? 'flair-harness' : ''}`}>{originNames[result.origin]}</span>;
    return (
      <tr
        data-testid="search-result"
        data-session={result.sessionId}
        data-device={device ?? undefined}
        aria-selected={selected}
        onClick={(event) => {
          onPick();
          onOpen(event.ctrlKey);
        }}
        onMouseDown={(event) => event.button === 1 && event.preventDefault()}
        onAuxClick={(event) => {
          if (event.button === 1) onOpen(true);
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          if (device === null) api.openSessionMenu(result.sessionId, { x: event.clientX, y: event.clientY });
        }}
        className={`cursor-default border-b border-line align-top ${selected ? 'bg-hover' : 'hover:bg-hover'}`}
      >
        <td className="px-2 py-1.5">
          {device === null && !room ? (
            flair
          ) : (
            <span className="inline-flex items-center gap-1">
              {device === null ? <span className="inline-block size-3 flex-none" /> : <api.DeviceIcon device={device} />}
              {flair}
            </span>
          )}
        </td>
        <td className={`max-w-0 py-1.5 pr-2 ${nested ? 'pl-7' : 'pl-2'}`}>
          <div className="flex items-center gap-1.5">
            <span data-testid="result-name" className="truncate">
              {marked(
                name,
                marksOf(
                  name,
                  nameTerms.map((term) => term.text),
                  nameTerms.flatMap((term) => (term.stem === null ? [] : [term.stem])),
                ),
              )}
            </span>
            {result.archived && <span className="flair">Archived</span>}
            {result.unimportant && <span className="flair">Unimportant</span>}
          </div>
          {result.snippets.map((snippet, index) => (
            <SnippetLine key={index} snippet={snippet} />
          ))}
          {result.lacks !== undefined && result.lacks.length > 0 && (
            <p data-testid="lacks" className="truncate text-[12px] text-faint">
              Lacks {result.lacks.map((term) => `"${term}"`).join(', ')}
            </p>
          )}
        </td>
        <td className="px-2 py-1.5 whitespace-nowrap" title={result.project?.path}>
          {result.project?.name ?? 'No Project'}
        </td>
        <td className="px-2 py-1.5 font-mono text-[11px] whitespace-nowrap text-faint" title={result.lastActivity === null ? undefined : new Date(result.lastActivity).toLocaleString()}>
          {result.lastActivity === null ? '' : ago(result.lastActivity, now)}
        </td>
        <td className="px-2 py-1.5 font-mono text-[11px] whitespace-nowrap text-faint" title={result.created === null ? undefined : new Date(result.created).toLocaleString()}>
          {result.created === null ? '' : new Date(result.created).toLocaleDateString()}
        </td>
        <td className="px-2 py-1.5 text-right font-mono text-[11px]">{result.length}</td>
        <td className="px-2 py-1.5 text-right font-mono text-[11px] whitespace-nowrap">{size(result.size)}</td>
        <td className="px-2 py-1.5 text-right font-mono text-[11px]">{result.hits}</td>
        <td className="px-2 py-2.5" title={result.match?.why}>
          {result.match !== undefined && (
            <span data-testid="match-meter" className="meter" aria-label={`Match ${Math.round(result.match.score * 100)}%`}>
              <span className="meter-fill" style={{ width: `${Math.round(result.match.score * 100)}%` }} />
            </span>
          )}
        </td>
      </tr>
    );
  }

  function AgentRow({ hit, now }: { hit: AgentSearchHit; now: number }) {
    const open = (newTab: boolean): void => api.openSession(hit.sessionId, { newTab, ...(hit.uuid === null ? {} : { at: { kind: 'message' as const, uuid: hit.uuid } }) });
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
          api.openSessionMenu(hit.sessionId, { x: event.clientX, y: event.clientY });
        }}
        className="cursor-default border-b border-line px-2 py-2 hover:bg-hover"
      >
        <div className="flex items-baseline gap-2">
          <span className="min-w-0 truncate">{hit.name ?? hit.sessionId.slice(0, 8)}</span>
          <span className="flex-none text-[12px] text-muted">{hit.project?.name ?? 'No Project'}</span>
          {hit.time !== null && (
            <span className="flex-none font-mono text-[11px] text-faint" title={new Date(hit.time).toLocaleString()}>
              {ago(hit.time, now)} · {new Date(hit.time).toLocaleDateString()}
            </span>
          )}
          <span className={`ml-auto flex-none font-mono text-[11px] ${confidenceColors[hit.confidence]}`}>{hit.confidence} confidence</span>
        </div>
        {hit.quote !== null && (
          <p className="truncate text-[12px] text-muted">
            <span className="chip mr-1.5">{hit.role === 'assistant' ? "Claude's reply" : 'My message'}</span>
            {hit.quote}
          </p>
        )}
        <p className="text-[12.5px] text-text">{hit.reason}</p>
      </div>
    );
  }

  function AgentPart({ ask, onAsk }: { ask: string | undefined; onAsk(ask: string): void }) {
    const run = api.useData('agent') ?? idleAgentSearch;
    const [now] = useState(Date.now);
    const text = ask ?? run.prompt;
    const running = run.state === 'running';
    const box = useRef<HTMLTextAreaElement>(null);
    useLayoutEffect(() => {
      const element = box.current;
      if (element === null) return;
      element.focus();
      element.setSelectionRange(element.value.length, element.value.length);
    }, []);
    const find = (): void => {
      if (text.trim() !== '') void api.call('agentFind', { prompt: text.trim() });
    };
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        <textarea
          ref={box}
          data-own-keys
          aria-label="Describe what you are looking for"
          placeholder="Describe what you are looking for: what was said, about when, in which Project"
          rows={3}
          value={text}
          onChange={(event) => onAsk(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && event.ctrlKey) {
              event.preventDefault();
              find();
            }
          }}
          className="field h-auto resize-y py-2"
        />
        <div className="flex items-center gap-2">
          <button type="button" disabled={text.trim() === ''} onClick={find} title="Ctrl+Enter" className="btn btn-primary">
            Find
          </button>
          {running && (
            <button type="button" onClick={() => void api.call('agentStop', {})} className="btn btn-secondary">
              Stop
            </button>
          )}
        </div>
        <div data-testid="agent-results" className="min-h-0 flex-1 overflow-y-auto">
          {running && (
            <p role="status" className="searching flex items-center gap-2 text-muted">
              <api.Spinner />
              The agent searches
            </p>
          )}
          {run.queries.length > 0 && (
            <ul aria-label="Agent searches" className={`mb-2 font-mono text-[11px] text-faint ${running ? '' : 'truncate'}`}>
              {running ? run.queries.map((query, index) => <li key={index}>{query}</li>) : <li title={run.queries.join('\n')}>Searched: {run.queries.join(' · ')}</li>}
            </ul>
          )}
          {run.state === 'failed' && (
            <p role="alert" className="text-red">
              {run.error}
            </p>
          )}
          {run.state === 'stopped' && <p className="text-muted">Stopped.</p>}
          {run.state === 'done' && run.results.length === 0 && <p className="text-muted">The agent found no place that fits. Describe it in other words.</p>}
          {run.state === 'done' && run.results.length > 0 && (
            <div role="list" aria-label="Agent results">
              {run.results.map((hit) => (
                <AgentRow key={`${hit.sessionId} ${hit.uuid ?? ''}`} hit={hit} now={now} />
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  function SearchPage({ state, setState }: PageProps) {
    const last = api.useData('last');
    const progress = api.useData('progress');
    const parsed = PageState.safeParse(state);
    const choices: Choices = upgraded(last ?? defaultChoices);
    const loaded: PageState = parsed.success ? upgraded(parsed.data) : { ...choices, main: '', name: '', scroll: 0, parts: 1 };
    const page: PageState = loaded.scope.length === 0 ? { ...loaded, scope: [...searchKinds] } : loaded;
    const [results, setResults] = useState<SearchResult[]>([]);
    const [total, setTotal] = useState<number | null>(null);
    const [near, setNear] = useState(0);
    const [weak, setWeak] = useState(0);
    const [typoWords, setTypoWords] = useState<NonNullable<SearchList['typos']>>([]);
    const [nearOpen, setNearOpen] = useState(false);
    const [nearRows, setNearRows] = useState<SearchResult[]>([]);
    const agentRun = api.useData('agent') ?? idleAgentSearch;
    const [projects, setProjects] = useState(0);
    const [selected, setSelected] = useState(0);
    const [now] = useState(Date.now);
    const scroller = useRef<HTMLDivElement>(null);
    const restored = useRef(false);
    const asked = useRef(0);
    const loading = useRef(false);
    const [loadingMore, setLoadingMore] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const mainBox = useRef<HTMLInputElement>(null);
    const searchBox = api.useSearchBox();
    const latest = useRef(page);
    const [main, setMain] = useState(page.main);
    const [name, setName] = useState(page.name);
    const typed = useRef(page.main);
    latest.current = page;
    const [opened, setOpened] = useState(0);
    const agentOn = page.agent === true;
    const peers = api.usePeerDevices();
    const deviceChoice = page.device === 'this' || peers.some((peer) => peer.deviceId === page.device) ? (page.device as string) : 'all';
    const localOn = deviceChoice === 'all' || deviceChoice === 'this';
    const askedPeers = peers.filter((peer) => deviceChoice === 'all' || deviceChoice === peer.deviceId);
    const [remote, setRemote] = useState<{ run: number; devices: Readonly<Record<string, Remote>> }>({ run: 0, devices: {} });
    const [shownRun, setShownRun] = useState(0);
    const [localTop, setLocalTop] = useState<number | null>(null);
    const remoteLoading = useRef(new Set<string>());

    useEffect(() => {
      const opener = (): void => setOpened((count) => count + 1);
      openers.add(opener);
      return () => void openers.delete(opener);
    }, []);

    useLayoutEffect(() => {
      if (pending === null) return;
      const change = pending;
      pending = null;
      latest.current = opened === 0 ? { ...page, ...change, main: change.main ?? '', name: '', scroll: 0, parts: 1 } : { ...latest.current, ...change, scroll: 0, parts: 1 };
      typed.current = latest.current.main;
      setMain(latest.current.main);
      setName(latest.current.name);
      setState(latest.current);
      mainBox.current?.focus();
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

    const query = { main, name, scope: page.scope, typos: page.typos !== false };
    const filters: SearchFilters = { ...page.filters, projects: page.noProjects ? [] : null, ...rangeBounds(page.date, now) };
    const [refresh, setRefresh] = useState(0);
    const [fresh, setFresh] = useState(0);
    const [projectList, setProjectList] = useState<Array<{ path: string; name: string; sessions: number }>>([]);
    const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
    const changes = useThrottled(api.useData('changes'), throttleMs);
    const built = useThrottled(progress?.building === true ? progress.done : -1, throttleMs);
    const key = JSON.stringify([query, page.sort, page.reversed, filters, refresh, built, deviceChoice, askedPeers.map((peer) => [peer.deviceId, peer.online])]);
    const typedKey = JSON.stringify([main, name]);
    const lastTyped = useRef(typedKey);
    const askKey = JSON.stringify([query, page.sort, page.reversed, filters]);
    const [answered, setAnswered] = useState<string | null>(null);
    const searching = answered !== askKey;
    const slow = useLate(searching ? askKey : null, searchingAfterMs);

    useEffect(() => {
      const delay = lastTyped.current === typedKey ? 0 : searchDelayMs;
      lastTyped.current = typedKey;
      const run = ++asked.current;
      const asking = askKey;
      const timer = setTimeout(() => {
        remoteLoading.current.clear();
        const put = (device: string, next: Remote): void => setRemote((current) => (current.run > run ? current : { run, devices: { ...(current.run === run ? current.devices : {}), [device]: next } }));
        for (const peer of askedPeers) {
          put(peer.deviceId, { state: 'asking' });
          void api.call('device', { device: peer.deviceId, request: { query, filters, sort: page.sort, reversed: page.reversed, part: 0 } }).then(
            (answer) => put(peer.deviceId, answer.state === 'ok' ? { ...answer.list, state: 'ok', parts: 1 } : answer),
            () => put(peer.deviceId, { state: 'silent' }),
          );
        }
        void (async () => {
          const wanted = latest.current.parts;
          const found: SearchResult[] = [];
          let nearCount = 0;
          let weakCount = 0;
          let top: number | null = null;
          let typoList: NonNullable<SearchList['typos']> = [];
          setProblem(null);
          for (let part = 0; part < wanted; part++) {
            const list = await api.call('list', { query, filters, sort: page.sort, reversed: page.reversed, part }).catch((error: unknown) => {
              if (run === asked.current) {
                setProblem(`The search failed: ${error instanceof Error ? error.message : String(error)}`);
                setAnswered(asking);
              }
              return null;
            });
            if (run !== asked.current || list === null) return;
            found.push(...list.results);
            nearCount = list.near ?? 0;
            weakCount = list.weak ?? 0;
            top = list.top ?? null;
            typoList = list.typos ?? [];
            setTotal(list.total);
            setProjects(list.resultProjects);
            setProjectList(list.projects);
            setFresh(0);
            if (found.length >= list.total) break;
          }
          const nearFirst = found.length === 0 && nearCount > 0 ? await api.call('list', { query, filters, sort: page.sort, reversed: page.reversed, part: 0, near: true }).catch(() => null) : null;
          if (run !== asked.current) return;
          setNear(nearCount);
          setWeak(weakCount);
          setTypoWords(typoList);
          setNearOpen(nearFirst !== null);
          setNearRows(nearFirst?.results ?? []);
          setResults(found);
          setLocalTop(top);
          setShownRun(run);
          setAnswered(asking);
          setSelected(0);
          if (!restored.current) {
            restored.current = true;
            requestAnimationFrame(() => {
              if (scroller.current !== null) scroller.current.scrollTop = page.scroll;
            });
          }
        })();
      }, delay);
      return () => clearTimeout(timer);
    }, [key]);

    const devicesShown = remote.run === shownRun ? remote.devices : {};
    const okDevices = Object.entries(devicesShown).flatMap(([device, entry]) => (entry.state === 'ok' ? [{ device, entry }] : []));
    const sources: Source[] = [...(localOn ? [{ device: null, results, total: total ?? 0, top: localTop }] : []), ...okDevices.map(({ device, entry }) => ({ device, results: entry.results, total: entry.total, top: entry.top }))];
    const merged = mergeSources(sources, resultOrder(page.sort, page.reversed));
    const shownTotal = (localOn ? (total ?? 0) : 0) + sumOf(okDevices.map(({ entry }) => entry.total));
    const shownWeak = (localOn ? weak : 0) + sumOf(okDevices.map(({ entry }) => entry.weak));
    const shownProjects = (localOn ? projects : 0) + sumOf(okDevices.map(({ entry }) => entry.resultProjects));
    const shownNear = localOn ? near : 0;
    const allRead = merged.rows.length >= shownTotal;
    const remoteAsking = askedPeers.some((peer) => peer.online && devicesShown[peer.deviceId]?.state === 'asking');
    const deviceLines = askedPeers.flatMap((peer) => {
      const entry = devicesShown[peer.deviceId];
      if (entry?.state === 'ok') return [];
      if (entry?.state === 'refused') return [`${peer.name} does not share Search`];
      if (!peer.online) return [`${peer.name} is offline: its Sessions are not in the results`];
      if (entry?.state === 'silent') return [`${peer.name} does not answer: its Sessions are not in the results`];
      return [];
    });

    const moreFrom = (device: string): void => {
      const entry = devicesShown[device];
      if (entry?.state !== 'ok' || remoteLoading.current.has(device)) return;
      remoteLoading.current.add(device);
      const run = shownRun;
      void api
        .call('device', { device, request: { query, filters, sort: page.sort, reversed: page.reversed, part: entry.parts } })
        .then(
          (answer) => (answer.state === 'ok' ? answer.list.results : []),
          () => [],
        )
        .then((added) => {
          remoteLoading.current.delete(device);
          setRemote((current) => {
            const known = current.devices[device];
            if (current.run !== run || known?.state !== 'ok') return current;
            return { run, devices: { ...current.devices, [device]: { ...known, results: [...known.results, ...added], parts: known.parts + 1, ...(added.length === 0 ? { total: known.results.length } : {}) } } };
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
        const list = await api.call('list', { query, filters, sort: page.sort, reversed: page.reversed, part: full ? Math.ceil(nearRows.length / searchPartSize) : latest.current.parts, ...(full ? { near: true } : {}) });
        if (run !== asked.current) return;
        if (full) {
          setNearRows((current) => [...current, ...list.results]);
          return;
        }
        setResults((current) => [...current, ...list.results]);
        change({ parts: latest.current.parts + 1 });
      } catch (error) {
        setProblem(`The next results could not be read: ${error instanceof Error ? error.message : String(error)}`);
      } finally {
        loading.current = false;
        setLoadingMore(false);
      }
    }

    const seenChanges = useRef(changes);
    useEffect(() => {
      if (changes === undefined || seenChanges.current === undefined || changes === seenChanges.current || total === null) {
        seenChanges.current = changes;
        return;
      }
      seenChanges.current = changes;
      const known = new Set(results.map((result) => result.sessionId));
      void api.call('list', { query, filters, sort: page.sort, reversed: page.reversed, part: 0 }).then((list) => {
        setFresh(Math.max(list.total - total, list.results.filter((result) => !known.has(result.sessionId)).length));
      });
    }, [changes]);

    const openResult = (sessionId: string, newTab: boolean, lacks: readonly string[] = [], device: string | null = null): void => {
      if (device !== null) {
        api.openRemoteSession(device, sessionId);
        return;
      }
      const find = withoutTerms(main, lacks);
      api.openSession(sessionId, { newTab, ...(find.trim() === '' ? {} : { at: { kind: 'hit' as const, query: find } }) });
    };

    const openNear = (): void => {
      setNearOpen(true);
      const run = asked.current;
      void api.call('list', { query, filters, sort: page.sort, reversed: page.reversed, part: 0, near: true }).then(
        (list) => {
          if (run === asked.current) setNearRows(list.results);
        },
        (error: unknown) => setProblem(`The near matches could not be read: ${error instanceof Error ? error.message : String(error)}`),
      );
    };
    const askAgent = (): void => {
      if (agentOn) {
        change({ agent: false });
        return;
      }
      const { ask, find } = askAtOnce(latest.current, agentRun);
      change({ agent: true, ...(ask === undefined ? {} : { ask }) });
      if (find && ask !== undefined) void api.call('agentFind', { prompt: ask });
    };
    const nearShown = nearOpen && localOn && allRead;
    const rows: Placed[] = nearShown ? [...merged.rows, ...nearRows.map((result) => ({ device: null, result }))] : merged.rows;
    const ranking = queryTerms(main).include.length + queryTerms(name).include.length > 0;
    const shownSort: SearchSort = page.sort === 'match' && !ranking ? 'activity' : page.sort;
    const ascending = (sort: SearchSort): boolean => textSorts.includes(sort) !== page.reversed;
    const sortBy = (sort: SearchSort): void => (page.sort === sort ? remember({ reversed: !page.reversed }) : remember({ sort, reversed: false }));

    const controller: Controller = {
      move: (by) => {
        if (latest.current.agent === true) return;
        setSelected((index) => Math.min(Math.max(index + by, 0), Math.max(rows.length - 1, 0)));
      },
      open: (newTab) => {
        if (latest.current.agent === true) return;
        const row = rows[selected];
        if (row !== undefined) openResult(row.result.sessionId, newTab, row.result.lacks, row.device);
      },
      type: (text) => {
        typed.current += text;
        setMain(typed.current);
        change({ main: typed.current, scroll: 0, parts: 1, agent: false });
        mainBox.current?.focus();
      },
    };
    useLayoutEffect(() => {
      active = controller;
    });
    useEffect(
      () => () => {
        active = null;
      },
      [],
    );

    const filterChip = (key: string, label: string, title: string, on: boolean, set: (on: boolean) => void) => (
      <api.Checkbox key={key} checked={on} onChange={set} title={title} className={`chip ${on ? 'bg-raised text-text' : 'text-faint'}`}>
        {label}
      </api.Checkbox>
    );

    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3 p-6">
        <h1 className="text-xl">Search</h1>
        <div className={`flex gap-2 ${agentOn ? 'hidden' : ''}`}>
          <input
            ref={(element) => {
              mainBox.current = element;
              searchBox(element);
            }}
            type="search"
            aria-label="Main box"
            placeholder={'"exact phrase" -without'}
            value={main}
            onChange={(event) => {
              typed.current = event.target.value;
              setMain(event.target.value);
              change({ main: event.target.value, scroll: 0, parts: 1 });
            }}
            className="field flex-1"
          />
          <input
            type="search"
            aria-label="Name box"
            placeholder="-without"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              change({ name: event.target.value, scroll: 0, parts: 1 });
            }}
            className="field w-[200px]"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Search scope" title="Click picks one kind. Ctrl+click adds a kind to the picked ones or removes it." className="flex h-7 max-w-full flex-none self-start overflow-x-auto rounded-[3px] border border-line2">
          {scopeRow.map((kind) => {
            const on = !agentOn && (kind === 'all' ? isAll(page.scope) : !isAll(page.scope) && page.scope.includes(kind));
            return (
              <button key={kind} type="button" aria-pressed={on} onClick={(event) => (agentOn ? change({ agent: false }) : remember({ scope: pickScope(page.scope, kind, event.ctrlKey) }))} className={`flex-none px-2.5 text-xs whitespace-nowrap ${on ? 'bg-raised text-text shadow-[inset_0_-2px_0_var(--acc)]' : 'text-muted hover:text-text'}`}>
                {kind === 'all' ? 'All' : kindNames[kind]}
              </button>
            );
          })}
        </div>
        <button type="button" aria-pressed={agentOn} onClick={askAgent} title="An agent finds the Session and the message of the text in the search box. With an empty box, describe the message first." className={`h-7 flex-none rounded-[3px] border border-line2 px-2.5 text-xs whitespace-nowrap ${agentOn ? 'bg-raised text-text shadow-[inset_0_-2px_0_var(--acc)]' : 'text-muted hover:text-text'}`}>
          Ask an agent
        </button>
        <api.ModelChips setting="agentSearch" />
        </div>
        {agentOn ? <AgentPart ask={page.ask} onAsk={(ask) => change({ ask })} /> : <>
        <div role="group" aria-label="Filters" className="flex flex-wrap items-center gap-1.5">
          <api.ProjectFilter projects={projectList} off={page.filters.offProjects} none={page.noProjects} onChange={(off, none) => remember({ filters: { ...page.filters, offProjects: off }, noProjects: none })} />
          <api.DateFilter value={page.date} onChange={(date) => remember({ date })} />
          {peers.length > 0 && <api.Select label="Devices" value={deviceChoice} options={[{ value: 'all', label: 'All Devices' }, { value: 'this', label: 'This Device' }, ...peers.map((peer) => ({ value: peer.deviceId, label: peer.name }))]} onChange={(device) => remember({ device })} />}
          {originKinds.map((origin) => filterChip(origin, originNames[origin], `Show the Sessions from ${originHints[origin]}`, page.filters.origins.includes(origin), (on) => remember({ filters: { ...page.filters, origins: on ? [...page.filters.origins, origin] : page.filters.origins.filter((item) => item !== origin) } })))}
          {filterChip('archived', 'Show Archived', 'Show or hide the Archived Sessions', page.filters.archived, (on) => remember({ filters: { ...page.filters, archived: on } }))}
          {filterChip('unimportant', 'Show Unimportant', 'Show or hide the Unimportant Sessions: the Session or its Project has the Mark', page.filters.unimportant, (on) => remember({ filters: { ...page.filters, unimportant: on } }))}
          {filterChip('typos', 'Fix typos', 'Also find a word with a small typo: "recieve" finds "receive"', page.typos !== false, (on) => remember({ typos: on }))}
        </div>
        {fresh > 0 && (
          <button type="button" data-testid="new-bar" onClick={() => setRefresh((count) => count + 1)} className="btn btn-secondary self-start">
            {fresh} new · refresh
          </button>
        )}
        <div data-testid="count-line" className="min-h-4 font-mono text-[11px] text-faint">
          {progress?.building === true
            ? <api.Wait text={`Building the index: ${progress.done} of ${progress.total} transcripts. Search works on the built part.`} delay={0} className="text-faint" />
            : total === null || slow || (searching && total === 0)
              ? ''
              : `${shownTotal} ${shownTotal === 1 ? 'Session' : 'Sessions'} in ${shownProjects} ${shownProjects === 1 ? 'Project' : 'Projects'}`}
          {typoWords.length > 0 && !slow && progress?.building !== true && <span data-testid="typo-line">{typoWords.map(({ term, words }) => ` · "${term}" also finds ${words.map((word) => `"${word}"`).join(', ')}`).join('')}</span>}
          {deviceLines.map((line) => (
            <p key={line} data-testid="device-line">
              {line}
            </p>
          ))}
        </div>
        <div
          ref={scroller}
          data-testid="search-results"
          onScroll={(event) => {
            const element = event.currentTarget;
            change({ scroll: element.scrollTop });
            if (element.scrollTop + element.clientHeight > element.scrollHeight - 300) void more();
          }}
          className="min-h-0 flex-1 overflow-y-auto"
        >
          {problem !== null && (
            <p role="alert" className="text-red">
              {problem}
            </p>
          )}
          {slow ? (
            <p role="status" data-testid="searching" className="searching flex items-center gap-2 text-muted">
              <api.Spinner />
              Searching
            </p>
          ) : (searching && (total ?? 0) === 0) || (shownTotal === 0 && shownNear === 0 && remoteAsking) ? null : shownTotal === 0 && shownNear === 0 ? (
            progress?.down === true ? (
              <p role="alert" className="text-red">
                Search does not work now: its worker stopped. The Harness starts it again.
              </p>
            ) : (
              <div data-testid="no-matches" className="relative grid h-full min-h-40 place-items-center overflow-hidden">
                <api.GlyphWater still ring className="opacity-50" />
                <p className="water-veil relative px-4 py-1 text-muted">{progress?.building === true ? 'No matches yet. The index is still being built.' : 'No matches'}</p>
              </div>
            )
          ) : (
            <table className="w-full table-fixed text-[13px]">
              <thead className="text-left font-mono text-[11px] text-faint">
                <tr>
                  {columns.map(([sort, label, width]) => (
                    <th key={sort} className={`px-2 ${sort === 'origin' && peers.length > 0 ? 'w-[92px]' : width}`} aria-sort={shownSort === sort ? (ascending(sort) ? 'ascending' : 'descending') : undefined}>
                      <button type="button" onClick={() => sortBy(sort)}>
                        {label}
                        {shownSort === sort ? (ascending(sort) ? ' ↑' : ' ↓') : ''}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {merged.rows.map(({ device, result }, index) => {
                  const forks = result.forks ?? [];
                  const shown = open.has(result.sessionId);
                  return (
                    <Fragment key={`${device ?? ''}:${result.sessionId}`}>
                      {result.weak === true && merged.rows[index - 1]?.result.weak !== true && (
                        <tr data-testid="weak-row">
                          <td colSpan={columns.length} className="px-2 pt-3 pb-1 font-mono text-[11px] text-faint">
                            {shownWeak} weak {shownWeak === 1 ? 'match' : 'matches'}: the terms are far apart, only in tool calls or tool output, or only inside longer words
                          </td>
                        </tr>
                      )}
                      <Row result={result} device={device} room={peers.length > 0} selected={index === selected} nameTerms={queryTerms(name).include} now={now} onPick={() => setSelected(index)} onOpen={(newTab) => openResult(result.sessionId, newTab, [], device)} />
                      {forks.length > 0 && (
                        <tr>
                          <td />
                          <td colSpan={8} className="px-2 pb-1">
                            <button
                              type="button"
                              aria-expanded={shown}
                              onClick={() => setOpen((current) => (current.has(result.sessionId) ? new Set([...current].filter((id) => id !== result.sessionId)) : new Set([...current, result.sessionId])))}
                              className="font-mono text-[11px] text-faint"
                            >
                              +{forks.length} {forks.length === 1 ? 'Fork' : 'Forks'}
                            </button>
                          </td>
                        </tr>
                      )}
                      {shown && forks.map((fork) => <Row key={fork.sessionId} result={fork} room={peers.length > 0} selected={false} nested nameTerms={queryTerms(name).include} now={now} onPick={() => {}} onOpen={(newTab) => openResult(fork.sessionId, newTab)} />)}
                    </Fragment>
                  );
                })}
                {shownNear > 0 && allRead && (
                  <tr data-testid="near-row">
                    <td colSpan={columns.length} className="px-2 py-2">
                      {nearOpen ? (
                        <span className="font-mono text-[11px] text-faint">{near} more {near === 1 ? 'Session holds' : 'Sessions hold'} some of the terms</span>
                      ) : (
                        <button type="button" data-testid="near-open" onClick={openNear} className="btn btn-secondary">
                          {near} more {near === 1 ? 'Session holds' : 'Sessions hold'} some of the terms
                        </button>
                      )}
                    </td>
                  </tr>
                )}
                {nearShown && nearRows.map((result, index) => <Row key={`near ${result.sessionId}`} result={result} room={peers.length > 0} selected={merged.rows.length + index === selected} nameTerms={queryTerms(name).include} now={now} onPick={() => setSelected(merged.rows.length + index)} onOpen={(newTab) => openResult(result.sessionId, newTab, result.lacks)} />)}
              </tbody>
            </table>
          )}
          {loadingMore && !slow ? <api.Wait text="Reading more results…" className="px-2 py-1.5" /> : null}
        </div>
        </>}
      </div>
    );
  }

  return {
    pages: [{ id: 'main', title: 'Search', component: SearchPage, keyContext: 'Search page', label: (state) => (PageState.safeParse(state).data?.main ?? '') || null }],
    commands: [
      {
        name: 'open',
        title: 'Open the Search page with the text of the search box',
        run: ({ args }) => {
          if (active !== null) active.type(args ?? '');
          else if (pending !== null) pending = { ...pending, main: `${pending.main ?? ''}${args ?? ''}` };
          else openWith({ main: args ?? '' });
        },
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
