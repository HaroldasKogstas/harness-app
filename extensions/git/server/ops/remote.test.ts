import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import type { GitOperationStart, GitOperationView, GitRead, GitReadResult } from '@harness/extension-api';
import type { GitServer } from '../../server.ts';
import { createQueue } from './queue.ts';
import { createRemote } from './remote.ts';

type Fixture = { root: string; repo: string; remote: string; other: string; env: NodeJS.ProcessEnv; git(cwd: string, ...args: string[]): string };

let fixture: Fixture | null = null;

afterEach(() => {
  if (fixture !== null) fs.rmSync(fixture.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  fixture = null;
});

function makeFixture(behind: number): Fixture {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-remote-')));
  const config = path.join(root, 'gitconfig');
  fs.writeFileSync(config, '[user]\n\tname = Fixture\n\temail = fixture@example.com\n[init]\n\tdefaultBranch = main\n[core]\n\tautocrlf = false\n');
  const kept = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith('GIT_')));
  const env = { ...kept, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: config, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', LC_ALL: 'C' };
  const git = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, env, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const repo = path.join(root, 'repo');
  const remote = path.join(root, 'remote.git');
  const other = path.join(root, 'other');
  git(root, 'init', '-q', '--bare', '-b', 'main', remote);
  git(root, 'clone', '-q', remote, repo);
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'First commit');
  git(repo, 'push', '-q', '-u', 'origin', 'main');
  git(root, 'clone', '-q', remote, other);
  for (let index = 1; index <= behind; index++) git(other, 'commit', '-q', '--allow-empty', '-m', `Remote commit ${index}`);
  git(other, 'push', '-q', 'origin', 'main');
  git(repo, 'fetch', '-q', 'origin');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'Local work');
  fixture = { root, repo, remote, other, env, git };
  return fixture;
}

function setup(made: Fixture) {
  const read = (request: GitRead): Promise<GitReadResult> =>
    new Promise((resolve) => {
      execFile('git', request.args, { cwd: request.folder, env: made.env, encoding: 'utf8', windowsHide: true }, (error, stdout, stderr) => resolve(error === null ? { ok: true, stdout, cut: false } : { ok: false, reason: 'failed', code: null, stderr }));
    });
  const run = async (start: GitOperationStart): Promise<GitOperationView> => {
    let output = '';
    let ok = true;
    for (const step of start.steps) {
      try {
        output += made.git(start.folder, ...step.args);
      } catch (error) {
        output += String((error as { stderr?: string }).stderr ?? error);
        ok = false;
        break;
      }
    }
    return { id: 'op', folder: start.folder, kind: start.kind, title: start.title, command: start.steps.map((step) => ['git', ...step.args].join(' ')).join(' && '), state: ok ? 'done' : 'failed', waitsFor: null, failure: ok ? null : 'other', startedAt: 0, endedAt: 1, code: ok ? 0 : 1, progress: null, output, automatic: false, survives: false };
  };
  const git = { api: { core: { repos: { read, run } }, settings: { get: () => undefined } }, repos: { pathOf: () => made.repo }, refresh: { versionsOf: () => ({ status: 0, refs: 0 }), actions: { refresh: async () => null } }, autoFetch: { note: () => {} } } as unknown as GitServer;
  git.queue = createQueue(git);
  return createRemote(git).actions;
}

const main = [{ local: 'main', remote: 'origin', name: 'main' }];
const push = { repo: 'repo', branches: main, tags: false, track: false, refspec: null, upTo: null };

test('a force push names the commits that the remote loses, and it pushes with a lease on the remote branch that the page saw', async () => {
  const made = makeFixture(2);
  const actions = setup(made);
  const seen = made.git(made.repo, 'rev-parse', 'origin/main').trim();

  const plan = await actions.pushPlan({ repo: 'repo', branches: main });
  expect(plan.rows[0]).toMatchObject({ seen, ahead: 1, behind: 2 });
  expect(plan.rows[0]?.removes.map((commit) => commit.subject)).toEqual(['Remote commit 2', 'Remote commit 1']);

  const plain = await actions.push({ ...push, force: false });
  expect(plain.operation.state).toBe('failed');
  expect(made.git(made.remote, 'rev-parse', 'main').trim()).toBe(seen);

  const forced = await actions.push({ ...push, force: true });
  expect(forced.operation.command).toContain(`--force-with-lease=refs/heads/main:${seen}`);
  expect(forced.operation.state).toBe('done');
  expect(made.git(made.remote, 'rev-parse', 'main').trim()).toBe(made.git(made.repo, 'rev-parse', 'main').trim());
});

test('a force push stops when the remote branch moved after the last fetch, so it loses no commit that the page did not show', async () => {
  const made = makeFixture(1);
  made.git(made.other, 'commit', '-q', '--allow-empty', '-m', 'Pushed by someone else');
  made.git(made.other, 'push', '-q', 'origin', 'main');
  const theirs = made.git(made.remote, 'rev-parse', 'main').trim();

  const forced = await setup(made).push({ ...push, force: true });
  expect(forced.operation.state).toBe('failed');
  expect(forced.operation.output).toMatch(/stale info/);
  expect(made.git(made.remote, 'rev-parse', 'main').trim()).toBe(theirs);
});

test('a force push after its question stops when a fetch brought newer commits in the meantime, because the question did not name them', async () => {
  const made = makeFixture(1);
  const actions = setup(made);
  const plan = await actions.pushPlan({ repo: 'repo', branches: main });
  made.git(made.other, 'commit', '-q', '--allow-empty', '-m', 'Pushed by someone else');
  made.git(made.other, 'push', '-q', 'origin', 'main');
  made.git(made.repo, 'fetch', '-q', 'origin');
  const theirs = made.git(made.remote, 'rev-parse', 'main').trim();
  const forced = await actions.push({ ...push, branches: [{ ...main[0]!, seen: plan.rows[0]?.seen ?? null }], force: true });
  expect(forced.operation.state).toBe('failed');
  expect(made.git(made.remote, 'rev-parse', 'main').trim()).toBe(theirs);
});

test('a pull with merge makes the message of the Fork app, the one of its Pull dialog and of its Quick Pull', async () => {
  const made = makeFixture(1);
  const remote = setup(made);
  const before = made.git(made.repo, 'rev-parse', 'HEAD').trim();
  const subject = (): string => made.git(made.repo, 'log', '-1', '--format=%s').trim();
  expect((await remote.pull({ repo: 'repo', remote: 'origin', branch: 'main', rebase: false, stash: false, into: null })).operation.state).toBe('done');
  const harness = subject();
  expect(harness).toMatch(/^Merge branch 'main' of .+$/);
  for (const fork of [
    ['pull', '--rebase=false', 'origin', 'main', '--progress'],
    ['pull', '--rebase=false', 'origin', '--prune', '--progress'],
  ]) {
    made.git(made.repo, 'reset', '-q', '--hard', before);
    made.git(made.repo, ...fork);
    expect(subject()).toBe(harness);
  }
});

test('a new repository in a place where no folder can be says why in plain words', async () => {
  const made = makeFixture(0);
  const actions = setup(made);
  const file = path.join(made.root, 'notes.txt');
  fs.writeFileSync(file, '');
  const said = async (folder: string): Promise<string> => {
    const words: string[] = [];
    for (const make of [() => actions.init({ folder }), () => actions.clone({ url: made.remote, folder })]) await Promise.resolve().then(make).catch((error: Error) => words.push(error.message));
    return [...new Set(words)].join(' | ');
  };

  expect(await said(path.parse(made.root).root)).toBe('Pick a folder for the new repository, not a whole drive.');
  expect(await said(path.join(file, 'demo', 'game'))).toBe(`The folder ${path.join(file, 'demo', 'game')} could not be made: a file has the name of a folder in this path. | The folder ${path.join(file, 'demo')} could not be made: a file has the name of a folder in this path.`);
});

test('an option-like remote or a transport form of a URL in a remote action starts no program', async () => {
  const made = makeFixture(0);
  const actions = setup(made);
  const marker = path.join(path.dirname(made.repo), 'remote-marker');
  const command = `touch '${marker.split(path.sep).join('/')}'`;
  await Promise.resolve().then(() => actions.pull({ repo: 'repo', remote: `--upload-pack=${command}`, branch: 'main', rebase: false, stash: false, into: null })).catch(() => null);
  await Promise.resolve().then(() => actions.pushTags({ repo: 'repo', names: ['v1'], remote: `--receive-pack=${command}`, delete: false })).catch(() => null);
  await Promise.resolve().then(() => actions.remoteSave({ repo: 'repo', name: 'demo', url: `ext::sh -c ${command.replaceAll(' ', '% ')}`, was: null })).catch(() => null);
  await Promise.resolve().then(() => actions.clone({ url: `ext::sh -c ${command.replaceAll(' ', '% ')}`, folder: path.join(path.dirname(made.repo), 'demo-game') })).catch(() => null);
  expect(fs.existsSync(marker)).toBe(false);
  expect(made.git(made.repo, 'remote').trim()).toBe('origin');
});
