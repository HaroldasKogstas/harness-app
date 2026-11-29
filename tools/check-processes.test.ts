import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { checkProcesses, processStarts } from './check-processes.ts';

const processModule = ['node', 'child' + '_process'].join(':');

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-processes-'));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

test('finds each process start with no windowsHide, also in a script inside a string, and not a method of the same name', () => {
  const text = [
    `import { execFileSync as run, spawn, type ChildProcess } from '${processModule}';`,
    `import cp from '${processModule}';`,
    "run('git', ['status'], { encoding: 'utf8' });",
    "spawn(process.execPath, ['-e', 'setTimeout(() => {}, 100)'], { stdio: 'ignore', windowsHide: true });",
    "cp.execFile('taskkill.exe', ['/PID', '1']);",
    `const script = "require('${processModule}').spawn(process.execPath, [], { detached: true })";`,
    'forks.fork(source);',
    'const terminals = {',
    '  spawn(socket: Socket, message: Message): string {',
    "    return '';",
    '  },',
    '};',
  ].join('\n');
  expect(processStarts(text).map((start) => start.line)).toEqual([3, 5, 6]);
});

test('passes a start that the list allows and names the file and line of a start that it does not', () => {
  fs.mkdirSync(path.join(root, 'tools'));
  fs.mkdirSync(path.join(root, 'node_modules'));
  fs.writeFileSync(path.join(root, 'tools', 'start.ts'), `import { spawn } from '${processModule}';\nspawn(exe, [], { detached: true });\nspawn('git', []);\n`);
  fs.writeFileSync(path.join(root, 'node_modules', 'other.js'), `import { spawn } from '${processModule}';\nspawn('git', []);\n`);
  expect(checkProcesses(root).map((line) => line.split(' ')[0])).toEqual(['tools/start.ts:3']);
});
