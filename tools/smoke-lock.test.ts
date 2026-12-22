import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { acquireSmokeLock } from './smoke-lock.ts';

let dir: string;
let file: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-smoke-lock-'));
  file = path.join(dir, 'harness-smoke.lock');
});

afterEach(async () => {
  await fs.promises.rm(dir, { recursive: true, force: true });
});

const goneProcess = (): number => spawnSync(process.execPath, ['-e', ''], { windowsHide: true }).pid ?? 0;

test('a second runner waits, with one line, until the first runner frees the lock, and the lock file names the runner that holds it', async () => {
  const lines: string[] = [];
  const release = await acquireSmokeLock({ file, pollMs: 10, log: (line) => lines.push(line) });
  expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ pid: process.pid, start: expect.any(Number) });

  let second = false;
  const waiting = acquireSmokeLock({ file, pollMs: 10, log: (line) => lines.push(line) }).then((free) => {
    second = true;
    return free;
  });
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(second).toBe(false);
  expect(lines).toEqual(['Waiting for another smoke run on this PC (PID ' + process.pid + ').']);

  release();
  const releaseSecond = await waiting;
  expect(second).toBe(true);
  releaseSecond();
  expect(fs.existsSync(file)).toBe(false);
});

test('a lock of a process that is gone, or older than 30 minutes, is taken over at once', async () => {
  fs.writeFileSync(file, JSON.stringify({ pid: goneProcess(), start: Date.now() }));
  const lines: string[] = [];
  (await acquireSmokeLock({ file, pollMs: 10, log: (line) => lines.push(line) }))();

  fs.writeFileSync(file, JSON.stringify({ pid: process.pid, start: Date.now() - 31 * 60_000 }));
  (await acquireSmokeLock({ file, pollMs: 10, log: (line) => lines.push(line) }))();

  fs.writeFileSync(file, 'not json');
  fs.utimesSync(file, new Date(Date.now() - 5000), new Date(Date.now() - 5000));
  (await acquireSmokeLock({ file, pollMs: 10, log: (line) => lines.push(line) }))();
  expect(lines).toEqual([]);
});

test('a lock file that a runner has made but not yet written is not taken over', async () => {
  fs.writeFileSync(file, '');
  const lines: string[] = [];
  const waiting = acquireSmokeLock({ file, pollMs: 10, log: (line) => lines.push(line) });
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(fs.readFileSync(file, 'utf8')).toBe('');
  expect(lines).toEqual(['Waiting for another smoke run on this PC.']);
  fs.rmSync(file);
  (await waiting)();
});

test('a runner frees only its own lock', async () => {
  const release = await acquireSmokeLock({ file, pollMs: 10, log: () => {} });
  fs.writeFileSync(file, JSON.stringify({ pid: process.pid + 1, start: Date.now() }));
  release();
  expect(fs.existsSync(file)).toBe(true);
});
