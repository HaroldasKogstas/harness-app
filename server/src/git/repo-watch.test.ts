import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, expect, onTestFinished, test } from 'vitest';
import type { GitRead, GitReadResult } from '@harness/extension-api';
import { fixtureEnv, makeRepo, type FixtureRepo } from '../../../test/helpers/git-repo.ts';
import type { RepoFlags } from './pace.ts';
import { createRepos } from './repos-service.ts';
import { gitPlaces, watchRepo } from './repo-watch.ts';

let fixture: FixtureRepo;

beforeAll(() => {
  fixture = makeRepo({ commits: 3, branches: ['feature/a'], merges: 1, tags: ['v1'], stashes: 1, worktrees: ['side'], lfs: { objects: true } });
});

afterAll(() => fixture.dispose());

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const none = (): RepoFlags => ({ tree: false, index: false, head: false, refs: false, state: false });

async function watching<T>(folder: string, body: (after: (action: () => unknown) => Promise<RepoFlags>) => Promise<T>): Promise<T> {
  let got = none();
  const stop = watchRepo(folder, (flags) => {
    for (const name of Object.keys(got) as Array<keyof RepoFlags>) got[name] ||= flags[name] === true;
  });
  try {
    await sleep(300);
    return await body(async (action) => {
      await sleep(400);
      got = none();
      await action();
      await sleep(700);
      return { ...got };
    });
  } finally {
    stop();
  }
}

for (const place of ['main', 'linked'] as const) {
  test(`the watch of a ${place} worktree gives no flag for writes of objects, lfs\\tmp, and logs\\HEAD, and the right flags for a stage, a commit, a new ref, a stash, and a checkout`, async () => {
    const folder = place === 'main' ? fixture.path : (fixture.worktrees[0] ?? '');
    const places = gitPlaces(folder);
    expect(places?.top).toBe(folder);
    const { gitDir, commonDir } = places ?? { gitDir: '', commonDir: '' };
    const git = (...args: string[]): void => void execFileSync('git', args, { cwd: folder, env: fixtureEnv(fixture.root), windowsHide: true, stdio: 'ignore' });
    const write = (file: string, text: string): void => {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.appendFileSync(file, text);
    };

    await watching(folder, async (after) => {
      expect(
        await after(() => {
          write(path.join(commonDir, 'objects', 'ab', `scratch-${place}`), 'x');
          write(path.join(commonDir, 'lfs', 'tmp', `copy-${place}`), 'x');
          write(path.join(gitDir, 'logs', 'HEAD'), '\n');
        }),
      ).toEqual(none());

      await after(() => write(path.join(folder, 'README.md'), `Change in ${place}\n`));
      expect(await after(() => git('add', 'README.md'))).toEqual({ ...none(), index: true });
      expect(await after(() => git('commit', '-q', '-m', `Commit in ${place}`))).toMatchObject({ head: true, refs: true, tree: false, state: false });
      expect(await after(() => git('branch', `new-${place}`))).toEqual({ ...none(), refs: true });

      await after(() => write(path.join(folder, 'README.md'), `Stash in ${place}\n`));
      expect(await after(() => git('stash', 'push', '-q'))).toMatchObject({ tree: true, index: true, refs: true });
      expect(await after(() => git('checkout', '-q', '--detach', 'HEAD~2'))).toMatchObject({ tree: true, index: true, head: true, state: false });
    });
  });
}

test('a folder with no Repo gives flags as soon as it becomes one, two watches of one folder both get them, and an ignored node_modules gives none', async () => {
  const own = makeRepo({ commits: 1 });
  onTestFinished(() => own.dispose());
  const folder = path.join(own.root, 'late');
  fs.mkdirSync(path.join(folder, 'node_modules', 'lib'), { recursive: true });
  fs.writeFileSync(path.join(folder, '.gitignore'), 'node_modules/\n');
  let second = 0;
  onTestFinished(watchRepo(folder, () => (second += 1)));

  await watching(folder, async (after) => {
    expect(await after(() => execFileSync('git', ['init', '-q'], { cwd: folder, env: fixtureEnv(own.root), windowsHide: true, stdio: 'ignore' }))).toMatchObject({ tree: true, head: true, refs: true });
    expect(second).toBeGreaterThan(0);
    expect(await after(() => fs.writeFileSync(path.join(folder, 'node_modules', 'lib', 'index.js'), 'x'))).toEqual(none());
    expect(await after(() => fs.writeFileSync(path.join(folder, 'a.txt'), 'x'))).toEqual({ ...none(), tree: true });
  });
});

test('a Repo that is deleted and made again at the same path is read again as soon as its watch opens again, and the watch then runs as before', async () => {
  const own = makeRepo({ commits: 1 });
  onTestFinished(() => own.dispose());
  const whole = { ...none(), tree: true, index: true, head: true, refs: true, state: true };
  const got: Array<Partial<RepoFlags>> = [];
  onTestFinished(watchRepo(own.path, (flags) => got.push(flags)));
  await sleep(300);
  fs.rmSync(own.path, { recursive: true, force: true });
  fs.mkdirSync(own.path);
  own.git('init', '-q');
  got.length = 0;
  await expect.poll(() => got, { timeout: 5000 }).toContainEqual(whole);
  await sleep(1000);
  got.length = 0;
  fs.writeFileSync(path.join(own.path, 'a.txt'), 'x');
  own.git('add', '.');
  await expect.poll(() => got, { timeout: 5000 }).toEqual(expect.arrayContaining([{ tree: true }, { index: true }]));
});

function makeOld(folder: string, when: Date): void {
  for (const entry of fs.readdirSync(folder, { withFileTypes: true, recursive: true })) fs.utimesSync(path.join(entry.parentPath, entry.name), when, when);
}

test('git moves a linked worktree with folders in it while the Harness watches it', async () => {
  const repo = makeRepo({ commits: 1, worktrees: ['moving'] });
  onTestFinished(() => repo.dispose());
  const folder = repo.worktrees[0] ?? '';
  const target = `${folder}-moved`;
  fs.mkdirSync(path.join(folder, 'src', 'deep'), { recursive: true });
  fs.writeFileSync(path.join(folder, 'src', 'deep', 'a.txt'), 'a');
  await watching(folder, async () => {
    repo.git('worktree', 'move', folder, target);
    return Promise.resolve();
  });
  expect(fs.existsSync(path.join(target, 'src', 'deep', 'a.txt'))).toBe(true);
});

test('no read of the page gives a flag while the watch runs, in a Repo with a changed LFS file and files that were last read hours ago', async () => {
  const own = makeRepo({ commits: 3, branches: ['feature/a'], merges: 1, tags: ['v1'], stashes: 1, lfs: { objects: true } });
  onTestFinished(() => own.dispose());
  const folder = own.path;
  fs.writeFileSync(path.join(folder, 'asset.bin'), 'changed LFS content\n');
  fs.writeFileSync(path.join(folder, 'new-file.txt'), 'untracked\n');
  makeOld(folder, new Date(Date.now() - 3 * 3_600_000));
  const repos = createRepos();
  const reads: Array<Omit<GitRead, 'folder'>> = [
    { kind: 'meta', args: ['rev-parse', '--show-toplevel', '--git-dir', '--git-common-dir', '--is-bare-repository', 'HEAD'] },
    { kind: 'meta', args: ['rev-parse', '--abbrev-ref', 'HEAD'] },
    { kind: 'meta', args: ['rev-list', '--count', 'HEAD'] },
    { kind: 'meta', args: ['merge-base', 'HEAD', 'feature/a'] },
    { kind: 'status', args: ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all'] },
    { kind: 'status', args: ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all', '--ignored'] },
    { kind: 'refs', args: ['for-each-ref', '--format=%(refname)%00%(objectname)%00%(upstream)%00%(upstream:track)%00%(worktreepath)%00%(creatordate:unix)'] },
    { kind: 'refs', args: ['stash', 'list', '--format=%H%x00%P%x00%s%x00%ct'] },
    { kind: 'refs', args: ['worktree', 'list', '--porcelain'] },
    { kind: 'refs', args: ['ls-files', '--stage', '-z'] },
    { kind: 'log', args: ['log', '--all', '--date-order', '-z', '--format=%H%x00%P%x00%an%x00%ae%x00%at%x00%s%x00%b'] },
    { kind: 'log', args: ['log', '-g', '--format=%H', 'refs/stash'] },
    { kind: 'diff', args: ['show', '--format=%H%n%P%n%an%n%B', '--name-status', '-z', '-M', 'HEAD'] },
    { kind: 'diff', args: ['diff', '--name-status', '-z', '-M'] },
    { kind: 'diff', args: ['diff', '--cached', '--name-status', '-z'] },
    { kind: 'diff', args: ['diff', '-U3', '--', 'asset.bin'] },
    { kind: 'diff', args: ['diff', 'HEAD', '-U3'] },
    { kind: 'diff', args: ['diff', '--numstat', '-z', 'HEAD~1', 'HEAD'] },
    { kind: 'blob', args: ['cat-file', '--batch-check'], input: 'HEAD:asset.bin\nHEAD:README.md\n' },
    { kind: 'blob', args: ['cat-file', '-p', 'HEAD:asset.bin'] },
    { kind: 'blob', args: ['ls-tree', '-l', '-z', 'HEAD'] },
    { kind: 'history', args: ['blame', '--porcelain', 'HEAD', '--', 'README.md'] },
    { kind: 'history', args: ['log', '--follow', '--format=%H', '--', 'README.md'] },
    { kind: 'search', args: ['log', '--all', '-i', '--grep=commit', '--format=%H'] },
  ];
  await watching(folder, async (after) => {
    let results: GitReadResult[] = [];
    const flags = await after(async () => {
      results = await Promise.all(reads.map((read) => repos.read({ folder, ...read })));
    });
    expect(results.filter((result) => !result.ok)).toEqual([]);
    expect(flags).toEqual(none());
  });
});
