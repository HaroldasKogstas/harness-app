import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import type { GitOperationStart, GitOperationView, GitRead, GitReadResult } from '@harness/extension-api';
import type { GitServer } from '../../server.ts';
import { createBranch } from './branch.ts';
import { nameClash, nameWarning, refNameProblem } from '../../ref-names.ts';
import { createTag } from './tag.ts';
import { createRestore } from './restore.ts';
import { createStash } from './stash.ts';
import { folderCompletion } from '../../ui/branch/state.ts';

type FixtureRepo = { root: string; path: string; env: Record<string, string>; git(...args: string[]): string; dispose(): void };

function makeRepo(options: { branches?: string[]; tags?: Array<string | { name: string; message: string }>; remote?: boolean } = {}): FixtureRepo {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-branch-')));
  const folder = path.join(root, 'repo');
  fs.mkdirSync(folder);
  const config = path.join(root, 'gitconfig');
  fs.writeFileSync(config, '[user]\n\tname = Fixture Author\n\temail = fixture@example.com\n[init]\n\tdefaultBranch = main\n[core]\n\tautocrlf = false\n');
  const kept = Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined && !entry[0].toUpperCase().startsWith('GIT_'));
  const env = { ...Object.fromEntries(kept), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: config, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', LC_ALL: 'C' };
  const run = (cwd: string, args: string[]): string => execFileSync('git', args, { cwd, env, encoding: 'utf8', windowsHide: true });
  const git = (...args: string[]): string => run(folder, args);
  const commit = (file: string, message: string): void => {
    fs.writeFileSync(path.join(folder, file), `${message}\n`);
    git('add', '--', file);
    git('commit', '-q', '-m', message);
  };
  git('init', '-q', '-b', 'main');
  commit('README.md', 'First commit');
  for (const branch of options.branches ?? []) {
    git('checkout', '-q', '-b', branch);
    commit(`${branch}.txt`, `Work on ${branch}`);
    git('checkout', '-q', 'main');
  }
  for (const tag of options.tags ?? []) {
    if (typeof tag === 'string') git('tag', tag);
    else git('tag', '-a', tag.name, '-m', tag.message);
  }
  if (options.remote === true) {
    const remote = path.join(root, 'remote.git');
    run(root, ['init', '-q', '--bare', '-b', 'main', remote]);
    git('remote', 'add', 'origin', remote);
    git('push', '-q', '-u', 'origin', '--all');
    git('push', '-q', 'origin', '--tags');
  }
  return { root, path: folder, env, git, dispose: () => fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) };
}

const repos: FixtureRepo[] = [];

afterEach(() => {
  for (const repo of repos.splice(0)) repo.dispose();
});

function serverFor(fixture: FixtureRepo) {
  repos.push(fixture);
  const { env } = fixture;
  const exec = (args: string[], input?: string): { ok: boolean; stdout: string; stderr: string } => {
    try {
      return { ok: true, stdout: execFileSync('git', args, { cwd: fixture.path, env, encoding: 'utf8', windowsHide: true, input, stdio: ['pipe', 'pipe', 'pipe'] }), stderr: '' };
    } catch (error) {
      return { ok: false, stdout: '', stderr: String((error as { stderr?: unknown }).stderr ?? error) };
    }
  };
  const read = async (request: GitRead): Promise<GitReadResult> => {
    const result = exec(request.args, request.input);
    return result.ok ? { ok: true, stdout: result.stdout, cut: false } : { ok: false, reason: 'failed', code: 1, stderr: result.stderr };
  };
  const runOperation = async (_repo: string, start: Omit<GitOperationStart, 'folder'>): Promise<{ operation: GitOperationView }> => {
    let output = '';
    let state: GitOperationView['state'] = 'done';
    for (const step of start.steps) {
      const file = path.join(fixture.root, 'input.txt');
      if (step.input !== undefined) fs.writeFileSync(file, step.input);
      const result = exec(
        step.args.map((arg) => (arg === '{input}' ? file : arg.replace(/^\{stash:(\w+)\}$/, (_all, sha: string) => `stash@{${fixture.git('stash', 'list', '--format=%H').split('\n').indexOf(sha)}}`))),
        step.args.includes('{input}') ? undefined : step.input,
      );
      output += result.stdout + result.stderr;
      if (!result.ok) {
        state = 'failed';
        break;
      }
    }
    return { operation: { id: 'op', folder: fixture.path, kind: start.kind, title: start.title, command: '', state, waitsFor: null, failure: null, startedAt: 0, endedAt: 1, code: state === 'done' ? 0 : 1, progress: null, output, automatic: false, survives: false } };
  };
  const git = { api: { core: { repos: { read } }, settings: { get: () => undefined } }, repos: { pathOf: () => fixture.path }, queue: { runOperation } } as unknown as GitServer;
  return { branch: createBranch(git).actions, tag: createTag(git).actions, stash: createStash(git).actions, restore: createRestore(git).actions, git: fixture.git };
}

const repo = 'fixture';

test('a delete of a branch that is not merged names the commits that only it has, and the delete with its remote branch removes both', async () => {
  const { branch, git } = serverFor(makeRepo({ branches: ['topic'], remote: true }));
  git('branch', 'merged', 'main');
  git('checkout', '-q', '-b', 'solo');
  git('commit', '-q', '--allow-empty', '-m', 'Only on solo');
  git('checkout', '-q', 'topic');
  git('commit', '-q', '--allow-empty', '-m', 'Only on topic');
  git('checkout', '-q', 'main');

  const plan = await branch.branchDeletePlan({ repo, names: ['solo', 'merged', 'topic'] });
  expect(plan.rows).toEqual([
    { name: 'solo', merged: false, only: 1, upstream: null },
    { name: 'merged', merged: true, only: 0, upstream: null },
    { name: 'topic', merged: false, only: 1, upstream: 'origin/topic' },
  ]);
  expect((await branch.branchDeletePlan({ repo, names: ['topic', 'origin/topic'] })).rows[0]?.only).toBe(2);

  const done = await branch.branchDelete({ repo, names: ['solo', 'merged', 'topic'], remotes: true, force: true, seen: plan.seen });
  expect(done.operation.state).toBe('done');
  expect(git('branch', '--format=%(refname:short)').trim()).toBe('main');
  expect(git('ls-remote', 'origin', 'refs/heads/topic').trim()).toBe('');
  expect(git('ls-remote', 'origin', 'refs/heads/main').trim()).not.toBe('');
});

test('Undo brings a deleted branch back with its upstream and its remote branch, a tag with its message, and stashes in their order', async () => {
  const fixture = makeRepo({ branches: ['topic'], tags: [{ name: 'v1', message: 'First release' }], remote: true });
  const { branch, tag, stash, restore, git } = serverFor(fixture);
  for (const text of ['one', 'two', 'three']) {
    fs.writeFileSync(path.join(fixture.path, 'README.md'), `${text}\n`);
    git('stash', 'push', '-q', '-m', text);
  }
  const state = () => [git('for-each-ref', '--format=%(refname) %(objectname) %(upstream)'), git('ls-remote', 'origin'), git('stash', 'list')];
  const before = state();
  const { seen } = await branch.branchDeletePlan({ repo, names: ['topic'] });
  const [, , newest] = git('stash', 'list', '--format=%H').trim().split('\n').reverse();
  const middle = git('rev-parse', 'stash@{1}').trim();
  const answers = [
    await stash.stashDrop({ repo, shas: [middle, newest ?? ''] }),
    await branch.branchDelete({ repo, names: ['topic'], remotes: true, force: true, seen }),
    await tag.tagDelete({ repo, names: ['v1'], remote: 'origin' }),
  ];
  expect(answers.map((answer) => answer.operation.state)).toEqual(['done', 'done', 'done']);
  expect(git('ls-remote', 'origin')).not.toMatch(/topic|v1/);
  for (const { deleted } of answers) expect((await restore.restoreDeleted({ repo, deleted })).operation.state).toBe('done');
  expect(state()).toEqual(before);
});

test('a delete of a remote branch stops when somebody pushed to it after the last fetch, and it works when the remote branch is gone already', async () => {
  const fixture = makeRepo({ branches: ['topic'], remote: true });
  const { branch, git } = serverFor(fixture);
  const { seen } = await branch.branchDeletePlan({ repo, names: ['topic'] });
  const remote = path.join(fixture.root, 'remote.git');
  execFileSync('git', ['update-ref', 'refs/heads/topic', git('commit-tree', 'main^{tree}', '-m', 'Pushed by someone else', '-p', 'topic').trim()], { cwd: fixture.path, env: { ...fixture.env, GIT_DIR: remote, GIT_ALTERNATE_OBJECT_DIRECTORIES: path.join(fixture.path, '.git', 'objects') }, windowsHide: true });
  await expect(branch.branchDelete({ repo, names: ['topic'], remotes: true, force: true, seen })).rejects.toThrow('origin/topic has commits that you have not seen');
  expect(git('branch', '--list', 'topic').trim()).toBe('topic');

  execFileSync('git', ['update-ref', '-d', 'refs/heads/topic'], { cwd: remote, env: fixture.env, windowsHide: true });
  expect((await branch.branchDelete({ repo, names: ['topic'], remotes: true, force: true, seen })).operation.state).toBe('done');
  expect(git('branch', '-a', '--list', '*topic*').trim()).toBe('');

  git('branch', 'moved');
  const plan = await branch.branchDeletePlan({ repo, names: ['moved'] });
  git('branch', '-f', 'moved', git('commit-tree', 'main^{tree}', '-m', 'Made by another program', '-p', 'main').trim());
  await expect(branch.branchDelete({ repo, names: ['moved'], remotes: false, force: true, seen: plan.seen })).rejects.toThrow('moved has other commits now');
});

test('a checkout that discards keeps the untracked files, and a checkout with stash and reapply brings the changes back', async () => {
  const fixture = makeRepo({ branches: ['feature'] });
  const { branch, git } = serverFor(fixture);
  fs.appendFileSync(path.join(fixture.path, 'README.md'), 'Local change\n');
  fs.writeFileSync(path.join(fixture.path, 'new.txt'), 'untracked\n');

  const stashed = await branch.checkout({ repo, ref: 'feature', changes: 'stash', track: null, detach: false, sync: 'none', submodules: true });
  expect(stashed.operation.state).toBe('done');
  expect(git('branch', '--show-current').trim()).toBe('feature');
  expect(fs.readFileSync(path.join(fixture.path, 'README.md'), 'utf8')).toContain('Local change');
  expect(git('stash', 'list').trim()).toBe('');

  const discarded = await branch.checkout({ repo, ref: 'main', changes: 'discard', track: null, detach: false, sync: 'none', submodules: true });
  expect(discarded.operation.state).toBe('done');
  expect(git('branch', '--show-current').trim()).toBe('main');
  expect(fs.readFileSync(path.join(fixture.path, 'README.md'), 'utf8')).not.toContain('Local change');
  expect(fs.existsSync(path.join(fixture.path, 'new.txt'))).toBe(true);
});

test('a checkout that resets the local branch to its remote branch keeps the local changes, and git refuses when they are in the way', async () => {
  const fixture = makeRepo({ branches: ['feature'], remote: true });
  const { branch, git } = serverFor(fixture);
  git('checkout', '-q', 'feature');
  git('commit', '-q', '--allow-empty', '-m', 'Only here');
  git('checkout', '-q', 'main');
  const readme = path.join(fixture.path, 'README.md');
  fs.appendFileSync(readme, 'Local change\n');
  const reset = { repo, ref: 'refs/remotes/origin/feature', changes: 'keep' as const, track: 'feature', detach: false, sync: 'reset' as const, submodules: false };
  expect((await branch.checkout(reset)).operation.state).toBe('done');
  expect(git('rev-parse', 'feature')).toBe(git('rev-parse', 'origin/feature'));
  expect(fs.readFileSync(readme, 'utf8')).toContain('Local change');

  git('commit', '-q', '-am', 'Committed here');
  fs.appendFileSync(readme, 'Second change\n');
  expect((await branch.checkout(reset)).operation.state).toBe('failed');
  expect(fs.readFileSync(readme, 'utf8')).toContain('Second change');
});

test('a delete of a tag on the remote too removes the tag here and on the remote, and keeps the other tags', async () => {
  const { tag, git } = serverFor(makeRepo({ tags: ['v1', { name: 'v2', message: 'Second release' }], remote: true }));
  const details = await tag.tagDetails({ repo, name: 'v2' });
  expect(details).toMatchObject({ name: 'v2', tagger: 'Fixture Author <fixture@example.com>', message: 'Second release' });
  expect(details.sha).toBe(git('rev-parse', 'v2^{commit}').trim());
  const done = await tag.tagDelete({ repo, names: ['v1'], remote: 'origin' });
  expect(done.operation.state).toBe('done');
  expect(git('tag').trim()).toBe('v2');
  expect(git('ls-remote', '--tags', 'origin').trim()).not.toContain('refs/tags/v1');
  expect(git('ls-remote', '--tags', 'origin').trim()).toContain('refs/tags/v2');
});

test('a ref name check says why git refuses a name, and a branch name cannot clash with a folder of branches', () => {
  expect(refNameProblem('feature/new-thing')).toBeNull();
  expect(refNameProblem('has space')).not.toBeNull();
  expect(refNameProblem('a..b')).not.toBeNull();
  expect(refNameProblem('ends.lock')).not.toBeNull();
  expect(refNameProblem('folder/')).not.toBeNull();
  expect(refNameProblem('-x')).not.toBeNull();
  expect(nameClash('Main', ['main'], 'branch')).toContain('exists');
  expect(nameClash('main/x', ['main'], 'branch')).toContain('cannot be in a folder');
  expect(nameClash('feature', ['feature/a'], 'branch')).toContain('folder');
  expect(nameClash('feature/b', ['feature/a'], 'branch')).toBeNull();
});

test('the name warning follows the text at each key and never shows an answer for an older text', () => {
  const old = { name: 'feature/', error: 'A name cannot start or end with "/", or have "//".' };
  expect(nameWarning('feature/a', old)).toBeNull();
  expect(nameWarning('feature/', null)).toBe(old.error);
  expect(nameWarning('feature/a b', old)).toBe('A name cannot have a space.');
  expect(nameWarning('main', { name: 'main', error: 'A branch with this name exists: main' })).toContain('exists');
  expect(nameWarning('', old)).toBeNull();
});

test('Tab in a branch name completes the folder names of the branches', () => {
  const names = ['feature/audio', 'feature/ui/menu', 'fix/crash', 'main'];
  expect(folderCompletion('fe', names)).toBe('feature/');
  expect(folderCompletion('f', names)).toBeNull();
  expect(folderCompletion('feature/u', names)).toBe('feature/ui/');
  expect(folderCompletion('feature/', names)).toBe('feature/ui/');
  expect(folderCompletion('main', names)).toBeNull();
});

test('an option-like remote or tag name in a tag action starts no program and reads no file', async () => {
  const fixture = makeRepo();
  const { tag } = serverFor(fixture);
  const secret = path.join(fixture.root, 'secret.txt');
  fs.writeFileSync(secret, 'made-up secret\n');
  await Promise.resolve(tag.tagDelete({ repo, names: ['a', 'b'], remote: '--receive-pack=touch pushed-marker' })).catch(() => null);
  expect.soft(fs.existsSync(path.join(fixture.path, 'pushed-marker')), 'push --receive-pack').toBe(false);
  await Promise.resolve(tag.tagCreate({ repo, name: `--file=${secret}`, at: 'leak', message: null, push: false, remote: null })).catch(() => null);
  const leaked = await Promise.resolve(tag.tagDetails({ repo, name: 'leak' })).catch(() => null);
  expect.soft(leaked?.message ?? null, 'tag --file').toBeNull();
});
