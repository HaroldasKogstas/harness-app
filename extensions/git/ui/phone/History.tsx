import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { MenuEntry } from '@harness/extension-api';
import type { RegionProps } from '../Page.tsx';
import { bisectMenu } from '../bisect/actions.tsx';
import { authorMarks, foldList, isFolded, patternName } from '../CommitList.tsx';
import { commitMenu } from '../commit-menu.ts';
import { lane, laneText, type LogRow } from '../Graph.tsx';
import { keepLast } from '../kept.ts';
import { refChips, stashChip, withPlaces } from '../refLabels.tsx';
import { SidebarIcon } from '../sidebar/icons.tsx';
import type { View } from '../sidebar/menus.ts';
import { commitHeight, CommitRow } from './CommitRow.tsx';
import { useLog } from './log.ts';
import { commitFirst, phoneMenu } from './menus.ts';
import { Empty, ErrorNote, Glyph, openItem, Rows, Scroll } from './parts.tsx';
import { keptScroll, push, useTapAgain, useTop } from './stack.ts';
import { useRepoView } from './view.ts';

type Kind = 'message' | 'author' | 'sha' | 'path' | 'diff';
type Scope = 'all' | 'branch';
type Query = { text: string; kind: Kind; scope: Scope };

const kinds: ReadonlyArray<{ value: Kind; label: string; placeholder: string }> = [
  { value: 'message', label: 'Message', placeholder: 'Message, branch, or tag' },
  { value: 'author', label: 'Author', placeholder: 'Author name or email' },
  { value: 'sha', label: 'Commit ID', placeholder: 'Commit ID' },
  { value: 'path', label: 'File path', placeholder: 'A part of a file path' },
  { value: 'diff', label: 'Diff', placeholder: 'Text of a changed line' },
];

const slow = (kind: Kind): boolean => kind === 'path' || kind === 'diff';

const typeMs = 300;

export function filterCount(view: View): number {
  const { log } = view;
  return view.solo.length + view.hidden.length + [log.activeBranch, !log.remotes, !log.tags, !log.stashes, log.reflog].filter(Boolean).length;
}

function FilterSheet({ region, view, patch, onClose }: { region: RegionProps; view: View; patch(part: Partial<View>): void; onClose(): void }) {
  const { api } = region;
  const { log } = view;
  const setLog = (part: Partial<View['log']>): void => patch({ log: { ...log, ...part } });
  const order = (next: 'date' | 'topo') => (): void => {
    api.setSetting('commitOrder', next);
    setLog({ order: next });
  };
  const only = view.solo.length > 0 || log.activeBranch;
  return (
    <api.Sheet
      label="Commits to show"
      title="Commits to show"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary h-11" disabled={filterCount(view) === 0} onClick={() => patch({ solo: [], hidden: [], log: { ...log, activeBranch: false, remotes: true, tags: true, stashes: true, reflog: false } })}>
            Show all
          </button>
          <button type="button" className="btn btn-primary h-11" onClick={onClose}>
            Done
          </button>
        </>
      }
    >
      <api.SheetRow stay toggle checked={log.activeBranch} label="Only the current branch" onSelect={() => setLog({ activeBranch: !log.activeBranch })} />
      {view.solo.map((pattern) => (
        <api.SheetRow stay key={pattern} icon={<SidebarIcon name="filter" />} label={`Only ${patternName(pattern)}`} value="Remove" onSelect={() => patch({ solo: view.solo.filter((item) => item !== pattern) })} />
      ))}
      {view.hidden.map((pattern) => (
        <api.SheetRow stay key={pattern} icon={<SidebarIcon name="eye-off" />} label={`Without ${patternName(pattern)}`} value="Remove" onSelect={() => patch({ hidden: view.hidden.filter((item) => item !== pattern) })} />
      ))}
      <div className="sheet-line" />
      <api.SheetRow stay toggle checked={log.remotes} label="Remote branches" onSelect={() => setLog({ remotes: !log.remotes })} />
      <api.SheetRow stay toggle checked={log.tags} label="Tags" onSelect={() => setLog({ tags: !log.tags })} />
      <api.SheetRow stay toggle checked={log.stashes} label="Stashes" onSelect={() => setLog({ stashes: !log.stashes })} />
      <api.SheetRow stay toggle checked={log.reflog} label="Lost commits (reflog)" detail={only ? 'Not with a branch filter' : undefined} off={only} onSelect={() => setLog({ reflog: !log.reflog })} />
      <api.SheetRow stay toggle checked={log.collapsed.includes('*')} label="Collapse all merges" onSelect={() => setLog({ collapsed: log.collapsed.includes('*') ? [] : ['*'] })} />
      <div className="sheet-line" />
      <p className="sheet-heading">Order</p>
      <api.SheetRow stay checked={log.order === 'date'} label="By date" onSelect={order('date')} />
      <api.SheetRow stay checked={log.order === 'topo'} label="Branch by branch" onSelect={order('topo')} />
    </api.Sheet>
  );
}

function useSearch({ api, page }: RegionProps, snapshot: string | null) {
  const repo = page.repo ?? '';
  const [query, setQuery] = useState<Query>({ text: '', kind: 'message', scope: 'all' });
  const [ran, setRan] = useState<Query | null>(null);
  const [job, setJob] = useState<string | null>(null);
  const live = useRef<{ job: string | null; turn: number; snapshot: string | null }>({ job: null, turn: 0, snapshot: null });
  const hits = api.useData('searchHits', job);
  const stop = (): void => {
    live.current.turn++;
    if (live.current.job !== null) void api.call('cancelJob', { job: live.current.job });
    live.current.job = null;
  };
  const run = (next: Query): void => {
    if (next.text.trim() === '') return;
    stop();
    const { turn } = live.current;
    live.current.snapshot = snapshot;
    setRan(next);
    api.call('search', { repo, kind: next.kind, text: next.text.trim(), scope: next.scope }).then(
      ({ job: started }) => {
        if (live.current.turn !== turn) return void api.call('cancelJob', { job: started });
        live.current.job = started;
        setJob(started);
      },
      (error: unknown) => api.notice(error instanceof Error ? error.message : String(error)),
    );
  };
  const change = (part: Partial<Query>): void => {
    const next = { ...query, ...part };
    setQuery(next);
    if (next.text.trim() === '') {
      stop();
      setRan(null);
      setJob(null);
    } else if (part.text === undefined) run(next);
  };
  useEffect(() => {
    if (query.text.trim() === '' || slow(query.kind) || (ran !== null && ran.text === query.text && ran.kind === query.kind)) return;
    const timer = setTimeout(() => run(query), typeMs);
    return () => clearTimeout(timer);
  }, [query.text]);
  useEffect(() => {
    if (ran !== null && live.current.snapshot !== snapshot && !slow(ran.kind)) run(ran);
  }, [snapshot]);
  useEffect(() => stop, []);
  const last = useRef(hits);
  if (hits != null) last.current = hits;
  const pick = (next: Query): void => {
    setQuery(next);
    run(next);
  };
  return { query, ran, change, pick, run: () => run(query), hits: ran === null ? null : last.current, settled: hits != null, cancel: stop };
}

export function History(region: RegionProps) {
  const { api, page } = region;
  const repo = page.repo ?? '';
  const shown = useTop();
  const area = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const scrollKey = `history:${repo}`;
  const placed = useRef(keptScroll(scrollKey) !== undefined);
  const moreAsked = useRef(0);
  const { log, count, snapshot, ready, rowAt, want, wantRows, find, round, current } = useLog(region, area, scrollKey, commitHeight);
  const { view, patch } = useRepoView(api, repo);
  const refs = keepLast('refs', page.repo, api.useData('refs', page.repo));
  const info = keepLast('repo', page.repo, api.useData('repo', page.repo));
  const marks = api.useData('marks', page.repo);
  const bisect = api.useData('bisectState', page.repo);
  const compact = api.useSetting('compactBranchLabels');
  const recent = api.useData('searches', page.repo) ?? [];
  const [filter, setFilter] = useState(false);
  const [searching, setSearching] = useState(false);
  const search = useSearch(region, snapshot);
  const { query, hits, ran } = search;
  const filters = filterCount(view);
  const headRow = log?.headRow ?? null;

  const goTo = (index: number): void => {
    const element = area.current;
    if (element !== null) element.scrollTop = Math.max(0, (index - 1) * commitHeight);
  };
  useEffect(() => {
    if (placed.current || !ready || headRow === null || !shown) return;
    placed.current = true;
    const element = area.current;
    if (element !== null && (headRow + 2) * commitHeight > element.clientHeight) goTo(headRow);
  }, [ready, headRow, shown, round]);
  useTapAgain(() => {
    leave();
    goTo(headRow ?? 0);
  });

  function leave(): void {
    setSearching(false);
    search.change({ text: '' });
    field.current?.blur();
  }
  api.usePopup(shown && (searching || query.text !== '') ? leave : null);

  const setView = patch;
  const { log: logView } = view;
  const fold = (sha: string, on: boolean): void => setView({ log: { ...logView, collapsed: foldList(logView.collapsed, sha, on) } });
  const menuOf = (row: LogRow) => (at: { x: number; y: number }): void => {
    const groups = commitMenu(region, [row.sha], row);
    const extra: MenuEntry[] = [];
    if (row.kind === 'commit' && row.parents.length > 1) {
      const folded = isFolded(logView.collapsed, row.sha);
      extra.push({ id: 'fold', label: folded ? 'Expand This Merge' : 'Collapse This Merge', run: () => fold(row.sha, !folded) });
    }
    const marked = marks?.authors[row.author] !== undefined;
    extra.push({ id: 'highlight', label: `Highlight ${row.author}`, toggle: true, checked: marked, run: () => api.call('setMarks', { repo, authors: authorMarks(marks?.authors ?? {}, row.author, marked ? null : 'next') }) });
    openItem(api, row.subject, phoneMenu(api, [...groups, extra], commitFirst), at);
  };
  const open = (row: LogRow): void => push({ kind: 'commit', target: row.kind === 'stash' ? { kind: 'commit', sha: row.sha, stash: true } : { kind: 'commit', sha: row.sha } });
  const headSha = info?.head.sha ?? null;
  const rowOf = (index: number, flat: boolean, sha?: string): ReactNode => {
    const row = rowAt(index);
    if (row === undefined || (sha !== undefined && row.sha !== sha)) return <span aria-hidden="true" className="mt-5 ml-10 block h-2.5 w-1/2 rounded bg-hover" />;
    const stash = row.kind === 'stash' ? stashChip(row.sha, refs) : null;
    const chips = [...(stash === null ? [] : [stash]), ...withPlaces(refChips(row.refs, refs, compact), row.sha, refs, info?.path ?? null)];
    const tint = marks?.authors[row.author];
    const mark = bisect == null ? null : bisect.bad.includes(row.sha) ? 'bad' : bisect.good.includes(row.sha) ? 'good' : bisect.skipped.includes(row.sha) ? 'skipped' : null;
    const badge = mark !== null || row.kind === 'lost' || row.folded > 0 ? <span className={`flex-none rounded border px-1 text-xs leading-4 ${mark === 'bad' ? 'border-red text-red' : mark === 'good' ? 'border-green text-green' : 'border-line2 text-faint'}`}>{mark ?? (row.kind === 'lost' ? 'lost' : `+${row.folded.toLocaleString('en-US')}`)}</span> : undefined;
    return (
      <CommitRow
        api={api}
        commit={row}
        {...(flat ? {} : { row })}
        chips={chips}
        tone={row.behind || row.kind === 'lost' ? 'text-faint' : row.onHead || row.ahead ? 'text-text' : 'text-muted'}
        head={row.sha === headSha}
        tint={tint === undefined ? undefined : lane(laneText, tint)}
        badge={badge}
        onOpen={() => open(row)}
        onMenu={menuOf(row)}
      />
    );
  };
  const results = hits?.rows ?? [];
  const wantResults = useMemo(() => (first: number, last: number): void => wantRows(results.slice(first, last)), [results, round, current]);
  const flat = ran !== null;
  const kind = kinds.find((item) => item.value === query.kind) ?? (kinds[0] as (typeof kinds)[number]);
  const showsRecent = searching && query.text === '' && recent.length > 0;
  let body: ReactNode;
  if (log === undefined || (log !== null && !log.done && count === 0) || (count > 0 && !ready)) body = <api.Wait text="Loading the commits…" className="px-3 py-4 text-md" />;
  else if (log === null || (count === 0 && log.error === null))
    body = (
      <Empty>
        <p>{info?.head.unborn === true ? 'No commits yet. Stage your files in Changes and make the first commit.' : 'No commit to show.'}</p>
        {filters > 0 && (
          <button type="button" className="btn btn-secondary" onClick={() => setFilter(true)}>
            Change the filter
          </button>
        )}
      </Empty>
    );
  else if (count === 0)
    body = (
      <ErrorNote text={`The commits did not load: ${log.error}`}>
        <api.BusyButton busyText="Reading the repository…" onClick={() => api.call('refresh', { repo })} className="btn btn-secondary">
          Try again
        </api.BusyButton>
      </ErrorNote>
    );
  else body = null;
  const status = hits == null || !search.settled ? 'Searching…' : hits.error !== null ? hits.error : !hits.done ? `Searching… ${results.length.toLocaleString('en-US')} found` : results.length === 0 ? 'No commit found.' : `${results.length.toLocaleString('en-US')} ${results.length === 1 ? 'commit' : 'commits'}`;
  return (
    <div role="region" aria-label="Commits" data-testid="phone-history" className={shown ? 'flex min-h-0 min-w-0 flex-1 flex-col' : 'hidden'}>
      <div className="flex flex-none items-center gap-2 px-3 py-2">
        <label className="sheet-find min-w-0 flex-1">
          <SidebarIcon name="search" className="text-faint" />
          <input
            ref={field}
            type="text"
            aria-label="Search the commits"
            placeholder={searching || query.text !== '' ? kind.placeholder : 'Search the commits'}
            autoCapitalize="none"
            autoCorrect="off"
            enterKeyHint="search"
            value={query.text}
            onFocus={() => setSearching(true)}
            onChange={(event) => search.change({ text: event.target.value })}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              search.run();
              event.currentTarget.blur();
            }}
          />
          {(query.text !== '' || searching) && (
            <button type="button" aria-label="Close the search" onClick={leave} className="-mr-2 grid size-9 flex-none place-items-center text-faint">
              <Glyph name="x" className="size-4" />
            </button>
          )}
        </label>
        <button type="button" aria-label={filters === 0 ? 'Commits to show' : `Commits to show: ${filters} filters`} aria-haspopup="dialog" data-testid="phone-log-filter" onClick={() => setFilter(true)} className={`flex h-11 min-w-11 flex-none items-center justify-center gap-1 rounded-lg border border-line2 px-2 active:bg-hover ${filters > 0 ? 'text-acc2' : 'text-muted'}`}>
          <api.Icon name="sliders" className="size-4" />
          {filters > 0 && <span className="text-sm font-semibold tabular-nums">{filters}</span>}
        </button>
      </div>
      {(searching || query.text !== '') && (
        <div role="radiogroup" aria-label="Search in" className="no-scrollbar flex flex-none gap-1.5 overflow-x-auto px-3 pb-2">
          {kinds.map((item) => (
            <button key={item.value} type="button" role="radio" aria-checked={query.kind === item.value} onMouseDown={(event) => event.preventDefault()} onClick={() => search.change({ kind: item.value })} className={`relative h-9 flex-none rounded-full border px-3 text-sm after:absolute after:inset-x-0 after:-inset-y-1 ${query.kind === item.value ? 'border-acc-line bg-tint text-text' : 'border-line2 text-muted active:bg-hover'}`}>
              {item.label}
            </button>
          ))}
        </div>
      )}
      {showsRecent ? (
        <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto">
          {recent.map((item) => (
            <div key={`${item.kind}:${item.text}`} className="flex items-center border-b border-line pr-1">
              <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => (search.pick({ ...query, text: item.text, kind: item.kind }), field.current?.blur())} className="flex min-h-11 min-w-0 flex-1 items-center gap-3 pl-3 text-left active:bg-hover">
                <span className="w-20 flex-none truncate text-sm text-faint">{kinds.find((one) => one.value === item.kind)?.label}</span>
                <span className="min-w-0 flex-1 truncate text-md">{item.text}</span>
              </button>
              <button type="button" aria-label={`Forget ${item.text}`} onMouseDown={(event) => event.preventDefault()} onClick={() => void api.call('forgetSearch', { repo, kind: item.kind, text: item.text })} className="grid size-11 flex-none place-items-center rounded-lg text-faint active:bg-hover">
                <Glyph name="x" className="size-4" />
              </button>
            </div>
          ))}
        </div>
      ) : (
        <>
          {flat && (
            <>
              <div className={`flex flex-none items-center gap-2 px-3 pb-2 text-sm ${hits?.error != null ? 'text-red' : 'text-faint'}`}>
                <span role="status" className="min-w-0 flex-1">
                  {status}
                </span>
                {hits != null && !hits.done && (
                  <button type="button" onClick={search.cancel} className="relative z-10 -my-3 -mr-3 h-11 flex-none rounded-lg px-4 text-md font-semibold text-acc2 active:bg-hover">
                    Stop
                  </button>
                )}
              </div>
              <div data-rows-area="" data-testid="phone-results" className="no-scrollbar relative min-h-0 flex-1 overflow-y-auto border-t border-line">
                <Rows count={results.length} heightOf={commitHeight} keyOf={(index) => hits?.shas[index] ?? String(index)} render={(index) => rowOf(results[index] ?? -1, true, hits?.shas[index])} onRange={wantResults} />
              </div>
            </>
          )}
          {!flat && slow(query.kind) && query.text.trim() !== '' && <p className="px-3 pb-2 text-sm text-faint">Press Enter to search.</p>}
          <div className={flat ? 'hidden' : 'flex min-h-0 flex-1 flex-col'}>
            <Scroll area={area} keep={scrollKey} ready={ready && count > 0 && shown && !flat} label="Commit list" testId="phone-log" className="border-t border-line">
              {body ?? (
                <>
                  <Rows
                    count={count}
                    heightOf={commitHeight}
                    keyOf={(index) => rowAt(index)?.sha ?? `wait-${index}`}
                    render={(index) => rowOf(index, false)}
                    onRange={(first, last) => {
                      want(first, last);
                      if (last < count || log?.more !== true || !log.done || moreAsked.current === count) return;
                      moreAsked.current = count;
                      void api.call('logMore', { repo });
                    }}
                  />
                  {log?.more === true && <api.Wait text="Loading more commits…" className="px-3 py-4 text-md" />}
                </>
              )}
            </Scroll>
          </div>
        </>
      )}
      {filter && <FilterSheet region={region} view={view} patch={patch} onClose={() => setFilter(false)} />}
    </div>
  );
}
