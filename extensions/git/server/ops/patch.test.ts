import { execFile, execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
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
import { createRemote } from './remote.ts';
import { createReset } from './reset.ts';
import { createSubmodule } from './submodule.ts';

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await fs.promises.rm(root, { recursive: true, force: true });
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
    api: { core: { repos: { read, run }, sessions: { list: () => [], get: () => undefined }, states: { state: () => ({ state: 'idle' }) }, worktrees: { made: async () => [] } }, settings: { get: () => undefined }, changed: () => {} },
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
    refresh: { versionsOf: () => ({ status: 0, refs: 0 }), actions: { refresh: async () => null } },
    refs: { load: async () => false },
    autoFetch: { note: () => {} },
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

test('a remove takes the whole folder of a worktree, also with a file whose path is longer than 260 characters', async () => {
  const { repo, id, root, worktree } = fixture();
  fs.appendFileSync(path.join(repo, '.git', 'info', 'exclude'), 'node_modules/\n');
  const folder = path.join(root, 'repo-deep');
  await worktree.worktreeAdd({ repo: id, folder, branch: 'deep', create: true, from: 'HEAD' });
  const deep = path.join(folder, 'node_modules', ...Array<string>(4).fill('a'.repeat(60)));
  fs.mkdirSync(deep, { recursive: true });
  fs.writeFileSync(path.join(deep, 'index.js'), 'made up\n');
  expect(deep.length).toBeGreaterThan(260);
  expect(await worktree.worktreeRemove({ repo: id, path: folder, force: false })).toMatchObject({ gone: true, operation: { state: 'done' } });
  expect(fs.existsSync(folder)).toBe(false);
});

test('a worktree whose folder a program holds is gone for git after a remove, and its Repo tab closes', async () => {
  const { id, git, repo, root, worktree, closed } = fixture();
  const folder = path.join(root, 'repo-held');
  await worktree.worktreeAdd({ repo: id, folder, branch: 'held', create: true, from: 'HEAD' });
  const program = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { cwd: folder, windowsHide: true, stdio: 'ignore' });
  try {
    await once(program, 'spawn');
    expect(await worktree.worktreeRemove({ repo: id, path: folder, force: false })).toMatchObject({ gone: true, operation: { state: 'failed' } });
    expect(git(repo, 'worktree', 'list', '--porcelain')).not.toContain('held');
    expect(closed).toEqual([folder.toLowerCase()]);
  } finally {
    const ended = once(program, 'exit');
    program.kill();
    await ended;
  }
});

test('a worktree that holds another worktree is not removed, a move keeps the link of the inner one, and the plan names a clone in an ignored folder with its work', async () => {
  const { repo, id, git, root, worktree } = fixture();
  fs.appendFileSync(path.join(repo, '.git', 'info', 'exclude'), 'agents/\nvendor/\n');
  const outer = path.join(root, 'outer');
  const inner = path.join(outer, 'agents', 'inner');
  await worktree.worktreeAdd({ repo: id, folder: outer, branch: 'outer', create: true, from: 'HEAD' });
  await worktree.worktreeAdd({ repo: id, folder: inner, branch: 'inner', create: true, from: 'HEAD' });
  fs.writeFileSync(path.join(inner, 'work.txt'), 'not saved\n');
  git(root, 'clone', '-q', repo, path.join(outer, 'vendor', 'library'));
  const library = path.join(outer, 'vendor', 'library');
  git(library, 'commit', '-q', '--allow-empty', '-m', 'Only in the clone');
  fs.writeFileSync(path.join(library, 'loose.txt'), 'loose\n');

  expect(await worktree.worktreePlan({ repo: id, path: outer })).toMatchObject({ changed: 0, worktrees: [inner], repos: [{ path: 'vendor/library', submodule: false, changed: 1, commits: 1 }] });
  await expect(worktree.worktreeRemove({ repo: id, path: outer, force: true })).rejects.toThrow('holds another worktree');
  expect(fs.readFileSync(path.join(inner, 'work.txt'), 'utf8')).toBe('not saved\n');

  const moved = path.join(root, 'moved');
  expect((await worktree.worktreeMove({ repo: id, path: outer, to: moved })).operation.state).toBe('done');
  expect(git(path.join(moved, 'agents', 'inner'), 'status', '--porcelain').trim()).toBe('?? work.txt');
  expect(git(repo, 'worktree', 'list', '--porcelain')).not.toContain('prunable');
});

test('a remove of a worktree or of a submodule takes a link to a folder outside, never the files of that folder', async () => {
  const { repo, id, git, root, server, worktree } = fixture();
  fs.appendFileSync(path.join(repo, '.git', 'info', 'exclude'), 'node_modules\n');
  const outside = path.join(root, 'outside');
  const work = path.join(outside, 'deep', 'work.txt');
  fs.mkdirSync(path.dirname(work), { recursive: true });
  fs.writeFileSync(work, 'made-up work\n');
  const folder = path.join(root, 'linked');
  const link = path.join(folder, 'node_modules', 'demo');
  await worktree.worktreeAdd({ repo: id, folder, branch: 'linked', create: true, from: 'HEAD' });
  fs.mkdirSync(path.dirname(link));
  fs.symlinkSync(outside, link, 'junction');
  fs.symlinkSync(outside, path.join(folder, 'shared'), 'junction');
  fs.symlinkSync(path.join(root, 'nowhere'), path.join(folder, 'node_modules', 'old'), 'junction');
  const plan = await worktree.worktreePlan({ repo: id, path: folder });
  expect(plan).toMatchObject({ changed: 0, files: [] });
  expect(plan.links.map((item) => item.path).sort()).toEqual(['node_modules/demo', 'node_modules/old', 'shared']);

  fs.writeFileSync(path.join(folder, 'loose.txt'), 'untracked\n');
  await expect(worktree.worktreeRemove({ repo: id, path: folder, force: false })).rejects.toThrow('has changed files now');
  fs.rmSync(path.join(folder, 'loose.txt'));
  await worktree.worktreeLock({ repo: id, path: folder, reason: null });
  expect((await worktree.worktreeRemove({ repo: id, path: folder, force: false })).gone).toBe(false);
  expect(fs.readFileSync(path.join(link, 'deep', 'work.txt'), 'utf8')).toBe('made-up work\n');

  await worktree.worktreeUnlock({ repo: id, path: folder });
  expect((await worktree.worktreeRemove({ repo: id, path: folder, force: false })).operation.state).toBe('done');
  expect(fs.existsSync(folder)).toBe(false);
  expect(fs.readFileSync(work, 'utf8')).toBe('made-up work\n');

  const library = path.join(root, 'library');
  git(root, 'clone', '-q', repo, library);
  git(repo, '-c', 'protocol.file.allow=always', 'submodule', '--quiet', 'add', library, 'library');
  fs.symlinkSync(outside, path.join(repo, 'library', 'shared'), 'junction');
  const submodule = createSubmodule(server).actions;
  expect((await submodule.submodulePlan({ repo: id, path: 'library', step: 'delete' })).lost.total).toBe(0);
  expect((await submodule.submoduleRun({ repo: id, step: 'delete', path: 'library' })).operation.state).toBe('done');
  expect(fs.existsSync(path.join(repo, 'library'))).toBe(false);
  expect(fs.readFileSync(work, 'utf8')).toBe('made-up work\n');
});

test('no checkout, reset, stash, merge, or discard empties a folder behind a link that stands at the place of a file', async () => {
  const { repo, id, git, root, server, write } = fixture();
  const work = path.join(root, 'outside', 'deep', 'work.txt');
  fs.mkdirSync(path.dirname(work), { recursive: true });
  fs.writeFileSync(work, 'made-up work\n');
  const place = (name: string): string => path.join(repo, name);
  const link = (name: string): void => fs.symlinkSync(path.join(root, 'outside'), place(name), 'junction');
  const state = async (...args: string[]) => (await server.queue.runOperation(id, { kind: 'test', title: 'Test', network: false, steps: [{ args }] })).operation.state;
  const commit = (branch: string, files: string[]): void => {
    git(repo, 'checkout', '-q', '-b', branch, 'main');
    for (const file of files) write(file, 'text\n');
    git(repo, 'add', '-f', '.');
    git(repo, 'commit', '-q', '-m', branch);
    git(repo, 'checkout', '-q', 'main');
  };
  commit('file', ['shared']);
  commit('folder', ['shared/a.txt']);
  commit('other', ['other.txt']);
  fs.appendFileSync(path.join(repo, '.git', 'info', 'exclude'), 'shared\n');
  link('shared');
  for (const args of [['checkout', '--end-of-options', 'file', '--'], ['checkout', '-b', 'new', '--end-of-options', 'folder', '--'], ['reset', '--keep', '--end-of-options', 'file'], ['rebase', '--end-of-options', 'folder'], ['merge', '--no-edit', '--end-of-options', 'file']]) {
    await expect(state(...args)).rejects.toThrow('shared is a link to');
  }
  expect(await state('merge', '--no-edit', '--end-of-options', 'other')).toBe('done');
  expect(fs.lstatSync(place('shared')).isSymbolicLink()).toBe(true);
  const plan = await createReset(server).actions.checkoutLosses({ repo: id, to: 'file' });
  expect(plan).toEqual({ files: [{ path: 'shared', what: 'untracked' }], total: 1 });

  expect(await state('checkout', '--force', '--end-of-options', 'file', '--')).toBe('done');
  const restore = { args: ['--literal-pathspecs', 'restore', '--worktree', '--pathspec-from-file=-', '--pathspec-file-nul'], input: 'shared' };
  for (const step of [{ args: ['reset', '--hard', '--end-of-options', 'HEAD'] }, { args: ['stash', 'push', '-m', 'A link'] }, restore]) {
    expect(fs.readFileSync(place('shared'), 'utf8')).toBe('text\n');
    fs.rmSync(place('shared'));
    link('shared');
    expect((await server.queue.runOperation(id, { kind: 'test', title: 'Test', network: false, steps: [step] })).operation.state).toBe('done');
  }
  expect(fs.readFileSync(place('shared'), 'utf8')).toBe('text\n');
  expect(fs.readFileSync(work, 'utf8')).toBe('made-up work\n');
});

test('no cherry-pick, revert, stash apply, or pull empties a folder behind a link, and an abort takes the link away first', async () => {
  const { repo, id, git, root, server, write } = fixture();
  const outside = path.join(root, 'outside');
  const work = path.join(outside, 'deep', 'work.txt');
  const shared = path.join(repo, 'shared');
  fs.mkdirSync(path.dirname(work), { recursive: true });
  fs.writeFileSync(work, 'made-up work\n');
  const state = async (...args: string[]) => (await server.queue.runOperation(id, { kind: 'test', title: 'Test', network: false, steps: [{ args }] })).operation.state;
  const commit = (message: string): void => {
    git(repo, 'add', '-A', '-f', '.');
    git(repo, 'commit', '-q', '-m', message);
  };
  write('both.txt', 'one\n');
  write('shared', 'text\n');
  commit('Two files');
  git(repo, 'branch', 'start');
  fs.rmSync(shared);
  write('both.txt', 'two\n');
  commit('One file less');
  git(repo, 'branch', 'gone');
  git(repo, 'checkout', '-q', '-b', 'file');
  write('shared', 'text\n');
  commit('Bring it back');
  git(repo, 'checkout', '-q', '-b', 'other', 'gone');
  write('other.txt', 'other\n');
  commit('Another file');
  git(repo, 'checkout', '-q', '-b', 'here', 'gone');
  write('shared', 'text\n');
  git(repo, 'add', '-f', 'shared');
  git(repo, 'stash', 'push', '-q');
  git(repo, 'init', '-q', '--bare', path.join(root, 'remote.git'));
  git(repo, 'remote', 'add', 'origin', path.join(root, 'remote.git'));
  git(repo, 'push', '-q', 'origin', 'file');
  fs.appendFileSync(path.join(repo, '.git', 'info', 'exclude'), 'shared\n');
  fs.symlinkSync(outside, shared, 'junction');
  for (const args of [
    ['cherry-pick', '--end-of-options', 'other', 'file'],
    ['revert', '--no-edit', '--end-of-options', 'HEAD'],
    ['stash', 'apply', '--index', '--end-of-options', 'stash@{0}'],
    ['stash', 'branch', '--end-of-options', 'new', 'stash@{0}'],
    ['pull', '--no-rebase', '--no-edit', 'origin', 'file'],
    ['pull', '--rebase', 'origin', 'file'],
  ]) {
    await expect(state(...args), args.join(' ')).rejects.toThrow('shared is a link to');
  }
  expect(await state('cherry-pick', '--end-of-options', 'other')).toBe('done');
  expect(fs.lstatSync(shared).isSymbolicLink()).toBe(true);

  fs.unlinkSync(shared);
  git(repo, 'checkout', '-q', '-b', 'mine', 'start');
  write('both.txt', 'three\n');
  commit('My text');
  expect(await state('merge', '--no-edit', '--end-of-options', 'gone')).toBe('failed');
  fs.symlinkSync(outside, shared, 'junction');
  expect(await state('merge', '--abort')).toBe('done');
  expect(fs.readFileSync(shared, 'utf8')).toBe('text\n');
  expect(fs.readFileSync(work, 'utf8')).toBe('made-up work\n');
});

test('no operation writes over an ignored file that holds other text, and a file with the same text stops nothing', async () => {
  const { repo, id, git, root, server, write } = fixture();
  const state = async (...args: string[]) => (await server.queue.runOperation(id, { kind: 'test', title: 'Test', network: false, steps: [{ args }] })).operation.state;
  const mine = path.join(repo, 'keys.env');
  git(repo, 'checkout', '-q', '-b', 'keys');
  write('keys.env', 'old text\n');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'Keys');
  git(repo, 'checkout', '-q', '-b', 'more', 'main');
  write('more.txt', 'more\n');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'More');
  git(repo, 'checkout', '-q', 'main');
  write('keys.env', 'old text\n');
  git(repo, 'add', '-A');
  git(repo, 'stash', 'push', '-q');
  git(repo, 'init', '-q', '--bare', path.join(root, 'remote.git'));
  git(repo, 'remote', 'add', 'origin', path.join(root, 'remote.git'));
  git(repo, 'push', '-q', 'origin', 'keys');
  fs.appendFileSync(path.join(repo, '.git', 'info', 'exclude'), '*.env\n');
  write('keys.env', 'my own text\n');
  for (const args of [
    ['checkout', '--end-of-options', 'keys', '--'],
    ['checkout', '--detach', '--end-of-options', 'keys', '--'],
    ['merge', '--no-edit', '--end-of-options', 'keys'],
    ['rebase', '--end-of-options', 'keys'],
    ['rebase', '--end-of-options', 'more', 'keys'],
    ['reset', '--keep', '--end-of-options', 'keys'],
    ['cherry-pick', '--end-of-options', 'keys'],
    ['pull', '--no-rebase', '--no-edit', 'origin', 'keys'],
    ['stash', 'apply', '--end-of-options', 'stash@{0}'],
  ]) {
    await expect(state(...args), args.join(' ')).rejects.toThrow('git ignores keys.env here');
  }
  expect(fs.readFileSync(mine, 'utf8')).toBe('my own text\n');
  expect(await state('merge', '--no-edit', '--end-of-options', 'more')).toBe('done');
  expect(await state('reset', '--hard', '--end-of-options', 'main')).toBe('done');
  expect(fs.readFileSync(mine, 'utf8')).toBe('my own text\n');
  write('keys.env', 'old text\n');
  expect(await state('checkout', '--end-of-options', 'keys', '--')).toBe('done');
});

test('a pull looks at the commits that only its own fetch brings, before it writes over an ignored file or a link', async () => {
  const { repo, id, git, root, server, write, copyAt } = fixture();
  const friend = copyAt('main');
  git(root, 'init', '-q', '--bare', '-b', 'main', 'remote.git');
  for (const folder of [repo, friend]) git(folder, 'remote', folder === repo ? 'add' : 'set-url', 'origin', path.join(root, 'remote.git'));
  git(repo, 'push', '-q', '-u', 'origin', 'main');
  const before = git(repo, 'rev-parse', 'HEAD');
  const outside = path.join(root, 'outside');
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'work.txt'), 'made-up work\n');
  fs.appendFileSync(path.join(repo, '.git', 'info', 'exclude'), 'keys.env\nshared\n');
  const pull = (rebase: boolean) => createRemote(server).actions.pull({ repo: id, remote: 'origin', branch: 'main', rebase, stash: false, into: null });
  const push = (name: string): void => {
    fs.writeFileSync(path.join(friend, name), 'text of a friend\n');
    git(friend, 'add', '-f', '.');
    git(friend, 'commit', '-q', '-m', name);
    git(friend, 'push', '-q', 'origin', 'HEAD:main');
    git(repo, 'update-ref', 'refs/remotes/origin/main', before.trim());
  };

  write('keys.env', 'my own text\n');
  push('keys.env');
  await expect(pull(false)).rejects.toThrow('git ignores keys.env here');
  git(repo, 'update-ref', 'refs/remotes/origin/main', before.trim());
  await expect(pull(true)).rejects.toThrow('git ignores keys.env here');
  expect(fs.readFileSync(path.join(repo, 'keys.env'), 'utf8')).toBe('my own text\n');
  expect(git(repo, 'rev-parse', 'HEAD')).toBe(before);

  fs.rmSync(path.join(repo, 'keys.env'));
  fs.symlinkSync(outside, path.join(repo, 'shared'), 'junction');
  push('shared');
  await expect(pull(false)).rejects.toThrow('shared is a link to');
  expect(fs.readFileSync(path.join(outside, 'work.txt'), 'utf8')).toBe('made-up work\n');
  fs.unlinkSync(path.join(repo, 'shared'));
  expect((await pull(false)).operation.state).toBe('done');
  expect(fs.readFileSync(path.join(repo, 'keys.env'), 'utf8')).toBe('text of a friend\n');
});

test('a link that holds the tracked files of a folder, or one that a merge does not touch, stops nothing', async () => {
  const { repo, id, git, root, server, write } = fixture();
  const state = async (...args: string[]) => (await server.queue.runOperation(id, { kind: 'test', title: 'Test', network: false, steps: [{ args }] })).operation.state;
  const outside = path.join(root, 'outside');
  const commit = (message: string): void => {
    git(repo, 'add', '.');
    git(repo, 'commit', '-q', '-m', message);
  };
  write('lib/a.txt', 'text\n');
  write('old/a.txt', 'text\n');
  commit('Two folders');
  git(repo, 'checkout', '-q', '-b', 'more');
  write('lib/b.txt', 'more\n');
  commit('One more file');
  git(repo, 'checkout', '-q', 'main');
  git(repo, 'rm', '-r', '-q', 'old');
  git(repo, 'commit', '-q', '-m', 'One folder less');
  fs.appendFileSync(path.join(repo, '.git', 'info', 'exclude'), 'old\n');
  fs.renameSync(path.join(repo, 'lib'), outside);
  for (const name of ['lib', 'old']) fs.symlinkSync(outside, path.join(repo, name), 'junction');
  expect(await state('merge', '--no-edit', '--end-of-options', 'more')).toBe('done');
  expect(fs.readFileSync(path.join(outside, 'b.txt'), 'utf8')).toBe('more\n');
  for (const name of ['lib', 'old']) expect(fs.lstatSync(path.join(repo, name)).isSymbolicLink()).toBe(true);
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
    await refused(() => submodule.submodulePlan({ repo: id, path: file, step: 'delete' }));
    await refused(() => patch.patchText({ repo: id, spec: { kind: 'worktree' }, paths: [file] }));
  }
  expect(fs.readFileSync(outside, 'utf8')).toBe('made-up outside text\n');
  const saveRefused = 'A file cannot be saved into a .git folder.';
  expect(await patch.patchSave({ repo: id, shas: ['HEAD'], to: hook })).toEqual({ error: saveRefused });
  expect(await commit.saveFile({ repo: id, rev: 'HEAD', path: 'a.txt', to: path.join(repo, '.Git', 'hooks', 'pre-push') })).toEqual({ path: null, error: saveRefused });
  await expect(Promise.resolve().then(() => worktree.worktreeAdd({ repo: id, folder: path.join(repo, '.git', 'hooks', 'wt'), branch: 'main', create: false, from: null }))).rejects.toThrow(saveRefused);
  expect(fs.readdirSync(path.join(repo, '.git', 'hooks')).filter((name) => !name.endsWith('.sample'))).toEqual([]);
});
