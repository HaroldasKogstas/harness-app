import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { RegionProps } from './Page.tsx';
import { registerCommand } from './commands.ts';

type Kind = 'message' | 'author' | 'sha' | 'path' | 'diff';
type Scope = 'all' | 'branch';
type Query = { text: string; kind: Kind; scope: Scope };

const kinds: ReadonlyArray<{ value: Kind; label: string }> = [
  { value: 'message', label: 'Message or ref' },
  { value: 'author', label: 'Author' },
  { value: 'sha', label: 'Commit ID' },
  { value: 'path', label: 'File path' },
  { value: 'diff', label: 'Diff content' },
];

const placeholders: Record<Kind, string> = { message: 'Commit message, branch, or tag', author: 'Author name or email', sha: 'Commit ID', path: 'A part of a file path', diff: 'Text of an added or removed line' };

const scopes: ReadonlyArray<{ value: Scope; label: string }> = [
  { value: 'all', label: 'All commits' },
  { value: 'branch', label: 'Current branch' },
];

const slow = (kind: Kind): boolean => kind === 'path' || kind === 'diff';

const sameQuery = (a: Query | null, b: Query): boolean => a !== null && a.text === b.text && a.kind === b.kind && a.scope === b.scope;

type Marks = { files: Record<string, string[]>; commit: string | null; found: string | null };

let marks: Marks = { files: {}, commit: null, found: null };
const listeners = new Set<() => void>();
const setMarks = (patch: Partial<Marks>): void => {
  marks = { ...marks, ...patch };
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const slash = (path: string): string => path.replaceAll('\\', '/').toLowerCase();

export function setSearchCommit(sha: string | null): void {
  if (marks.commit !== sha) setMarks({ commit: sha });
}

export function useSearchFound(): string | null {
  return useSyncExternalStore(subscribe, () => marks.found);
}

export function useSearchMark(path: string): boolean {
  return useSyncExternalStore(subscribe, () => {
    const files = marks.commit === null ? undefined : marks.files[marks.commit];
    if (files === undefined || files.length === 0) return false;
    const own = slash(path);
    return files.some((file) => {
      const other = slash(file);
      return own === other || own.endsWith(`/${other}`);
    });
  });
}

export function SearchBar({ region, snapshot, onGo, onHits, onClose }: { region: RegionProps; snapshot: string | null; onGo(sha: string): void; onHits(shas: readonly string[]): void; onClose(): void }) {
  const { api, page } = region;
  const repo = page.repo;
  const [query, setQuery] = useState<Query>({ text: '', kind: 'message', scope: 'all' });
  const [job, setJob] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  const [recentOpen, setRecentOpen] = useState(false);
  const [recentAt, setRecentAt] = useState(-1);
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());
  const searched = useRef<(Query & { snapshot: string | null }) | null>(null);
  const go = useRef(false);
  const running = useRef<string | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const hits = api.useData('searchHits', job);
  const recent = api.useData('searches', repo) ?? [];
  api.usePopup(onClose);
  api.usePopup(recentOpen && recent.length > 0 ? () => setRecentOpen(false) : null);

  const run = (next: Query, navigate: boolean): void => {
    if (repo === null || next.text.trim() === '') return;
    searched.current = { ...next, snapshot };
    go.current = navigate;
    setRemoved(new Set());
    void api.call('search', { repo, kind: next.kind, text: next.text.trim(), scope: next.scope }).then(({ job: started }) => {
      setJob((old) => {
        if (old !== null) void api.call('cancelJob', { job: old });
        return started;
      });
      running.current = started;
      setAt(0);
    });
  };

  const cancel = (): void => {
    if (job !== null) void api.call('cancelJob', { job });
    running.current = null;
  };

  const kept = (hits?.shas ?? []).filter((sha) => !removed.has(sha));
  const selectedHit = page.commit === null ? -1 : kept.indexOf(page.commit);
  const place = selectedHit === -1 ? Math.max(0, Math.min(at, kept.length - 1)) : selectedHit;
  const state = useRef({ query, hits, kept, at: place, recentOpen, recentAt, recent, run, onGo, commit: page.commit });
  state.current = { query, hits, kept, at: place, recentOpen, recentAt, recent, run, onGo, commit: page.commit };

  const pick = (item: { kind: Kind; text: string }): void => {
    const next = { ...state.current.query, text: item.text, kind: item.kind };
    setQuery(next);
    setRecentOpen(false);
    state.current.run(next, true);
    field.current?.focus();
  };

  const step = (by: number): void => {
    const current = state.current;
    if (current.recentOpen && current.recentAt >= 0) {
      const item = current.recent[current.recentAt];
      if (item !== undefined) return pick(item);
    }
    if (!sameQuery(searched.current, current.query)) return current.run(current.query, true);
    const shas = current.kept;
    if (shas.length === 0) return;
    const next = (current.at + by + shas.length) % shas.length;
    setAt(next);
    const sha = shas[next];
    if (sha !== undefined) current.onGo(sha);
  };

  useEffect(() => {
    field.current?.focus();
    const inside = (): boolean => bar.current?.closest('[data-git-region]')?.contains(document.activeElement) === true;
    const offs = [
      registerCommand('next-hit', { when: inside, run: () => step(1) }),
      registerCommand('previous-hit', { when: inside, run: () => step(-1) }),
      registerCommand('delete', {
        when: () => inside() && document.activeElement !== field.current && state.current.commit !== null && state.current.kept.includes(state.current.commit),
        run: () => {
          const { kept: list, commit, onGo: open } = state.current;
          const index = list.indexOf(commit ?? '');
          const rest = list.filter((sha) => sha !== commit);
          setRemoved((current) => new Set([...current, commit ?? '']));
          const next = rest[Math.min(index, rest.length - 1)];
          setAt(Math.max(0, Math.min(index, rest.length - 1)));
          if (next !== undefined) open(next);
        },
      }),
    ];
    return () => {
      for (const off of offs) off();
    };
  }, []);

  useEffect(() => {
    if (hits === null || hits === undefined) return;
    onHits(hits.shas.filter((sha) => !removed.has(sha)));
    setMarks({ files: hits.files ?? {}, found: searched.current?.kind === 'message' ? searched.current.text.trim().toLowerCase() : null });
    const first = hits.shas[0];
    if (!go.current || first === undefined) {
      if (hits.done) go.current = false;
      return;
    }
    go.current = false;
    onGo(first);
  }, [hits]);

  useEffect(() => {
    if (removed.size > 0) onHits(state.current.kept);
  }, [removed]);

  useEffect(() => {
    const last = searched.current;
    if (last !== null && last.snapshot !== snapshot && !slow(last.kind)) run(last, false);
  }, [snapshot]);

  useEffect(
    () => () => {
      onHits([]);
      setMarks({ files: {}, found: null });
      if (running.current !== null) void api.call('cancelJob', { job: running.current });
    },
    [],
  );

  const shas = kept;
  const status =
    hits === undefined || hits === null ? null : query.text.trim() !== '' && !sameQuery(searched.current, query) ? (
      <span className="text-faint">Enter searches</span>
    ) : hits.error !== null ? (
      <span className="truncate text-red">{hits.error}</span>
    ) : !hits.done ? (
      <>
        <api.Wait text={`Searching… ${Math.round(hits.seconds)} s, ${shas.length.toLocaleString('en-US')} found`} delay={0} />
        <button type="button" onClick={cancel} className="btn btn-plain h-6 flex-none px-2 text-[12px]">
          Cancel
        </button>
      </>
    ) : shas.length === 0 ? (
      <span className="text-muted">No hits</span>
    ) : (
      <span className="font-mono text-muted">
        {place + 1} of {shas.length.toLocaleString('en-US')}
        {slow(searched.current?.kind ?? 'message') && <span className="pl-1.5 font-sans text-faint">{`${hits.seconds.toFixed(1)} s`}</span>}
      </span>
    );

  return (
    <div ref={bar} role="search" aria-label="Search the commits" className="relative flex h-9 flex-none items-center gap-2 border-b border-line bg-raised px-2">
      <api.Select label="Search in" value={query.kind} options={kinds} onChange={(kind) => {
          setQuery({ ...query, kind });
          setTimeout(() => field.current?.focus(), 0);
        }} className="w-[130px] flex-none" />
      <input
        ref={field}
        type="text"
        aria-label="Search text"
        placeholder={placeholders[query.kind]}
        value={query.text}
        onChange={(event) => {
          setQuery({ ...query, text: event.target.value });
          setRecentOpen(event.target.value === '');
          setRecentAt(-1);
        }}
        onFocus={() => setRecentOpen(query.text === '')}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setRecentOpen(true);
            setRecentAt((current) => Math.max(-1, Math.min(recent.length - 1, current + (event.key === 'ArrowDown' ? 1 : -1))));
          } else if (event.key === 'Delete' && recentOpen && recentAt >= 0) {
            event.preventDefault();
            const item = recent[recentAt];
            if (item !== undefined && repo !== null) void api.call('forgetSearch', { repo, kind: item.kind, text: item.text });
            setRecentAt((current) => Math.min(current, recent.length - 2));
          }
        }}
        className="field h-7 min-w-0 flex-1"
      />
      <api.Select label="Search scope" value={query.scope} options={scopes} onChange={(scope) => setQuery({ ...query, scope })} className="w-[140px] flex-none" />
      <div className="flex min-w-[110px] flex-none items-center justify-end gap-2 text-[12px]">{status}</div>
      <button type="button" title="Previous hit (Shift+F3)" aria-label="Previous hit" onClick={() => step(-1)} className="flex size-7 flex-none items-center justify-center rounded-[3px] text-muted hover:bg-hover hover:text-text">
        <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="m4 10 4-4 4 4" />
        </svg>
      </button>
      <button type="button" title="Next hit (F3)" aria-label="Next hit" onClick={() => step(1)} className="flex size-7 flex-none items-center justify-center rounded-[3px] text-muted hover:bg-hover hover:text-text">
        <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="m4 6 4 4 4-4" />
        </svg>
      </button>
      <button type="button" title="Close (Esc)" aria-label="Close the search" onClick={onClose} className="flex size-7 flex-none items-center justify-center rounded-[3px] text-muted hover:bg-hover hover:text-text">
        <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="m4 4 8 8M12 4l-8 8" />
        </svg>
      </button>
      {recentOpen && recent.length > 0 && (
        <ul role="listbox" aria-label="Recent searches" className="absolute top-full left-[146px] z-20 mt-1 w-[360px] max-w-[60%] rounded-[3px] border border-line2 bg-raised py-1 shadow-[var(--shadow-float)]">
          {recent.map((item, index) => (
            <li
              key={`${item.kind}:${item.text}`}
              role="option"
              aria-selected={index === recentAt}
              onMouseDown={(event) => {
                event.preventDefault();
                pick(item);
              }}
              className={`group flex h-7 cursor-default items-center gap-2 px-2 ${index === recentAt ? 'bg-hover' : 'hover:bg-hover'}`}
            >
              <span className="w-[80px] flex-none text-[11px] text-faint">{kinds.find((kind) => kind.value === item.kind)?.label}</span>
              <span className="min-w-0 flex-1 truncate">{item.text}</span>
              <button
                type="button"
                title="Remove from the list (Delete)"
                aria-label={`Remove ${item.text} from the list`}
                onMouseDown={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  if (repo !== null) void api.call('forgetSearch', { repo, kind: item.kind, text: item.text });
                }}
                className="invisible flex size-5 flex-none items-center justify-center rounded-[3px] text-faint group-hover:visible hover:text-text"
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
