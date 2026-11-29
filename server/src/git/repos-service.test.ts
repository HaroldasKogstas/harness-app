import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { makeRepo, type FixtureRepo } from '../../../test/helpers/git-repo.ts';
import { createRepos } from './repos-service.ts';

let fixture: FixtureRepo;

beforeAll(() => {
  fixture = makeRepo({ commits: 3, branches: ['feature/a'], merges: 1, tags: ['v1', { name: 'v2', message: 'Release two' }], stashes: 1, worktrees: ['side'], lfs: { objects: true }, remote: true, big: 40 });
});

afterAll(() => fixture.dispose());

test('the fixture helper makes a Repo with commits, a merge, branches, tags, a stash, a worktree, an LFS file, and a folder remote, in a temp folder', () => {
  expect(fixture.path.startsWith(fixture.root)).toBe(true);
  expect(Number(fixture.git('rev-list', '--count', 'main').trim())).toBe(3 + 40 + 3 + 1);
  expect(fixture.git('rev-list', '--merges', '--count', 'main').trim()).toBe('1');
  expect(fixture.git('branch', '--format=%(refname:short)').trim().split('\n').sort()).toEqual(['feature/a', 'main', 'side', 'topic-1']);
  expect(fixture.git('for-each-ref', '--format=%(refname:short) %(objecttype)', 'refs/tags').trim().split('\n')).toEqual(['v1 commit', 'v2 tag']);
  expect(fixture.git('stash', 'list').trim().split('\n')).toHaveLength(1);
  expect(fixture.worktrees.map((folder) => path.basename(folder))).toEqual(['repo-side']);
  expect(fixture.git('ls-remote', '--heads', 'origin').trim().split('\n')).toHaveLength(3);
  expect(fs.existsSync(path.join(fixture.path, '.git', 'lfs', 'objects', fixture.lfsOid?.slice(0, 2) ?? '', fixture.lfsOid?.slice(2, 4) ?? '', fixture.lfsOid ?? ''))).toBe(true);
  expect(fixture.git('status', '--porcelain').trim()).toBe('');
});

test('a read gives the output of git, and a folder that is not a Repo gives not-a-repo', async () => {
  const repos = createRepos();
  const log = await repos.read({ folder: fixture.path, args: ['log', '--format=%s', '-3', 'main'], kind: 'log' });
  expect(log).toEqual({ ok: true, stdout: "Add an LFS file\nMerge branch 'topic-1'\nMain work beside topic-1\n", cut: false });

  const outside = await repos.read({ folder: fixture.root, args: ['status'], kind: 'status' });
  expect(outside).toMatchObject({ ok: false, reason: 'not-a-repo' });
});

test('a read with a cut limit gives the first part and says that it is cut', async () => {
  const repos = createRepos();
  const result = await repos.read({ folder: fixture.path, args: ['log', '--format=%H'], kind: 'log', cutAt: 100 });
  expect(result).toMatchObject({ ok: true, cut: true });
  expect(result.ok && result.stdout.length).toBe(100);
});

test('a stream gives the text in parts and an empty stdout in its result, and a canceled stream says canceled', async () => {
  const repos = createRepos();
  const parts: string[] = [];
  const stream = repos.stream({ folder: fixture.path, args: ['rev-list', '--count', 'main'], kind: 'log' }, (text) => parts.push(text));
  expect(await stream.done).toEqual({ ok: true, stdout: '', cut: false });
  expect(parts.join('').trim()).toBe('47');

  const canceled = repos.stream({ folder: fixture.path, args: ['rev-list', 'main'], kind: 'log' }, () => {});
  canceled.cancel();
  expect(await canceled.done).toMatchObject({ ok: false, reason: 'canceled' });
});

test('the reads with one key in one folder share a run, an operation says that slice 2 brings it, and a blob link names its parts', async () => {
  const repos = createRepos();
  const read = { folder: fixture.path, args: ['rev-parse', 'HEAD'], kind: 'meta' as const, key: 'head' };
  const [first, second] = await Promise.all([repos.read(read), repos.read(read)]);
  expect(first).toEqual(second);

  expect(await repos.run({ folder: fixture.path, kind: 'commit', title: 'Commit', steps: [{ args: ['commit'] }], network: false })).toMatchObject({ state: 'failed', failure: 'other' });
  expect(repos.operations()).toEqual([]);
  expect(repos.blobUrl({ folder: 'C:\\work\\demo', rev: 'HEAD', path: 'a b.png' })).toBe('/git-blob?folder=C%3A%5Cwork%5Cdemo&rev=HEAD&path=a+b.png');
  expect(repos.blobUrl({ folder: 'C:\\work\\demo', lfs: 'abc' })).toBe('/git-blob?folder=C%3A%5Cwork%5Cdemo&lfs=abc');
});
