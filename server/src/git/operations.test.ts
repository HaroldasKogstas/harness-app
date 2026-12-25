import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, expect, test } from 'vitest';
import type { GitOperationView } from '@harness/extension-api';
import { loadConfig, type HarnessConfig } from '@harness/protocol/config';
import { readToken } from '@harness/protocol/pipe-client';
import { startHost, type Host } from '../../../host/src/host.ts';
import { makeRepo, type FixtureRepo } from '../../../test/helpers/git-repo.ts';
import { hostOperations } from '../host-link.ts';
import { migrations } from '../migrations.ts';
import { openSideStore } from '../side-store.ts';
import { createGitHelper } from './helper.ts';
import { createOperations, failureOf } from './operations.ts';
import { readArgs, readLane, type OperationHost } from './runner.ts';

let tmp: string;
let script: string;
let repo: FixtureRepo | undefined;
let host: Host | undefined;

const slash = (file: string): string => file.split(path.sep).join('/');

beforeAll(() => {
  tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-operations-')));
  script = path.join(tmp, 'slow.mjs');
  fs.writeFileSync(
    script,
    [
      "import fs from 'node:fs';",
      "import { spawn } from 'node:child_process';",
      'const [log, id, ms, code, pidFile] = process.argv.slice(2);',
      "if (pidFile) { const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore', windowsHide: true }); fs.writeFileSync(pidFile, String(child.pid)); }",
      'fs.appendFileSync(log, `start ${id} ${Date.now()}\\n`);',
      "console.log('one');",
      "setTimeout(() => { fs.appendFileSync(log, `end ${id} ${Date.now()}\\n`); console.log('two'); process.exit(Number(code)); }, Number(ms));",
    ].join('\n'),
  );
});

afterEach(async () => {
  await host?.close();
  host = undefined;
  repo?.dispose();
  repo = undefined;
});

afterAll(() => fs.promises.rm(tmp, { recursive: true, force: true }));

const slow = (log: string, id: string, ms: number, code = 0, pidFile = ''): string[] => ['-c', `alias.slow=!'${slash(process.execPath)}' '${slash(script)}' '${slash(log)}' ${id} ${ms} ${code} ${pidFile === '' ? '' : `'${slash(pidFile)}'`}`, 'slow'];

const folder = (): string => fs.mkdtempSync(path.join(tmp, 'folder-'));

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

async function until<T>(read: () => T | undefined, ms = 15_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = read();
    if (value !== undefined) return value;
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

async function startTestHost(): Promise<HarnessConfig> {
  const dataDir = path.join(tmp, `data-${randomUUID()}`);
  fs.mkdirSync(dataDir);
  fs.writeFileSync(path.join(dataDir, 'settings.json'), JSON.stringify({ port: 47997, pipeName: `\\\\.\\pipe\\harness-test-${randomUUID()}`, claudeFolder: path.join(tmp, 'claude') }));
  const config = loadConfig({ HARNESS_DATA_DIR: dataDir });
  host = (await startHost({ config, server: null, processEnv: { ...process.env, HARNESS_DATA_DIR: dataDir } })) as Host;
  return config;
}

test('git operations of one worktree run one at a time, in the order of the queue, and each waiting one names the one before it', async () => {
  const operations = createOperations();
  const here = folder();
  const log = path.join(here, 'log.txt');
  const runs = [1, 2, 3].map((index) => operations.run({ folder: here, kind: 'test', title: `Op ${index}`, steps: [{ args: slow(log, String(index), 300) }], network: false }));
  expect(operations.operations().map((view) => [view.title, view.state, view.waitsFor])).toEqual([
    ['Op 3', 'waiting', 'Op 2'],
    ['Op 2', 'waiting', 'Op 1'],
    ['Op 1', 'running', null],
  ]);
  expect((await Promise.all(runs)).map((view) => view.state)).toEqual(['done', 'done', 'done']);
  const events = fs.readFileSync(log, 'utf8').trim().split('\n').map((line) => line.split(' ').slice(0, 2).join(' '));
  expect(events).toEqual(['start 1', 'end 1', 'start 2', 'end 2', 'start 3', 'end 3']);
});

test('an operation whose HEAD or branch differs from what the page saw does not start', async () => {
  repo = makeRepo({ commits: 1 });
  const operations = createOperations();
  const log = path.join(tmp, `moved-${randomUUID()}.txt`);
  const head = repo.git('rev-parse', 'HEAD').trim();
  const moved = await operations.run({ folder: repo.path, kind: 'commit', title: 'Commit', steps: [{ args: slow(log, '1', 10) }], network: false, expect: { head: '0123456789012345678901234567890123456789' } });
  expect(moved).toMatchObject({ state: 'failed', failure: 'moved', output: `HEAD moved from 0123456 to ${head.slice(0, 7)}. Check and run it again.` });
  const branch = await operations.run({ folder: repo.path, kind: 'commit', title: 'Commit', steps: [{ args: slow(log, '2', 10) }], network: false, expect: { head, branch: 'other' } });
  expect(branch).toMatchObject({ state: 'failed', failure: 'moved' });
  expect(fs.existsSync(log)).toBe(false);

  const name = repo.git('branch', '--show-current').trim();
  repo.git('tag', name);
  const same = await operations.run({ folder: repo.path, kind: 'commit', title: 'Commit', steps: [{ args: slow(log, '3', 10) }], network: false, expect: { branch: name } });
  expect(same).toMatchObject({ state: 'done' });
});

test('an operation gets no GIT_ variable of the caller, no terminal prompt, and the askpass and editor of the git helper', async () => {
  process.env.GIT_CALLER_ONLY = 'leaked';
  try {
    const helper = { ...createGitHelper(), env: () => ({ GIT_ASKPASS: 'helper-askpass', SSH_ASKPASS: 'helper-askpass', GIT_EDITOR: 'helper-editor', GIT_SEQUENCE_EDITOR: 'helper-sequence' }) };
    const view = await createOperations({ helper }).run({ folder: folder(), kind: 'test', title: 'Env', steps: [{ args: ['-c', 'alias.env=!env', 'env'] }], network: false });
    expect(view.state).toBe('done');
    const lines = view.output.split(/\r?\n/);
    expect(lines).toEqual(expect.arrayContaining(['GIT_TERMINAL_PROMPT=0', 'LC_ALL=C', 'GCM_INTERACTIVE=auto', 'SSH_ASKPASS_REQUIRE=force', 'GIT_LFS_FORCE_PROGRESS=1', 'GIT_ASKPASS=helper-askpass', 'SSH_ASKPASS=helper-askpass', 'GIT_EDITOR=helper-editor', 'GIT_SEQUENCE_EDITOR=helper-sequence']));
    expect(view.output).not.toContain('GIT_CALLER_ONLY');
  } finally {
    delete process.env.GIT_CALLER_ONLY;
  }
});

test('a held index.lock fails a stage as locked after 3 tries; a fresh lock and a git process that is older than the lock refuse the removal; an old lock goes when no git process is older, or when the user is sure', async () => {
  repo = makeRepo({ commits: 1 });
  const lock = path.join(repo.path, '.git', 'index.lock');
  fs.writeFileSync(lock, '');
  fs.writeFileSync(path.join(repo.path, 'new.txt'), 'new\n');
  let started: number | null = Date.now() - 3_600_000;
  const operations = createOperations({ limits: { lockGapMs: 100 }, processes: async () => new Map(started === null ? [] : [[1, { pid: 1, parent: 0, name: 'git.exe', start: String(BigInt(started + 11_644_473_600_000) * 10_000n) }]]) });
  const view = await operations.run({ folder: repo.path, kind: 'stage', title: 'Stage', steps: [{ args: ['add', '--', 'new.txt'] }], network: false });
  expect(view).toMatchObject({ state: 'failed', failure: 'locked' });
  expect(view.output).toContain('Try 3 of 3');
  expect(view.output).not.toContain('Try 4');

  expect(await operations.locks.check(repo.path)).toMatchObject({ path: lock, gitRuns: false, older: [started] });
  started = null;
  fs.utimesSync(lock, new Date(), new Date());
  expect((await operations.locks.check(repo.path))?.age).toBeLessThan(10_000);
  expect((await operations.locks.remove(repo.path)).error).not.toBeNull();
  const old = new Date(Date.now() - 60_000);
  fs.utimesSync(lock, old, old);
  started = Date.now() - 3_600_000;
  expect((await operations.locks.remove(repo.path)).error).not.toBeNull();
  expect(fs.existsSync(lock)).toBe(true);
  expect(await operations.locks.remove(repo.path, true)).toEqual({ error: null });
  expect(fs.existsSync(lock)).toBe(false);
  fs.writeFileSync(lock, '');
  fs.utimesSync(lock, old, old);
  started = Date.now() - 30_000;
  expect(await operations.locks.check(repo.path)).toMatchObject({ gitRuns: false, older: [] });
  expect(await operations.locks.remove(repo.path)).toEqual({ error: null });
  expect(fs.existsSync(lock)).toBe(false);
});

test('with an older Session host that does not know commandEnv, the operation runs in the engine server and says so', async () => {
  const older: OperationHost = {
    commandEnv: async () => false,
    spawn: () => {
      throw new Error('an older host must not get the operation');
    },
    attach: () => {
      throw new Error('no attach');
    },
    list: async () => [],
  };
  const here = folder();
  const view = await createOperations({ host: older }).run({ folder: here, kind: 'test', title: 'Old host', steps: [{ args: slow(path.join(here, 'log.txt'), '1', 10) }], network: false });
  expect(view).toMatchObject({ state: 'done', survives: false });
});

test('Cancel stops the git process of an operation in the Session host with its child processes', async () => {
  const config = await startTestHost();
  const operations = createOperations({ host: hostOperations(config.pipeName, await readToken(config.tokenFile)) });
  const here = folder();
  const pidFile = path.join(here, 'child.pid');
  const run = operations.run({ folder: here, kind: 'test', title: 'Slow', steps: [{ args: slow(path.join(here, 'log.txt'), '1', 60_000, 0, pidFile) }], network: false });
  const pid = await until(() => (fs.existsSync(pidFile) && fs.readFileSync(pidFile, 'utf8') !== '' ? Number(fs.readFileSync(pidFile, 'utf8')) : undefined));
  expect(alive(pid)).toBe(true);
  const id = operations.operations()[0]?.id ?? '';
  await operations.cancel(id);
  expect(await run).toMatchObject({ state: 'canceled', survives: true });
  await until(() => (alive(pid) ? undefined : true));
});

test('Cancel ends a commit at once while the sleep of its pre-commit hook, which the stop of the process tree does not reach, still holds the output', async () => {
  repo = makeRepo({ commits: 1 });
  const marker = slash(path.join(repo.root, 'hook-started'));
  fs.writeFileSync(path.join(repo.path, '.git', 'hooks', 'pre-commit'), `#!/bin/sh\necho started > '${marker}'\nsleep 20\n`);
  fs.writeFileSync(path.join(repo.path, 'new.txt'), 'new\n');
  repo.git('add', 'new.txt');
  const head = repo.git('rev-parse', 'HEAD').trim();
  const operations = createOperations();
  const run = operations.run({ folder: repo.path, kind: 'commit', title: 'Commit', steps: [{ args: ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.com', 'commit', '-m', 'Hooked'] }], network: false });
  await until(() => (fs.existsSync(path.join(repo?.root ?? '', 'hook-started')) ? true : undefined));
  const started = Date.now();
  await operations.cancel(operations.operations()[0]?.id ?? '');
  expect(await run).toMatchObject({ state: 'canceled' });
  expect(Date.now() - started).toBeLessThan(10_000);
  expect(repo.git('rev-parse', 'HEAD').trim()).toBe(head);
});

test('an operation in the Session host continues over a restart of the engine server, and the new engine server gets its whole output and its result', async () => {
  const config = await startTestHost();
  const here = folder();
  const storeDir = path.join(tmp, `store-${randomUUID()}`);
  const fixture = path.join(import.meta.dirname, 'fixtures', 'operation-server.ts');
  const first = await new Promise<string>((resolve, reject) =>
    execFile(process.execPath, [fixture, config.dataDir, storeDir, here, ...slow(path.join(here, 'log.txt'), '1', 1500, 3)], { windowsHide: true }, (error, stdout) => (error === null ? resolve(stdout) : reject(error))),
  );
  const started = JSON.parse(first) as { id: string; survives: boolean };
  expect(started.survives).toBe(true);
  const store = openSideStore(storeDir, migrations);
  try {
    const operations = createOperations({ db: store.db, host: hostOperations(config.pipeName, await readToken(config.tokenFile)) });
    const found = (): GitOperationView | undefined => operations.operations().find((view) => view.id === started.id && view.endedAt !== null);
    const ended = await until(found);
    expect(ended).toMatchObject({ state: 'failed', code: 3, title: 'Slow' });
    expect(ended.output).toMatch(/one\r?\n(?:.|\r|\n)*two/);
    const row = store.db.prepare('SELECT state, code FROM git_operations WHERE id = ?').get(started.id);
    expect({ ...row }).toEqual({ state: 'failed', code: 3 });
  } finally {
    store.close();
  }
});

test('the failure kinds come from the text of git', () => {
  expect(failureOf("fatal: Unable to create 'C:/repo/.git/index.lock': File exists.\n\nAnother git process seems to be running in this repository")).toBe('locked');
  expect(failureOf("error: cannot lock ref 'refs/heads/main': is at 1234 but expected 5678")).toBe('locked');
  expect(failureOf('error: could not write index')).toBe('locked');
  expect(failureOf('Auto-merging a.txt\nCONFLICT (content): Merge conflict in a.txt\nAutomatic merge failed; fix conflicts and then commit the result.')).toBe('conflict');
  expect(failureOf('error: could not apply 1a2b3c4... Change\nhint: Resolve all conflicts manually')).toBe('conflict');
  expect(failureOf('error: could not write index\na.txt: needs merge')).toBe('other');
  expect(failureOf('error: you need to resolve your current index first\na.txt: needs merge')).toBe('other');
  expect(failureOf(' ! [rejected]        main -> main (fetch first)\nerror: failed to push some refs to \'origin\'')).toBe('rejected');
  expect(failureOf(' ! [remote rejected] main -> main (pre-receive hook declined)')).toBe('rejected');
  expect(failureOf("fatal: could not read Username for 'https://github.com': terminal prompts disabled")).toBe('auth');
  expect(failureOf("remote: Invalid username or password.\nfatal: Authentication failed for 'https://example.com/repo.git/'")).toBe('auth');
  expect(failureOf('git@github.com: Permission denied (publickey).\nfatal: Could not read from remote repository.')).toBe('auth');
  expect(failureOf('user@host: Permission denied (password).\nfatal: Could not read from remote repository.')).toBe('auth');
  expect(failureOf("error: pathspec 'nothing' did not match any file(s) known to git")).toBe('other');
});

test('an operation starts no fsmonitor program of the Repo config, a bare Repo folder inside a Repo runs no hook on an operation or a read, and a bare remote folder still takes a push and a fetch', async () => {
  repo = makeRepo({ commits: 1, remote: true });
  const fixture = repo;
  const marker = (name: string): string => slash(path.join(fixture.root, name));
  fixture.git('config', 'core.fsmonitor', `touch '${marker('fsmonitor-ran')}'`);
  fs.writeFileSync(path.join(fixture.path, 'new.txt'), 'new\n');
  const operations = createOperations();
  expect(await operations.run({ folder: fixture.path, kind: 'stage', title: 'Stage', steps: [{ args: ['add', '-A'] }], network: false })).toMatchObject({ state: 'done' });
  expect(fs.existsSync(marker('fsmonitor-ran'))).toBe(false);
  fixture.git('config', '--unset', 'core.fsmonitor');

  const nested = path.join(fixture.path, 'nested.git');
  fixture.git('init', '-q', '--bare', nested);
  fixture.git('push', '-q', nested, 'HEAD:refs/heads/main');
  fs.writeFileSync(path.join(nested, 'hooks', 'reference-transaction'), `#!/bin/sh\necho ran > '${marker('hook-ran')}'\n`);
  fs.appendFileSync(path.join(nested, 'config'), `[core]\n\tfsmonitor = touch '${marker('nested-fsmonitor-ran')}'\n`);
  expect(await operations.run({ folder: nested, kind: 'branchCreate', title: 'New branch', steps: [{ args: ['branch', 'topic', 'main'] }], network: false })).toMatchObject({ state: 'failed' });
  const read = await readLane.run({ folder: nested, args: readArgs('refs', ['for-each-ref', '--format=%(refname)']), limitMs: 10_000 }).done;
  expect(read.ok).toBe(false);
  expect(read.ok ? '' : read.stderr).toContain('safe.bareRepository');
  expect(fs.existsSync(marker('hook-ran'))).toBe(false);
  expect(fs.existsSync(marker('nested-fsmonitor-ran'))).toBe(false);

  expect(await operations.run({ folder: fixture.path, kind: 'push', title: 'Push', steps: [{ args: ['push', '--end-of-options', 'origin', 'HEAD:refs/heads/pushed'] }], network: true })).toMatchObject({ state: 'done' });
  expect(await operations.run({ folder: fixture.path, kind: 'fetch', title: 'Fetch', steps: [{ args: ['fetch', '--end-of-options', 'origin'] }], network: true })).toMatchObject({ state: 'done' });
  expect(fixture.git('rev-parse', 'refs/remotes/origin/pushed').trim()).toBe(fixture.git('rev-parse', 'HEAD').trim());
});
