import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { createProjectRepos, originUrl } from './project-repos.ts';

let root = '';

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'project-repos-'));
});

afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const write = (file: string, text: string): string => {
  const full = path.join(root, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, text);
  return full;
};

const config = (url: string, name = 'origin'): string => `[core]\n\tbare = false\n[remote "${name}"]\n\turl = ${url}\n\tfetch = +refs/heads/*:refs/remotes/${name}/*\n[branch "main"]\n\tremote = ${name}\n`;

async function repoOf(folder: string): Promise<string | null> {
  const repos = createProjectRepos();
  repos.of(path.join(root, folder));
  await repos.settled();
  const repo = repos.of(path.join(root, folder));
  repos.close();
  return repo;
}

test('the remote origin wins, else the only remote, and two others give none', () => {
  expect(originUrl(config('https://a/one', 'up') + config('https://a/two'))).toBe('https://a/two');
  expect(originUrl(config('https://a/one', 'up'))).toBe('https://a/one');
  expect(originUrl(config('https://a/one', 'up') + config('https://a/two', 'down'))).toBeNull();
  expect(originUrl('[core]\n\turl = https://a/no\n')).toBeNull();
});

test('a repo folder, a folder inside it, a worktree, and a submodule give their repo', async () => {
  write('game/.git/config', config('https://demo-user:SECRET@github.com/demo/game.git'));
  fs.mkdirSync(path.join(root, 'game', 'Tools', 'Editor'), { recursive: true });
  write('game/.git/worktrees/fix/commondir', '../..\n');
  write('fix/.git', `gitdir: ${path.join(root, 'game', '.git', 'worktrees', 'fix')}\n`);
  write('game/.git/modules/lib/config', config('git@github.com:demo/lib.git'));
  write('game/lib/.git', 'gitdir: ../.git/modules/lib\n');
  expect(await repoOf('game')).toBe('github.com/demo/game');
  expect(await repoOf('game/Tools/Editor')).toBe('github.com/demo/game#tools/editor');
  expect(await repoOf('fix')).toBe('github.com/demo/game');
  expect(await repoOf('game/lib')).toBe('github.com/demo/lib');
  expect(await repoOf('gone')).toBeNull();
});

test('a changed remote shows at the next look, and a folder that is away keeps its last answer', async () => {
  const file = write('game/.git/config', config('git@github.com:demo/game.git'));
  const project = path.join(root, 'game');
  const repos = createProjectRepos({ againMs: 1 });
  const seen: string[] = [];
  repos.subscribe((changed) => seen.push(changed));
  repos.seed(project, 'github.com/demo/game');
  expect(repos.of(project)).toBe('github.com/demo/game');
  await repos.settled();
  expect(seen).toEqual([]);
  fs.writeFileSync(file, config('git@github.com:demo/moved.git'));
  fs.utimesSync(file, new Date(), new Date(Date.now() + 5000));
  await expect.poll(() => repos.of(project)).toBe('github.com/demo/moved');
  expect(seen).toEqual([project]);
  fs.renameSync(project, path.join(root, 'away'));
  await repos.settled();
  repos.of(project);
  await repos.settled();
  expect(repos.of(project)).toBe('github.com/demo/moved');
  repos.close();
});

test('a drive that never answers holds back only its own Projects', async () => {
  const never = new Promise<never>(() => {});
  write('game/.git/config', config('git@github.com:demo/game.git'));
  const drive = root.slice(0, 1).toLowerCase() === 'z' ? 'y' : 'z';
  const files = { stat: ((file: string) => (file.toLowerCase().startsWith(`${drive}:`) ? never : fs.promises.stat(file))) as typeof fs.promises.stat, readFile: fs.promises.readFile };
  const repos = createProjectRepos({ files });
  expect(repos.of(`${drive}:\\work\\demo`)).toBeNull();
  repos.of(path.join(root, 'game'));
  await expect.poll(() => repos.of(path.join(root, 'game'))).toBe('github.com/demo/game');
  repos.close();
});
