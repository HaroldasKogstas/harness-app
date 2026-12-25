import { createElement, type DragEvent, type ReactNode } from 'react';
import type { MenuEntry, z } from '@harness/extension-api';
import type { RepoView } from '../../shared.ts';
import type { GitUi, RegionProps } from '../Page.tsx';
import { registerCommand } from '../commands.ts';
import { leaveDrop, markDrop } from '../drop-mark.ts';
import { folderKey, sectionKey, type Row } from './rows.ts';
import { SidebarIcon, type SidebarIconName } from './icons.tsx';
import { checkoutAndSync, checkoutRef, compareWithCurrent, deleteBranches, deleteTags, fastForward, moveBranchToFolder, openNewBranch, openNewTag, openPushTags, openRenameBranch, openTrack, refName, selectStaleBranches, showTagDetails, untrack } from '../branch/actions.tsx';
import { knownOf, remoteOf } from '../branch/state.ts';
import { repoFacts } from '../merge/facts.ts';
import { dropRefMenu, openMerge, openRebase } from '../merge/actions.tsx';
import { openInteractiveRebase, rootRebaseEntry } from '../rebase/actions.tsx';
import { createPullRequest, openPull, openPush, remoteMenu } from '../remote/actions.tsx';
import { openNewWorktree } from '../worktree/actions.tsx';
import { customCommands } from '../commands/actions.tsx';
import { moreMenu } from '../more.ts';
import { claudeBranchEntries } from '../claude/actions.tsx';
import { dropStashes, openSaveStash } from '../stash/actions.tsx';

export type View = z.infer<typeof RepoView>;

export type MenuContext = {
  api: GitUi;
  repo: string;
  path: string;
  view: View;
  patchView(patch: Partial<View>): void;
  openWorktree(path: string): void;
  region?: RegionProps;
  selected?(): readonly string[];
  select?(keys: string[]): void;
  sorts?: { branchSort: 'name' | 'date'; tagSort: 'newest' | 'name' };
};

export const defaultView: View = {
  view: 'commits',
  commit: null,
  detailsTab: 'commit',
  sidebar: { open: [], filter: '' },
  pinned: [],
  hidden: [],
  solo: [],
  log: { order: 'date', activeBranch: false, remotes: true, tags: true, stashes: true, reflog: false, collapsed: [] },
};

const flip = (list: readonly string[], item: string): string[] => (list.includes(item) ? list.filter((entry) => entry !== item) : [...list, item]);

export function toggleHidden(context: Pick<MenuContext, 'view' | 'patchView'>, pattern: string): void {
  context.patchView({ hidden: flip(context.view.hidden, pattern), solo: context.view.solo.filter((entry) => entry !== pattern) });
}

export function toggleSolo(context: Pick<MenuContext, 'view' | 'patchView'>, pattern: string): void {
  context.patchView({ solo: flip(context.view.solo, pattern), hidden: context.view.hidden.filter((entry) => entry !== pattern) });
}

function graphEntries(context: Pick<MenuContext, 'view' | 'patchView'>, pattern: string): MenuEntry[] {
  const hidden = context.view.hidden.includes(pattern);
  const solo = context.view.solo.includes(pattern);
  return [
    { id: 'hide', label: hidden ? 'Show in the Graph' : 'Hide in the Graph', run: () => toggleHidden(context, pattern) },
    { id: 'solo', label: solo ? 'Stop the Filter' : 'Show Only Its Commits', run: () => toggleSolo(context, pattern) },
  ];
}

export type RefMenu = { region: RegionProps; view: View; patchView(patch: Partial<View>): void; picked: readonly string[]; place?: 'sidebar' | 'commit' };

const plural = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`;
const keyRef = (key: string): string => (key.startsWith('pin:') ? key.slice(4) : key);
const quote = (name: string): string => `'${name}'`;
const icon = (name: SidebarIconName): ReactNode => createElement(SidebarIcon, { name, className: 'size-4' });

function pickedOf(menu: RefMenu, prefix: string, ref: string): string[] {
  const all = [...new Set(menu.picked.map(keyRef).filter((item) => item.startsWith(prefix)))];
  return all.includes(ref) ? all.map((item) => item.slice(prefix.length)) : [ref.slice(prefix.length)];
}

function pinEntry(menu: RefMenu, ref: string): MenuEntry {
  const pinned = menu.view.pinned.includes(ref);
  return { id: 'pin', label: pinned ? 'Unpin' : 'Pin', run: () => menu.patchView({ pinned: flip(menu.view.pinned, ref) }) };
}

function titleRows(menu: RefMenu, ref: string, name: string, icons: boolean): MenuEntry[] {
  if (menu.place !== 'commit') return [];
  if (!icons) return [{ id: 'title', label: name, heading: true }];
  const pinned = menu.view.pinned.includes(ref);
  const solo = menu.view.solo.includes(ref);
  const hidden = menu.view.hidden.includes(ref);
  return [
    { id: 'title', label: name, heading: true },
    {
      id: 'graph',
      label: 'Pin, filter, or hide',
      icons: [
        { id: 'pin', label: pinned ? 'Unpin' : 'Pin', checked: pinned, icon: icon('pin'), run: () => menu.patchView({ pinned: flip(menu.view.pinned, ref) }) },
        { id: 'solo', label: solo ? 'Stop the filter' : `Show only the commits of ${quote(name)}`, checked: solo, icon: icon('filter'), run: () => toggleSolo(menu, ref) },
        { id: 'hide', label: hidden ? `Show ${quote(name)} in the commit list` : `Hide ${quote(name)} in the commit list`, checked: hidden, icon: icon(hidden ? 'eye-off' : 'eye'), run: () => toggleHidden(menu, ref) },
      ],
    },
  ];
}

function known(repo: string | null): { refs: ReturnType<typeof knownOf>['refs']; info: ReturnType<typeof knownOf>['info'] } {
  const { refs, info } = knownOf(repo);
  return { refs, info: info ?? repoFacts(repo) ?? null };
}

function claudeRow(region: RegionProps, branch: string): MenuEntry[] {
  return [{ id: 'claude', label: 'Claude', items: claudeBranchEntries(region, branch) }];
}

function localMenu(menu: RefMenu, name: string): MenuEntry[][] {
  const { region } = menu;
  const { api } = region;
  const { refs, info } = known(region.page.repo);
  const ref = `refs/heads/${name}`;
  const many = pickedOf(menu, 'refs/heads/', ref);
  const current = info?.head.branch ?? null;
  const into = quote(current ?? 'HEAD');
  if (many.length > 1) {
    const behind = many.filter((item) => refs?.branches.some((branch) => branch.name === item && branch.upstream !== null && !branch.gone && branch.behind > 0 && branch.ahead === 0) ?? false);
    return [
      [
        { id: 'fast-forward', label: `Fast-Forward ${plural(behind.length, 'Branch', 'Branches')}`, ...(behind.length === 0 ? { off: 'No selected branch is behind its upstream' } : {}), run: () => fastForward(region, behind) },
        { id: 'push', label: `Push ${plural(many.length, 'Branch', 'Branches')}…`, run: () => openPush(region, { branches: many }) },
      ],
      [{ id: 'delete', label: `Delete ${plural(many.length, 'Branch', 'Branches')}…`, danger: true, hint: 'git.delete', run: () => deleteBranches(region, many) }],
      [{ id: 'copy', label: 'Copy Branch Names', hint: 'git.copy', run: () => api.copy(many.join('\n')) }],
    ];
  }
  const full = menu.place !== 'commit';
  const keyOf = (action: string): { hint?: string } => (full ? { hint: `git.${action}` } : {});
  const branch = refs?.branches.find((item) => item.name === name);
  const head = info === null ? branch?.head === true : current === name;
  const isCurrent = head ? { off: `${quote(name)} is the current branch.` } : current === null ? { off: 'HEAD is detached.' } : null;
  const tracked = branch !== undefined && branch.upstream !== null && !branch.gone;
  const upstream = tracked ? branch.upstream ?? '' : '';
  const remote = (tracked ? remoteOf(refs, upstream)?.remote : undefined) ?? refs?.remotes[0]?.name ?? 'origin';
  const noRemote = (refs?.remotes.length ?? 0) === 0 ? { off: 'The Repo has no remote.' } : {};
  const custom = customCommands(region, { kind: 'branch', ref: name });
  const behindOff = !tracked ? null : branch.behind === 0 ? `${quote(name)} is not behind ${quote(upstream)}.` : branch.ahead > 0 ? `${quote(name)} has commits that ${quote(upstream)} does not have.` : null;
  return [
    titleRows(menu, ref, name, true),
    full
      ? [
          { id: 'checkout', label: 'Checkout…', ...(head ? { off: `${quote(name)} is the current branch.` } : {}), run: () => checkoutRef(region, ref, 'local') },
          ...(tracked && !head && branch.behind > 0 ? [{ id: 'checkout-sync', label: 'Checkout and Fast-Forward', run: () => checkoutAndSync(region, name) }] : []),
          { id: 'new-worktree', label: 'Checkout as Worktree…', run: () => openNewWorktree(region, name) },
        ]
      : [],
    [
      ...(tracked ? [{ id: 'fast-forward', label: `Fast-Forward to ${quote(upstream)}`, ...(behindOff === null ? {} : { off: behindOff }), run: () => fastForward(region, [name]) }] : []),
      ...(full && tracked ? [{ id: 'pull', label: `Pull ${quote(upstream)}…`, run: () => openPull(region, name) }] : []),
      { id: 'push', label: `Push to ${quote(remote)}…`, ...noRemote, run: () => openPush(region, { branches: [name] }) },
      { id: 'pull-request', label: `Push and Create Pull Request on ${quote(remote)}`, ...noRemote, run: () => createPullRequest(region, name) },
    ],
    current === null
      ? []
      : [
          { id: 'merge', label: `Merge into ${into}…`, ...(isCurrent ?? {}), run: () => openMerge(region, name) },
          ...(full
            ? [
                { id: 'rebase', label: `Rebase ${into} on ${quote(name)}…`, ...(isCurrent ?? {}), run: () => openRebase(region, name) },
                { id: 'interactive', label: `Interactively Rebase ${into} on ${quote(name)}…`, ...(isCurrent ?? {}), run: () => openInteractiveRebase(region, name) },
              ]
            : []),
        ],
    full
      ? [
          { id: 'new-branch', label: 'New Branch…', hint: 'git.new-branch', run: () => openNewBranch(region, name) },
          { id: 'new-tag', label: 'New Tag…', hint: 'git.new-tag', run: () => openNewTag(region, name) },
        ]
      : [],
    [
      ...(full
        ? [
            {
              id: 'tracking',
              label: 'Tracking',
              items: [
                { id: 'untrack', label: 'Remove Tracking Reference', ...(branch?.upstream == null ? { off: `${quote(name)} tracks no remote branch.` } : {}), run: () => untrack(region, name) },
                { id: 'track', label: branch?.upstream == null ? 'Track a Remote Branch…' : `Track Another Remote Branch… (now ${quote(branch.upstream)})`, run: () => openTrack(region, name) },
              ],
            },
          ]
        : []),
      { id: 'rename', label: 'Rename…', ...keyOf('rename'), run: () => openRenameBranch(region, name) },
      { id: 'delete', label: 'Delete…', danger: true, ...keyOf('delete'), ...(head ? { off: 'The current branch cannot be deleted.' } : {}), run: () => deleteBranches(region, [name]) },
    ],
    claudeRow(region, name),
    [{ id: 'copy', label: 'Copy Branch Name', ...keyOf('copy'), run: () => api.copy(name) }],
    full
      ? [
          ...custom.own,
          ...moreMenu([
            [pinEntry(menu, ref), { id: 'compare', label: `Compare with ${into}`, ...(isCurrent ?? {}), run: () => branch !== undefined && compareWithCurrent(region, branch.sha, branch.time) }],
            [rootRebaseEntry(region, name)],
            custom.more,
          ]),
        ]
      : custom.own,
  ];
}

function remoteBranchMenu(menu: RefMenu, name: string): MenuEntry[][] {
  const { region } = menu;
  const { api } = region;
  const { refs, info } = known(region.page.repo);
  const ref = `refs/remotes/${name}`;
  const many = pickedOf(menu, 'refs/remotes/', ref);
  if (many.length > 1) {
    return [
      [{ id: 'delete', label: `Delete ${plural(many.length, 'Branch', 'Branches')}…`, danger: true, hint: 'git.delete', run: () => deleteBranches(region, many) }],
      [{ id: 'copy', label: 'Copy Branch Names', hint: 'git.copy', run: () => api.copy(many.join('\n')) }],
    ];
  }
  const full = menu.place !== 'commit';
  const keyOf = (action: string): { hint?: string } => (full ? { hint: `git.${action}` } : {});
  const current = info?.head.branch ?? null;
  const into = quote(current ?? 'HEAD');
  const detached = current === null ? { off: 'HEAD is detached.' } : {};
  const custom = customCommands(region, { kind: 'branch', ref: name });
  const split = remoteOf(refs, name);
  const point = split === null ? undefined : refs?.remotes.find((remote) => remote.name === split.remote)?.branches.find((branch) => branch.name === split.branch);
  return [
    titleRows(menu, ref, name, true),
    [{ id: 'checkout', label: 'Checkout…', run: () => checkoutRef(region, ref, 'remote') }, ...(full ? [{ id: 'new-worktree', label: 'Checkout as Worktree…', run: () => openNewWorktree(region, name) }] : [])],
    current === null
      ? []
      : [
          { id: 'merge', label: `Merge into ${into}…`, run: () => openMerge(region, name) },
          ...(full
            ? [
                { id: 'rebase', label: `Rebase ${into} on ${quote(name)}…`, run: () => openRebase(region, name) },
                { id: 'interactive', label: `Interactively Rebase ${into} on ${quote(name)}…`, run: () => openInteractiveRebase(region, name) },
              ]
            : []),
        ],
    full
      ? [
          { id: 'new-branch', label: 'New Branch…', hint: 'git.new-branch', run: () => openNewBranch(region, name) },
          { id: 'new-tag', label: 'New Tag…', hint: 'git.new-tag', run: () => openNewTag(region, name) },
        ]
      : [],
    [
      { id: 'rename', label: 'Rename…', ...keyOf('rename'), run: () => openRenameBranch(region, name) },
      { id: 'delete', label: 'Delete…', danger: true, ...keyOf('delete'), run: () => deleteBranches(region, [name]) },
    ],
    claudeRow(region, name),
    [{ id: 'copy', label: 'Copy Branch Name', ...keyOf('copy'), run: () => api.copy(name) }],
    full
      ? [
          { id: 'pull-request', label: 'Create Pull Request…', run: () => createPullRequest(region, split?.branch ?? name) },
          ...custom.own,
          ...moreMenu([[pinEntry(menu, ref), { id: 'compare', label: `Compare with ${into}`, ...detached, run: () => point !== undefined && compareWithCurrent(region, point.sha, point.time) }], custom.more]),
        ]
      : custom.own,
  ];
}

function tagMenu(menu: RefMenu, name: string): MenuEntry[][] {
  const { region } = menu;
  const { api } = region;
  const { refs, info } = known(region.page.repo);
  const ref = `refs/tags/${name}`;
  const many = pickedOf(menu, 'refs/tags/', ref);
  const remote = refs?.remotes[0]?.name ?? 'origin';
  const noRemote = (refs?.remotes.length ?? 0) === 0 ? { off: 'The Repo has no remote.' } : {};
  if (many.length > 1) {
    return [
      [{ id: 'push', label: `Push ${plural(many.length, 'Tag')} to ${quote(remote)}…`, ...noRemote, run: () => openPushTags(region, many) }],
      [{ id: 'delete', label: `Delete ${plural(many.length, 'Tag')}…`, danger: true, hint: 'git.delete', run: () => deleteTags(region, many) }],
      [{ id: 'copy', label: 'Copy Tag Names', hint: 'git.copy', run: () => api.copy(many.join('\n')) }],
    ];
  }
  const full = menu.place !== 'commit';
  const keyOf = (action: string): { hint?: string } => (full ? { hint: `git.${action}` } : {});
  const current = info?.head.branch ?? null;
  const into = quote(current ?? 'HEAD');
  const detached = current === null ? { off: 'HEAD is detached.' } : {};
  const custom = customCommands(region, { kind: 'tag', ref: name });
  const tag = refs?.tags.find((item) => item.name === name);
  return [
    titleRows(menu, ref, name, false),
    [...(full ? [{ id: 'checkout', label: 'Checkout…', run: () => checkoutRef(region, ref, 'tag') }] : []), { id: 'details', label: 'Show Tag Details…', run: () => showTagDetails(region, name) }],
    [{ id: 'push', label: `Push to ${quote(remote)}…`, ...noRemote, run: () => openPushTags(region, [name]) }],
    current === null
      ? []
      : [
          { id: 'merge', label: `Merge into ${into}…`, run: () => openMerge(region, name) },
          ...(full
            ? [
                { id: 'rebase', label: `Rebase ${into} on ${quote(name)}…`, run: () => openRebase(region, name) },
                { id: 'interactive', label: `Interactively Rebase ${into} on ${quote(name)}…`, run: () => openInteractiveRebase(region, name) },
              ]
            : []),
        ],
    full
      ? [
          { id: 'new-branch', label: 'New Branch…', hint: 'git.new-branch', run: () => openNewBranch(region, name) },
          { id: 'new-tag', label: 'New Tag…', hint: 'git.new-tag', run: () => openNewTag(region, name) },
        ]
      : [],
    [{ id: 'delete', label: 'Delete…', danger: true, ...keyOf('delete'), run: () => deleteTags(region, [name]) }],
    [{ id: 'copy', label: 'Copy Tag Name', ...keyOf('copy'), run: () => api.copy(name) }],
    full ? [{ id: 'compare', label: `Compare with ${into}`, ...detached, run: () => tag !== undefined && compareWithCurrent(region, tag.sha, tag.time) }] : [],
    full ? [...custom.own, ...custom.more] : custom.own,
  ];
}

export function refMenu(menu: RefMenu, ref: string): MenuEntry[][] {
  if (ref.startsWith('refs/heads/')) return localMenu(menu, ref.slice(11));
  if (ref.startsWith('refs/remotes/')) return remoteBranchMenu(menu, ref.slice(13));
  if (ref.startsWith('refs/tags/')) return tagMenu(menu, ref.slice(10));
  return [];
}

function sidebarMenu(context: MenuContext): RefMenu | null {
  if (context.region === undefined) return null;
  return { region: context.region, view: context.view, patchView: context.patchView, picked: context.selected?.() ?? [] };
}

function sectionMenu(context: MenuContext, id: string): MenuEntry[][] {
  const region = context.region;
  if (region === undefined) return [];
  const { api, sorts } = context;
  if (id === 'branches' || id === 'pinned')
    return [
      [
        { id: 'new-branch', label: 'New Branch…', hint: 'git.new-branch', run: () => openNewBranch(region) },
        { id: 'stale', label: 'Select Stale Local Branches', hint: 'git.stale-branches', run: () => selectStale(context) },
      ],
      [
        {
          id: 'branch-sort',
          label: 'Sort Branches',
          items: [
            { id: 'name', label: 'Alphabetically', checked: sorts?.branchSort === 'name', run: () => api.setSetting('branchSort', 'name') },
            { id: 'date', label: 'By Date', checked: sorts?.branchSort === 'date', run: () => api.setSetting('branchSort', 'date') },
          ],
        },
      ],
    ];
  if (id === 'tags')
    return [
      [{ id: 'new-tag', label: 'New Tag…', hint: 'git.new-tag', run: () => openNewTag(region) }],
      [
        {
          id: 'tag-sort',
          label: 'Sort Tags',
          items: [
            { id: 'name', label: 'Alphabetically', checked: sorts?.tagSort === 'name', run: () => api.setSetting('tagSort', 'name') },
            { id: 'newest', label: 'Newest First', checked: sorts?.tagSort === 'newest', run: () => api.setSetting('tagSort', 'newest') },
          ],
        },
      ],
    ];
  if (id === 'remotes') return remoteMenu(region, null);
  if (id === 'stashes') {
    const counts = known(region.page.repo).info?.counts;
    const empty = counts != null && counts.staged + counts.unstaged + counts.untracked + counts.conflicted === 0;
    return [[{ id: 'stash-save', label: 'Save Stash…', hint: 'git.stash-save', ...(empty ? { off: 'There are no local changes to stash.' } : {}), run: () => openSaveStash(region, null) }]];
  }
  return [];
}

export function rowMenu(context: MenuContext, row: Row): MenuEntry[][] {
  const { api } = context;
  const menu = sidebarMenu(context);
  switch (row.type) {
    case 'branch': {
      if (menu !== null) return refMenu(menu, row.ref);
      const pinned = context.view.pinned.includes(row.ref);
      return [
        [{ id: 'pin', label: pinned ? 'Unpin' : 'Pin', run: () => context.patchView({ pinned: flip(context.view.pinned, row.ref) }) }],
        graphEntries(context, row.ref),
        [{ id: 'copy', label: 'Copy Name', run: () => api.copy(row.label) }],
      ];
    }
    case 'folder':
      return [
        ...(row.remote && row.depth === 0 && context.region !== undefined ? remoteMenu(context.region, row.name) : []),
        graphEntries(context, row.pattern),
        [{ id: 'copy', label: 'Copy Name', run: () => api.copy(row.remote ? row.name : row.pattern.replace(/^refs\/(heads|remotes)\//, '').replace(/\/\*$/, '')) }],
      ];
    case 'tag':
      if (menu !== null) return refMenu(menu, row.ref);
      return [[{ id: 'copy', label: 'Copy Name', run: () => api.copy(row.tag.name) }]];
    case 'stash':
      return [[{ id: 'copy', label: 'Copy Message', run: () => api.copy(row.stash.message) }]];
    case 'worktree':
      return [
        [
          { id: 'open', label: 'Open as a Repo Tab', ...(row.here ? { off: 'This page shows it' } : {}), ...(row.worktree.missing ? { off: 'The folder is gone' } : {}), run: () => context.openWorktree(row.worktree.path) },
          { id: 'explorer', label: 'Open in File Explorer', ...(row.worktree.missing ? { off: 'The folder is gone' } : {}), run: () => api.showInExplorer(row.worktree.path) },
          { id: 'console', label: 'Open in Terminal', ...(row.worktree.missing ? { off: 'The folder is gone' } : {}), run: () => api.openTerminalTab(row.worktree.path, { newTab: true }) },
        ],
        [{ id: 'copy', label: 'Copy Path', run: () => api.copy(row.worktree.path) }],
      ];
    case 'submodule':
      return [[{ id: 'copy', label: 'Copy Path', run: () => api.copy(row.submodule.path) }]];
    case 'section':
      return sectionMenu(context, row.id);
    default:
      return [];
  }
}

export function manyStashesMenu(region: RegionProps, shas: readonly string[]): MenuEntry[][] {
  return [[{ id: 'stash-delete', label: `Delete ${plural(shas.length, 'Stash', 'Stashes')}…`, danger: true, hint: 'git.delete', run: () => void dropStashes(region, shas) }]];
}

async function selectStale(context: MenuContext): Promise<void> {
  const region = context.region;
  if (region === undefined) return;
  const names = await selectStaleBranches(region);
  if (names.length === 0) {
    region.api.notice('No local branch is stale: none is merged into the current branch, and no upstream is gone.');
    return;
  }
  const folders = names.flatMap((name) => {
    const parts = name.split('/').slice(0, -1);
    return parts.map((_, index) => folderKey('b', parts.slice(0, index + 1).join('/')));
  });
  const open = [...new Set([...context.view.sidebar.open.filter((key) => key !== `!${sectionKey('branches')}`), ...folders])];
  context.patchView({ sidebar: { ...context.view.sidebar, open } });
  context.select?.(names.map((name) => `refs/heads/${name}`));
}

export function refCommands(context: MenuContext, onList: () => boolean): Array<() => void> {
  const region = context.region;
  if (region === undefined) return [];
  const picked = (): string[] => (context.selected?.() ?? []).map(keyRef);
  const last = (): string | undefined => picked().at(-1);
  const branches = (): string[] => picked().filter((ref) => ref.startsWith('refs/heads/') || ref.startsWith('refs/remotes/'));
  const tags = (): string[] => picked().filter((ref) => ref.startsWith('refs/tags/'));
  return [
    registerCommand('rename', {
      when: () => onList() && /^refs\/(heads|remotes)\//.test(last() ?? ''),
      run: () => openRenameBranch(region, last() ?? ''),
    }),
    registerCommand('delete', {
      when: () => onList() && branches().length + tags().length > 0,
      run: async () => {
        const branchList = branches().map(refName);
        const tagList = tags().map(refName);
        if (branchList.length > 0) await deleteBranches(region, branchList);
        if (tagList.length > 0) await deleteTags(region, tagList);
      },
    }),
    registerCommand('copy', {
      when: () => onList() && branches().length + tags().length > 0 && (window.getSelection()?.toString() ?? '') === '',
      run: () => region.api.copy([...branches(), ...tags()].map(refName).join('\n')),
    }),
    registerCommand('stale-branches', { when: () => region.page.repo !== null, run: () => selectStale(context) }),
  ];
}

const dragType = 'application/x-harness-git-ref';
let dragged: string | null = null;

export type DragProps = { draggable?: boolean; onDragStart?(event: DragEvent): void; onDragEnd?(event: DragEvent): void; onDragOver?(event: DragEvent): void; onDragLeave?(event: DragEvent): void; onDrop?(event: DragEvent): void };

export function refDrag(context: MenuContext, row: Row): DragProps {
  const region = context.region;
  if (region === undefined) return {};
  const props: DragProps = {};
  if (row.type === 'branch' && !row.key.startsWith('pin:')) {
    props.draggable = true;
    props.onDragStart = (event) => {
      dragged = row.ref;
      event.dataTransfer.setData(dragType, row.ref);
      event.dataTransfer.effectAllowed = 'move';
    };
    props.onDragEnd = () => {
      dragged = null;
      markDrop(null);
    };
  }
  const folder = row.type === 'folder' && !row.remote && row.pattern.startsWith('refs/heads/') ? row.pattern.slice(11, -2) : row.type === 'section' && row.id === 'branches' ? '' : null;
  const onto = row.type === 'branch' ? row.ref : null;
  if (folder === null && onto === null) return props;
  props.onDragOver = (event) => {
    if (dragged === null || !event.dataTransfer.types.includes(dragType) || (folder === null ? onto === dragged : !dragged.startsWith('refs/heads/'))) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    markDrop(event.currentTarget);
  };
  props.onDragLeave = leaveDrop;
  props.onDrop = (event) => {
    markDrop(null);
    const from = event.dataTransfer.getData(dragType);
    if (from === '') return;
    event.preventDefault();
    if (folder !== null) {
      if (from.startsWith('refs/heads/')) void moveBranchToFolder(region, from, folder);
      return;
    }
    if (onto !== null && onto !== from) dropRefMenu(region, refName(from), refName(onto), { x: event.clientX, y: event.clientY });
  };
  return props;
}

export type SidebarSettings = { branchSort: 'name' | 'date'; remoteSort: 'name' | 'date'; tagSort: 'newest' | 'name'; showWorktrees: boolean };

export function gearMenu(context: MenuContext, { branchSort, remoteSort, tagSort, showWorktrees }: SidebarSettings): MenuEntry[][] {
  const { api, view } = context;
  return [
    [{ id: 'refresh', label: 'Refresh', hint: 'git.refresh', run: () => api.call('refresh', { repo: context.repo }) }],
    [
      {
        id: 'branch-sort',
        label: 'Sort Branches',
        items: [
          { id: 'name', label: 'Alphabetically', checked: branchSort === 'name', run: () => api.setSetting('branchSort', 'name') },
          { id: 'date', label: 'By Date', checked: branchSort === 'date', run: () => api.setSetting('branchSort', 'date') },
        ],
      },
      {
        id: 'remote-sort',
        label: 'Sort Remote Branches',
        items: [
          { id: 'name', label: 'Alphabetically', checked: remoteSort === 'name', run: () => api.setSetting('remoteBranchSort', 'name') },
          { id: 'date', label: 'By Date', checked: remoteSort === 'date', run: () => api.setSetting('remoteBranchSort', 'date') },
        ],
      },
      {
        id: 'tag-sort',
        label: 'Sort Tags',
        items: [
          { id: 'name', label: 'Alphabetically', checked: tagSort === 'name', run: () => api.setSetting('tagSort', 'name') },
          { id: 'newest', label: 'Newest First', checked: tagSort === 'newest', run: () => api.setSetting('tagSort', 'newest') },
        ],
      },
    ],
    [
      { id: 'hide-remotes', label: 'Hide Remote Branches', toggle: true, checked: !view.log.remotes, run: () => context.patchView({ log: { ...view.log, remotes: !view.log.remotes } }) },
      { id: 'hide-tags', label: 'Hide Tags', toggle: true, checked: !view.log.tags, run: () => context.patchView({ log: { ...view.log, tags: !view.log.tags } }) },
      { id: 'worktrees', label: 'Show Worktrees', toggle: true, checked: showWorktrees, run: () => api.setSetting('showWorktrees', !showWorktrees) },
      ...(context.region === undefined ? [] : [{ id: 'stale', label: 'Select Stale Local Branches', hint: 'git.stale-branches', run: () => selectStale(context) }]),
    ],
  ];
}
