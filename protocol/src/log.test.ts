import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { createLog } from './log.ts';

let logsDir: string;

beforeEach(() => {
  logsDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-log-')), 'logs');
});

afterEach(() => {
  fs.rmSync(path.dirname(logsDir), { recursive: true, force: true });
});

test('a part logs each day into its own file, so that old days can go', () => {
  createLog(logsDir, 'host')('started', { pid: 1 });

  const [file, ...others] = fs.readdirSync(logsDir);
  expect(others).toEqual([]);
  const line = JSON.parse(fs.readFileSync(path.join(logsDir, file ?? ''), 'utf8')) as { t: string; event: string; pid: number };
  expect(line).toMatchObject({ event: 'started', pid: 1 });
  expect(file).toBe(`host-${line.t.slice(0, 10)}.log`);
});

test('after keepRunning, a throw in a callback and a rejection that no one handles are logged with the stack, and the process keeps running', () => {
  const log = pathToFileURL(path.join(import.meta.dirname, 'log.ts')).href;
  const script = [
    `import { createLog, keepRunning } from ${JSON.stringify(log)};`,
    `keepRunning(createLog(${JSON.stringify(logsDir)}, 'server'));`,
    "setTimeout(() => { throw new Error('The made-up throw.'); }, 10);",
    "void Promise.reject(new Error('The made-up rejection.'));",
    "setTimeout(() => console.log('still runs'), 300);",
  ].join('\n');
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', windowsHide: true });

  expect(result.stdout.trim()).toBe('still runs');
  expect(result.status).toBe(0);
  const lines = fs.readdirSync(logsDir).flatMap((name) => fs.readFileSync(path.join(logsDir, name), 'utf8').split('\n').filter(Boolean)).map((line) => JSON.parse(line) as { event: string; error: string });
  expect(lines.map((line) => line.event).sort()).toEqual(['uncaught-exception', 'unhandled-rejection']);
  expect(lines.find((line) => line.event === 'uncaught-exception')?.error).toMatch(/^Error: The made-up throw\.\n\s+at /);
  expect(lines.find((line) => line.event === 'unhandled-rejection')?.error).toContain('The made-up rejection.');
});
