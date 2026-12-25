import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { StartAsk } from '@harness/protocol/launch';
import { runStartFlow, runStartOnce, startShell, whyFailed, type StartChoice, type StartEvents, type StartRunner } from './start-commands.ts';

const places = { programFiles: 'C:\\Program Files', systemRoot: 'C:\\Windows' };

function fakeRunner(): { run: StartRunner; events: () => StartEvents; kill: ReturnType<typeof vi.fn>; calls: Array<[string, string]> } {
  let events: StartEvents | null = null;
  const kill = vi.fn();
  const calls: Array<[string, string]> = [];
  return {
    run: (command, folder, given) => {
      calls.push([command, folder]);
      events = given;
      return { kill };
    },
    events: () => {
      if (events === null) throw new Error('The command did not start.');
      return events;
    },
    kill,
    calls,
  };
}

function flow(run: StartRunner, limitMs = 60_000) {
  const shown: Array<StartAsk | null> = [];
  let answer: ((choice: StartChoice) => void) | null = null;
  const done = runStartFlow({
    run,
    command: 'start-demo',
    folder: 'C:\\work\\motor-01',
    limitMs,
    show: (ask, given) => {
      shown.push(ask);
      answer = given;
    },
  });
  return { done, shown, last: () => shown.at(-1), answer: (choice: StartChoice) => answer?.(choice) };
}

let tmp: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-start-'));
});

afterEach(async () => {
  await fs.promises.rm(tmp, { recursive: true, force: true });
});

test('the Start command runs through the Default shell of the Terminals, as one command line', () => {
  const command = 'powershell -ExecutionPolicy Bypass -File .claude\\tools\\start-demo.ps1 -NoWait';
  expect(startShell('powershell', places, command)).toEqual({ command: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', args: ['-NoLogo', '-Command', command] });
  expect(startShell('cmd', places, command)).toEqual({ command: 'C:\\Windows\\System32\\cmd.exe', args: ['/d', '/s', '/c', `"${command}"`], verbatim: true });
  expect(startShell('git-bash', places, 'ls')).toEqual({ command: 'C:\\Program Files\\Git\\bin\\bash.exe', args: ['--login', '-c', 'ls'] });
});

test('the example Start command of a Unity worktree runs its script in the Session folder through the PowerShell rule', async () => {
  fs.mkdirSync(path.join(tmp, '.claude', 'tools'), { recursive: true });
  fs.writeFileSync(path.join(tmp, '.claude', 'tools', 'start-demo.ps1'), "param([switch]$NoWait)\n\"$((Get-Location).Path)|$NoWait\" | Set-Content -Path ran.txt\n");
  const line = startShell('powershell', { programFiles: process.env.ProgramFiles ?? 'C:\\Program Files', systemRoot: process.env.SystemRoot ?? 'C:\\Windows' }, 'powershell -ExecutionPolicy Bypass -File .claude\\tools\\start-demo.ps1 -NoWait');
  const code = await new Promise<number | null>((resolve) => spawn(line.command, line.args, { cwd: tmp, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }).once('exit', resolve));
  expect(code).toBe(0);
  expect(fs.readFileSync(path.join(tmp, 'ran.txt'), 'utf8').trim()).toBe(`${fs.realpathSync(tmp)}|True`);
});

test('exit code 0 starts the Session; the page shows the running state with the tail of the output first', async () => {
  const fake = fakeRunner();
  const run = flow(fake.run);
  expect(fake.calls).toEqual([['start-demo', 'C:\\work\\motor-01']]);
  expect(run.last()).toEqual({ kind: 'start', command: 'start-demo', folder: 'C:\\work\\motor-01', phase: 'running', output: '', code: null });
  fake.events().output('\x1b[36m==> motor-01\x1b[0m\r\n');
  expect(run.last()).toMatchObject({ phase: 'running', output: '==> motor-01\n' });
  fake.events().exit(0);
  expect(await run.done).toBe(true);
  expect(run.last()).toBeNull();
  expect(fake.kill).not.toHaveBeenCalled();
});

test('another exit code shows the output with its code; "Start the Session anyway" starts it, and Cancel starts nothing', async () => {
  const fake = fakeRunner();
  const run = flow(fake.run);
  fake.events().output('Not inside a worktree.\n');
  fake.events().exit(1);
  expect(run.last()).toMatchObject({ phase: 'failed', output: 'Not inside a worktree.\n', code: 1 });
  run.answer('yes');
  expect(await run.done).toBe(true);

  const other = fakeRunner();
  const cancelled = flow(other.run);
  other.events().exit(null);
  expect(cancelled.last()).toMatchObject({ phase: 'failed', code: null });
  cancelled.answer('no');
  expect(await cancelled.done).toBe(false);
  expect(cancelled.last()).toBeNull();
});

test('Skip ends the command and starts the Session at once', async () => {
  const fake = fakeRunner();
  const run = flow(fake.run);
  run.answer('yes');
  expect(await run.done).toBe(true);
  expect(fake.kill).toHaveBeenCalledOnce();
});

test('past the time limit the page asks; Keep waiting asks again after the next limit, and Cancel ends the command', async () => {
  vi.useFakeTimers();
  try {
    const fake = fakeRunner();
    const run = flow(fake.run, 1000);
    await vi.advanceTimersByTimeAsync(999);
    expect(run.last()).toMatchObject({ phase: 'running' });
    await vi.advanceTimersByTimeAsync(1);
    expect(run.last()).toMatchObject({ phase: 'slow' });
    run.answer('wait');
    expect(run.last()).toMatchObject({ phase: 'running' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(run.last()).toMatchObject({ phase: 'slow' });
    run.answer('no');
    expect(await run.done).toBe(false);
    expect(fake.kill).toHaveBeenCalledOnce();

    const late = fakeRunner();
    const passed = flow(late.run, 1000);
    await vi.advanceTimersByTimeAsync(1000);
    expect(passed.last()).toMatchObject({ phase: 'slow' });
    late.events().exit(0);
    expect(await passed.done).toBe(true);
    expect(late.kill).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

test('the notice of a failed Start command says what went wrong, not where PowerShell or Node noticed it', () => {
  const place = "At line:1 char:1\n+ no-such-program --flag\n+ ~~~~~~~~~~~~~~~\n    + CategoryInfo          : ObjectNotFound: (no-such-program:String) [], CommandNotFoundException\n    + FullyQualifiedErrorId : CommandNotFoundException\n \n";
  expect(whyFailed(`one\nno-such-program : The term 'no-such-program' is not recognized as the name of a cmdlet, function, script file, or \noperable program. Check the spelling of the name.\n${place}`)).toBe("no-such-program : The term 'no-such-program' is not recognized as the name of a cmdlet, function, script file, or operable program. Check the spelling of the name.");
  expect(whyFailed(`one\nThe demo is broken\n${place}`)).toBe('The demo is broken');
  expect(whyFailed('Error: demo\n    at [eval]:1:7\n    at node:internal/main/eval_string:71:3\n\nNode.js v26.13.0\n')).toBe('Error: demo');
  expect(whyFailed('Traceback (most recent call last):\n  File "<string>", line 1, in <module>\nValueError: 1\n')).toBe('ValueError: 1');
  expect(whyFailed('')).toBe('');
});

test('a Run from a menu gives one short notice: the folder, and the last output line of a failure', async () => {
  const fake = fakeRunner();
  const passed = runStartOnce(fake.run, 'start-demo', 'C:\\work\\motor-01', 60_000);
  fake.events().exit(0);
  expect(await passed).toEqual({ ok: true, text: 'The Start command ran in motor-01.' });

  const failed = runStartOnce(fake.run, 'start-demo', 'C:\\work\\motor-02', 60_000);
  fake.events().output('first line\nThe editor is gone.\n');
  fake.events().exit(2);
  expect(await failed).toEqual({ ok: false, text: 'The Start command failed in motor-02 (code 2): The editor is gone.' });
});
