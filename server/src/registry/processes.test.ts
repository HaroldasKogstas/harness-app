import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, expect, test } from 'vitest';
import { compileHelper } from '@harness/protocol/builds';
import { parentOrigin, readProcesses, type Command, type ProcessFact } from './processes.ts';

let tmp: string;
let helper: Command;
let riderCopy: string;
const children: ChildProcess[] = [];

beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-processes-'));
  const exe = path.join(tmp, 'processes.exe');
  compileHelper(path.join(import.meta.dirname, 'processes.cs'), exe);
  helper = { command: exe, args: [] };
  riderCopy = path.join(tmp, 'rider64.exe');
  fs.copyFileSync(process.execPath, riderCopy);
});

afterEach(() => {
  for (const child of children.splice(0)) child.kill();
});

afterAll(() => {
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

const sleeperScript = 'setTimeout(() => {}, 600000)';

function sleeper(): ChildProcess {
  const child = spawn(process.execPath, ['-e', sleeperScript], { stdio: 'ignore', windowsHide: true });
  children.push(child);
  return child;
}

async function sleeperUnder(parentExe: string): Promise<{ parent: number; pid: number }> {
  const script = `const c = require('node:child_process').spawn(process.argv[1], ['-e', ${JSON.stringify(sleeperScript)}], { stdio: 'ignore', windowsHide: true }); process.stdout.write(String(c.pid)); ${sleeperScript};`;
  const parent = spawn(parentExe, ['-e', script, process.execPath], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  children.push(parent);
  const pid = await new Promise<number>((resolve) => parent.stdout?.once('data', (data: Buffer) => resolve(Number(String(data).trim()))));
  return { parent: parent.pid ?? 0, pid };
}

const fileTimeMs = (fileTime: string): number => Number(BigInt(fileTime) / 10_000n - 11_644_473_600_000n);

test('the process table gives each process its exe name and its start time as a Windows FILETIME', async () => {
  const before = Date.now();
  const child = sleeper();
  const after = Date.now();

  const fact = (await readProcesses(helper)).get(child.pid ?? 0);

  expect(fact?.name).toBe('node.exe');
  expect(fact?.start).toMatch(/^\d+$/);
  expect(fileTimeMs(fact?.start ?? '0')).toBeGreaterThanOrEqual(before - 50);
  expect(fileTimeMs(fact?.start ?? '0')).toBeLessThanOrEqual(after + 50);
});

test('the process table gives the parent of each process', async () => {
  const { parent, pid } = await sleeperUnder(riderCopy);

  const table = await readProcesses(helper);

  expect(table.get(pid)?.parent).toBe(parent);
  expect(table.get(parent)?.name).toBe('rider64.exe');
});

const fact = (pid: number, parent: number, name: string, start: string | null): [number, ProcessFact] => [pid, { pid, parent, name, start }];

test('the parent walk gives Rider for rider64.exe and Harness for the Session host, and the nearest one wins', () => {
  const table = new Map([
    fact(1, 0, 'explorer.exe', '100'),
    fact(2, 1, 'rider64.exe', '200'),
    fact(3, 2, 'pwsh.exe', '300'),
    fact(4, 3, 'claude.exe', '400'),
    fact(5, 2, 'node.exe', '250'),
    fact(6, 5, 'pwsh.exe', '350'),
    fact(7, 6, 'claude.exe', '450'),
    fact(8, 1, 'claude.exe', '500'),
  ]);

  expect(parentOrigin(table, 4, 5)).toBe('rider');
  expect(parentOrigin(table, 7, 5)).toBe('harness');
  expect(parentOrigin(table, 8, 5)).toBeNull();
});

test('the parent walk stops at a parent PID that a newer process has now, at a missing parent, and at a process with no start time', () => {
  const table = new Map([
    fact(2, 0, 'rider64.exe', '900'),
    fact(3, 2, 'claude.exe', '400'),
    fact(4, 99, 'claude.exe', '400'),
    fact(5, 6, 'rider64.exe', null),
    fact(6, 5, 'claude.exe', '400'),
    fact(7, 7, 'claude.exe', '400'),
  ]);

  expect(parentOrigin(table, 3, 1)).toBeNull();
  expect(parentOrigin(table, 4, 1)).toBeNull();
  expect(parentOrigin(table, 6, 1)).toBeNull();
  expect(parentOrigin(table, 7, 1)).toBeNull();
});
