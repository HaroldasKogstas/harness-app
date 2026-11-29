import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { systemTool } from '@harness/protocol/config';
import { migrations } from './migrations.ts';
import { folderFacts, gitEnv, makeWorktree, openWorktreeRecord, runGit, shortName, worktreeFolders, worktreePlace } from './worktrees.ts';

let tmp: string;

const git = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, env: gitEnv(), encoding: 'utf8', windowsHide: true }).trim();

function repo(name = 'repo'): string {
  const folder = path.join(tmp, name);
  fs.mkdirSync(folder);
  git(folder, 'init', '-q', '-b', 'main');
  git(folder, 'config', 'user.email', 'made-up@example.invalid');
  git(folder, 'config', 'user.name', 'Made Up');
  return folder;
}

function commit(folder: string, file: string, text: string): void {
  fs.writeFileSync(path.join(folder, file), text);
  git(folder, 'add', '-A');
  git(folder, 'commit', '-q', '-m', `Add ${file}`);
}

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-worktrees-')));
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

function processesWith(mark: string): string[] {
  const script = `Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -like '*${mark}*' } | ForEach-Object { $_.Name }`;
  return execFileSync(systemTool('WindowsPowerShell\\v1.0\\powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true }).split(/\r?\n/).filter((name) => name.trim() !== '');
}

test('a git call that runs past its time limit ends with its whole process tree and gives null', async () => {
  const folder = repo();
  commit(folder, 'data.bin', 'one');
  const mark = `24.${process.pid}${Date.now() % 1000}`;
  git(folder, 'config', 'filter.stuck.clean', `sleep ${mark}`);
  git(folder, 'config', 'filter.stuck.required', 'true');
  fs.writeFileSync(path.join(folder, '.gitattributes'), '*.bin filter=stuck\n');
  fs.writeFileSync(path.join(folder, 'data.bin'), 'two');
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    const result = runGit(folder, ['diff', '--shortstat'], { limitMs: 4000 });
    await stuckUntil(mark, 4000);
    expect(await result).toBeNull();
  } finally {
    vi.useRealTimers();
  }
  await vi.waitFor(() => expect(processesWith(mark)).toEqual([]), { timeout: 15_000, interval: 500 });
}, 60_000);

test('a git call whose start fails at once, as at the process limit of the Job of the engine server, gives null', async () => {
  expect(await runGit('C:\\no\0folder', ['status'])).toBeNull();
});

test('the name is a short form of the text plus 6 hex characters, and the place is .claude\\worktrees\\<name> on claude/<name>', () => {
  expect(shortName('Fix the flaky search test, please! And more words here', 'a1b2c3')).toBe('fix-the-flaky-search-a1b2c3');
  expect(shortName('???', 'a1b2c3')).toBe('session-a1b2c3');
  expect(worktreePlace('C:\\work\\demo', 'fix-a1b2c3')).toEqual({ folder: path.join('C:\\work\\demo', '.claude', 'worktrees', 'fix-a1b2c3'), branch: 'claude/fix-a1b2c3' });
});

test('the folder facts say whether a folder is in a git repo with a commit, its main repo folder, and whether it is a Unity Project', async () => {
  const plain = path.join(tmp, 'plain');
  fs.mkdirSync(plain);
  expect(await folderFacts(plain)).toEqual({ git: false, hasCommit: false, repo: null, unity: false });
  const empty = repo('empty');
  expect(await folderFacts(empty)).toEqual({ git: true, hasCommit: false, repo: empty, unity: false });
  const unity = repo('unity');
  fs.mkdirSync(path.join(unity, 'ProjectSettings'));
  fs.writeFileSync(path.join(unity, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: 6000.0.0f1');
  commit(unity, 'README.md', 'made up');
  expect(await folderFacts(unity)).toEqual({ git: true, hasCommit: true, repo: unity, unity: true });
});

test('a worktree starts from the checked-out commit, with no uncommitted changes and no ignored files, and the exclude line goes in only once', async () => {
  const folder = repo();
  commit(folder, '.gitignore', 'secret.txt\n');
  commit(folder, 'a.txt', 'committed');
  fs.writeFileSync(path.join(folder, 'a.txt'), 'changed but not committed');
  fs.writeFileSync(path.join(folder, 'b.txt'), 'new and not committed');
  fs.writeFileSync(path.join(folder, 'secret.txt'), 'ignored');

  const first = await makeWorktree(folder, 'one-a1b2c3');
  expect(first).toEqual({ folder: path.join(folder, '.claude', 'worktrees', 'one-a1b2c3'), branch: 'claude/one-a1b2c3' });
  expect(fs.readFileSync(path.join(first.folder, 'a.txt'), 'utf8')).toBe('committed');
  expect(fs.existsSync(path.join(first.folder, 'b.txt'))).toBe(false);
  expect(fs.existsSync(path.join(first.folder, 'secret.txt'))).toBe(false);
  expect(git(first.folder, 'rev-parse', 'HEAD')).toBe(git(folder, 'rev-parse', 'HEAD'));
  expect(git(first.folder, 'branch', '--show-current')).toBe('claude/one-a1b2c3');

  await makeWorktree(folder, 'two-d4e5f6');
  const exclude = fs.readFileSync(path.join(folder, '.git', 'info', 'exclude'), 'utf8');
  expect(exclude.split(/\r?\n/).filter((line) => line === '.claude/worktrees/')).toHaveLength(1);
  expect(git(folder, 'status', '--porcelain')).not.toContain('.claude');
});

test('a worktree from inside a worktree goes into the main repo folder; a repo with no commit and a folder outside git give an error', async () => {
  const folder = repo();
  commit(folder, 'a.txt', 'committed');
  const first = await makeWorktree(folder, 'one-a1b2c3');
  const nested = await makeWorktree(first.folder, 'two-d4e5f6');
  expect(nested.folder).toBe(path.join(folder, '.claude', 'worktrees', 'two-d4e5f6'));
  await expect(makeWorktree(repo('empty'), 'x-a1b2c3')).rejects.toThrow('The repo has no commit yet');
  const plain = path.join(tmp, 'plain');
  fs.mkdirSync(plain);
  await expect(makeWorktree(plain, 'x-a1b2c3')).rejects.toThrow('The folder is not in a git repo');
});

test('a worktree for a Fork gets the staged, unstaged, and new files of the source folder, and no ignored files', async () => {
  const folder = repo();
  commit(folder, '.gitignore', 'secret.txt\n');
  commit(folder, 'a.txt', 'committed a');
  commit(folder, 'b.txt', 'committed b');
  fs.writeFileSync(path.join(folder, 'a.txt'), 'staged a');
  git(folder, 'add', 'a.txt');
  fs.writeFileSync(path.join(folder, 'b.txt'), 'unstaged b');
  fs.mkdirSync(path.join(folder, 'sub'));
  fs.writeFileSync(path.join(folder, 'sub', 'new.txt'), 'new file');
  fs.writeFileSync(path.join(folder, 'secret.txt'), 'ignored');
  const place = await makeWorktree(folder, 'fork-a1b2c3', { copyChanges: true });
  expect(fs.readFileSync(path.join(place.folder, 'a.txt'), 'utf8')).toBe('staged a');
  expect(fs.readFileSync(path.join(place.folder, 'b.txt'), 'utf8')).toBe('unstaged b');
  expect(fs.readFileSync(path.join(place.folder, 'sub', 'new.txt'), 'utf8')).toBe('new file');
  expect(fs.existsSync(path.join(place.folder, 'secret.txt'))).toBe(false);
  expect(fs.readFileSync(path.join(folder, 'b.txt'), 'utf8')).toBe('unstaged b');
});

test('a worktree for a Fork gets all new files of the source folder, also when their list is larger than 1 MB', async () => {
  const folder = repo();
  commit(folder, 'a.txt', 'committed a');
  const names = Array.from({ length: 9000 }, (_, index) => path.join('u'.repeat(60), `${'f'.repeat(55)}-${index}.txt`));
  fs.mkdirSync(path.join(folder, 'u'.repeat(60)));
  for (const name of names) fs.writeFileSync(path.join(folder, name), 'x');
  const place = await makeWorktree(folder, 'fork-a1b2c3', { copyChanges: true });
  expect(fs.readdirSync(path.join(place.folder, 'u'.repeat(60)))).toHaveLength(9000);
}, 180_000);

async function stuckUntil(mark: string, limitMs: number): Promise<void> {
  while (!processesWith(mark).includes('sleep.exe')) await new Promise((resolve) => setImmediate(resolve));
  vi.advanceTimersByTime(limitMs - 1);
  expect(processesWith(mark)).toContain('sleep.exe');
  vi.advanceTimersByTime(1);
}

test('a worktree add that runs past its 10 minute limit ends with its whole process tree and gives an error', async () => {
  const folder = repo();
  fs.writeFileSync(path.join(folder, '.gitattributes'), '*.bin filter=stuck\n');
  commit(folder, 'data.bin', 'one');
  const mark = `3600.${process.pid}${Date.now() % 1000}`;
  git(folder, 'config', 'filter.stuck.smudge', `sleep ${mark}`);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    const made = makeWorktree(folder, 'stuck-a1b2c3');
    await stuckUntil(mark, 10 * 60_000);
    await expect(made).rejects.toThrow('git worktree add failed');
  } finally {
    vi.useRealTimers();
  }
  await vi.waitFor(() => expect(processesWith(mark)).toEqual([]), { timeout: 15_000, interval: 500 });
}, 60_000);

test('a Fork into a worktree whose diff of the changes fails gives an error, and the diff stops at its limit with its whole process tree', async () => {
  const folder = repo();
  fs.writeFileSync(path.join(folder, '.gitattributes'), '*.bin filter=stuck\n');
  commit(folder, 'data.bin', 'one');
  const mark = `3600.${process.pid}${Date.now() % 1000}`;
  git(folder, 'config', 'filter.stuck.clean', `sleep ${mark}`);
  git(folder, 'config', 'filter.stuck.smudge', 'cat');
  git(folder, 'config', 'filter.stuck.required', 'true');
  fs.writeFileSync(path.join(folder, 'data.bin'), 'two');
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    const made = makeWorktree(folder, 'fork-a1b2c3', { copyChanges: true });
    await stuckUntil(mark, 10 * 60_000);
    await expect(made).rejects.toThrow('git diff HEAD failed');
  } finally {
    vi.useRealTimers();
  }
  await vi.waitFor(() => expect(processesWith(mark)).toEqual([]), { timeout: 15_000, interval: 500 });
}, 60_000);

test('the folders of a Project are its main folder and each worktree with its branch; a folder outside git has none', async () => {
  const folder = repo();
  commit(folder, 'a.txt', 'a');
  const made = await makeWorktree(folder, 'fix-a1b2c3');
  const side = path.join(tmp, 'side');
  git(folder, 'worktree', 'add', '-q', '-b', 'side', side);
  const plain = path.join(tmp, 'plain');
  fs.mkdirSync(plain);

  expect(await worktreeFolders(folder)).toEqual([
    { path: folder, branch: 'main', main: true },
    { path: made.folder, branch: 'claude/fix-a1b2c3', main: false },
    { path: side, branch: 'side', main: false },
  ]);
  expect(await worktreeFolders(made.folder)).toEqual(await worktreeFolders(folder));
  expect(await worktreeFolders(plain)).toEqual([]);
  expect(await worktreeFolders(path.join(tmp, 'missing'))).toEqual([]);
});

test('the worktree record lists each worktree that the Harness made', () => {
  const db = new DatabaseSync(':memory:');
  for (const migration of migrations) db.exec(migration.sql);
  const record = openWorktreeRecord(db, () => 42);
  record.record('C:/work/repo/.claude/worktrees/x-1a2b3c', 'claude/x-1a2b3c', 's1');

  expect(record.list()).toEqual([{ path: 'C:/work/repo/.claude/worktrees/x-1a2b3c', branch: 'claude/x-1a2b3c', sessionId: 's1', created: 42 }]);
});
