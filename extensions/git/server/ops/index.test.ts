import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { GitOperationStart, GitOperationView, GitRead, GitReadResult } from '@harness/extension-api';
import type { GitServer } from '../../server.ts';
import { createChanges } from './index.ts';

type Fixture = { root: string; path: string; env: Record<string, string>; git(...args: string[]): string };

function makeRepo(): Fixture {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-changes-')));
  const repo = path.join(root, 'repo');
  fs.mkdirSync(repo);
  const config = path.join(root, 'gitconfig');
  fs.writeFileSync(config, '[user]\n\tname = Fixture\n\temail = fixture@example.com\n[core]\n\tautocrlf = false\n');
  const kept = Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined && !entry[0].toUpperCase().startsWith('GIT_'));
  const env = { ...Object.fromEntries(kept), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: config, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', LC_ALL: 'C' };
  const git = (...args: string[]): string => execFileSync('git', args, { cwd: repo, env, encoding: 'utf8', windowsHide: true });
  git('init', '-q', '-b', 'main');
  return { root, path: repo, env, git };
}

let fixture: Fixture;
let bin: string;
let changes: ReturnType<typeof createChanges>;
let ran: string[][];

function git(folder: string, args: string[], input?: string): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = execFile('git', args, { cwd: folder, env: fixture.env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true }, (error, stdout, stderr) => resolve({ code: error === null ? 0 : 1, stdout, stderr }));
    child.stdin?.end(input);
  });
}

async function read(request: GitRead): Promise<GitReadResult> {
  const result = await git(request.folder, ['-c', 'core.quotepath=off', ...request.args], request.input);
  return result.code === 0 ? { ok: true, stdout: result.stdout, cut: false } : { ok: false, reason: 'failed', code: 1, stderr: result.stderr };
}

async function run(start: GitOperationStart): Promise<GitOperationView> {
  let output = '';
  let failed = false;
  for (const step of start.steps) {
    ran.push(step.args);
    const result = await git(start.folder, step.args, step.input);
    output += result.stderr;
    if (result.code !== 0) {
      failed = true;
      break;
    }
  }
  return { id: 'op', folder: start.folder, kind: start.kind, title: start.title, command: '', state: failed ? 'failed' : 'done', waitsFor: null, failure: failed ? 'other' : null, startedAt: 0, endedAt: 1, code: failed ? 1 : 0, progress: null, output, automatic: false, survives: false };
}

const at = (file: string): string => path.join(fixture.path, file);
const write = (file: string, text: string): void => {
  fs.mkdirSync(path.dirname(at(file)), { recursive: true });
  fs.writeFileSync(at(file), text);
};
const text = (file: string): string | null => (fs.existsSync(at(file)) ? fs.readFileSync(at(file), 'utf8') : null);
const staged = async (): Promise<string[]> => (await git(fixture.path, ['-c', 'core.quotepath=off', 'diff', '--cached', '--name-only', '--no-renames'])).stdout.split('\n').filter(Boolean).sort();

beforeEach(() => {
  fixture = makeRepo();
  for (const file of ['a.txt', 'keep.txt', 'old name.txt', 'sub/x.txt']) write(file, `${file} base\n`);
  fixture.git('add', '-A');
  fixture.git('commit', '-q', '-m', 'Base');
  bin = path.join(fixture.root, 'bin');
  fs.mkdirSync(bin);
  ran = [];
  const recycleBin = {
    move: async (paths: readonly string[]) => {
      const moved: string[] = [];
      for (const [index, file] of paths.entries()) {
        fs.renameSync(file, path.join(bin, `${index}-${path.basename(file)}`));
        moved.push(file);
      }
      return { moved, refused: [] };
    },
  };
  const server = {
    api: { core: { repos: { read }, recycleBin }, store: { all: async () => [], run: async () => undefined }, changed: () => undefined },
    repos: { pathOf: () => fixture.path, ready: async () => undefined },
    queue: { runOperation: async (_repo: string, start: Omit<GitOperationStart, 'folder'>) => ({ operation: await run({ ...start, folder: fixture.path }) }) },
    refresh: { request: async () => false },
  };
  changes = createChanges(server as unknown as GitServer);
});

afterEach(() => fs.rmSync(fixture.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

test('a discard asks with the plan, and then touches only the files that the plan names', async () => {
  write('a.txt', 'a.txt changed\nmore\n');
  write('keep.txt', 'keep.txt changed\n');
  write('sub/x.txt', 'sub changed\n');
  write('new file ü.txt', 'untracked\n');
  write('other new.txt', 'stays\n');
  const repo = fixture.path;
  const plan = await changes.actions.discardPlan({ repo, paths: ['a.txt', 'new file ü.txt', 'sub', 'missing.txt'], staged: false });
  expect(plan.files).toEqual([
    { path: 'a.txt', added: 2, removed: 1, untracked: false },
    { path: 'new file ü.txt', added: 0, removed: 0, untracked: true },
  ]);
  const answer = await changes.actions.discard({ repo, paths: plan.files.map((file) => file.path), staged: false });
  expect(answer.operation?.state).toBe('done');
  expect(answer.refused).toEqual([]);
  expect(text('a.txt')).toBe('a.txt base\n');
  expect(text('new file ü.txt')).toBeNull();
  expect(fs.readdirSync(bin)).toEqual(['0-new file ü.txt']);
  expect(text('keep.txt')).toBe('keep.txt changed\n');
  expect(text('sub/x.txt')).toBe('sub changed\n');
  expect(text('other new.txt')).toBe('stays\n');
  expect(ran.every((args) => args[0] === '--literal-pathspecs')).toBe(true);
});

test('a discard leaves a folder that is a Repo of its own, such as a worktree in this folder, and says why', async () => {
  fixture.git('worktree', 'add', '-q', '-b', 'side', at('trees/side'));
  write('trees/side/not saved.txt', 'work\n');
  write('loose.txt', 'loose\n');
  const left = [{ path: 'trees/side/', reason: 'The folder is a repository of its own. Open it as a Repo to discard its changes.' }];
  const plan = await changes.actions.discardPlan({ repo: 'r', all: true, staged: false });
  expect(plan.files.map((file) => file.path)).toEqual(['loose.txt']);
  expect(plan.refused).toEqual(left);
  expect((await changes.actions.discard({ repo: 'r', all: true, staged: false })).refused).toEqual(left);
  expect(fs.existsSync(at('trees/side/not saved.txt'))).toBe(true);
  expect(fs.existsSync(at('loose.txt'))).toBe(false);
});

test('a discard leaves the files behind a link to a folder outside the Repo, and says why', async () => {
  const outside = path.join(fixture.root, 'outside');
  fs.mkdirSync(path.join(outside, 'deep'), { recursive: true });
  fs.writeFileSync(path.join(outside, 'deep', 'work.txt'), 'made-up work\n');
  fs.symlinkSync(outside, at('shared'), 'junction');
  write('new.txt', 'untracked\n');
  const repo = fixture.path;
  const refused = [{ path: 'shared/deep/work.txt', reason: 'shared is a link to another folder, so its files stay.' }];
  const plan = await changes.actions.discardPlan({ repo, all: true, staged: false });
  expect(plan).toEqual({ files: [{ path: 'new.txt', added: 0, removed: 0, untracked: true }], refused });
  expect((await changes.actions.discard({ repo, all: true, staged: false })).refused).toEqual(refused);
  expect(text('new.txt')).toBeNull();
  expect(fs.readFileSync(path.join(outside, 'deep', 'work.txt'), 'utf8')).toBe('made-up work\n');
});

test('Stage leaves a folder that is a Repo of its own, such as a worktree in this folder, and says why when nothing else is there', async () => {
  const repo = fixture.path;
  fixture.git('worktree', 'add', '-q', '-b', 'side', at('trees/side'));
  fixture.git('init', '-q', at('empty clone'));
  write('loose.txt', 'loose\n');
  await changes.actions.stage({ repo, all: true });
  expect(await staged()).toEqual(['loose.txt']);
  await expect(changes.actions.stage({ repo, all: true })).rejects.toThrow('These 2 folders are repositories of their own');
  await expect(changes.actions.stage({ repo, paths: ['trees/side/'] })).rejects.toThrow('trees/side is a repository of its own');
  write('a.txt', 'changed\n');
  await changes.actions.stage({ repo, paths: ['a.txt', 'trees/side/'] });
  expect(await staged()).toEqual(['a.txt', 'loose.txt']);
});

test('a discard of staged files gives HEAD back, sends a new file to the Recycle Bin, and leaves the files that it does not name', async () => {
  fixture.git('mv', 'old name.txt', 'new name.txt');
  write('added.txt', 'added\n');
  write('keep.txt', 'keep staged\n');
  fixture.git('add', '--', 'added.txt', 'keep.txt');
  write('added.txt', 'added and changed\n');
  const repo = fixture.path;
  const plan = await changes.actions.discardPlan({ repo, paths: ['added.txt', 'new name.txt', 'old name.txt'], staged: true });
  expect(plan.files.map((file) => [file.path, file.untracked])).toEqual([
    ['added.txt', true],
    ['new name.txt', true],
    ['old name.txt', false],
  ]);
  await changes.actions.discard({ repo, paths: plan.files.map((file) => file.path), staged: true });
  expect(text('added.txt')).toBeNull();
  expect(text('new name.txt')).toBeNull();
  expect(text('old name.txt')).toBe('old name.txt base\n');
  expect(fs.readdirSync(bin).sort()).toEqual(['0-added.txt', '1-new name.txt']);
  expect(await staged()).toEqual(['keep.txt']);
  expect(text('keep.txt')).toBe('keep staged\n');
});

test('Stage all leaves a conflict in conflict, and Unstage all keeps the merge', async () => {
  const repo = fixture.path;
  fixture.git('checkout', '-q', '-b', 'topic');
  write('a.txt', 'topic\n');
  write('keep.txt', 'topic\n');
  fixture.git('commit', '-qam', 'Topic');
  fixture.git('checkout', '-q', 'main');
  write('a.txt', 'main\n');
  fixture.git('commit', '-qam', 'Main');
  expect(() => fixture.git('merge', '-q', 'topic')).toThrow();
  write('new.txt', 'new\n');
  const state = (): string[] => fixture.git('status', '--porcelain').split('\n').filter(Boolean).sort();
  await changes.actions.stage({ repo, all: true });
  expect(state()).toEqual(['A  new.txt', 'M  keep.txt', 'UU a.txt']);
  await changes.actions.unstage({ repo, all: true });
  expect(state()).toEqual([' M keep.txt', '?? new.txt', 'UU a.txt']);
  expect(fs.existsSync(path.join(repo, '.git', 'MERGE_HEAD'))).toBe(true);
});

test('stage and unstage take paths with spaces and non-ASCII letters, and all files', async () => {
  write('a b ü.txt', 'new\n');
  write('a.txt', 'changed\n');
  write('[x].txt', 'brackets\n');
  write('x.txt', 'not named\n');
  const repo = fixture.path;
  await changes.actions.stage({ repo, paths: ['a b ü.txt', 'a.txt', '[x].txt'] });
  expect(await staged()).toEqual(['[x].txt', 'a b ü.txt', 'a.txt']);
  await changes.actions.unstage({ repo, paths: ['a b ü.txt'] });
  expect(await staged()).toEqual(['[x].txt', 'a.txt']);
  await changes.actions.stage({ repo, all: true });
  expect(await staged()).toEqual(['[x].txt', 'a b ü.txt', 'a.txt', 'x.txt']);
  await changes.actions.unstage({ repo, all: true });
  expect(await staged()).toEqual([]);
});
