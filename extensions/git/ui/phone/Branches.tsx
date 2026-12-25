import { useMemo, useRef, useState, type ReactNode } from 'react';
import type { MenuEntry } from '@harness/extension-api';
import type { RegionProps } from '../Page.tsx';
import { openNewBranch } from '../branch/actions.tsx';
import { showCommit } from '../CommitList.tsx';
import { waitTexts } from '../dialog/texts.ts';
import { branchIcon, resolveRef } from '../GitSidebar.tsx';
import { keepLast } from '../kept.ts';
import { hostOf } from '../refLabels.tsx';
import { checkoutRef } from '../branch/actions.tsx';
import { createPullRequest } from '../remote/actions.tsx';
import { enterRepo } from '../RepoTabs.tsx';
import { filterMemory } from '../sidebar/filter.ts';
import { SidebarIcon, type SidebarIconName } from '../sidebar/icons.tsx';
import { gearMenu, rowMenu, toggleSolo, type MenuContext } from '../sidebar/menus.ts';
import { covers, foldable, sidebarRows, toggled, type Row } from '../sidebar/rows.ts';
import { stashMenu } from '../stash/actions.tsx';
import { submoduleMenu, submodulesMenu } from '../submodule/actions.tsx';
import { worktreeMenu, worktreesMenu } from '../worktree/actions.tsx';
import { flipSection, openKeys, phoneRows, useClosedSections } from './branch-rows.ts';
import { shortTime } from './CommitRow.tsx';
import { chosenFirst } from './menus.ts';
import { Glyph, ListHead, menuAt, openItem, openRows, RowButton, Rows, Scroll, under } from './parts.tsx';
import { push, useTapAgain, useTop } from './stack.ts';
import { useRepoView } from './view.ts';

type GitHubItem = { number: number; title: string; author: string; url: string; branch?: string; state?: string };

type Line = { kind: 'row'; row: Row } | { kind: 'hub'; id: 'pulls' | 'issues'; count: number; open: boolean } | { kind: 'item'; id: 'pulls' | 'issues'; item: GitHubItem } | { kind: 'note'; id: string; text: string };

const headHeight = 44;
const lineHeight = 48;
const twoLines = 56;

const baseName = (folder: string): string => folder.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? folder;

const localFirst = ['checkout', 'checkout-sync', 'commits', 'merge', 'rebase', 'pull', 'push', 'rename', 'delete'];
const headFirst = ['commits', 'pull', 'push', 'pull-request', 'new-branch', 'rename'];
const remoteFirst = ['checkout', 'commits', 'merge', 'rebase', 'new-branch', 'pull-request', 'delete'];
const tagFirst = ['checkout', 'commits', 'details', 'push', 'merge', 'new-branch', 'delete'];

const phoneNames: Readonly<Record<string, string>> = { open: 'Open This Worktree', 'submodule-open': 'Open This Submodule' };

const renamed = (groups: MenuEntry[][]): MenuEntry[][] => groups.map((group) => group.map((entry) => ({ ...entry, label: phoneNames[entry.id] ?? entry.label })));

const submoduleLabel = { ok: '', changed: 'changed', off: 'not initialized', conflict: 'conflict' } as const;

function RefLine({ icon, iconClass = 'text-muted', name, second, tail, depth = 0, strong = false, dim = false, open, onOpen, onMenu }: { icon: SidebarIconName; iconClass?: string; name: string; second?: string | undefined; tail?: ReactNode; depth?: number; strong?: boolean; dim?: boolean; open?: boolean | undefined; onOpen(event: React.MouseEvent<HTMLButtonElement>): void; onMenu(at: { x: number; y: number }): void }) {
  return (
    <button
      type="button"
      data-testid="phone-ref"
      aria-expanded={open}
      onClick={onOpen}
      onContextMenu={(event) => {
        event.preventDefault();
        onMenu(menuAt(event));
      }}
      style={{ paddingLeft: 12 + Math.min(depth, 5) * 16 }}
      className="flex h-full w-full items-center gap-3 border-b border-line pr-3 text-left active:bg-hover"
    >
      <SidebarIcon name={icon} className={`size-4.5 flex-none ${iconClass}`} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={`truncate text-md ${dim ? 'text-faint' : 'text-text'} ${strong ? 'font-semibold' : ''}`}>{name}</span>
        {second !== undefined && second !== '' && <span className="truncate text-sm text-faint">{second}</span>}
      </span>
      {tail !== undefined && <span className="flex flex-none items-center gap-2 text-sm text-muted tabular-nums">{tail}</span>}
      {open !== undefined && <Glyph name="down" className={`size-4 text-faint ${open ? '' : '-rotate-90'}`} />}
    </button>
  );
}

export function Branches(region: RegionProps) {
  const { api, page, setPage } = region;
  const repo = page.repo ?? '';
  const shown = useTop();
  const area = useRef<HTMLDivElement>(null);
  const { ready, view, patch } = useRepoView(api, repo);
  const known = keepLast('refs', page.repo, api.useData('refs', page.repo));
  const refs = ready ? known : undefined;
  const info = keepLast('repo', page.repo, api.useData('repo', page.repo));
  const github = api.useData('github', page.repo ?? 'none');
  const sorts = { branchSort: api.useSetting('branchSort'), remoteSort: api.useSetting('remoteBranchSort'), tagSort: api.useSetting('tagSort'), showWorktrees: api.useSetting('showWorktrees') };
  const [filter, setFilterText] = useState(filterMemory.get(repo) ?? '');
  const [showAll, setShowAll] = useState<ReadonlySet<'tags' | 'stashes'>>(new Set());
  const [hubs, setHubs] = useState<ReadonlySet<'pulls' | 'issues'>>(new Set(['pulls']));
  const setFilter = (text: string): void => {
    filterMemory.set(repo, text);
    setFilterText(text);
  };
  useTapAgain(() => {
    if (area.current !== null) area.current.scrollTop = 0;
  });
  const path = info?.path ?? repo;
  const shut = useClosedSections();
  const rows = useMemo(
    () => (refs == null ? [] : phoneRows(sidebarRows(refs, { open: openKeys(view.sidebar.open, shut), filter, branchSort: sorts.branchSort, remoteSort: sorts.remoteSort, tagSort: sorts.tagSort, pinned: view.pinned, showWorktrees: sorts.showWorktrees, showAll, folder: path }), filter.trim() === '' ? refs.branches.find((branch) => branch.head) : undefined)),
    [refs, view.sidebar.open, shut, filter, sorts.branchSort, sorts.remoteSort, sorts.tagSort, view.pinned, sorts.showWorktrees, showAll, path],
  );
  const words = filter.trim().toLowerCase();
  const lines: Line[] = rows.map((row) => ({ kind: 'row', row }));
  if (github != null && github.on) {
    for (const id of ['pulls', 'issues'] as const) {
      const items: GitHubItem[] = github[id].filter((item) => words === '' || `#${item.number} ${item.title}`.toLowerCase().includes(words));
      if (words !== '' && items.length === 0) continue;
      const open = words !== '' || hubs.has(id);
      lines.push({ kind: 'hub', id, count: github[id].length, open });
      if (open && items.length === 0) lines.push({ kind: 'note', id: `none-${id}`, text: id === 'pulls' ? 'No open pull request.' : 'No open issue.' });
      if (open) for (const item of items) lines.push({ kind: 'item', id, item });
    }
  } else if (github != null && github.off !== null && words === '') lines.push({ kind: 'note', id: 'github-off', text: github.off });

  const openWorktree = async (folder: string): Promise<void> => {
    const result = await api.call('openRepo', { path: folder, activate: true }).catch((error: unknown) => ({ error: error instanceof Error ? error.message : String(error) }));
    if ('error' in result) api.notice(result.error);
    else enterRepo(region, { id: result.repo, name: baseName(folder), dirty: result.dirty ?? true });
  };
  const context: MenuContext = { api, repo, path, view, patchView: patch, openWorktree: (folder) => void openWorktree(folder), region, sorts: { branchSort: sorts.branchSort, tagSort: sorts.tagSort } };

  const commitsEntry = (ref: string): MenuEntry => {
    const only = view.solo.includes(ref);
    return {
      id: 'commits',
      label: only ? 'Stop the Filter in History' : 'Show Its Commits',
      run: () => {
        if (only) return toggleSolo(context, ref);
        patch({ solo: [ref], hidden: view.hidden.filter((item) => item !== ref), log: { ...view.log, activeBranch: false } });
        setPage({ view: 'commits' });
      },
    };
  };
  const openGroups = (name: string, groups: MenuEntry[][], at: { x: number; y: number }): void => openItem(api, name, groups, at);
  const menuOf = (row: Row, at: { x: number; y: number }): void => {
    const main = refs?.worktrees.find((worktree) => worktree.main && !worktree.missing)?.path ?? null;
    if (row.type === 'branch' || row.type === 'tag') {
      const head = row.type === 'branch' && row.branch?.head === true;
      const groups = rowMenu(context, row).map((group) => group.filter((entry) => entry.id !== 'solo' && !(head && entry.off !== undefined)));
      const first = row.type === 'tag' ? tagFirst : row.branch === null ? remoteFirst : head ? headFirst : localFirst;
      openGroups(row.type === 'tag' ? row.tag.name : row.label, chosenFirst([[commitsEntry(row.ref)], ...groups], [first]), at);
    } else if (row.type === 'stash') openGroups(row.stash.message, [...stashMenu(region, row.stash.sha), ...rowMenu(context, row)], at);
    else if (row.type === 'submodule') openGroups(row.submodule.path, renamed([...rowMenu(context, row), ...submoduleMenu(region, row.submodule.path)]), at);
    else if (row.type === 'worktree') openGroups(baseName(row.worktree.path), renamed([...rowMenu(context, row), ...worktreeMenu(region, row.worktree, row.here, main)]).map((group) => group.filter((entry) => entry.id !== 'explorer' || api.opensPaths())), at);
    else if (row.type === 'section') openGroups(row.title, [...rowMenu(context, row), ...(row.id === 'worktrees' && refs != null ? worktreesMenu(region, refs) : row.id === 'submodules' ? submodulesMenu(region) : [])], at);
    else if (row.type === 'folder') openGroups(row.name, rowMenu(context, row), at);
  };
  const act = (row: Row, at: { x: number; y: number }): void => {
    if (row.type === 'section') flipSection(row.id);
    else if (foldable(row) && row.type !== 'worktree') patch({ sidebar: { ...view.sidebar, open: toggled(view.sidebar.open, row) } });
    else if (row.type === 'more') setShowAll(new Set([...showAll, row.section]));
    else if (row.type === 'stash') push({ kind: 'commit', target: { kind: 'commit', sha: row.stash.sha, stash: true } });
    else menuOf(row, at);
  };
  const pullMenu = (item: GitHubItem, at: { x: number; y: number }): void => {
    const { branch } = item;
    const found = branch === undefined || refs == null ? null : (resolveRef(refs, branch) ?? refs.remotes.flatMap((remote) => resolveRef(refs, `${remote.name}/${branch}`) ?? [])[0] ?? null);
    const off = found === null ? { off: 'The branch is not in this repository. Fetch first.' } : {};
    openRows(
      api,
      `#${item.number} ${item.title}`,
      [
        [
          { id: 'checkout', label: `Check Out ${branch ?? 'the Branch'}`, ...off, run: () => (found === null ? undefined : checkoutRef(region, found.ref, found.ref.startsWith('refs/remotes/') ? 'remote' : 'local')) },
          { id: 'show', label: 'Show the Last Commit', ...off, run: () => (found === null ? undefined : showCommit(region, found.sha)) },
        ],
        [
          { id: 'browser', label: 'Open in the Browser', run: () => void window.open(item.url, '_blank') },
          { id: 'copy', label: 'Copy the Link', run: () => api.copy(item.url) },
        ],
      ],
      at,
    );
  };

  const sectionButton = (row: Extract<Row, { type: 'section' }>): ReactNode => {
    if (row.id === 'pinned') return null;
    const label = { branches: 'New branch', remotes: 'Remotes', tags: 'Tags', stashes: 'Stashes', worktrees: 'Worktrees', submodules: 'Submodules' }[row.id];
    if (row.id === 'branches')
      return (
        <RowButton label={label} onClick={() => openNewBranch(region)}>
          <Glyph name="plus" />
        </RowButton>
      );
    return (
      <RowButton label={`More for ${label}`} onClick={(event) => menuOf(row, under(event))}>
        <Glyph name="dots" />
      </RowButton>
    );
  };
  const hidden = (ref: string): boolean => covers(view.hidden, ref);
  const rowOf = (row: Row): ReactNode => {
    const common = { onOpen: (event: React.MouseEvent<HTMLButtonElement>) => act(row, under(event)), onMenu: (at: { x: number; y: number }) => menuOf(row, at) };
    if (row.type === 'section')
      return (
        <ListHead name={row.title} count={row.count} open={row.open} onToggle={() => act(row, { x: 0, y: 0 })}>
          {sectionButton(row)}
        </ListHead>
      );
    if (row.type === 'more')
      return (
        <button type="button" onClick={() => act(row, { x: 0, y: 0 })} className="h-full w-full border-b border-line px-3 text-left text-md text-acc2 active:bg-hover">
          {`Show all ${row.count.toLocaleString('en-US')} ${row.section}`}
        </button>
      );
    if (row.type === 'folder') {
      const host = row.remote ? hostOf(refs?.remotes.find((remote) => remote.name === row.name)?.url ?? '') : null;
      return <RefLine icon={host ?? 'folder'} iconClass="text-faint" name={row.name} depth={row.depth} strong={!row.open && row.current} dim={hidden(row.pattern.slice(0, -1))} open={row.open} {...common} />;
    }
    if (row.type === 'branch') {
      const look = branchIcon(row.branch);
      const { ahead = 0, behind = 0, gone = false } = row.branch ?? {};
      return (
        <RefLine
          icon={look.icon}
          iconClass={row.branch?.head === true ? 'text-acc2 [stroke-width:2]' : look.className}
          name={row.key.startsWith('pin:') ? row.label : row.name}
          depth={row.depth}
          strong={row.branch?.head === true}
          dim={hidden(row.ref)}
          tail={
            gone || ahead > 0 || behind > 0 || view.solo.includes(row.ref) ? (
              <>
                {view.solo.includes(row.ref) && <SidebarIcon name="filter" className="size-4 text-acc2" />}
                {gone && <span className="text-faint">gone</span>}
                {ahead > 0 && <span>{`↑${ahead}`}</span>}
                {behind > 0 && <span>{`↓${behind}`}</span>}
              </>
            ) : undefined
          }
          {...common}
        />
      );
    }
    if (row.type === 'tag') return <RefLine icon="tag" name={row.tag.name} tail={<span className="text-faint">{shortTime(row.tag.time)}</span>} dim={hidden(row.ref)} {...common} />;
    if (row.type === 'stash') return <RefLine icon="stash" name={row.stash.message.replace(/^On [^:]+: /, '')} second={[/^(?:On|WIP on) ([^:]+):/.exec(row.stash.message)?.[1], shortTime(row.stash.time)].filter(Boolean).join(' · ')} {...common} />;
    if (row.type === 'worktree') {
      const { worktree } = row;
      const state = worktree.missing ? 'The folder is gone' : [worktree.branch ?? `detached at ${worktree.sha?.slice(0, 7) ?? ''}`, worktree.locked != null ? 'locked' : null].filter(Boolean).join(' · ');
      return <RefLine icon={row.here ? 'check' : 'worktree'} iconClass={row.here ? 'text-acc2 [stroke-width:2]' : 'text-muted'} name={baseName(worktree.path)} second={state} depth={row.depth} strong={row.here} dim={worktree.missing} {...common} />;
    }
    return <RefLine icon="submodule" name={row.submodule.path} dim={row.submodule.state === 'off'} tail={row.submodule.state === 'ok' ? undefined : <span className={row.submodule.state === 'conflict' ? 'text-red' : 'text-faint'}>{submoduleLabel[row.submodule.state]}</span>} {...common} />;
  };
  const lineOf = (line: Line): ReactNode => {
    if (line.kind === 'row') return rowOf(line.row);
    if (line.kind === 'note') return <p className="px-3 py-3 text-sm text-faint">{line.text}</p>;
    if (line.kind === 'hub') {
      const branch = info?.head.branch ?? null;
      const flip = new Set(hubs);
      if (!flip.delete(line.id)) flip.add(line.id);
      return (
        <ListHead name={line.id === 'pulls' ? 'Pull requests' : 'Issues'} count={line.count} open={line.open} onToggle={() => setHubs(flip)}>
          {line.id === 'pulls' && branch !== null && (
            <RowButton label="Create a pull request" onClick={() => void createPullRequest(region, branch)}>
              <Glyph name="plus" />
            </RowButton>
          )}
        </ListHead>
      );
    }
    const { item } = line;
    const second = [`#${item.number}`, item.author, item.state !== undefined && item.state !== 'open' ? item.state : null, item.branch].filter(Boolean).join(' · ');
    const open = (at: { x: number; y: number }): void => (line.id === 'pulls' ? pullMenu(item, at) : void window.open(item.url, '_blank'));
    return <RefLine icon={line.id === 'pulls' ? 'branch' : 'changes'} name={item.title} second={second} onOpen={(event) => open(under(event))} onMenu={(at) => pullMenu(item, at)} />;
  };
  const heightOf = (index: number): number => {
    const line = lines[index];
    if (line === undefined) return lineHeight;
    if (line.kind === 'hub' || (line.kind === 'row' && line.row.type === 'section')) return headHeight;
    return line.kind === 'item' || (line.kind === 'row' && (line.row.type === 'stash' || line.row.type === 'worktree')) ? twoLines : lineHeight;
  };
  const keyOf = (index: number): string => {
    const line = lines[index] as Line;
    return line.kind === 'row' ? line.row.key : line.kind === 'item' ? `${line.id}:${line.item.number}` : `${line.kind}:${line.id}`;
  };
  return (
    <div role="region" aria-label="Branches" data-testid="phone-branches" className={shown ? 'flex min-h-0 min-w-0 flex-1 flex-col' : 'hidden'}>
      <div className="flex flex-none items-center gap-2 px-3 py-2">
        <label className="sheet-find min-w-0 flex-1">
          <SidebarIcon name="search" className="text-faint" />
          <input aria-label="Find a branch or a tag" placeholder="Find a branch or a tag" autoCapitalize="none" autoCorrect="off" enterKeyHint="search" value={filter} onChange={(event) => setFilter(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()} />
          {filter !== '' && (
            <button type="button" aria-label="Clear" onClick={() => setFilter('')} className="-mr-2 grid size-9 flex-none place-items-center text-faint">
              <Glyph name="x" className="size-4" />
            </button>
          )}
        </label>
        <RowButton label="Sort and show" className="border border-line2 text-muted" onClick={(event) => openRows(api, 'Sort and show', gearMenu(context, sorts), under(event))}>
          <api.Icon name="sliders" className="size-4" />
        </RowButton>
      </div>
      <Scroll area={area} keep={`branches:${repo}`} ready={refs !== undefined} label="Branches and tags" className="border-t border-line">
        {refs === undefined ? (
          <api.Wait text="Reading the branches…" className="px-3 py-4 text-md" />
        ) : refs === null ? (
          <p className="px-3 py-4 text-md text-faint">The branches could not be read.</p>
        ) : lines.length === 0 ? (
          <p className="px-3 py-4 text-md text-faint">No branch or tag fits this text.</p>
        ) : (
          <Rows count={lines.length} heightOf={heightOf} keyOf={keyOf} render={(index) => lineOf(lines[index] as Line)} />
        )}
        {github === undefined && refs != null && words === '' && <api.Wait text={waitTexts.github} className="px-3 py-3 text-sm" />}
      </Scroll>
    </div>
  );
}
