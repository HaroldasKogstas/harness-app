import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import type { GitOperationStart, GitOperationView, GitRead, GitReadResult } from '@harness/extension-api';
import type { GitServer } from '../../server.ts';
import { createQueue } from './queue.ts';
import { createPatch, newFilePatch, parseNumstat } from './patch.ts';
import { createWorktree } from './worktree.ts';
import { createCommit } from '../commit.ts';
import { createConflict } from './conflict.ts';
import { createSubmodule } from './submodule.ts';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

function fixture() {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-patch-')));
  roots.push(root);
  const config = path.join(root, 'gitconfig');
  fs.writeFileSync(config, '[user]\n\tname = Fixture\n\temail = fixture@example.com\n[init]\n\tdefaultBranch = main\n[core]\n\tautocrlf = false\n');
  const kept = Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined && !entry[0].toUpperCase().startsWith('GIT_'));
  const env = { ...Object.fromEntries(kept), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: config, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', LC_ALL: 'C' };
  const repo = path.join(root, 'repo');
  fs.mkdirSync(repo);
  const git = (folder: string, ...args: string[]): string => execFileSync('git', args, { cwd: folder, env, encoding: 'utf8', windowsHide: true });
  const write = (file: string, text: string | Buffer): void => {
    fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    fs.writeFileSync(path.join(repo, file), text);
  };
  git(repo, 'init', '-q', '-b', 'main');
  write('a.txt', 'one\ntwo\nthree\n');
  write('b.txt', 'bee\n');
  git(repo, 'add', '.');
  git(repo, 'commit', '-q', '-m', 'First');
  write('a.txt', 'one\ntwo changed\nthree\n');
  git(repo, 'commit', '-q', '-am', 'Second');
  write('c.txt', 'sea\r\nwith CRLF\r\n');
  git(repo, 'add', '.');
  git(repo, 'commit', '-q', '-m', 'Third');

  const exec = (folder: string, args: string[], input?: string): Promise<{ ok: boolean; stdout: string; stderr: string }> =>
    new Promise((resolve) => {
      const child = execFile('git', args, { cwd: folder, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true }, (error, stdout, stderr) => resolve({ ok: error === null, stdout, stderr }));
      child.stdin?.end(input ?? '');
    });
  const read = async (request: GitRead): Promise<GitReadResult> => {
    const result = await exec(request.folder, request.args, request.input);
    return result.ok ? { ok: true, stdout: result.stdout, cut: false } : { ok: false, reason: 'failed', code: 1, stderr: result.stderr };
  };
  const runs: GitOperationStart[] = [];
  const run = async (start: GitOperationStart): Promise<GitOperationView> => {
    runs.push(start);
    let output = '';
    let ok = true;
    for (const step of start.steps) {
      const file = path.join(root, `input-${runs.length}`);
      const usesFile = step.args.some((arg) => arg.includes('{input}'));
      if (usesFile) fs.writeFileSync(file, step.input ?? '');
      const result = await exec(start.folder, step.args.map((arg) => arg.replaceAll('{input}', file)), usesFile ? undefined : step.input);
      output += result.stdout + result.stderr;
      if (!result.ok) {
        ok = false;
        break;
      }
    }
    return { id: `op-${runs.length}`, folder: start.folder, kind: start.kind, title: start.title, command: '', state: ok ? 'done' : 'failed', waitsFor: null, failure: ok ? null : 'other', startedAt: 0, endedAt: 1, code: ok ? 0 : 1, progress: null, output, automatic: false, survives: false };
  };
  const id = repo.toLowerCase();
  const open = new Map([[id, repo]]);
  const closed: string[] = [];
  const server = {
    api: { core: { repos: { read, run }, sessions: { list: () => [], get: () => undefined }, states: { state: () => ({ state: 'idle' }) }, worktrees: { made: async () => [] } }, changed: () => {} },
    repos: {
      pathOf: (key: string) => open.get(key) ?? null,
      openIds: () => [...open.keys()],
      actions: {
        closeRepos: async ({ repos }: { repos: string[] }) => {
          closed.push(...repos);
          return null;
        },
        openRepo: async () => ({ error: 'Not in this test.' }),
      },
    },
    refresh: { actions: { refresh: async () => null } },
    refs: { load: async () => false },
  } as unknown as GitServer;
  server.queue = createQueue(server);
  let copies = 0;
  const copyAt = (rev: string): string => {
    const copy = path.join(root, `copy-${++copies}`);
    git(root, 'clone', '-q', repo, copy);
    git(copy, 'checkout', '-q', rev);
    return copy;
  };
  return { root, repo, id, git, write, runs, closed, server, copyAt, patch: createPatch(server).actions, worktree: createWorktree(server).actions };
}

test('the new file patch of an untracked file applies and gives the same bytes, for text, CRLF, no line end, empty, and binary files', () => {
  const { root, git } = fixture();
  const target = path.join(root, 'target');
  fs.mkdirSync(target);
  git(target, 'init', '-q');
  const files: Record<string, Buffer> = {
    'text.txt': Buffer.from('one\ntwo\n'),
    'crlf.txt': Buffer.from('one\r\ntwo\r\n'),
    'open end.txt': Buffer.from('no line end'),
    'empty.txt': Buffer.alloc(0),
    'image.bin': Buffer.from(Array.from({ length: 300 }, (_, index) => (index * 37) % 256)),
  };
  const patch = Object.entries(files)
    .map(([name, bytes]) => newFilePatch(name, bytes))
    .join('');
  fs.writeFileSync(path.join(root, 'new.patch'), patch);
  git(target, 'apply', '--check', path.join(root, 'new.patch'));
  git(target, 'apply', path.join(root, 'new.patch'));
  for (const [name, bytes] of Object.entries(files)) expect(fs.readFileSync(path.join(target, name)).equals(bytes), name).toBe(true);
});

test('the numstat parser reads counts, binary files, and renames', () => {
  expect(parseNumstat('1\t2\tsrc/a.ts\0-\t-\timg.png\0' + '3\t0\t\0old name.txt\0new name.txt\0')).toEqual([
    { path: 'src/a.ts', added: 1, removed: 2 },
    { path: 'img.png', added: 0, removed: 0 },
    { path: 'new name.txt', added: 3, removed: 0 },
  ]);
});

test('a patch of a commit, of two commits, of a stash, and of the working tree with an untracked file applies on a clean copy', async () => {
  const { repo, id, git, write, patch, copyAt, root } = fixture();
  const head = git(repo, 'rev-parse', 'HEAD').trim();
  const second = git(repo, 'rev-parse', 'HEAD~1').trim();
  const applies = (copy: string, text: string, am = false): void => {
    const file = path.join(root, `check-${Math.random().toString(36).slice(2)}.patch`);
    fs.writeFileSync(file, text);
    git(copy, ...(am ? ['am', '-q', '--keep-cr', file] : ['apply', '--check', file]));
  };
  applies(copyAt('HEAD~1'), (await patch.patchText({ repo: id, shas: [head] })).text, true);
  const two = copyAt('HEAD~2');
  applies(two, (await patch.patchText({ repo: id, shas: [head, second] })).text, true);
  expect(fs.readFileSync(path.join(two, 'c.txt'), 'utf8')).toBe('sea\r\nwith CRLF\r\n');

  write('b.txt', 'bee stashed\n');
  git(repo, 'stash', '-q');
  const stash = git(repo, 'rev-parse', 'stash@{0}').trim();
  applies(copyAt('HEAD'), (await patch.patchText({ repo: id, spec: { kind: 'stash', sha: stash }, paths: null })).text);

  write('a.txt', 'one\ntwo changed again\nthree\n');
  write('new/file.txt', 'brand new\n');
  const text = (await patch.patchText({ repo: id, spec: { kind: 'worktree' }, paths: null })).text;
  expect(text).toContain('new/file.txt');
  applies(copyAt('HEAD'), text);

  const saved = path.join(root, 'saved.patch');
  expect(await patch.patchSave({ repo: id, spec: { kind: 'worktree' }, paths: ['new/file.txt'], to: saved })).toEqual({ error: null });
  applies(copyAt('HEAD'), fs.readFileSync(saved, 'utf8'));
});

test('a patch that does not apply says so before the run, and a patch that applies changes the working tree', async () => {
  const { repo, id, git, patch, root } = fixture();
  const text = (await patch.patchText({ repo: id, shas: [git(repo, 'rev-parse', 'HEAD~1').trim()] })).text;
  const bad = await patch.patchCheck({ repo: id, text });
  expect(bad.applies).toBe(false);
  expect(bad.files).toEqual([{ path: 'a.txt', added: 1, removed: 1 }]);
  expect(bad.commits).toBe(1);
  expect(bad.error).not.toBeNull();

  const back = (await patch.patchText({ repo: id, spec: { kind: 'range', from: 'HEAD', to: 'HEAD~2' }, paths: ['a.txt'] })).text;
  const file = path.join(root, 'back.patch');
  fs.writeFileSync(file, back);
  expect((await patch.patchCheck({ repo: id, file })).applies).toBe(true);
  expect((await patch.patchApply({ repo: id, file, mode: 'worktree' })).operation.state).toBe('done');
  expect(fs.readFileSync(path.join(repo, 'a.txt'), 'utf8')).toBe('one\ntwo\nthree\n');
  expect((await patch.patchApply({ repo: id, text: back, mode: 'index' })).operation.state).toBe('failed');
});

test('a reset of a file to a commit changes only that file in the working tree and keeps its staged change', async () => {
  const { repo, id, git, write, patch } = fixture();
  write('b.txt', 'bee staged\n');
  git(repo, 'add', 'b.txt');
  write('a.txt', 'local edit\n');
  write('b.txt', 'bee staged and edited\n');
  const { operation } = await patch.fileReset({ repo: id, paths: ['a.txt'], rev: 'HEAD~2' });
  expect(operation.state).toBe('done');
  expect(fs.readFileSync(path.join(repo, 'a.txt'), 'utf8')).toBe('one\ntwo\nthree\n');
  expect(fs.readFileSync(path.join(repo, 'b.txt'), 'utf8')).toBe('bee staged and edited\n');
  expect(git(repo, 'diff', '--cached', '--name-only').trim()).toBe('b.txt');
});

test('the remove plan of a worktree names its changes, a remove without force keeps a changed worktree, and a forced remove goes through git and closes its Repo tab', async () => {
  const { repo, id, git, root, worktree, closed } = fixture();
  const folder = path.join(root, 'repo-topic');
  expect((await worktree.worktreeAdd({ repo: id, folder, branch: 'topic', create: true, from: 'HEAD~1' })).operation.state).toBe('done');
  expect(git(folder, 'rev-parse', 'HEAD').trim()).toBe(git(repo, 'rev-parse', 'HEAD~1').trim());
  fs.writeFileSync(path.join(folder, 'a.txt'), 'changed in the worktree\n');
  fs.writeFileSync(path.join(folder, 'loose.txt'), 'untracked\n');

  const plan = await worktree.worktreePlan({ repo: id, path: folder });
  expect(plan).toMatchObject({ changed: 2, untracked: 1, lost: 0, locked: null });
  expect(plan.files.map((file) => file.path).sort()).toEqual(['a.txt', 'loose.txt']);

  expect((await worktree.worktreeLock({ repo: id, path: folder, reason: 'on a stick' })).operation.state).toBe('done');
  expect((await worktree.worktreePlan({ repo: id, path: folder })).locked).toBe('on a stick');
  expect((await worktree.worktreeRemove({ repo: id, path: folder, force: false })).operation.state).toBe('failed');
  expect(fs.existsSync(path.join(folder, 'loose.txt'))).toBe(true);
  expect(closed).toEqual([]);

  expect((await worktree.worktreeRemove({ repo: id, path: folder, force: true })).operation.state).toBe('done');
  expect(fs.existsSync(folder)).toBe(false);
  expect(git(repo, 'branch', '--list', 'topic').trim()).toBe('topic');
  expect(closed).toEqual([folder.toLowerCase()]);
  await expect(worktree.worktreeRemove({ repo: id, path: repo, force: true })).rejects.toThrow('The main worktree cannot be removed.');
});

test('a path out of the Repo or into its .git folder reads, writes, and deletes nothing there, and a save into a .git folder is refused', async () => {
  const { root, repo, id, server, patch, worktree } = fixture();
  const outside = path.join(root, 'outside.txt');
  fs.writeFileSync(outside, 'made-up outside text\n');
  const hook = path.join(repo, '.git', 'hooks', 'reference-transaction');
  const commit = createCommit(server).actions;
  const conflict = createConflict(server).actions;
  const submodule = createSubmodule(server).actions;
  const refused = (run: () => unknown) => expect(Promise.resolve().then(run)).rejects.toThrow('is not a path in the Repo');
  for (const file of ['..\\outside.txt', '..\\..\\outside.txt', '.GIT\\config', '.git./config', 'GIT~1/config']) {
    await refused(() => commit.fileDiff({ repo: id, spec: { kind: 'worktree' }, path: file, context: 3, ignoreWhitespace: false, entire: false }));
    await refused(() => conflict.conflictSave({ repo: id, path: file, text: 'made-up text' }));
    await refused(() => submodule.submodulePlan({ repo: id, path: file }));
    await refused(() => patch.patchText({ repo: id, spec: { kind: 'worktree' }, paths: [file] }));
  }
  expect(fs.readFileSync(outside, 'utf8')).toBe('made-up outside text\n');
  const saveRefused = 'A file cannot be saved into a .git folder.';
  expect(await patch.patchSave({ repo: id, shas: ['HEAD'], to: hook })).toEqual({ error: saveRefused });
  expect(await commit.saveFile({ repo: id, rev: 'HEAD', path: 'a.txt', to: path.join(repo, '.Git', 'hooks', 'pre-push') })).toEqual({ path: null, error: saveRefused });
  await expect(Promise.resolve().then(() => worktree.worktreeAdd({ repo: id, folder: path.join(repo, '.git', 'hooks', 'wt'), branch: 'main', create: false, from: null }))).rejects.toThrow(saveRefused);
  expect(fs.readdirSync(path.join(repo, '.git', 'hooks')).filter((name) => !name.endsWith('.sample'))).toEqual([]);
});
