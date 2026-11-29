import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { git as gitOf, updateAvailable } from '@harness/protocol/update';
import { runUpdate, type Run } from './update.ts';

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

function clone(name: string): string {
  const repo = path.join(tmp, name);
  git(tmp, 'clone', '-q', 'origin', name);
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

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
});

function fakeRun(): { run: Run; calls: string[] } {
  const calls: string[] = [];
  return { calls, run: (command, args, cwd) => (calls.push([command, ...args].join(' ')), { ok: cwd === checkout, output: 'Build 7 runs.' }) };
}

test('an update refuses a checkout with local changes, on another branch, or that cannot fast-forward', async () => {
  const { run, calls } = fakeRun();
  fs.writeFileSync(path.join(checkout, 'a.txt'), 'edited');
  expect(await runUpdate(checkout, run)).toEqual({ ok: false, text: `The checkout ${checkout} has local changes. Commit or remove them, then update again.` });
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

test('a failed npm install stops the update before the build', async () => {
  const calls: string[] = [];
  commit(other, 'package-lock.json', '{"new":true}');
  git(other, 'push', '-q', 'origin', 'master');
  const result = await runUpdate(checkout, (command, args) => (calls.push([command, ...args].join(' ')), { ok: false, output: 'npm ERR! made up' }));
  expect(result).toEqual({ ok: false, text: 'npm install failed:\nnpm ERR! made up' });
  expect(calls).toEqual(['npm install']);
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
  expect(await updateAvailable(checkout, built)).toBe(false);
  commit(other, 'a.txt', 'c');
  git(other, 'push', '-q', 'origin', 'master');
  expect(await updateAvailable(checkout, built)).toBe(true);
});
