import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { connectOrStart, processRuns, startOutsideTree } from './host-start.ts';

test('the started process is not a child of the caller, so a kill of the caller tree does not end it, and it gets the environment', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-host-start-'));
  try {
    const file = path.join(dir, 'facts.json');
    const script = `require('node:fs').writeFileSync(${JSON.stringify(file)}, JSON.stringify({ pid: process.pid, ppid: process.ppid, marker: process.env.HARNESS_MADE_UP, cwd: process.cwd() }))`;
    const pid = await startOutsideTree({ command: process.execPath, args: ['-e', script], cwd: dir }, { ...process.env, HARNESS_MADE_UP: 'made-up' });
    await expect.poll(() => fs.existsSync(file), { timeout: 10000 }).toBe(true);
    await expect.poll(() => fs.readFileSync(file, 'utf8') !== '').toBe(true);
    const facts = JSON.parse(fs.readFileSync(file, 'utf8')) as { pid: number; ppid: number; marker: string; cwd: string };
    expect(facts.pid).toBe(pid);
    expect(facts.ppid).not.toBe(process.pid);
    expect(facts.marker).toBe('made-up');
    expect(fs.realpathSync(facts.cwd)).toBe(fs.realpathSync(dir));
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true });
  }
});

const run = (script: string): Promise<number | null> => Promise.resolve(spawn(process.execPath, ['-e', script], { stdio: 'ignore', windowsHide: true }).pid ?? null);

test('when the Session host of the current build ends without an answer, the window shell starts the Session host of the last good build and makes it current', async () => {
  const started: number[] = [];
  const fallbacks: Array<[number, number]> = [];
  const socket = await connectOrStart({
    connect: async () => (started.includes(5) ? 'host 5' : null),
    current: () => ({ current: 6, lastGood: 5 }),
    start: (build) => (started.push(build), run('')),
    runs: processRuns,
    fallBack: (to, failed) => void fallbacks.push([to, failed]),
    waitMs: 50,
    stepMs: 10,
  });

  expect(socket).toBe('host 5');
  expect(started).toEqual([6, 6, 5]);
  expect(fallbacks).toEqual([[5, 6]]);
});

test('a Session host that ends one time without an answer starts again, so one bad start never rolls a good build back', async () => {
  const started: number[] = [];
  const fallbacks: Array<[number, number]> = [];
  const socket = await connectOrStart({
    connect: async () => (started.length === 2 ? 'host 6' : null),
    current: () => ({ current: 6, lastGood: 5 }),
    start: (build) => (started.push(build), run('')),
    runs: processRuns,
    fallBack: (to, failed) => void fallbacks.push([to, failed]),
    waitMs: 50,
    stepMs: 10,
  });

  expect(socket).toBe('host 6');
  expect(started).toEqual([6, 6]);
  expect(fallbacks).toEqual([]);
});

test('when the last good build does not answer either, the current build stays current and does not count as failed', async () => {
  const fallbacks: Array<[number, number]> = [];
  const socket = await connectOrStart({
    connect: async () => null,
    current: () => ({ current: 6, lastGood: 5 }),
    start: () => run(''),
    runs: processRuns,
    fallBack: (to, failed) => void fallbacks.push([to, failed]),
    waitMs: 50,
    stepMs: 10,
  });

  expect(socket).toBeNull();
  expect(fallbacks).toEqual([]);
});

test('while Windows ends the session, a Session host of the current build that does not answer causes no fall back to the last good build', async () => {
  const started: number[] = [];
  const fallbacks: Array<[number, number]> = [];
  const socket = await connectOrStart({
    connect: async () => (started.includes(5) ? 'host 5' : null),
    current: () => ({ current: 6, lastGood: 5 }),
    start: (build) => (started.push(build), run('')),
    runs: processRuns,
    fallBack: (to, failed) => void fallbacks.push([to, failed]),
    sessionEnds: () => true,
    waitMs: 50,
    stepMs: 10,
  });

  expect(socket).toBeNull();
  expect(started).toEqual([6]);
  expect(fallbacks).toEqual([]);
});

test('a Session host that still runs after the wait is not demoted, and the window shell waits for its answer', async () => {
  const fallbacks: Array<[number, number]> = [];
  let pid: number | null = null;
  let since = 0;
  const socket = await connectOrStart({
    connect: async () => (pid !== null && Date.now() - since > 600 ? 'host 6' : null),
    current: () => ({ current: 6, lastGood: 5 }),
    start: async () => {
      since = Date.now();
      pid = await run('setTimeout(() => {}, 5000)');
      return pid;
    },
    runs: processRuns,
    fallBack: (to, failed) => void fallbacks.push([to, failed]),
    waitMs: 50,
    stepMs: 10,
  });
  if (pid !== null) process.kill(pid);

  expect(socket).toBe('host 6');
  expect(fallbacks).toEqual([]);
});

test('a Session host that still runs but never answers within the hang limit gives its process to the window shell, with no fall back and no second start', async () => {
  const started: number[] = [];
  const fallbacks: Array<[number, number]> = [];
  let pid: number | null = null;
  const result = await connectOrStart({
    connect: async () => null,
    current: () => ({ current: 6, lastGood: 5 }),
    start: async (build) => {
      started.push(build);
      pid = await run('setTimeout(() => {}, 5000)');
      return pid;
    },
    runs: processRuns,
    fallBack: (to, failed) => void fallbacks.push([to, failed]),
    waitMs: 50,
    hangMs: 300,
    stepMs: 10,
  });
  if (pid !== null) process.kill(pid);

  expect(result).toEqual({ hung: pid });
  expect(started).toEqual([6]);
  expect(fallbacks).toEqual([]);
});

test('a Session host that answers is used, and with no older good build there is no fall back', async () => {
  const started: number[] = [];
  const running = await connectOrStart({ connect: async () => 'host', current: () => ({ current: 6, lastGood: 5 }), start: async (build) => (started.push(build), null), runs: processRuns, fallBack: () => {}, waitMs: 50, stepMs: 10 });
  const none = await connectOrStart({ connect: async () => null, current: () => ({ current: 6, lastGood: 6 }), start: async (build) => (started.push(build), null), runs: processRuns, fallBack: () => {}, waitMs: 50, stepMs: 10 });

  expect(running).toBe('host');
  expect(none).toBeNull();
  expect(started).toEqual([6, 6]);
});
