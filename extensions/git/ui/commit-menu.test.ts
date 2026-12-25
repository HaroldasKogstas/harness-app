import { expect, test } from 'vitest';
import type { MenuEntry } from '@harness/extension-api';
import type { RegionProps } from './Page.tsx';
import type { LogRow } from './Graph.tsx';
import { commitMenu } from './commit-menu.ts';
import { noteRepo } from './merge/facts.ts';

const region = { api: { name: 'git', call: async () => ({}), copy: () => {} }, page: { repo: 'r', commit: null, commits: [] }, setPage: () => {} } as unknown as RegionProps;

noteRepo('r', { head: { branch: 'bugfix/input', sha: 'head', detached: false, unborn: false } } as never, null);

const row = (patch: Partial<LogRow>): LogRow => ({ sha: 'c1', parents: ['p'], author: 'A', email: 'a@x', time: 0, subject: 's', body: false, refs: [], ahead: false, behind: false, onHead: false, kind: 'commit', node: 0, color: 0, edges: [], folded: 0, ...patch });

const label = (entry: MenuEntry): string => `${entry.label}${entry.off === undefined ? '' : ' (off)'}${entry.items !== undefined || entry.groups !== undefined ? ' >' : ''}`;
const shape = (groups: MenuEntry[][]): string[][] => groups.filter((group) => group.length > 0).map((group) => group.map(label));
const sub = (groups: MenuEntry[][], id: string): string[][] => {
  const entry = groups.flat().find((item) => item.id === id);
  return shape(entry?.groups ?? (entry?.items === undefined ? [] : [entry.items]));
};

const fork = [
  ['New Branch…', 'New Tag…'],
  ["Merge into 'bugfix/input'…", "Rebase 'bugfix/input' to Here…", "Interactively Rebase 'bugfix/input' to Here… (off)"],
  ["Reset 'bugfix/input' to Here…"],
  ['Checkout Commit…', 'Cherry-pick Commit…', 'Revert Commit…', 'Save as Patch…'],
  ['Compare to Local Changes'],
  ['Copy Commit SHA', 'Copy Commit Info'],
];

test('the menu of a commit with no ref has the entries, the order, and the groups of the Fork app, then the parts of the Harness', () => {
  const groups = shape(commitMenu(region, ['c1'], row({})));
  expect(groups.slice(0, 6)).toEqual(fork);
  expect(groups.slice(6)).toEqual([['Claude >', 'More >']]);
  expect(sub(commitMenu(region, ['c1'], row({}), [[{ id: 'highlight', label: 'Highlight This Author' }]]), 'more')).toEqual([['Copy as Patch', 'Open on the Web'], ['Bisect >'], ['Highlight This Author'], ['Configure Custom Commands…']]);
});

test('a branch on the commit adds one row with its submenu at the top: the title, the icon row, and the menu of a local branch in the Fork app', () => {
  const groups = commitMenu(region, ['c1'], row({ refs: [{ kind: 'branch', name: 'feature/music', current: false }] }));
  expect(shape(groups).slice(0, 7)).toEqual([['feature/music >'], ...fork]);
  expect(sub(groups, 'ref:refs/heads/feature/music')).toEqual([
    ['feature/music', 'Pin, filter, or hide'],
    ["Push to 'origin'… (off)", "Push and Create Pull Request on 'origin' (off)"],
    ["Merge into 'bugfix/input'…"],
    ['Rename…', 'Delete…'],
    ['Claude >'],
    ['Copy Branch Name'],
  ]);
});

test('a commit of the current branch has the Interactive Rebase submenu in place of Merge and Rebase, and the current branch is gray where it cannot run', () => {
  const groups = commitMenu(region, ['c1'], row({ onHead: true, refs: [{ kind: 'branch', name: 'bugfix/input', current: true }] }));
  expect(shape(groups).slice(0, 4)).toEqual([['bugfix/input >'], ['New Branch…', 'New Tag…'], ['Interactive Rebase >'], ["Reset 'bugfix/input' to Here…"]]);
  expect(sub(groups, 'interactive-rebase')).toEqual([["Interactively Rebase 'bugfix/input' to Here…"], ['Quick Actions', 'Reword…', 'Edit…', 'Squash into Parent…', 'Fixup into Parent…', 'Drop…']]);
  expect(shape(groups)[4]).toEqual(['Checkout Commit…', 'Cherry-pick Commit… (off)', 'Revert Commit…', 'Save as Patch…']);
  expect(sub(groups, 'ref:refs/heads/bugfix/input').slice(2, 4)).toEqual([["Merge into 'bugfix/input'… (off)"], ['Rename…', 'Delete… (off)']]);
});

test('a remote branch and a tag each have their row, in the order of the labels', () => {
  const groups = commitMenu(region, ['c1'], row({ refs: [{ kind: 'remote', name: 'origin/main', current: false }, { kind: 'tag', name: 'v1.0', current: false }] }));
  expect(shape(groups)[0]).toEqual(['origin/main >', 'v1.0 >']);
  expect(sub(groups, 'ref:refs/remotes/origin/main').slice(0, 3)).toEqual([['origin/main', 'Pin, filter, or hide'], ['Checkout…'], ["Merge into 'bugfix/input'…"]]);
  expect(sub(groups, 'ref:refs/tags/v1.0').slice(0, 5)).toEqual([['v1.0'], ['Show Tag Details…'], ["Push to 'origin'… (off)"], ["Merge into 'bugfix/input'…"], ['Delete…']]);
});

test('more than one commit gives the menu of a range: Cherry-pick, the quick actions, the patch, Claude, and the copies', () => {
  expect(shape(commitMenu(region, ['c1', 'c2'], row({})))).toEqual([['Cherry-pick…'], ['Squash into Parent…', 'Drop…'], ['Save Commit Range as Patch…'], ['Claude >'], ['Copy Commit SHAs', 'Copy Commit Info'], ['More >']]);
});

test('with a detached HEAD, the menu of the HEAD commit has no entry that acts on the current branch, as in the Fork app', () => {
  noteRepo('d', { head: { branch: null, sha: 'head', detached: true, unborn: false } } as never, null);
  const detached = { ...region, page: { ...region.page, repo: 'd' } } as RegionProps;
  const groups = shape(commitMenu(detached, ['head'], row({ sha: 'head', onHead: true })));
  expect(groups.slice(0, 4)).toEqual([['New Branch…', 'New Tag…'], ['Checkout Commit…', 'Cherry-pick Commit… (off)', 'Revert Commit…', 'Save as Patch…'], ['Compare to Local Changes'], ['Copy Commit SHA', 'Copy Commit Info']]);
  expect(groups[4]).toEqual(['Claude >', 'More >']);
  expect(shape(commitMenu(detached, ['c1'], row({})))[1]).toEqual(['Checkout Commit…', 'Cherry-pick Commit…', 'Revert Commit…', 'Save as Patch…']);
});
