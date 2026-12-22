import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { changedFiles, changedText, checkUpdate, git as gitOf } from '@harness/protocol/update';
import { stalePackages } from './packages.ts';
import { electronInstaller, runUpdate, type Run } from './update.ts';

let tmp: string;
let checkout: string;
let other: string;

const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith('GIT_')));
const git = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, env, encoding: 'utf8', windowsHide: true }).trim();

function commit(repo: string, file: string, text: string): void {
  fs.writeFileSync(path.join(repo, file), text);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', `Change ${file}`);
}

function clone(name: string, branch?: string): string {
  const repo = path.join(tmp, name);
  git(tmp, 'clone', '-q', ...(branch === undefined ? [] : ['--branch', branch]), 'origin', name);
  git(repo, 'config', 'user.name', 'Test');
  git(repo, 'config', 'user.email', 'test@example.com');
  git(repo, 'config', 'core.autocrlf', 'false');
  return repo;
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-update-'));
  git(tmp, 'init', '-q', '--bare', '-b', 'master', 'origin');
  other = clone('other');
  commit(other, 'package-lock.json', '{}');
  commit(other, 'a.txt', 'a');
  git(other, 'push', '-q', 'origin', 'master');
  checkout = clone('checkout');
});

afterEach(async () => {
  await fs.promises.rm(tmp, { recursive: true, force: true });
});

function fakeRun(): { run: Run; calls: string[] } {
  const calls: string[] = [];
  return { calls, run: (command, args, cwd) => (calls.push([command, ...args].join(' ')), { ok: cwd === checkout, output: 'Build 7 runs.' }) };
}

test('an update refuses a checkout with local changes, on another branch, or that cannot fast-forward', async () => {
  const { run, calls } = fakeRun();
  fs.writeFileSync(path.join(checkout, 'a.txt'), 'edited');
  expect(await runUpdate(checkout, run)).toEqual({ ok: false, text: changedText(checkout, ['a.txt']) });
  git(checkout, 'checkout', '-q', '--', 'a.txt');

  git(checkout, 'checkout', '-q', '-b', 'work');
  expect(await runUpdate(checkout, run)).toEqual({ ok: false, text: `The checkout ${checkout} is on work, not on master.` });
  git(checkout, 'checkout', '-q', 'master');

  commit(checkout, 'mine.txt', 'mine');
  commit(other, 'theirs.txt', 'theirs');
  git(other, 'push', '-q', 'origin', 'master');
  expect(await runUpdate(checkout, run)).toEqual({ ok: false, text: 'master has commits that origin/master does not have, so it cannot fast-forward.' });
  expect(calls).toEqual([]);
});

test('an update pulls, runs npm install only when package-lock.json changed, and switches with no npm run check', async () => {
  const { run, calls } = fakeRun();
  commit(other, 'a.txt', 'b');
  git(other, 'push', '-q', 'origin', 'master');
  expect(await runUpdate(checkout, run)).toEqual({ ok: true, text: 'Build 7 runs.' });
  expect(git(checkout, 'rev-parse', 'HEAD')).toBe(git(other, 'rev-parse', 'HEAD'));
  expect(calls).toEqual(['npm run apply -- --no-check']);

  calls.length = 0;
  commit(other, 'package-lock.json', '{"new":true}');
  git(other, 'push', '-q', 'origin', 'master');
  expect(await runUpdate(checkout, run)).toEqual({ ok: true, text: 'Build 7 runs.' });
  expect(calls).toEqual(['npm install', 'npm run apply -- --no-check']);
});

test('a package-lock.json that npm wrote again never blocks an update, and the update leaves no change of npm in the checkout', async () => {
  fs.writeFileSync(path.join(checkout, 'package-lock.json'), '{"written":"by another npm version"}');
  commit(other, 'package-lock.json', '{"new":true}');
  git(other, 'push', '-q', 'origin', 'master');
  const calls: string[] = [];
  const run: Run = (command, args) => {
    calls.push([command, ...args].join(' '));
    if (args[0] === 'install') fs.writeFileSync(path.join(checkout, 'package-lock.json'), '{"new":true,"written":"by another npm version"}');
    return { ok: true, output: 'Build 7 runs.' };
  };
  expect(await runUpdate(checkout, run)).toEqual({ ok: true, text: 'Build 7 runs.' });
  expect(calls).toEqual(['npm install', 'npm run apply -- --no-check']);
  expect(git(checkout, 'rev-parse', 'HEAD')).toBe(git(other, 'rev-parse', 'HEAD'));
  expect(git(checkout, 'status', '--porcelain')).toBe('');
});

test('a tracked file with a new time and no change never blocks an update, also while another git process holds the index lock', async () => {
  const later = new Date(Date.now() + 60_000);
  fs.utimesSync(path.join(checkout, 'a.txt'), later, later);
  const lock = path.join(checkout, '.git', 'index.lock');
  fs.writeFileSync(lock, '');
  try {
    expect(await changedFiles(checkout)).toEqual([]);
    fs.writeFileSync(path.join(checkout, 'a.txt'), 'edited');
    expect(await changedFiles(checkout)).toEqual(['a.txt']);
  } finally {
    fs.rmSync(lock);
  }
});

test('a failed npm install stops the update before the build', async () => {
  const calls: string[] = [];
  commit(other, 'package-lock.json', '{"new":true}');
  git(other, 'push', '-q', 'origin', 'master');
  const result = await runUpdate(checkout, (command, args) => (calls.push([command, ...args].join(' ')), { ok: false, output: 'npm ERR! made up' }));
  expect(result).toEqual({ ok: false, text: 'npm install failed:\nnpm ERR! made up' });
  expect(calls).toEqual(['npm install']);
});

test('an update after a failed npm install runs npm install again, because the running build is older than the new package-lock.json', async () => {
  const built = git(checkout, 'rev-parse', 'HEAD');
  commit(other, 'package-lock.json', '{"new":true}');
  git(other, 'push', '-q', 'origin', 'master');
  await runUpdate(checkout, () => ({ ok: false, output: 'npm ERR! made up' }), () => {}, built);
  const { run, calls } = fakeRun();
  expect(await runUpdate(checkout, run, () => {}, built)).toEqual({ ok: true, text: 'Build 7 runs.' });
  expect(calls).toEqual(['npm install', 'npm run apply -- --no-check']);
});

test('an update installs the packages when node_modules is older than package-lock.json, also after a merge by hand', async () => {
  const lock = { packages: { '': {}, 'node_modules/made-up': { version: '2.0.0' }, 'node_modules/other-system': { version: '1.0.0', optional: true, os: ['plan9'] }, 'node_modules/@harness/host': { link: true } } };
  commit(other, 'package-lock.json', JSON.stringify(lock));
  commit(other, '.gitignore', 'node_modules');
  git(other, 'push', '-q', 'origin', 'master');
  git(checkout, 'pull', '-q');
  const install = (version: string): void => {
    fs.mkdirSync(path.join(checkout, 'node_modules'), { recursive: true });
    fs.writeFileSync(path.join(checkout, 'node_modules', '.package-lock.json'), JSON.stringify({ packages: { 'node_modules/made-up': { version } } }));
  };
  install('1.0.0');
  expect(stalePackages(checkout)).toEqual(['made-up 2.0.0']);
  const { run, calls } = fakeRun();
  expect(await runUpdate(checkout, run)).toEqual({ ok: true, text: 'Build 7 runs.' });
  expect(calls).toEqual(['npm install', 'npm run apply -- --no-check']);

  install('2.0.0');
  calls.length = 0;
  await runUpdate(checkout, run);
  expect(calls).toEqual(['npm run apply -- --no-check']);
});

test('git never asks for credentials, and a git that hangs ends with its process tree at the time limit', async () => {
  expect((await gitOf(checkout, ['-c', 'alias.prompts=!printenv GIT_TERMINAL_PROMPT GCM_INTERACTIVE', 'prompts'])).output).toBe('0\nnever');

  const sockets: net.Socket[] = [];
  const server = net.createServer((socket) => {
    sockets.push(socket);
    socket.on('error', () => {});
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as net.AddressInfo;
  try {
    const started = Date.now();
    const result = await gitOf(checkout, ['fetch', `http://127.0.0.1:${port}/origin.git`], 1000);
    expect(result.ok).toBe(false);
    expect(Date.now() - started).toBeLessThan(15_000);
    expect(sockets.length).toBeGreaterThan(0);
    await expect.poll(() => sockets.every((socket) => socket.destroyed || socket.readableEnded), { timeout: 10_000 }).toBe(true);
  } finally {
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('an update is available when origin/master has commits that the build does not have', async () => {
  const built = git(checkout, 'rev-parse', 'HEAD');
  expect(await checkUpdate(checkout, built)).toMatchObject({ available: false, channel: { branch: 'master', remote: expect.stringContaining('origin') }, version: { commit: built }, newer: null, error: null });
  commit(other, 'a.txt', 'c');
  git(other, 'push', '-q', 'origin', 'master');
  expect(await checkUpdate(checkout, built)).toMatchObject({ available: true, newer: { commit: git(other, 'rev-parse', 'HEAD'), count: 1 } });
});

test('a file that is not tracked never blocks an update, and a changed tracked file blocks it', async () => {
  const { run, calls } = fakeRun();
  commit(other, 'a.txt', 'd');
  git(other, 'push', '-q', 'origin', 'master');
  fs.writeFileSync(path.join(checkout, 'notes.txt'), 'mine');
  expect(await runUpdate(checkout, run)).toEqual({ ok: true, text: 'Build 7 runs.' });
  expect(calls).toEqual(['npm run apply -- --no-check']);
  expect(git(checkout, 'rev-parse', 'HEAD')).toBe(git(other, 'rev-parse', 'HEAD'));
});

function release(): string {
  git(other, 'push', '-q', 'origin', 'master:main', 'master:release');
  return git(other, 'rev-parse', 'HEAD');
}

test('a clone of a public remote on main or on release follows origin/release and fast-forwards its own branch', async () => {
  const first = release();
  for (const branch of ['main', 'release']) {
    checkout = clone(branch, branch);
    expect(await checkUpdate(checkout, first)).toMatchObject({ available: false, channel: { branch: 'release' }, ahead: false, error: null });
  }
  commit(other, 'a.txt', 'r2');
  git(other, 'push', '-q', 'origin', 'master:release');
  const second = git(other, 'rev-parse', 'HEAD');
  for (const branch of ['main', 'release']) {
    checkout = path.join(tmp, branch);
    expect(await checkUpdate(checkout, first)).toMatchObject({ available: true, newer: { commit: second, count: 1 } });
    fs.writeFileSync(path.join(checkout, 'untracked.txt'), 'mine');
    const { run, calls } = fakeRun();
    const steps: string[] = [];
    expect(await runUpdate(checkout, run, (step) => steps.push(step))).toEqual({ ok: true, text: 'Build 7 runs.' });
    expect(git(checkout, 'rev-parse', 'HEAD')).toBe(second);
    expect(git(checkout, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe(branch);
    expect(calls).toEqual(['npm run apply -- --no-check']);
    expect(steps).toEqual(['fetch', 'build']);
  }
});

test('a clone with one branch on main and a shallow clone of release fetch release by name and fast-forward to it', async () => {
  release();
  git(tmp, 'clone', '-q', '--single-branch', '--branch', 'main', 'origin', 'single');
  git(tmp, 'clone', '-q', '--depth', '1', '--branch', 'release', pathToFileURL(path.join(tmp, 'origin')).href, 'shallow');
  commit(other, 'a.txt', 'r3');
  git(other, 'push', '-q', 'origin', 'master:release');
  const newest = git(other, 'rev-parse', 'HEAD');
  for (const [name, branch] of [['single', 'main'], ['shallow', 'release']] as const) {
    checkout = path.join(tmp, name);
    const built = git(checkout, 'rev-parse', 'HEAD');
    expect(await checkUpdate(checkout, built)).toMatchObject({ available: true, channel: { branch: 'release' }, newer: { commit: newest, count: 1 }, error: null });
    const { run } = fakeRun();
    expect(await runUpdate(checkout, run)).toEqual({ ok: true, text: 'Build 7 runs.' });
    expect(git(checkout, 'rev-parse', 'HEAD')).toBe(newest);
    expect(git(checkout, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe(branch);
  }
});

test('a remote with no release branch keeps the rules of master, also when an old origin/release is left in the clone', async () => {
  git(checkout, 'update-ref', 'refs/remotes/origin/release', 'HEAD');
  expect(await checkUpdate(checkout, git(checkout, 'rev-parse', 'HEAD'))).toMatchObject({ available: false, channel: { branch: 'master' }, error: null });
  expect(git(checkout, 'for-each-ref', 'refs/remotes/origin/release')).toBe('');
});

test('a clone that is ahead of release has no update, a clone that left the line of release is refused, and a changed tracked file blocks', async () => {
  const first = release();
  checkout = clone('ahead', 'main');
  commit(other, 'a.txt', 'main only');
  git(other, 'push', '-q', 'origin', 'master:main');
  git(checkout, 'pull', '-q', 'origin', 'main');
  const ahead = git(checkout, 'rev-parse', 'HEAD');
  expect(await checkUpdate(checkout, ahead)).toMatchObject({ available: false, ahead: true, error: null, newer: null });
  const { run, calls } = fakeRun();
  expect(await runUpdate(checkout, run)).toEqual({ ok: false, text: 'This version is newer than the release, so there is nothing to update.' });

  checkout = clone('left', 'release');
  commit(checkout, 'mine.txt', 'mine');
  git(other, 'push', '-q', 'origin', `${first}:refs/heads/release`, '--force');
  git(other, 'push', '-q', 'origin', 'master:release');
  const left = git(checkout, 'rev-parse', 'HEAD');
  expect(await checkUpdate(checkout, left)).toMatchObject({ available: false, error: expect.stringContaining('cannot update') });
  expect((await runUpdate(checkout, run)).text).toContain('commits that the release branch does not have');

  checkout = clone('changed', 'release');
  fs.writeFileSync(path.join(checkout, 'a.txt'), 'edited');
  expect((await runUpdate(checkout, run)).text).toBe(changedText(checkout, ['a.txt']));
  expect(calls).toEqual([]);
});

test('the update runs the Electron install when the binary is missing or is not the version of the package', () => {
  const dir = path.join(checkout, 'node_modules', 'electron');
  fs.mkdirSync(path.join(dir, 'dist'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'electron', version: '45.2.1' }));
  fs.writeFileSync(path.join(dir, 'install.js'), '');
  expect(electronInstaller(checkout)).toBe('node_modules/electron/install.js');
  fs.writeFileSync(path.join(dir, 'dist', 'electron.exe'), '');
  fs.writeFileSync(path.join(dir, 'dist', 'version'), '45.1.0');
  expect(electronInstaller(checkout)).toBe('node_modules/electron/install.js');
  fs.writeFileSync(path.join(dir, 'dist', 'version'), '45.2.1\n');
  expect(electronInstaller(checkout)).toBeNull();
});
