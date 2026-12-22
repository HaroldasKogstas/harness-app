import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import type { spawn } from 'node:child_process';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createSystemStats, idleMs, restartLimit } from './stats.ts';

type FakeChild = EventEmitter & { stdin: PassThrough; stdout: PassThrough; stderr: PassThrough; exitCode: number | null; kill(): void };

let children: FakeChild[];

function fakeSpawn(): typeof spawn {
  return (() => {
    const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), exitCode: null, kill: vi.fn() }) as FakeChild;
    children.push(child);
    return child;
  }) as unknown as typeof spawn;
}

beforeEach(() => {
  vi.useFakeTimers();
  children = [];
});

afterEach(() => {
  vi.useRealTimers();
});

test('the sampler starts with the first listener, gives each sample line to the state and the history, and stops after the last listener leaves', async () => {
  const stats = createSystemStats({ helper: { command: 'system-stats.exe', args: [] }, spawn: fakeSpawn(), now: () => 5000 });
  expect(children).toHaveLength(0);
  const listener = vi.fn();
  const leave = stats.subscribe(listener);
  const other = stats.subscribe(() => {});
  expect(children).toHaveLength(1);
  children[0]?.stdout.write('{"t":4000,"interval":1000,"cpu":{"logical":2,"use":12.5,"each":[10,15]}}\nnot json\n');
  expect(listener).toHaveBeenCalledTimes(1);
  expect(stats.state()).toMatchObject({ sample: { cpu: { use: 12.5 } }, error: null });
  expect(await stats.history({ keys: ['cpu', 'cpu.1'], range: 2000, points: 2 })).toEqual({ start: 2000, step: 1000, values: { cpu: [null, null, 12.5, null], 'cpu.1': [null, null, 15, null] }, counts: { cpu: [0, 0, 1, 0], 'cpu.1': [0, 0, 1, 0] } });
  leave();
  other();
  let ended = false;
  children[0]?.stdin.on('finish', () => (ended = true));
  await vi.advanceTimersByTimeAsync(idleMs);
  expect(ended).toBe(true);
});

test('a sampler that keeps ending starts again after a pause, at most a few times, and then shows the error', async () => {
  let time = 0;
  const stats = createSystemStats({ helper: { command: 'system-stats.exe', args: [] }, spawn: fakeSpawn(), now: () => time });
  stats.subscribe(() => {});
  for (let round = 0; round < 20; round++) {
    children.at(-1)?.emit('exit', 1);
    time += 60_000;
    await vi.advanceTimersByTimeAsync(60_000);
  }
  expect(children).toHaveLength(restartLimit);
  expect(stats.state().error).toContain(`stopped ${restartLimit} times`);
});

test('the first sample of a sampler that starts again has no use and no disks yet, so the last sample stays until the next one comes', async () => {
  const stats = createSystemStats({ helper: { command: 'system-stats.exe', args: [] }, spawn: fakeSpawn(), now: () => 5000 });
  const full = '{"t":4000,"interval":1000,"cpu":{"logical":2,"use":12},"disks":[{"id":"0","volumes":[]}]}';
  const leave = stats.subscribe(() => {});
  children[0]?.stdout.write(`{"t":3000,"interval":1000,"cpu":{"logical":2}}\n`);
  expect(stats.state().sample).toBeNull();
  children[0]?.stdout.write(`${full}\n`);
  leave();
  await vi.advanceTimersByTimeAsync(idleMs);
  stats.subscribe(() => {});
  children[1]?.stdout.write(`{"t":9000,"interval":1000,"cpu":{"logical":2}}\n`);
  expect(stats.state().sample).toMatchObject({ t: 4000, disks: [{ id: '0' }] });
  children[1]?.stdout.write(`${full.replace('4000', '10000')}\n`);
  expect(stats.state().sample).toMatchObject({ t: 10000 });
});
