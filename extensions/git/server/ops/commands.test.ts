import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { GitOperationStart, GitOperationView } from '@harness/extension-api';
import type { GitServer } from '../../server.ts';
import { tables } from '../tables.ts';
import { createCommands, sharedFile } from './commands.ts';

let root: string;

beforeEach(() => {
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'git-commands-')));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

const repo = (): string => root.toLowerCase();

function fakeGit() {
  const db = new DatabaseSync(':memory:');
  for (const step of tables) db.exec(step);
  const runs: GitOperationStart[] = [];
  const run = vi.fn(async (start: GitOperationStart): Promise<GitOperationView> => {
    runs.push(start);
    return { id: 'op', folder: start.folder, kind: start.kind, title: start.title, command: '', state: 'done', waitsFor: null, failure: null, startedAt: 0, endedAt: 1, code: 0, progress: null, output: '', automatic: false, survives: false };
  });
  const git = {
    api: {
      store: {
        run: async (sql: string, params: readonly unknown[] = []) => {
          db.prepare(sql).run(...(params as SQLInputValue[]));
        },
        all: async <T,>(sql: string, params: readonly unknown[] = []) => db.prepare(sql).all(...(params as SQLInputValue[])) as T[],
      },
      core: { repos: { run, read: async () => ({ ok: false, reason: 'failed', code: 1, stderr: '' }) } },
      changed: vi.fn(),
    },
    repos: { pathOf: (id: string) => (id === repo() ? root : null), openIds: () => [repo()] },
    state: { meta: async () => ({ top: root, gitDir: path.join(root, '.git'), commonDir: path.join(root, '.git'), bare: false }) },
    queue: { runOperation: async (id: string, start: Omit<GitOperationStart, 'folder'>) => ({ operation: await run({ ...start, folder: root }) }) },
  } as unknown as GitServer;
  return { git, runs, part: createCommands(git) };
}

function share(commands: unknown[]): void {
  fs.mkdirSync(path.join(root, '.fork'), { recursive: true });
  fs.writeFileSync(path.join(root, sharedFile), JSON.stringify(commands));
}

const echo = { name: 'Tools/Echo', target: 'commit', kind: 'program', program: 'echo.exe', args: '--sha ${sha} "${file}"' };

test('a shared command runs only after its yes, and a changed command asks again', async () => {
  const { part, runs } = fakeGit();
  share([echo]);
  const first = await part.data.commands(repo());
  const row = first?.shared[0];
  expect(row?.allowed).toBe(false);
  const id = `shared:${row?.hash}`;
  await expect(part.actions.commandRun({ repo: repo(), id, target: { sha: 'abc' }, values: {} })).rejects.toThrow('needs your yes');
  expect(runs).toHaveLength(0);

  await part.actions.commandAllow({ repo: repo(), hash: row?.hash ?? '' });
  await part.actions.commandRun({ repo: repo(), id, target: { sha: 'abc', file: 'a b.txt' }, values: {} });
  expect(runs).toHaveLength(1);
  expect(runs[0]?.steps).toEqual([{ program: 'echo.exe', args: ['--sha', 'abc', 'a b.txt'] }]);

  share([{ ...echo, args: '--sha ${sha} --and-more' }]);
  await expect(part.actions.commandRun({ repo: repo(), id, target: { sha: 'abc' }, values: {} })).rejects.toThrow('changed');
  const second = await part.data.commands(repo());
  expect(second?.shared[0]?.hash).not.toBe(row?.hash);
  expect(second?.shared[0]?.allowed).toBe(false);
  await expect(part.actions.commandRun({ repo: repo(), id: `shared:${second?.shared[0]?.hash}`, target: { sha: 'abc' }, values: {} })).rejects.toThrow('needs your yes');
  expect(runs).toHaveLength(1);
});

test('a file in another format shows an error and runs nothing', async () => {
  const { part } = fakeGit();
  fs.mkdirSync(path.join(root, '.fork'), { recursive: true });
  fs.writeFileSync(path.join(root, sharedFile), '{ "version": 1 ');
  const data = await part.data.commands(repo());
  expect(data?.shared).toEqual([]);
  expect(data?.sharedError).toContain('not valid JSON');
});

test('own commands save, run with the values of their dialog, and give a link for a link command', async () => {
  const { part, runs } = fakeGit();
  const base = { scope: 'all' as const, script: '', url: '', showOutput: false, refresh: true };
  await part.actions.commandSave({ repo: repo(), command: { ...base, id: 'one', name: 'Build', target: 'repo', kind: 'program', program: 'build.exe', args: '${mode} ${force} --in "${repo:name}"', controls: [{ name: 'mode', kind: 'text', label: 'Mode', value: 'debug' }, { name: 'force', kind: 'check', label: 'Force', value: '--force' }] } });
  await part.actions.commandSave({ repo: repo(), command: { ...base, id: 'two', name: 'Open', target: 'commit', kind: 'url', program: '', args: '', url: 'https://ci.example.com/${sha}', controls: [] } });
  expect((await part.data.commands(repo()))?.rows.map((row) => row.id)).toEqual(['one', 'two']);

  await part.actions.commandRun({ repo: repo(), id: 'one', target: {}, values: { mode: 'release' } });
  expect(runs[0]?.steps[0]).toEqual({ program: 'build.exe', args: ['release', '--in', path.basename(root)] });
  expect(await part.actions.commandRun({ repo: repo(), id: 'two', target: { sha: 'abc' }, values: {} })).toEqual({ operation: null, url: 'https://ci.example.com/abc' });

  await part.actions.commandMove({ repo: repo(), id: 'two', index: 0 });
  expect((await part.data.commands(repo()))?.rows.map((row) => row.id)).toEqual(['two', 'one']);
});

test('the commands of a Repo whose folder is gone read as no data, so the Git page can show the folder as gone', async () => {
  const { git, part } = fakeGit();
  (git.state as { meta: GitServer['state']['meta'] }).meta = async () => ({ error: 'The folder is gone.' });
  expect(await part.data.commands(repo())).toBeNull();
});
