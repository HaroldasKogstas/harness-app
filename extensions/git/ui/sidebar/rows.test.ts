import { expect, test } from 'vitest';
import { sidebarRows, type RefsData, type RowOptions } from './rows.ts';

const branch = (name: string, time: number, head = false) => ({ name, sha: `${name}-sha`, upstream: null, ahead: 0, behind: 0, gone: false, head, worktree: null, time });

const refs: RefsData = {
  version: 1,
  branches: [branch('main', 50, true), branch('feature/zeta', 10), branch('feature/alpha', 40), branch('feature/ui/menu', 30), branch('Dev', 20), branch('bugfix/crash', 60)],
  remotes: [{ name: 'origin', url: '', branches: [{ name: 'main', sha: 'm', time: 50 }, { name: 'feature/alpha', sha: 'a', time: 40 }] }],
  tags: Array.from({ length: 25 }, (_, index) => ({ name: `v${index}`, sha: `t${index}`, annotated: false, time: index, subject: null })),
  stashes: [],
  submodules: [],
  worktrees: [],
};

const options: RowOptions = { open: [], filter: '', branchSort: 'name', remoteSort: 'name', tagSort: 'newest', pinned: [], showWorktrees: true, showAll: new Set(), folder: 'C:\\work\\repo' };

const labels = (extra: Partial<RowOptions>): string[] =>
  sidebarRows(refs, { ...options, ...extra }).map((row) => {
    const pad = 'depth' in row ? '  '.repeat(row.depth) : '';
    if (row.type === 'section') return `[${row.title}]`;
    if (row.type === 'folder') return `${pad}${row.open ? 'v' : '>'} ${row.name}`;
    if (row.type === 'branch') return `${pad}${row.name}`;
    if (row.type === 'tag') return `${pad}#${row.tag.name}`;
    if (row.type === 'more') return `${pad}more ${row.count}`;
    return row.key;
  });

test('the branches make a tree: folders first and closed, then the branches by name with no regard to case', () => {
  expect(labels({}).slice(0, 7)).toEqual(['[Branches]', '> bugfix', '> feature', 'Dev', 'main', '[Remotes]', '> origin']);
});

test('an open folder shows its folders and branches, by name or by the newest commit', () => {
  const open = ['b/feature', 'b/feature/ui', 'r/origin'];
  expect(labels({ open }).slice(0, 7)).toEqual(['[Branches]', '> bugfix', 'v feature', '  v ui', '    menu', '  alpha', '  zeta']);
  expect(labels({ open, branchSort: 'date' }).slice(0, 7)).toEqual(['[Branches]', '> bugfix', 'v feature', '  v ui', '    menu', '  alpha', '  zeta']);
  expect(labels({ open, branchSort: 'date' }).slice(7, 9)).toEqual(['main', 'Dev']);
  expect(labels({ open: [...open, '!sec:branches'] }).slice(0, 4)).toEqual(['[Branches]', '[Remotes]', 'v origin', '  > feature']);
});

test('the tags show the newest 20 with "Show all", in the tag order', () => {
  const tags = labels({}).slice(labels({}).indexOf('[Tags]') + 1);
  expect(tags.slice(0, 2)).toEqual(['#v24', '#v23']);
  expect(tags).toHaveLength(21);
  expect(tags[20]).toBe('more 25');
  expect(labels({ showAll: new Set(['tags']) }).filter((label) => label.startsWith('#'))).toHaveLength(25);
  expect(labels({ tagSort: 'name' }).filter((label) => label.startsWith('#')).slice(0, 3)).toEqual(['#v5', '#v6', '#v7']);
});

test('the filter keeps the matching rows by a part of the full name, opens their folders, and drops empty sections and folders', () => {
  expect(labels({ filter: 'ALPHA' })).toEqual(['[Branches]', 'v feature', '  alpha', '[Remotes]', 'v origin', '  v feature', '    alpha']);
  expect(labels({ filter: 'feature/ui' })).toEqual(['[Branches]', 'v feature', '  v ui', '    menu']);
  expect(labels({ filter: 'v2' })).toEqual(['[Tags]', '#v24', '#v23', '#v22', '#v21', '#v20', '#v2']);
  expect(labels({ filter: 'nothing' })).toEqual([]);
});

test('the worktrees make a tree: the main worktree opens, and the linked worktrees are under it', () => {
  const worktree = (path: string, main: boolean) => ({ path, branch: null, sha: null, main, missing: false });
  const withTrees: RefsData = { ...refs, worktrees: [worktree('C:\\work\\wt-b', false), worktree('C:\\work\\repo', true), worktree('C:\\work\\wt-a', false)] };
  const tree = (extra: Partial<RowOptions>): string[] =>
    sidebarRows(withTrees, { ...options, ...extra }).flatMap((row) => (row.type === 'worktree' ? [`${'  '.repeat(row.depth)}${row.open === undefined ? '' : row.open ? 'v ' : '> '}${row.worktree.path}${row.here ? ' *' : ''}`] : []));
  expect(tree({})).toEqual(['v C:\\work\\repo *', '  C:\\work\\wt-b', '  C:\\work\\wt-a']);
  expect(tree({ open: ['!wt:main'] })).toEqual(['> C:\\work\\repo *']);
  expect(tree({ filter: 'wt-a' })).toEqual(['v C:\\work\\repo *', '  C:\\work\\wt-a']);
});

test('the pinned refs show above the branches, the current branch first', () => {
  expect(labels({ pinned: ['refs/heads/feature/alpha', 'refs/heads/main', 'refs/heads/gone'] }).slice(0, 4)).toEqual(['[Pinned]', 'main', 'feature/alpha', '[Branches]']);
});
