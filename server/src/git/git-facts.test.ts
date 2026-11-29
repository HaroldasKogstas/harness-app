import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { gitFacts, gitWorktrees, watchGit } from './git-facts.ts';

let tmp: string;
let repo: string;

function git(cwd: string, ...args: string[]): void {
  execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], {
    cwd,
    windowsHide: true,
    stdio: 'ignore',
    env: Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith('GIT_'))),
  });
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-git-'));
  repo = path.join(tmp, 'demo');
  fs.mkdirSync(repo);
  git(repo, 'init', '--quiet', '--initial-branch=main');
  fs.writeFileSync(path.join(repo, 'a.txt'), 'one\ntwo\nthree\n');
  git(repo, 'add', '.');
  git(repo, 'commit', '--quiet', '-m', 'first');
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
});

test('the git facts of a folder give the branch, the main worktree, and the staged plus unstaged lines, with no untracked files', async () => {
  expect(await gitFacts(repo)).toEqual({ branch: 'main', commit: null, worktree: null, added: 0, removed: 0 });

  fs.writeFileSync(path.join(repo, 'a.txt'), 'one\nTWO\nthree\nfour\n');
  git(repo, 'add', 'a.txt');
  fs.appendFileSync(path.join(repo, 'a.txt'), 'five\n');
  fs.writeFileSync(path.join(repo, 'untracked.txt'), 'not counted\n');

  expect(await gitFacts(repo)).toEqual({ branch: 'main', commit: null, worktree: null, added: 3, removed: 1 });
});

test('a detached HEAD gives the short commit ID, a linked worktree gives its name, and a folder that is no git repo gives null', async () => {
  git(repo, 'checkout', '--quiet', '--detach');
  const detached = await gitFacts(repo);
  expect(detached).toMatchObject({ branch: null, worktree: null });
  expect(detached?.commit).toMatch(/^[0-9a-f]{7,}$/);

  git(repo, 'checkout', '--quiet', 'main');
  const linked = path.join(tmp, 'wt-feature');
  git(repo, 'worktree', 'add', '--quiet', '-b', 'feature/bell', linked);
  expect(await gitFacts(linked)).toEqual({ branch: 'feature/bell', commit: null, worktree: 'wt-feature', added: 0, removed: 0 });

  const plain = path.join(tmp, 'plain');
  fs.mkdirSync(plain);
  expect(await gitFacts(plain)).toBeNull();
  expect(await gitFacts(path.join(tmp, 'gone'))).toBeNull();
});

test('the worktree list gives the main folder and each linked worktree with its branch, the short commit ID of a detached HEAD, and an off row for a gone folder, from any folder of the repo', async () => {
  const one = path.join(tmp, 'demo-worktree-01');
  const two = path.join(tmp, 'demo-worktree-02');
  const gone = path.join(tmp, 'demo-worktree-03');
  git(repo, 'worktree', 'add', '--quiet', '-b', 'one', one);
  git(repo, 'worktree', 'add', '--quiet', '--detach', two);
  git(repo, 'worktree', 'add', '--quiet', '-b', 'three', gone);
  fs.rmSync(gone, { recursive: true, force: true });
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8', windowsHide: true }).trim();

  const rows = await gitWorktrees(one);
  expect(rows).toEqual([
    { path: path.resolve(repo), name: 'demo', branch: 'main', commit: null, main: true, off: null },
    { path: path.resolve(one), name: 'demo-worktree-01', branch: 'one', commit: null, main: false, off: null },
    { path: path.resolve(two), name: 'demo-worktree-02', branch: null, commit: head.slice(0, 7), main: false, off: null },
    { path: path.resolve(gone), name: 'demo-worktree-03', branch: 'three', commit: null, main: false, off: 'The folder is gone' },
  ]);
  expect(await gitWorktrees(repo)).toEqual(rows);

  const plain = path.join(tmp, 'plain');
  fs.mkdirSync(plain);
  expect(await gitWorktrees(plain)).toBeNull();
  expect(await gitWorktrees(path.join(tmp, 'missing'))).toBeNull();
});

test('a watch of a folder tells its listener after a file event, once for a burst', async () => {
  const listener = vi.fn();
  const stop = watchGit(repo, listener);
  try {
    fs.writeFileSync(path.join(repo, 'a.txt'), 'changed\n');
    fs.writeFileSync(path.join(repo, 'b.txt'), 'new\n');
    await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(1));
  } finally {
    stop();
  }
});

test('a watch skips the git folder, the worktrees folder, and the work folders of a Unity Project, but not a new branch', async () => {
  fs.mkdirSync(path.join(repo, 'ProjectSettings'));
  fs.writeFileSync(path.join(repo, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: 6000.3.9f1\n');
  const noise = [
    path.join('.git', 'lfs', 'tmp', 'copy'),
    path.join('.git', 'objects', 'scratch'),
    path.join('.claude', 'worktrees', 'w', 'x.txt'),
    path.join('Library', 'ArtifactDB'),
    path.join('Temp', 'a'),
    path.join('Logs', 'b'),
    path.join('obj', 'c'),
  ];
  for (const file of noise) fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  const listener = vi.fn();
  const stop = watchGit(repo, listener);
  try {
    for (const file of noise) fs.writeFileSync(path.join(repo, file), 'x');
    await new Promise((resolve) => setTimeout(resolve, 1000));
    expect(listener).not.toHaveBeenCalled();
    git(repo, 'switch', '--quiet', '-c', 'other');
    await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(1));
  } finally {
    stop();
  }
});

test('in a folder that is no Unity Project, a Library folder is part of the work tree', async () => {
  fs.mkdirSync(path.join(repo, 'Library'));
  const listener = vi.fn();
  const stop = watchGit(repo, listener);
  try {
    fs.writeFileSync(path.join(repo, 'Library', 'notes.txt'), 'x');
    await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(1));
  } finally {
    stop();
  }
});

test('the git facts of one folder run one at a time, and the calls during a run share one later run', async () => {
  const first = gitFacts(repo);
  const second = gitFacts(repo);
  const third = gitFacts(`${repo}${path.sep}`);
  expect(second).toBe(third);
  expect(second).not.toBe(first);
  fs.appendFileSync(path.join(repo, 'a.txt'), 'four\n');
  await first;
  expect(await second).toEqual({ branch: 'main', commit: null, worktree: null, added: 1, removed: 0 });
  const fourth = gitFacts(repo);
  expect(fourth).not.toBe(second);
  await fourth;
});

test('the unstaged count runs no LFS filter, so a stuck LFS filter cannot hold the git facts', async () => {
  fs.writeFileSync(path.join(repo, 'song.bank'), Buffer.from([0, 1, 2, 3]));
  git(repo, 'add', 'song.bank');
  git(repo, 'commit', '--quiet', '-m', 'bank');
  fs.writeFileSync(path.join(repo, '.gitattributes'), '*.bank filter=lfs -text\n');
  git(repo, 'config', 'filter.lfs.process', 'sleep 25');
  git(repo, 'config', 'filter.lfs.required', 'true');
  fs.writeFileSync(path.join(repo, 'song.bank'), Buffer.from([4, 5, 6, 7, 8]));
  fs.appendFileSync(path.join(repo, 'a.txt'), 'four\n');
  expect(await gitFacts(repo)).toEqual({ branch: 'main', commit: null, worktree: null, added: 1, removed: 0 });
});

test('the git facts never write the index, so they never take index.lock while the user runs git', async () => {
  const index = path.join(repo, '.git', 'index');
  const old = new Date(Date.now() - 60_000);
  fs.utimesSync(path.join(repo, 'a.txt'), old, old);
  const before = fs.statSync(index).mtimeMs;
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(await gitFacts(repo)).toEqual({ branch: 'main', commit: null, worktree: null, added: 0, removed: 0 });
  expect(fs.statSync(index).mtimeMs).toBe(before);
});
