import { useDeferredValue, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { showCommit } from './CommitList.tsx';
import { commandApplies, registerCommand, runRegistered } from './commands.ts';
import type { RegionProps } from './Page.tsx';
import type { RepoData } from './branch/state.ts';
import { dropLook } from './drop-mark.ts';
import { keepLast } from './kept.ts';
import { filterMemory } from './sidebar/filter.ts';
import { SidebarIcon, type HostMark, type SidebarIconName } from './sidebar/icons.tsx';
import { hostOf } from './refLabels.tsx';
import { applyStash, dropStashes, renameStash, stashMenu } from './stash/actions.tsx';
import { checkoutRef } from './branch/actions.tsx';
import { openSubmodule, submoduleMenu, submodulesMenu } from './submodule/actions.tsx';
import { openRenameRepo } from './RepoTabs.tsx';
import { openGitignoreTemplates, openRepoSettings } from './repo-settings/actions.tsx';
import { openStats } from './stats/actions.tsx';
import { customCommands } from './commands/actions.tsx';
import { GitHubSections } from './github/Sections.tsx';
import { worktreeMenu, worktreesMenu } from './worktree/actions.tsx';
import { defaultView, gearMenu, manyStashesMenu, refCommands, refDrag, rowMenu, toggleHidden, toggleSolo, type DragProps, type MenuContext, type SidebarSettings, type View } from './sidebar/menus.ts';
import { covers, foldable, pathTo, sectionKey, sidebarRows, toggled, type Branch, type Foldable, type RefsData, type Row, type SectionId } from './sidebar/rows.ts';

type Picked = { key: string; ref: string; sha: string };

const latest = new Map<string, RefsData>();
const pickers = new Set<(repo: string, picked: Picked) => void>();

export function resolveRef(refs: RefsData, name: string): Picked | null {
  const stash = /^stash@\{(\d+)\}$/.exec(name);
  if (stash !== null) {
    const found = refs.stashes[Number(stash[1])];
    return found === undefined ? null : { key: `stash:${found.sha}`, ref: name, sha: found.sha };
  }
  const short = name.replace(/^refs\/(heads|tags)\//, '');
  const local = refs.branches.find((branch) => name === `refs/heads/${branch.name}` || (!name.startsWith('refs/') && branch.name === short));
  if (local !== undefined) return { key: `refs/heads/${local.name}`, ref: `refs/heads/${local.name}`, sha: local.sha };
  for (const remote of refs.remotes) {
    const branch = remote.branches.find((item) => name === `refs/remotes/${remote.name}/${item.name}` || name === `${remote.name}/${item.name}`);
    if (branch !== undefined) return { key: `refs/remotes/${remote.name}/${branch.name}`, ref: `refs/remotes/${remote.name}/${branch.name}`, sha: branch.sha };
  }
  const tag = refs.tags.find((item) => name === `refs/tags/${item.name}` || (!name.startsWith('refs/') && item.name === short));
  if (tag !== undefined) return { key: `refs/tags/${tag.name}`, ref: `refs/tags/${tag.name}`, sha: tag.sha };
  const byId = refs.stashes.find((item) => item.sha === name);
  return byId === undefined ? null : { key: `stash:${byId.sha}`, ref: name, sha: byId.sha };
}

export function selectRef(region: RegionProps, name: string): void {
  const repo = region.page.repo;
  const refs = repo === null ? undefined : latest.get(repo);
  const picked = refs === undefined ? null : resolveRef(refs, name);
  if (repo === null || picked === null) return;
  for (const pick of pickers) pick(repo, picked);
  showCommit(region, picked.sha);
}

const baseName = (folder: string): string => folder.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? folder;

function pointOf(row: Row): { sha: string; time: number } | null {
  if (row.type === 'branch') return { sha: row.sha, time: row.time };
  if (row.type === 'tag') return { sha: row.tag.sha, time: row.tag.time };
  if (row.type === 'stash') return { sha: row.stash.sha, time: row.stash.time };
  return null;
}

const changeCountOf = (info: RepoData | null | undefined): number | null => (info == null ? null : info.counts.staged + info.counts.unstaged + info.counts.untracked + info.counts.conflicted);

const pickedLook = 'bg-tint in-data-behind:bg-active';

const viewNames = [
  ['changes', 'Local Changes'],
  ['commits', 'All Commits'],
] as const;

export function ViewSwitch({ api, page, setPage }: RegionProps) {
  const info = api.useData('repo', page.repo);
  const changes = changeCountOf(info);
  if (page.repo === null || info?.bare === true) return null;
  return (
    <div role="tablist" aria-label="Git views" className="flex h-8 flex-none items-stretch border-b border-line px-2">
      {viewNames.map(([view, name]) => (
        <button key={view} type="button" role="tab" tabIndex={-1} aria-selected={page.view === view} onMouseDown={(event) => event.preventDefault()} onClick={() => setPage({ view })} className={`relative truncate px-3 text-base ${page.view === view ? 'font-semibold text-text' : 'text-muted hover:text-text'}`}>
          {name}
          {view === 'changes' && changes !== null && changes > 0 && ` (${changes.toLocaleString('en-US')})`}
          {page.view === view && <span aria-hidden="true" className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-acc" />}
        </button>
      ))}
    </div>
  );
}

export function GitSidebar(region: RegionProps) {
  if (region.page.repo === null) return null;
  return <Sidebar key={region.page.repo} region={region} repo={region.page.repo} />;
}

function Sidebar({ region, repo }: { region: RegionProps; repo: string }) {
  const { api, page } = region;
  const info = keepLast('repo', repo, api.useData('repo', repo));
  const known = keepLast('refs', repo, api.useData('refs', repo));
  const stored = keepLast('view', repo, api.useData('view', repo));
  const refs = stored === undefined ? undefined : known;
  const settings: SidebarSettings = { branchSort: api.useSetting('branchSort'), remoteSort: api.useSetting('remoteBranchSort'), tagSort: api.useSetting('tagSort'), showWorktrees: api.useSetting('showWorktrees') };
  const [local, setLocal] = useState<Partial<View>>({});
  const view: View = { ...defaultView, ...(stored ?? {}), ...local };
  const [filter, setFilterText] = useState(filterMemory.get(repo) ?? '');
  const setFilter = (text: string): void => {
    filterMemory.set(repo, text);
    setFilterText(text);
  };
  const query = useDeferredValue(filter);
  const [showAll, setShowAll] = useState<ReadonlySet<'tags' | 'stashes'>>(new Set());
  const [selected, setSelected] = useState<string[]>([]);
  const anchor = useRef<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const path = info?.path ?? refs?.worktrees.find((worktree) => worktree.path.toLowerCase() === repo.toLowerCase())?.path ?? repo;
  const name = info?.name ?? baseName(refs?.worktrees.find((worktree) => worktree.main)?.path ?? path);
  const tab = api.useData('tabs')?.tabs.find((item) => item.id === repo);

  const rows = useMemo(
    () => (refs == null ? [] : sidebarRows(refs, { open: view.sidebar.open, filter: query, branchSort: settings.branchSort, remoteSort: settings.remoteSort, tagSort: settings.tagSort, pinned: view.pinned, showWorktrees: settings.showWorktrees, showAll, folder: path })),
    [refs, view.sidebar.open, query, settings.branchSort, settings.remoteSort, settings.tagSort, view.pinned, settings.showWorktrees, showAll, path],
  );

  const live = useRef({ view, rows, selected, refs });
  live.current = { view, rows, selected, refs };

  const inFlight = useRef(new Map<string, number>());
  const latestStored = useRef(stored);
  latestStored.current = stored;
  const dropLocal = (done: (key: keyof View, value: unknown) => boolean): void =>
    setLocal((old) => {
      const kept = Object.entries(old).filter(([key, value]) => (inFlight.current.get(key) ?? 0) > 0 || !done(key as keyof View, value));
      return kept.length === Object.keys(old).length ? old : Object.fromEntries(kept);
    });
  useEffect(() => dropLocal(() => true), [stored]);

  const patchView = (patch: Partial<View>): void => {
    live.current.view = { ...live.current.view, ...patch };
    setLocal((old) => ({ ...old, ...patch }));
    const count = (by: number): void => {
      for (const key of Object.keys(patch)) inFlight.current.set(key, (inFlight.current.get(key) ?? 0) + by);
    };
    count(1);
    const settle = (): void => {
      count(-1);
      dropLocal((key, value) => JSON.stringify(latestStored.current?.[key]) === JSON.stringify(value));
    };
    api.call('setView', { repo, patch }).then(settle, settle);
  };
  const patchSidebar = (part: Partial<View['sidebar']>): void => patchView({ sidebar: { ...live.current.view.sidebar, ...part } });

  const openWorktree = async (folder: string): Promise<void> => {
    const result = await api.call('openRepo', { path: folder, activate: true });
    if ('error' in result) api.notice(result.error);
    else region.setPage({ repo: result.repo, name: baseName(folder), view: 'commits', commit: null, commits: [] });
  };

  const context: MenuContext = { api, repo, path, view, patchView, openWorktree: (folder) => void openWorktree(folder), region, selected: () => live.current.selected, select: setSelected, sorts: { branchSort: settings.branchSort, tagSort: settings.tagSort } };

  useEffect(() => {
    if (refs != null) latest.set(repo, refs);
  }, [repo, refs]);

  useEffect(() => {
    const key = selected[selected.length - 1];
    if (key === undefined || root.current === null) return;
    const element = [...root.current.querySelectorAll<HTMLElement>('[data-key]')].find((item) => item.dataset.key === key);
    element?.scrollIntoView?.({ block: 'nearest' });
  }, [selected]);

  const show = (sha: string): void => showCommit(region, sha);

  const toggle = (row: Foldable): void => patchSidebar({ open: toggled(live.current.view.sidebar.open, row) });

  const showPicked = (keys: readonly string[], row: Row): void => {
    const points = keys.flatMap((key) => {
      const item = live.current.rows.find((entry) => entry.key === key);
      const point = item === undefined ? null : pointOf(item);
      return point === null ? [] : [point];
    });
    const [one, two] = points;
    if (points.length === 2 && one !== undefined && two !== undefined) {
      const [older, newer] = one.time <= two.time ? [one, two] : [two, one];
      region.setPage({ view: 'commits', commit: newer.sha, commits: [older.sha, newer.sha] });
      return;
    }
    const point = keys.includes(row.key) ? pointOf(row) : (points.at(-1) ?? null);
    if (point !== null) show(point.sha);
  };

  const activate = (row: Row, mode: 'one' | 'toggle' | 'range' = 'one'): void => {
    if (row.type === 'section' || row.type === 'folder') {
      setSelected([row.key]);
      anchor.current = row.key;
      toggle(row);
      return;
    }
    if (row.type === 'more') {
      setShowAll((old) => new Set([...old, row.section]));
      return;
    }
    const point = pointOf(row);
    const picked = live.current.selected.filter((key) => {
      const item = live.current.rows.find((entry) => entry.key === key);
      return item !== undefined && pointOf(item) !== null;
    });
    if (mode === 'toggle' && point !== null) {
      const next = picked.includes(row.key) ? picked.filter((key) => key !== row.key) : [...picked, row.key];
      anchor.current = row.key;
      setSelected(next);
      showPicked(next, row);
      return;
    }
    const list = live.current.rows;
    const from = list.findIndex((item) => item.key === (anchor.current ?? picked[0]));
    const to = list.indexOf(row);
    if (mode === 'range' && point !== null && from !== -1 && to !== -1) {
      const keys = list.slice(Math.min(from, to), Math.max(from, to) + 1).flatMap((item) => (pointOf(item) === null || item.key === row.key ? [] : [item.key]));
      const next = [...keys, row.key];
      setSelected(next);
      showPicked(next, row);
      return;
    }
    anchor.current = row.key;
    setSelected([row.key]);
    if (point !== null) show(point.sha);
  };

  const act = (row: Row): void => {
    if (row.type === 'worktree') {
      if (!row.here && !row.worktree.missing) void openWorktree(row.worktree.path);
    } else if (row.type === 'stash') applyStash(region, row.stash.sha);
    else if (row.type === 'branch') void checkoutRef(region, row.ref, row.ref.startsWith('refs/remotes/') ? 'remote' : 'local');
    else if (row.type === 'tag') void checkoutRef(region, row.ref, 'tag');
    else if (row.type === 'submodule') void openSubmodule(region, row.submodule.path);
  };

  const region$ = (): HTMLElement | null => root.current?.closest<HTMLElement>('[data-git-region]') ?? null;
  const inSidebar = (): boolean => {
    const element = document.activeElement;
    return element !== null && region$()?.contains(element) === true;
  };
  const onList = (): boolean => inSidebar() && !(document.activeElement instanceof HTMLInputElement);
  const current = (): Row | undefined => live.current.rows.find((row) => row.key === live.current.selected[live.current.selected.length - 1]);

  const step = (by: number): void => {
    const list = live.current.rows;
    const at = list.findIndex((row) => row.key === live.current.selected[live.current.selected.length - 1]);
    const next = list[Math.min(list.length - 1, Math.max(0, at === -1 && by > 0 ? 0 : at + by))];
    if (next === undefined) return;
    anchor.current = next.key;
    setSelected([next.key]);
    const point = pointOf(next);
    if (point !== null) show(point.sha);
  };

  useEffect(() => {
    const parentOf = (row: Row): Row | undefined => {
      const list = live.current.rows;
      const at = list.indexOf(row);
      for (let index = at - 1; index >= 0; index--) {
        const item = list[index];
        if (item === undefined) continue;
        if (item.type === 'section') return item;
        if ('depth' in item && 'depth' in row && item.depth < row.depth) return item;
      }
      return undefined;
    };
    const stashesPicked = (): string[] => live.current.rows.flatMap((row) => (row.type === 'stash' && live.current.selected.includes(row.key) ? [row.stash.sha] : []));
    const offs = [
      registerCommand('rename', {
        when: () => onList() && current()?.type === 'stash',
        run: () => {
          const row = current();
          if (row?.type === 'stash') renameStash(region, row.stash.sha);
        },
      }),
      registerCommand('delete', { when: () => onList() && stashesPicked().length > 0, run: () => dropStashes(region, stashesPicked()) }),
      ...refCommands(context, onList),
      registerCommand('collapse', {
        when: () => onList() && current() !== undefined,
        run: () => {
          const row = current();
          if (row === undefined) return;
          if (foldable(row) && row.open) toggle(row);
          else {
            const parent = parentOf(row);
            if (parent !== undefined) setSelected([parent.key]);
          }
        },
      }),
      registerCommand('expand', {
        when: () => onList() && current() !== undefined,
        run: () => {
          const row = current();
          if (row === undefined) return;
          if (foldable(row) && !row.open) toggle(row);
          else step(1);
        },
      }),
      registerCommand('find', {
        when: inSidebar,
        run: () => {
          field.current?.focus();
          field.current?.select();
        },
      }),
    ];
    const element = region$();
    const onKey = (event: KeyboardEvent): void => {
      if (event.target instanceof HTMLInputElement || event.ctrlKey || event.altKey || event.metaKey) return;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End' || event.key === 'PageDown' || event.key === 'PageUp') {
        event.preventDefault();
        const visible = Math.max(1, Math.floor((root.current?.querySelector('[role="tree"]')?.clientHeight ?? 0) / 22) - 1);
        if (event.key === 'Home') step(-Infinity);
        else if (event.key === 'End') step(Infinity);
        else if (event.key === 'PageDown') step(visible);
        else if (event.key === 'PageUp') step(-visible);
        else step(event.key === 'ArrowDown' ? 1 : -1);
      } else if (event.key === 'Enter') {
        const row = current();
        if (row === undefined) return;
        event.preventDefault();
        if (row.type === 'section' || row.type === 'folder' || row.type === 'more') activate(row);
        else act(row);
      }
    };
    element?.addEventListener('keydown', onKey);
    const pick = (target: string, picked: Picked): void => {
      if (target !== repo) return;
      const data = live.current.refs;
      const section: SectionId = picked.ref.startsWith('refs/tags/') ? 'tags' : picked.ref.startsWith('refs/remotes/') ? 'remotes' : picked.key.startsWith('stash:') ? 'stashes' : 'branches';
      const open = live.current.view.sidebar.open;
      const next = [...new Set([...open.filter((key) => key !== `!${sectionKey(section)}`), ...(data == null ? [] : pathTo(picked.ref, data))])];
      if (next.length !== open.length || next.some((key) => !open.includes(key))) patchSidebar({ open: next });
      if (picked.ref.startsWith('refs/tags/')) setShowAll((old) => new Set([...old, 'tags']));
      if (picked.key.startsWith('stash:')) setShowAll((old) => new Set([...old, 'stashes']));
      setSelected([picked.key]);
    };
    pickers.add(pick);
    return () => {
      for (const off of offs) off();
      element?.removeEventListener('keydown', onKey);
      pickers.delete(pick);
    };
  });

  const log = stored?.log ?? view.log;
  const branchFilter = log.activeBranch;
  const searchCommits = (): void => {
    if (page.view !== 'commits') region.setPage({ view: 'commits' });
    let tries = 30;
    const open = (): void => {
      const main = root.current?.closest('[data-testid="git-page"]')?.querySelector<HTMLElement>('[data-git-region="Main view"]');
      if (main?.querySelector('[aria-label="Commit list"]') == null) {
        if (--tries > 0) requestAnimationFrame(open);
        return;
      }
      main.focus();
      if (commandApplies('find')) void runRegistered('find');
    };
    requestAnimationFrame(open);
  };

  const changes = changeCountOf(info);
  const menuAt = (event: MouseEvent): { x: number; y: number } => ({ x: event.clientX, y: event.clientY });

  return (
    <div ref={root} className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-9 flex-none items-center gap-2 pr-1.5 pl-3">
        <span title={path} className="min-w-0 flex-1 truncate font-semibold text-text">
          {name}
        </span>
        <button
          type="button"
          tabIndex={-1}
          aria-label="Git sidebar options"
          title="Git sidebar options"
          onClick={(event) =>
            api.openMenu({
              label: 'Git sidebar options',
              at: menuAt(event),
              groups: [
                [{ id: 'rename-repo', label: 'Rename Repository…', run: () => openRenameRepo(api, { id: repo, name: tab?.name ?? name, path }) }],
                [{ id: 'copy-path', label: 'Copy Repository Path', run: () => api.copy(path) }],
                [{ id: 'repo-settings', label: 'Settings for This Repository…', run: () => openRepoSettings(region) }],
                ...gearMenu(context, settings),
                [
                  { id: 'stats', label: 'Repository Statistics…', run: () => openStats(region) },
                  { id: 'gitignore', label: '.gitignore Templates…', run: () => openGitignoreTemplates(region) },
                ],
                Object.values(customCommands(region, { kind: 'repo' })).flat(),
              ],
            })
          }
          className="grid size-6 flex-none place-items-center rounded-[3px] text-faint hover:bg-hover hover:text-text"
        >
          <SidebarIcon name="gear" />
        </button>
      </div>
      <div className="flex flex-none flex-col gap-0.5 px-1.5 pb-2">
        {info?.bare !== true && (
          <NavRow icon="changes" label="Local Changes" active={page.view === 'changes'} onClick={() => region.setPage({ view: 'changes' })}>
            {changes !== null && changes > 0 && <span className="flex-none">({changes.toLocaleString('en-US')})</span>}
          </NavRow>
        )}
        <NavRow
          icon="commits"
          label="All Commits"
          active={page.view === 'commits'}
          onClick={() => {
            const head = info?.head.sha ?? null;
            if (page.view === 'commits' && head !== null) show(head);
            else region.setPage({ view: 'commits' });
            root.current?.closest('[data-testid="git-page"]')?.querySelector<HTMLElement>('[data-git-region="Main view"]')?.focus();
          }}
        />
      </div>
      <div className="flex h-8 flex-none items-center justify-center gap-5 border-t border-line">
        <button
          type="button"
          tabIndex={-1}
          aria-label={branchFilter ? 'Stop the filter by the current branch' : 'Filter by the current branch'}
          aria-pressed={branchFilter}
          title={branchFilter ? 'Stop the filter by the current branch (Ctrl+Shift+A)' : 'Filter by the current branch (Ctrl+Shift+A)'}
          onClick={() => patchView({ log: { ...log, activeBranch: !branchFilter } })}
          className={`grid size-6 place-items-center rounded-[3px] hover:bg-hover ${branchFilter ? 'text-acc' : 'text-faint hover:text-text'}`}
        >
          <SidebarIcon name="branch" className="size-4" />
        </button>
        <button type="button" tabIndex={-1} aria-label="Search the commits" title="Search the commits (Ctrl+F in the commit list)" onClick={searchCommits} className="grid size-6 place-items-center rounded-[3px] text-muted hover:bg-hover hover:text-text">
          <SidebarIcon name="search" className="size-4" />
        </button>
      </div>
      <div className="relative flex-none px-1.5 pb-1.5">
        <span className="pointer-events-none absolute top-0 left-4 flex h-7 items-center text-faint">
          <SidebarIcon name="search" />
        </span>
        <input
          ref={field}
          type="text"
          aria-label="Filter the refs"
          data-keeps-esc={filter === '' ? undefined : ''}
          placeholder="Filter"
          spellCheck={false}
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && filter !== '') {
              event.preventDefault();
              event.stopPropagation();
              setFilter('');
            } else if (event.key === 'ArrowDown') {
              event.preventDefault();
              region$()?.focus();
              step(1);
            }
          }}
          className="field h-7 w-full pl-7 text-base"
        />
      </div>
      {refs === undefined ? (
        <api.Wait text="Reading the refs…" className="px-3 py-2" />
      ) : refs === null ? (
        <p className="px-3 py-2 text-faint">The refs could not be read.</p>
      ) : (
        <div role="tree" aria-label="Refs" aria-multiselectable="true" data-behind={page.view === 'changes' || undefined} className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2 text-base">
          {rows.length === 0 && query !== '' && <p className="px-2 py-2 text-faint">No ref matches the filter.</p>}
          {rows.map((row) => (
            <RowView
              key={row.key}
              row={row}
              host={row.type === 'folder' && row.remote ? hostOf(refs.remotes.find((remote) => remote.name === row.name)?.url ?? '') : undefined}
              view={view}
              selected={selected.includes(row.key)}
              onClick={(event) => activate(row, event.shiftKey ? 'range' : event.ctrlKey || event.metaKey ? 'toggle' : 'one')}
              onFold={() => {
                if (foldable(row)) toggle(row);
              }}
              onDoubleClick={() => act(row)}
              onMenu={(event) => {
                const main = refs?.worktrees.find((worktree) => worktree.main && !worktree.missing)?.path ?? null;
                const stashes = row.type === 'stash' && selected.includes(row.key) ? rows.flatMap((item) => (item.type === 'stash' && selected.includes(item.key) ? [item.stash.sha] : [])) : [];
                const extra =
                  stashes.length > 1
                    ? manyStashesMenu(region, stashes)
                    : row.type === 'stash'
                    ? stashMenu(region, row.stash.sha)
                    : row.type === 'submodule'
                      ? submoduleMenu(region, row.submodule.path)
                      : row.type === 'worktree'
                        ? worktreeMenu(region, row.worktree, row.here, main)
                        : row.type === 'section' && row.id === 'worktrees' && refs != null
                          ? worktreesMenu(region, refs)
                          : row.type === 'section' && row.id === 'submodules'
                            ? submodulesMenu(region)
                            : [];
                const groups = stashes.length > 1 ? extra : row.type === 'stash' ? [...extra, ...rowMenu(context, row)] : [...rowMenu(context, row), ...extra];
                if (groups.length === 0) return;
                event.preventDefault();
                if (!selected.includes(row.key)) setSelected([row.key]);
                api.openMenu({ label: 'Ref menu', at: menuAt(event), groups });
              }}
              onHide={(pattern) => toggleHidden(context, pattern)}
              onSolo={(pattern) => toggleSolo(context, pattern)}
              drag={refDrag(context, row)}
            />
          ))}
          <GitHubSections {...region} />
        </div>
      )}
    </div>
  );
}

function NavRow({ icon, label, active, onClick, children }: { icon: SidebarIconName; label: string; active: boolean; onClick(): void; children?: ReactNode }) {
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-current={active ? 'page' : undefined}
      onClick={onClick}
      className={`flex h-7 items-center gap-2 rounded-[3px] border px-2 text-left text-text ${active ? 'edge shadow-[var(--glow-row)]' : 'border-transparent hover:bg-hover'}`}
    >
      <SidebarIcon name={icon} />
      <span className="flex min-w-0 flex-1 gap-1">
        <span className="min-w-0 truncate">{label}</span>
        {children}
      </span>
    </button>
  );
}

const submoduleLabel = { ok: '', changed: 'changed', off: 'not initialized', conflict: 'conflict' } as const;

type RowViewProps = {
  row: Row;
  host?: HostMark | undefined;
  view: View;
  selected: boolean;
  onClick(event: MouseEvent): void;
  onDoubleClick(): void;
  onMenu(event: MouseEvent): void;
  onHide(pattern: string): void;
  onSolo(pattern: string): void;
  onFold(): void;
  drag?: DragProps;
};

function GraphMarks({ pattern, view, onHide, onSolo }: { pattern: string; view: View; onHide(pattern: string): void; onSolo(pattern: string): void }) {
  const hidden = view.hidden.includes(pattern);
  const solo = view.solo.includes(pattern);
  const stop = (event: MouseEvent): void => event.stopPropagation();
  return (
    <>
      <button
        type="button"
        tabIndex={-1}
        aria-label={hidden ? 'Show in the graph' : 'Hide in the graph'}
        aria-pressed={hidden}
        title={hidden ? 'Show in the graph' : 'Hide in the graph'}
        onClick={(event) => {
          stop(event);
          onHide(pattern);
        }}
        onDoubleClick={stop}
        className={`size-5 flex-none place-items-center rounded-[3px] hover:bg-hover hover:text-text ${hidden ? 'grid text-acc' : 'hidden text-faint group-hover:grid'}`}
      >
        <SidebarIcon name={hidden ? 'eye-off' : 'eye'} className="size-3" />
      </button>
      <button
        type="button"
        tabIndex={-1}
        aria-label={solo ? 'Stop the filter' : 'Show only its commits'}
        aria-pressed={solo}
        title={solo ? 'Stop the filter' : 'Show only its commits'}
        onClick={(event) => {
          stop(event);
          onSolo(pattern);
        }}
        onDoubleClick={stop}
        className={`size-5 flex-none place-items-center rounded-[3px] hover:bg-hover hover:text-text ${solo ? 'grid text-acc' : 'hidden text-faint group-hover:grid'}`}
      >
        <SidebarIcon name="filter" className="size-3" />
      </button>
    </>
  );
}

export function branchIcon(branch: Branch | null): { icon: SidebarIconName; className: string; state: string } {
  if (branch === null) return { icon: 'branch', className: 'text-muted', state: 'Remote branch' };
  if (branch.head) return { icon: 'check', className: 'text-text [stroke-width:2]', state: 'Current branch' };
  if (branch.worktree !== null) return { icon: 'folder', className: 'text-muted', state: `Checked out in ${branch.worktree}` };
  if (branch.upstream === null) return { icon: 'branch', className: 'text-faint', state: 'Local branch with no upstream' };
  if (branch.gone) return { icon: 'branch-gone', className: 'text-faint', state: `Upstream ${branch.upstream} is gone` };
  return { icon: 'branch', className: 'text-muted', state: `Tracks ${branch.upstream}` };
}

function RowView({ row, host, view, selected, onClick, onDoubleClick, onMenu, onHide, onSolo, onFold, drag }: RowViewProps) {
  if (row.type === 'section') {
    return (
      <div
        {...drag}
        role="treeitem"
        aria-expanded={row.open}
        aria-selected={selected}
        data-key={row.key}
        onClick={onClick}
        onContextMenu={onMenu}
        className={`flex h-[22px] cursor-default items-center gap-1 rounded-[3px] pl-[3px] font-bold text-text select-none ${dropLook} ${selected ? pickedLook : ''}`}
      >
        <span className={`flex w-3 flex-none justify-center text-faint ${row.open ? '' : '-rotate-90'}`}>
          <SidebarIcon name="down" className="size-3" />
        </span>
        <span className="min-w-0 flex-1 truncate">{row.title}</span>
      </div>
    );
  }
  if (row.type === 'more') {
    return (
      <div role="treeitem" aria-selected={selected} data-key={row.key} onClick={onClick} style={{ paddingLeft: 46 }} className="flex h-[22px] cursor-default items-center text-text select-none hover:underline">
        Show all {row.section} ({row.count})
      </div>
    );
  }
  const depth = 'depth' in row ? row.depth : 0;
  const hiddenBy = (ref: string): boolean => covers(view.hidden, ref);
  let icon: SidebarIconName = 'branch';
  let label: ReactNode = null;
  let title: string | undefined;
  let tail: ReactNode = null;
  let dim = false;
  let strong = false;
  let pattern: string | null = null;
  let iconClass = '';
  switch (row.type) {
    case 'folder':
      icon = row.remote ? (host ?? 'remote') : 'folder';
      iconClass = row.remote ? 'text-faint' : '';
      label = row.name;
      pattern = row.pattern;
      dim = hiddenBy(row.pattern.slice(0, -1));
      strong = !row.open && row.current;
      title = row.current ? `${row.name}\nIt holds the current branch.` : undefined;
      break;
    case 'branch': {
      const branch = row.branch;
      const look = branchIcon(branch);
      strong = branch?.head === true;
      icon = look.icon;
      iconClass = look.className;
      label = row.key.startsWith('pin:') ? row.label : row.name;
      title = row.label;
      pattern = row.ref;
      dim = hiddenBy(row.ref);
      if (branch !== null) {
        title = [row.label, look.state, branch.upstream === null || look.state.includes(branch.upstream) ? null : `Upstream: ${branch.upstream}${branch.gone ? ' (gone)' : ''}`].filter((line) => line !== null).join('\n');
        tail = (
          <>
            {branch.gone && branch.head && (
              <span title="The upstream branch is gone" aria-label="The upstream branch is gone" className="flex-none text-red">
                <SidebarIcon name="warning" className="size-3" />
              </span>
            )}
            {(branch.ahead > 0 || branch.behind > 0) && (
              <span className="flex-none" title={`${branch.ahead} ahead, ${branch.behind} behind ${branch.upstream ?? ''}`}>
                {branch.ahead > 0 && `${branch.ahead}↑`}
                {branch.ahead > 0 && branch.behind > 0 && ' '}
                {branch.behind > 0 && `${branch.behind}↓`}
              </span>
            )}
          </>
        );
      }
      if (view.pinned.includes(row.ref) && !row.key.startsWith('pin:')) {
        tail = (
          <>
            <span title="Pinned" className="flex-none text-faint">
              <SidebarIcon name="pin" className="size-3" />
            </span>
            {tail}
          </>
        );
      }
      break;
    }
    case 'tag':
      icon = 'tag';
      label = row.tag.name;
      title = row.tag.subject === null ? row.tag.name : `${row.tag.name}\n${row.tag.subject}`;
      break;
    case 'stash':
      icon = 'stash';
      label = row.stash.message.replace(/^On [^:]+: /, '');
      title = `stash@{${row.stash.index}}: ${row.stash.message}`;
      break;
    case 'worktree':
      icon = 'folder';
      strong = row.here;
      dim = row.worktree.missing;
      label = baseName(row.worktree.path);
      title = `${row.worktree.path}${row.worktree.branch == null ? '' : `\n${row.worktree.branch}`}${row.worktree.missing ? '\nThe folder is gone' : ''}${row.worktree.locked == null ? '' : `\nLocked${row.worktree.locked === '' ? '' : `: ${row.worktree.locked}`}`}`;
      tail = (
        <>
          {!row.worktree.missing && (
            <span className="min-w-0 shrink-[100000] truncate text-sm text-faint">
              {row.worktree.branch ?? 'detached'}
              {row.worktree.sha !== null && <span className="ml-1.5 font-mono">{row.worktree.sha.slice(0, 7)}</span>}
            </span>
          )}
          {(row.worktree.missing || row.worktree.locked != null) && <span className="flex-none text-faint">{row.worktree.missing ? 'missing' : 'locked'}</span>}
        </>
      );
      break;
    case 'submodule':
      icon = 'submodule';
      label = row.submodule.path;
      dim = row.submodule.state === 'off';
      tail = row.submodule.state === 'ok' ? null : <span className={`flex-none ${row.submodule.state === 'conflict' ? 'text-red' : 'text-faint'}`}>{submoduleLabel[row.submodule.state]}</span>;
      break;
  }
  const open = row.type === 'folder' || row.type === 'worktree' ? row.open : undefined;
  return (
    <div
      {...drag}
      role="treeitem"
      aria-selected={selected}
      aria-expanded={open}
      data-key={row.key}
      title={title}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      onContextMenu={onMenu}
      style={{ paddingLeft: 12 + depth * 10 }}
      className={`group flex h-[22px] cursor-default items-center gap-1 rounded-[3px] pr-1 select-none ${dropLook} ${selected ? pickedLook : 'hover:bg-hover'} ${dim ? 'text-faint' : 'text-text'}`}
    >
      <span
        onClick={
          row.type === 'worktree' && open !== undefined
            ? (event) => {
                event.stopPropagation();
                onFold();
              }
            : undefined
        }
        className={`flex w-3 flex-none justify-center text-faint ${open === undefined ? 'invisible' : open ? '' : '-rotate-90'}`}
      >
        <SidebarIcon name="down" className="size-3" />
      </span>
      <span className={`flex-none ${iconClass || 'text-muted'}`}>
        <SidebarIcon name={icon} />
      </span>
      <span className={`min-w-0 flex-1 basis-auto truncate ${strong ? 'font-bold' : ''}`}>{label}</span>
      {tail}
      {pattern !== null && <GraphMarks pattern={pattern} view={view} onHide={onHide} onSolo={onSolo} />}
    </div>
  );
}
