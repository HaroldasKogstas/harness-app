import { expect, test } from 'vitest';
import type { z } from '@harness/extension-api';
import type { Refs } from '../shared.ts';
import { chipWidth, fitChips, hostOf, refChips, withPlaces } from './refLabels.tsx';

type RefsData = z.infer<typeof Refs>;

const branch = (name: string, upstream: string | null, worktree: string | null = null) => ({ name, sha: 'a', upstream, ahead: 0, behind: 0, gone: false, head: false, worktree, time: 0 });
const refs: RefsData = {
  version: 1,
  branches: [branch('dev', 'origin/dev'), branch('main', 'origin/main'), branch('topic', 'origin/topic', 'C:\\work\\topic')],
  remotes: [
    { name: 'origin', url: 'git@github.com:me/game.git', branches: [] },
    { name: 'lab', url: 'https://gitlab.example.com/me/game.git', branches: [] },
    { name: 'disk', url: 'C:\\remotes\\game.git', branches: [] },
  ],
  tags: [],
  stashes: [],
  submodules: [],
  worktrees: [],
};

const summary = (chips: ReturnType<typeof refChips>) => chips.map((chip) => `${chip.marks.join('+')}|${chip.text}${chip.current ? '|current' : ''}`);

test('the mark of a remote follows the host of its URL', () => {
  expect(hostOf('git@github.com:me/game.git')).toBe('github');
  expect(hostOf('https://user@gitlab.com/me/game')).toBe('gitlab');
  expect(hostOf('ssh://git@bitbucket.org/team/game.git')).toBe('bitbucket');
  expect(hostOf('https://org@dev.azure.com/org/project/_git/game')).toBe('azure');
  expect(hostOf('https://org.visualstudio.com/project/_git/game')).toBe('azure');
  expect(hostOf('C:\\remotes\\game.git')).toBe('remote');
});

test('ref labels as in Fork: a local branch alone has no mark, its upstream on the same commit becomes a mark box before it, a remote branch alone shows its host mark and full name, and a branch of another worktree has a folder mark', () => {
  const labels = [
    { kind: 'branch' as const, name: 'dev', current: true },
    { kind: 'branch' as const, name: 'main', current: false },
    { kind: 'branch' as const, name: 'topic', current: false },
    { kind: 'remote' as const, name: 'origin/dev', current: false },
    { kind: 'remote' as const, name: 'lab/main', current: false },
    { kind: 'remote' as const, name: 'disk/x', current: false },
    { kind: 'tag' as const, name: 'v1', current: false },
  ];
  expect(summary(refChips(labels, refs, true))).toEqual(['github|', '|dev|current', '|main', 'worktree|topic', 'gitlab|lab/main', 'remote|disk/x', 'tag|v1']);
  expect(summary(refChips(labels, refs, false))).toEqual(['|dev|current', '|main', 'worktree|topic', 'github|origin/dev', 'gitlab|lab/main', 'remote|disk/x', 'tag|v1']);
  expect(summary(refChips([{ kind: 'branch', name: 'dev', current: false }, { kind: 'remote', name: 'origin/dev', current: false }], null, true))).toEqual(['remote|', '|dev']);
});

test('a row shows the labels that fit whole and a count for the rest, and the first label always shows', () => {
  const more = (hidden: number) => 20 + String(hidden).length;
  expect(fitChips([50, 60, 70], 500, more)).toBe(3);
  expect(fitChips([50, 60, 70], 50 + 4 + 60 + 4 + 70, more)).toBe(3);
  expect(fitChips([50, 60, 70], 50 + 4 + 60 + 4 + 21, more)).toBe(2);
  expect(fitChips([50, 60, 70], 50 + 4 + 60 + 4 + 20, more)).toBe(1);
  expect(fitChips([300, 60], 100, more)).toBe(1);
  const width = chipWidth({ label: { kind: 'branch', name: 'dev', current: true }, text: 'dev', marks: ['github'], current: true, title: '' }, (text) => text.length * 10);
  expect(width).toBe(2 + 18 + 12 + 15 + 30);
});

test('each other worktree gets a place chip right after the branch that it has checked out, or at the front when its HEAD is detached, and the open worktree gets none', () => {
  const tree = (path: string, branch: string | null, sha: string, main = false) => ({ path, branch, sha, main, missing: false });
  const withTrees: RefsData = {
    ...refs,
    worktrees: [tree('C:\\work\\demo-game', 'dev', 'a', true), tree('C:\\work\\demo-game-worktree-02', 'main', 'a'), tree('C:\\work\\demo-game-worktree-03', null, 'a'), tree('C:\\work\\other', 'x', 'b')],
  };
  const labels = [
    { kind: 'branch' as const, name: 'dev', current: true },
    { kind: 'branch' as const, name: 'main', current: false },
    { kind: 'tag' as const, name: 'v1', current: false },
  ];
  const texts = (here: string | null) => withPlaces(refChips(labels, withTrees, false), 'a', withTrees, here).map((chip) => `${chip.label.kind}:${chip.text}`);
  expect(texts('C:/work/demo-game/')).toEqual(['place:worktree-03', 'branch:dev', 'branch:main', 'place:worktree-02', 'tag:v1']);
  expect(texts('C:\\work\\demo-game-worktree-02')).toEqual(['place:worktree-03', 'branch:dev', 'place:demo-game', 'branch:main', 'tag:v1']);
  expect(texts(null)).toEqual(['branch:dev', 'branch:main', 'tag:v1']);
});
