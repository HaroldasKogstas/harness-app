import { compareTextNatural, type z } from '@harness/extension-api';
import type { Refs } from '../../shared.ts';

export type RefsData = z.infer<typeof Refs>;
export type Branch = RefsData['branches'][number];
export type Tag = RefsData['tags'][number];
export type Stash = RefsData['stashes'][number];
export type Worktree = RefsData['worktrees'][number];
export type Submodule = RefsData['submodules'][number];

export type SectionId = 'worktrees' | 'pinned' | 'branches' | 'remotes' | 'tags' | 'stashes' | 'submodules';

export type Row =
  | { type: 'section'; key: string; id: SectionId; title: string; count: number; open: boolean }
  | { type: 'folder'; key: string; depth: number; name: string; pattern: string; open: boolean; remote: boolean; current: boolean }
  | { type: 'branch'; key: string; depth: number; name: string; label: string; ref: string; sha: string; time: number; branch: Branch | null }
  | { type: 'tag'; key: string; depth: number; tag: Tag; ref: string }
  | { type: 'stash'; key: string; depth: number; stash: Stash }
  | { type: 'worktree'; key: string; depth: number; worktree: Worktree; here: boolean; open?: boolean }
  | { type: 'submodule'; key: string; depth: number; submodule: Submodule }
  | { type: 'more'; key: string; depth: number; section: 'tags' | 'stashes'; count: number };

export type RowOptions = {
  open: readonly string[];
  filter: string;
  branchSort: 'name' | 'date';
  remoteSort: 'name' | 'date';
  tagSort: 'newest' | 'name';
  pinned: readonly string[];
  showWorktrees: boolean;
  showAll: ReadonlySet<'tags' | 'stashes'>;
  folder: string;
};

export const newest = 20;

type Leaf = { name: string; ref: string; sha: string; time: number; branch: Branch | null };
type Folder = { name: string; path: string; time: number; folders: Folder[]; leaves: Leaf[] };

const byName = (a: { name: string }, b: { name: string }): number => compareTextNatural(a.name, b.name);
const byTime = (a: { time: number; name: string }, b: { time: number; name: string }): number => b.time - a.time || byName(a, b);

export function buildTree(leaves: readonly Leaf[], sort: 'name' | 'date'): Folder {
  const root: Folder = { name: '', path: '', time: 0, folders: [], leaves: [] };
  for (const leaf of leaves) {
    const parts = leaf.name.split('/');
    let folder = root;
    folder.time = Math.max(folder.time, leaf.time);
    for (const part of parts.slice(0, -1)) {
      let next = folder.folders.find((item) => item.name === part);
      if (next === undefined) {
        next = { name: part, path: folder.path === '' ? part : `${folder.path}/${part}`, time: 0, folders: [], leaves: [] };
        folder.folders.push(next);
      }
      next.time = Math.max(next.time, leaf.time);
      folder = next;
    }
    folder.leaves.push(leaf);
  }
  const order = sort === 'date' ? byTime : byName;
  const sortFolder = (folder: Folder): void => {
    folder.folders.sort(order);
    folder.leaves.sort((a, b) => order({ name: a.name.split('/').pop() ?? '', time: a.time }, { name: b.name.split('/').pop() ?? '', time: b.time }));
    for (const child of folder.folders) sortFolder(child);
  };
  sortFolder(root);
  return root;
}

const holdsHead = (folder: Folder): boolean => folder.leaves.some((leaf) => leaf.branch?.head === true) || folder.folders.some(holdsHead);

export const matches = (text: string, query: string): boolean => query === '' || text.toLowerCase().includes(query);

export function covers(patterns: readonly string[], ref: string): boolean {
  return patterns.some((pattern) => pattern === ref || (pattern.endsWith('/*') && ref.startsWith(pattern.slice(0, -1))));
}

export function folderKey(prefix: 'b' | 'r', path: string): string {
  return `${prefix}/${path}`;
}

export const sectionKey = (id: SectionId): string => `sec:${id}`;

const closedKey = (id: SectionId): string => `!${sectionKey(id)}`;

const mainClosedKey = '!wt:main';

const samePath = (a: string, b: string): boolean => a.replace(/[\\/]+$/, '').replaceAll('/', '\\').toLowerCase() === b.replace(/[\\/]+$/, '').replaceAll('/', '\\').toLowerCase();

export function sidebarRows(refs: RefsData, options: RowOptions): Row[] {
  const query = options.filter.trim().toLowerCase();
  const filtering = query !== '';
  const open = new Set(options.open);
  const rows: Row[] = [];

  const section = (id: SectionId, title: string, count: number, body: Row[]): void => {
    if (filtering && body.length === 0) return;
    const isOpen = filtering || !open.has(closedKey(id));
    rows.push({ type: 'section', key: sectionKey(id), id, title, count, open: isOpen });
    if (isOpen) rows.push(...body);
  };

  const tree = (root: Folder, prefix: 'b' | 'r', pattern: (path: string) => string, keyOf: (leaf: Leaf) => string, depth: number, label: (leaf: Leaf) => string): Row[] => {
    const out: Row[] = [];
    const walk = (folder: Folder, level: number): void => {
      for (const child of folder.folders) {
        const key = folderKey(prefix, `${root.path === '' ? '' : `${root.path}/`}${child.path}`);
        const isOpen = filtering || open.has(key);
        const at = out.length;
        out.push({ type: 'folder', key, depth: level, name: child.name, pattern: pattern(child.path), open: isOpen, remote: false, current: holdsHead(child) });
        if (!isOpen) continue;
        walk(child, level + 1);
        if (filtering && out.length === at + 1) out.length = at;
      }
      for (const leaf of folder.leaves) {
        if (filtering && !matches(label(leaf), query)) continue;
        out.push({ type: 'branch', key: keyOf(leaf), depth: level, name: leaf.name.split('/').pop() ?? leaf.name, label: label(leaf), ref: leaf.ref, sha: leaf.sha, time: leaf.time, branch: leaf.branch });
      }
    };
    walk(root, depth);
    return out;
  };

  if (options.showWorktrees && refs.worktrees.length > 1) {
    const hit = (worktree: Worktree): boolean => matches(`${worktree.path} ${worktree.branch ?? ''}`, query);
    const row = (worktree: Worktree, depth: number): Extract<Row, { type: 'worktree' }> => ({ type: 'worktree', key: `wt:${worktree.path}`, depth, worktree, here: samePath(worktree.path, options.folder) });
    const main = refs.worktrees.find((worktree) => worktree.main) ?? refs.worktrees[0];
    const linked = refs.worktrees.filter((worktree) => worktree !== main && hit(worktree));
    const body: Row[] = [];
    if (main !== undefined && (hit(main) || linked.length > 0)) {
      const isOpen = filtering || !open.has(mainClosedKey);
      body.push({ ...row(main, 0), open: isOpen });
      if (isOpen) body.push(...linked.map((worktree) => row(worktree, 1)));
    }
    section('worktrees', 'Worktrees', refs.worktrees.length, body);
  }

  const locals = new Map(refs.branches.map((branch) => [`refs/heads/${branch.name}`, branch]));
  const remoteRefs = new Map<string, { name: string; sha: string; time: number }>(refs.remotes.flatMap((remote) => remote.branches.map((branch) => [`refs/remotes/${remote.name}/${branch.name}`, { ...branch, name: `${remote.name}/${branch.name}` }] as const)));
  const pinned = options.pinned.filter((ref) => locals.has(ref) || remoteRefs.has(ref));
  if (pinned.length > 0) {
    const current = pinned.filter((ref) => locals.get(ref)?.head === true);
    const body: Row[] = [...current, ...pinned.filter((ref) => !current.includes(ref))].flatMap((ref): Row[] => {
      const local = locals.get(ref);
      const remote = remoteRefs.get(ref);
      const name = local?.name ?? remote?.name ?? ref;
      if (!matches(name, query)) return [];
      return [{ type: 'branch', key: `pin:${ref}`, depth: 0, name, label: name, ref, sha: local?.sha ?? remote?.sha ?? '', time: local?.time ?? remote?.time ?? 0, branch: local ?? null }];
    });
    section('pinned', 'Pinned', pinned.length, body);
  }

  const localTree = buildTree(
    refs.branches.map((branch) => ({ name: branch.name, ref: `refs/heads/${branch.name}`, sha: branch.sha, time: branch.time, branch })),
    options.branchSort,
  );
  section('branches', 'Branches', refs.branches.length, tree(localTree, 'b', (path) => `refs/heads/${path}/*`, (leaf) => leaf.ref, 0, (leaf) => leaf.name));

  if (refs.remotes.length > 0) {
    const body: Row[] = [];
    const remotes = [...refs.remotes].sort(byName);
    for (const remote of remotes) {
      const root = buildTree(
        remote.branches.map((branch) => ({ name: branch.name, ref: `refs/remotes/${remote.name}/${branch.name}`, sha: branch.sha, time: branch.time, branch: null })),
        options.remoteSort,
      );
      root.path = remote.name;
      const key = folderKey('r', remote.name);
      const isOpen = filtering || open.has(key);
      const inner = isOpen ? tree(root, 'r', (path) => `refs/remotes/${remote.name}/${path}/*`, (leaf) => leaf.ref, 1, (leaf) => `${remote.name}/${leaf.name}`) : [];
      if (filtering && inner.length === 0 && !matches(remote.name, query)) continue;
      body.push({ type: 'folder', key, depth: 0, name: remote.name, pattern: `refs/remotes/${remote.name}/*`, open: isOpen, remote: true, current: false });
      if (isOpen) body.push(...inner);
    }
    section('remotes', 'Remotes', refs.remotes.length, body);
  }

  const more = (id: 'tags' | 'stashes', all: Row[]): Row[] => (options.showAll.has(id) || all.length <= newest ? all : [...all.slice(0, newest), { type: 'more', key: `more:${id}`, depth: 0, section: id, count: all.length }]);

  if (refs.tags.length > 0) {
    const found = refs.tags.filter((tag) => matches(tag.name, query)).sort(byTime);
    const shown = options.showAll.has('tags') ? found : found.slice(0, newest);
    if (options.tagSort === 'name') shown.sort(byName);
    const body: Row[] = shown.map((tag) => ({ type: 'tag', key: `refs/tags/${tag.name}`, depth: 0, tag, ref: `refs/tags/${tag.name}` }));
    section('tags', 'Tags', refs.tags.length, found.length > shown.length ? [...body, { type: 'more', key: 'more:tags', depth: 0, section: 'tags', count: found.length }] : body);
  }

  if (refs.stashes.length > 0) {
    const found: Row[] = refs.stashes.filter((stash) => matches(stash.message, query)).map((stash) => ({ type: 'stash', key: `stash:${stash.sha}`, depth: 0, stash }));
    section('stashes', 'Stashes', refs.stashes.length, more('stashes', found));
  }

  if (refs.submodules.length > 0) {
    const body: Row[] = refs.submodules.filter((submodule) => matches(submodule.path, query)).map((submodule) => ({ type: 'submodule', key: `sm:${submodule.path}`, depth: 0, submodule }));
    section('submodules', 'Submodules', refs.submodules.length, body);
  }

  return rows;
}

export type Foldable = Extract<Row, { type: 'section' | 'folder' }> | (Extract<Row, { type: 'worktree' }> & { open: boolean });

export const foldable = (row: Row): row is Foldable => row.type === 'section' || row.type === 'folder' || (row.type === 'worktree' && row.open !== undefined);

export function toggled(open: readonly string[], row: Foldable): string[] {
  const key = row.type === 'section' ? closedKey(row.id) : row.type === 'worktree' ? mainClosedKey : row.key;
  const has = open.includes(key);
  return has ? open.filter((item) => item !== key) : [...open, key];
}

export function pathTo(ref: string, refs: RefsData): string[] {
  if (ref.startsWith('refs/heads/')) {
    const parts = ref.slice(11).split('/').slice(0, -1);
    return parts.map((_, index) => folderKey('b', parts.slice(0, index + 1).join('/')));
  }
  if (ref.startsWith('refs/remotes/')) {
    const rest = ref.slice(13);
    const remote = [...refs.remotes].sort((a, b) => b.name.length - a.name.length).find((item) => rest.startsWith(`${item.name}/`));
    if (remote === undefined) return [];
    const parts = rest.slice(remote.name.length + 1).split('/').slice(0, -1);
    return [folderKey('r', remote.name), ...parts.map((_, index) => folderKey('r', `${remote.name}/${parts.slice(0, index + 1).join('/')}`))];
  }
  return [];
}
