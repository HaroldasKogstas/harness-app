import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { systemTool } from '@harness/protocol/config';
import { createRepos } from './repos-service.ts';
import { createLane } from './runner.ts';

let tmp: string;
let script: string;

const slash = (file: string): string => file.split(path.sep).join('/');

beforeAll(() => {
  tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-runner-')));
  script = path.join(tmp, 'slow.mjs');
  fs.writeFileSync(
    script,
    [
      "import fs from 'node:fs';",
      "import { spawn } from 'node:child_process';",
      'const [log, id, ms, mark] = process.argv.slice(2);',
      "if (mark) spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)', mark], { stdio: 'ignore', windowsHide: true });",
      'fs.appendFileSync(log, `start ${id} ${Date.now()}\\n`);',
      'setTimeout(() => { fs.appendFileSync(log, `end ${id} ${Date.now()}\\n`); }, Number(ms));',
    ].join('\n'),
  );
});

afterAll(() => fs.promises.rm(tmp, { recursive: true, force: true }));

const slow = (log: string, id: string, ms: number, mark = ''): string[] => ['-c', `alias.slow=!'${slash(process.execPath)}' '${slash(script)}' '${slash(log)}' ${id} ${ms} ${mark}`, 'slow'];

const folders = (count: number): string[] => Array.from({ length: count }, (_, index) => fs.mkdtempSync(path.join(tmp, `folder-${index}-`)));

function mostAtOnce(log: string, group: (id: string) => string): Map<string, number> {
  const events = fs
    .readFileSync(log, 'utf8')
    .trim()
    .split('\n')
    .map((line) => line.split(' '))
    .map(([kind = '', id = '', at = '']) => ({ start: kind === 'start', id, at: Number(at) }))
    .sort((a, b) => a.at - b.at || Number(a.start) - Number(b.start));
  const now = new Map<string, number>();
  const most = new Map<string, number>();
  for (const event of events) {
    for (const key of ['all', group(event.id)]) {
      const count = (now.get(key) ?? 0) + (event.start ? 1 : -1);
      now.set(key, count);
      most.set(key, Math.max(most.get(key) ?? 0, count));
    }
  }
  return most;
}

function processesWith(mark: string): number {
  const command = `@(Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -like '*${mark}*' }).Count`;
  return Number(execFileSync(systemTool('WindowsPowerShell\\v1.0\\powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', command], { encoding: 'utf8', windowsHide: true }).trim());
}

test('100 reads at once run at most 6 git processes, and at most 3 in one folder', async () => {
  const lane = createLane();
  const places = folders(4);
  const log = path.join(tmp, 'limit.log');
  const runs = Array.from({ length: 100 }, (_, index) => lane.run({ folder: places[index % 4] ?? tmp, args: slow(log, `${index % 4}-${index}`, 250), limitMs: 60_000 }).done);
  let peak = 0;
  const poll = setInterval(() => (peak = Math.max(peak, lane.counts().running)), 5);
  const results = await Promise.all(runs);
  clearInterval(poll);
  expect(results.filter((result) => !result.ok)).toEqual([]);
  expect(peak).toBe(6);
  const most = mostAtOnce(log, (id) => id.split('-')[0] ?? '');
  expect(most.get('all')).toBeLessThanOrEqual(6);
  expect(most.get('all')).toBeGreaterThan(3);
  for (const folder of ['0', '1', '2', '3']) expect(most.get(folder)).toBeLessThanOrEqual(3);
});

test('a read over its time limit stops with its child processes and says timeout', async () => {
  const lane = createLane();
  const mark = `harness-stuck-${process.pid}-${Date.now()}`;
  const started = Date.now();
  const running = lane.run({ folder: tmp, args: slow(path.join(tmp, 'stuck.log'), 'x', 600_000, mark), limitMs: 6000 });
  await vi.waitFor(() => expect(processesWith(mark)).toBeGreaterThan(0), { timeout: 6000, interval: 200 });
  expect(await running.done).toMatchObject({ ok: false, reason: 'timeout' });
  expect(Date.now() - started).toBeLessThan(12_000);
  await vi.waitFor(() => expect(processesWith(mark)).toBe(0), { timeout: 8000, interval: 500 });
});

test('a read whose git ended while its program still holds the output stops at the time limit with that program', async () => {
  const lane = createLane();
  const mark = `harness-held-${process.pid}-${Date.now()}`;
  const started = Date.now();
  const read = lane.run({ folder: tmp, args: ['-c', `alias.leave=!sh -c 'sleep 60; exit 0' ${mark} &`, 'leave'], limitMs: 4000 });
  expect(await read.done).toMatchObject({ ok: false, reason: 'timeout' });
  expect(Date.now() - started).toBeLessThan(30_000);
  await vi.waitFor(() => expect(processesWith(mark)).toBe(0), { timeout: 8000, interval: 500 });
});

test('a cancel leaves no process alive, also when git starts new programs in that moment', async () => {
  const lane = createLane({ all: 8, perFolder: 8, queue: 64 });
  const mark = `harness-storm-${process.pid}-${Date.now()}`;
  const storm = `!for i in ${Array.from({ length: 12 }, (_, index) => index).join(' ')}; do sh -c 'sleep 60; exit 0' ${mark} & done; wait`;
  const canceled = Array.from({ length: 16 }, async (_, index) => {
    const read = lane.run({ folder: tmp, args: ['-c', `alias.storm=${storm}`, 'storm'], limitMs: 60_000 });
    await new Promise((resolve) => setTimeout(resolve, 100 + index * 40));
    read.cancel();
    return read.done;
  });
  expect((await Promise.all(canceled)).every((result) => !result.ok && result.reason === 'canceled')).toBe(true);
  await vi.waitFor(() => expect(processesWith(mark)).toBe(0), { timeout: 8000, interval: 500 });
});

test('when 64 reads wait for one folder, the oldest background read gives busy', async () => {
  const lane = createLane();
  const [folder = tmp] = folders(1);
  const log = path.join(tmp, 'busy.log');
  const held = Array.from({ length: 3 }, (_, index) => lane.run({ folder, args: slow(log, `held-${index}`, 600_000), limitMs: 60_000 }));
  const waits = Array.from({ length: 64 }, (_, index) => lane.run({ folder, args: slow(log, `wait-${index}`, 10), limitMs: 60_000, wait: 'background' }));
  const extra = lane.run({ folder, args: slow(log, 'extra', 10), limitMs: 60_000, wait: 'background' });
  expect(await waits[0]?.done).toMatchObject({ ok: false, reason: 'busy' });
  expect(lane.counts()).toEqual({ running: 3, waiting: 64 });
  for (const run of [...held, ...waits, extra]) run.cancel();
  expect((await Promise.all(waits.slice(1).map((run) => run.done))).every((result) => !result.ok && result.reason === 'canceled')).toBe(true);
  await Promise.all(held.map((run) => run.done));
  expect(lane.counts()).toEqual({ running: 0, waiting: 0 });
});

test('a read gives git no GIT_ variable of the caller, and no prompt, no optional lock, no sign-in window, and English text', async () => {
  const before = { GIT_DIR: process.env.GIT_DIR, GIT_HARNESS_LEAK: process.env.GIT_HARNESS_LEAK };
  process.env.GIT_DIR = path.join(tmp, 'not-a-git-folder');
  process.env.GIT_HARNESS_LEAK = 'leak';
  try {
    const result = await createRepos(createLane()).read({ folder: tmp, args: ['-c', 'alias.env=!env', 'env'], kind: 'meta' });
    expect(result.ok).toBe(true);
    const names = new Map((result.ok ? result.stdout : '').split('\n').map((line) => [line.slice(0, line.indexOf('=')).toUpperCase(), line.slice(line.indexOf('=') + 1).trim()]));
    expect(names.has('GIT_DIR')).toBe(false);
    expect(names.has('GIT_HARNESS_LEAK')).toBe(false);
    expect([names.get('GIT_TERMINAL_PROMPT'), names.get('GIT_OPTIONAL_LOCKS'), names.get('GCM_INTERACTIVE'), names.get('LC_ALL')]).toEqual(['0', '0', 'never', 'C']);
  } finally {
    for (const [name, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});
