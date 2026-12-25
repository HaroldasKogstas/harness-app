import { spawn, type ChildProcess } from 'node:child_process';
import { afterEach, expect, test } from 'vitest';
import { killChild, killTree } from './kill-tree.ts';

const started: ChildProcess[] = [];

afterEach(() => started.splice(0).forEach((child) => child.kill()));

const level = (depth: number): string =>
  depth === 0 ? 'console.log(process.pid); setInterval(() => {}, 1000);' : `const { spawn } = require('node:child_process'); console.log(process.pid); spawn(process.execPath, ['-e', ${JSON.stringify(level(depth - 1))}], { stdio: 'inherit', windowsHide: true }); setInterval(() => {}, 1000);`;

function tree(depth: number): Promise<number[]> {
  const child = spawn(process.execPath, ['-e', level(depth)], { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
  started.push(child);
  return new Promise((resolve) => {
    let text = '';
    child.stdout?.on('data', (data) => {
      text += String(data);
      const pids = text.trim().split(/\s+/).map(Number);
      if (pids.length === depth + 1) resolve(pids);
    });
  });
}

const runs = (pid: number): boolean => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

test('ends a program with all programs that it started, and no other program', async () => {
  const [all, other] = await Promise.all([tree(2), tree(0)]);

  killTree(all[0]);

  await expect.poll(() => all.filter(runs)).toEqual([]);
  expect(other.filter(runs)).toEqual(other);
});

test('does nothing for a program that is gone', async () => {
  const [pid] = await tree(0);
  killTree(pid);
  await expect.poll(() => runs(pid ?? 0)).toBe(false);

  expect(() => killTree(pid)).not.toThrow();
  expect(() => killTree(undefined)).not.toThrow();
});

test('a child that ended ends no other program that got its number from Windows', async () => {
  const [stranger] = await tree(0);
  killChild({ pid: stranger, exitCode: 0, signalCode: null });
  killChild({ pid: stranger, exitCode: null, signalCode: 'SIGTERM' });
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(runs(stranger ?? 0)).toBe(true);

  killChild({ pid: stranger, exitCode: null, signalCode: null });
  await expect.poll(() => runs(stranger ?? 0)).toBe(false);
});

test('ends a tree in a moment, so the Session host does not stand still at each stop of an Engine', async () => {
  await tree(0).then(([pid]) => killTree(pid));
  const [pid] = await tree(1);
  const at = performance.now();
  killTree(pid);

  expect(performance.now() - at).toBeLessThan(100);
});
