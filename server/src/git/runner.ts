import { execFile, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { GitReadKind, GitReadResult } from '@harness/extension-api';
import { systemTool } from '@harness/protocol/config';

export type RunResult = { ok: true; stdout: string; cut: boolean; stderr: string; bytes?: Buffer } | Extract<GitReadResult, { ok: false }>;

export type RunRequest = {
  folder: string;
  args: string[];
  limitMs: number;
  cutAt?: number;
  failAt?: number;
  input?: string;
  wait?: 'user' | 'background';
  env?: Record<string, string>;
  bytes?: boolean;
  onText?: (text: string) => void;
};

export type Running = { done: Promise<RunResult>; cancel(): void };

export type LaneLimits = { all: number; perFolder: number; queue: number };

export type Lane = { run(request: RunRequest): Running; counts(): { running: number; waiting: number } };

export const limitsMs: Record<GitReadKind, number> = { meta: 10_000, status: 30_000, refs: 30_000, diff: 30_000, blob: 30_000, log: 120_000, history: 120_000, search: 600_000 };

const mib = 1024 * 1024;

export const outputLimits: Record<GitReadKind, number> = { meta: mib, status: 64 * mib, refs: 16 * mib, diff: 4 * mib, blob: 20 * mib, log: 64 * mib, history: 64 * mib, search: 64 * mib };

const stderrMost = 64 * 1024;

export const gitEnv = (): Record<string, string> => Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined && !entry[0].toUpperCase().startsWith('GIT_')));

export const laneEnv = (): Record<string, string> => ({ ...gitEnv(), GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C', GIT_OPTIONAL_LOCKS: '0', GCM_INTERACTIVE: 'never' });

export const quietDiff = ['-c', 'diff.autoRefreshIndex=false', '-c', 'filter.lfs.process=', '-c', 'filter.lfs.clean=', '-c', 'filter.lfs.smudge=', '-c', 'filter.lfs.required=false'];

export const readConfig = ['-c', 'core.fsmonitor=false', '-c', 'safe.bareRepository=explicit', '-c', 'core.quotepath=off', '-c', 'gc.auto=0', '-c', 'maintenance.auto=false', ...quietDiff];

const operationConfig = ['-c', 'core.fsmonitor=false', '-c', 'safe.bareRepository=explicit'];

const diffCommands = ['diff', 'show', 'log'];

export function readArgs(kind: GitReadKind, args: string[]): string[] {
  const [command = '', ...rest] = args;
  const own = kind === 'diff' && diffCommands.includes(command) ? [command, '--no-ext-diff', '--no-textconv', ...rest] : args;
  return [...readConfig, ...own];
}

export function killTree(pid: number | undefined): void {
  if (pid === undefined) return;
  try {
    execFile(systemTool('taskkill.exe'), ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => {});
  } catch {}
}

const folderKey = (folder: string): string => path.resolve(folder).toLowerCase();

function failure(reason: Extract<GitReadResult, { ok: false }>['reason'], stderr: string, code: number | null = null): RunResult {
  return { ok: false, reason, code, stderr };
}

type Job = { key: string; wait: 'user' | 'background'; start(): void; settle(result: RunResult): void };

export function createLane(limits: LaneLimits = { all: 6, perFolder: 3, queue: 64 }, program = 'git'): Lane {
  const waiting: Job[] = [];
  const busyFolders = new Map<string, number>();
  let running = 0;

  const pump = (): void => {
    while (running < limits.all) {
      const free = (job: Job): boolean => (busyFolders.get(job.key) ?? 0) < limits.perFolder;
      const next = waiting.find((job) => job.wait === 'user' && free(job)) ?? waiting.find(free);
      if (next === undefined) return;
      waiting.splice(waiting.indexOf(next), 1);
      running++;
      busyFolders.set(next.key, (busyFolders.get(next.key) ?? 0) + 1);
      next.start();
    }
  };

  const release = (key: string): void => {
    running--;
    const left = (busyFolders.get(key) ?? 1) - 1;
    if (left === 0) busyFolders.delete(key);
    else busyFolders.set(key, left);
    pump();
  };

  function run(request: RunRequest): Running {
    const key = folderKey(request.folder);
    let settled = false;
    let started = false;
    let child: ChildProcess | undefined;
    let stopped: 'timeout' | 'canceled' | 'cut' | 'large' | null = null;
    let resolve: (result: RunResult) => void = () => {};
    const done = new Promise<RunResult>((done) => (resolve = done));

    const stop = (why: NonNullable<typeof stopped>): void => {
      if (stopped !== null) return;
      stopped = why;
      child?.stdout?.destroy();
      killTree(child?.pid);
    };

    const job: Job = {
      key,
      wait: request.wait ?? 'user',
      settle(result) {
        if (settled) return;
        settled = true;
        if (started) release(key);
        resolve(result);
      },
      start() {
        started = true;
        const chunks: string[] = [];
        const buffers: Buffer[] = [];
        let size = 0;
        let stderr = '';
        let timer: NodeJS.Timeout | undefined;
        const end = (result: RunResult): void => {
          clearTimeout(timer);
          job.settle(result);
        };
        if (!fs.existsSync(request.folder)) return end(failure('not-a-repo', `The folder ${request.folder} is not there.`));
        try {
          child = spawn(program, request.args, { cwd: request.folder, env: request.env ?? laneEnv(), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
        } catch (error) {
          return end(failure('failed', (error as Error).message));
        }
        timer = setTimeout(() => stop('timeout'), request.limitMs);
        if (request.bytes !== true) child.stdout?.setEncoding('utf8');
        child.stderr?.setEncoding('utf8');
        child.stdout?.on('data', (chunk: string | Buffer) => {
          if (stopped !== null) return;
          if (typeof chunk !== 'string') {
            size += chunk.length;
            buffers.push(chunk);
            if (request.failAt !== undefined && size > request.failAt) stop('large');
            return;
          }
          const room = request.cutAt === undefined ? chunk.length : request.cutAt - size;
          const part = room < chunk.length ? chunk.slice(0, Math.max(0, room)) : chunk;
          size += chunk.length;
          if (request.onText !== undefined) {
            if (part !== '') request.onText(part);
          } else chunks.push(part);
          if (request.cutAt !== undefined && size > request.cutAt) stop('cut');
          else if (request.failAt !== undefined && size > request.failAt) stop('large');
        });
        child.stdout?.on('error', () => {});
        child.stderr?.on('data', (chunk: string) => {
          stderr = (stderr + chunk).slice(-stderrMost);
        });
        const finish = (code: number | null): void => {
          if (stopped === 'timeout') return end(failure('timeout', stderr, code));
          if (stopped === 'canceled') return end(failure('canceled', stderr, code));
          if (stopped === 'large') return end(failure('failed', `The output of git is larger than ${request.failAt} characters.`, code));
          if (stopped === 'cut') return end({ ok: true, stdout: chunks.join(''), cut: true, stderr });
          if (code === 0) return end({ ok: true, stdout: chunks.join(''), cut: false, stderr, ...(request.bytes === true ? { bytes: Buffer.concat(buffers) } : {}) });
          end(failure(/not a git repository/i.test(stderr) ? 'not-a-repo' : 'failed', stderr, code));
        };
        child.stdin?.on('error', () => {});
        child.stdin?.end(request.input);
        child.on('error', (error: NodeJS.ErrnoException) => end(failure(error.code === 'ENOENT' ? 'no-git' : 'failed', error.message)));
        child.on('exit', (code: number | null) => {
          if (stopped !== null) finish(code);
        });
        child.on('close', (code: number | null) => finish(code));
      },
    };

    const own = waiting.filter((item) => item.key === key);
    if (own.length >= limits.queue) {
      const oldest = own.find((item) => item.wait === 'background');
      if (oldest === undefined) {
        job.settle(failure('busy', 'Too many git reads wait for this folder.'));
        return { done, cancel: () => {} };
      }
      waiting.splice(waiting.indexOf(oldest), 1);
      oldest.settle(failure('busy', 'Too many git reads wait for this folder.'));
    }
    waiting.push(job);
    pump();
    return {
      done,
      cancel() {
        if (settled) return;
        if (!started) {
          waiting.splice(waiting.indexOf(job), 1);
          job.settle(failure('canceled', ''));
          return;
        }
        stop('canceled');
      },
    };
  }

  return { run, counts: () => ({ running, waiting: waiting.length }) };
}

export const readLane = createLane();

export type OperationStep = { args: string[]; input?: string; program?: string; stash?: 'save' | 'restore' };

export type OperationHandlers = { output(text: string): void; exit(code: number | null, lost: boolean): void };

export type OperationProcess = { kill(): void };

type HostHandlers = { output(stream: 'stdout' | 'stderr', text: string): void; exit(code: number | null, signal: string | null): void };

export type OperationHost = {
  commandEnv(): Promise<boolean>;
  spawn(spec: { id: string; session: string; label: string; command: string; args: string[]; cwd: string; env: Record<string, string> }, handlers: HostHandlers): { kill(): void };
  attach(id: string, handlers: HostHandlers): { kill(): void };
  list(env: boolean): Promise<Array<{ id: string }>>;
};

export const operationSession = 'git-operation';

export const stepScript = [
  "const fs = require('node:fs');",
  "const path = require('node:path');",
  "const { spawn, spawnSync } = require('node:child_process');",
  'const dir = process.argv[1];',
  "const steps = JSON.parse(fs.readFileSync(path.join(dir, 'steps.json'), 'utf8'));",
  'let failed = 0;',
  'let saved = null;',
  'const end = (code) => {',
  '  try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}',
  '  process.exit(code);',
  '};',
  "const stashes = () => (spawnSync('git', ['stash', 'list', '--format=%H'], { encoding: 'utf8', windowsHide: true }).stdout || '').split('\\n').filter((line) => line !== '');",
  'const placed = (args) => {',
  "  if (!args.some((arg) => arg.startsWith('{stash:') || arg.startsWith('{old-stash:'))) return args;",
  '  const list = stashes();',
  '  return args.map((arg) => {',
  '    const found = /^\\{(old-)?stash:([0-9a-f]+)\\}$/.exec(arg);',
  '    if (found === null) return arg;',
  '    const at = found[1] ? list.lastIndexOf(found[2]) : list.indexOf(found[2]);',
  "    if (at < 0 || (found[1] && at === list.indexOf(found[2]))) throw new Error('The stash is not in the stash list. Refresh and try again.');",
  "    return (found[1] ? 'refs/stash@{' : 'stash@{') + at + '}';",
  '  });',
  '};',
  'const run = (index) => {',
  '  if (index >= steps.length) return end(failed);',
  '  const step = steps[index];',
  "  const next = (code) => { failed = failed || code; run(index + 1); };",
  "  if (step.stash === 'restore' ? saved === null : failed !== 0) return run(index + 1);",
  "  const before = step.stash === 'save' ? stashes()[0] : undefined;",
  '  let args;',
  "  try { args = placed(step.stash === 'restore' ? [...step.args, '{stash:' + saved + '}'] : step.args); } catch (error) { console.error(error.message); return next(1); }",
  "  const child = spawn(step.program || 'git', args, { stdio: [step.input === null ? 'ignore' : 'pipe', 'inherit', 'inherit'], windowsHide: !step.program });",
  '  if (step.input !== null) {',
  "    child.stdin.on('error', () => {});",
  '    fs.createReadStream(step.input).pipe(child.stdin);',
  '  }',
  '  let done = false;',
  '  const close = (code) => {',
  '    if (done) return;',
  '    done = true;',
  "    if (code === 0 && step.stash === 'save') { const top = stashes()[0]; if (top !== undefined && top !== before) saved = top; }",
  '    next(code === null ? 1 : code);',
  '  };',
  "  child.on('error', (error) => { console.error(error.message); close(127); });",
  "  child.on('close', close);",
  '};',
  'run(0);',
].join('\n');

export const operationDir = (id: string): string => path.join(os.tmpdir(), 'harness-git-operations', id);

export function writeSteps(dir: string, steps: readonly OperationStep[]): void {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const written = steps.map((step, index) => {
    const program = { ...(step.program === undefined ? {} : { program: step.program }), ...(step.stash === undefined ? {} : { stash: step.stash }) };
    const args = step.program === undefined ? [...operationConfig, ...step.args] : step.args;
    if (step.input === undefined) return { args, input: null, ...program };
    const file = path.join(dir, `input-${index}.txt`);
    fs.writeFileSync(file, step.input);
    return args.some((arg) => arg.includes('{input}')) ? { args: args.map((arg) => arg.replaceAll('{input}', file)), input: null, ...program } : { args, input: file, ...program };
  });
  fs.writeFileSync(path.join(dir, 'steps.json'), JSON.stringify(written));
}

export function operationEnv(automatic: boolean, helper: Record<string, string>): Record<string, string> {
  return { ...gitEnv(), GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C', GCM_INTERACTIVE: automatic ? 'never' : 'auto', SSH_ASKPASS_REQUIRE: 'force', GIT_LFS_FORCE_PROGRESS: '1', GIT_EDITOR: 'false', GIT_SEQUENCE_EDITOR: 'false', ...helper };
}

const lostSignals = new Set(['SIGPIPE', 'refused']);

const hostHandlers = (handlers: OperationHandlers): HostHandlers => ({ output: (_stream, text) => handlers.output(text), exit: (code, signal) => handlers.exit(code, signal !== null && lostSignals.has(signal)) });

export function startOperation(run: { id: string; folder: string; label: string; dir: string; env: Record<string, string> }, host: OperationHost | null, handlers: OperationHandlers): OperationProcess {
  const args = ['-e', stepScript, run.dir];
  if (host !== null) return host.spawn({ id: run.id, session: operationSession, label: run.label, command: process.execPath, args, cwd: run.folder, env: run.env }, hostHandlers(handlers));
  let child: ChildProcess;
  let ended = false;
  const exit = (code: number | null): void => {
    if (ended) return;
    ended = true;
    handlers.exit(code, false);
  };
  try {
    child = spawn(process.execPath, args, { cwd: run.folder, env: run.env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    handlers.output(`${(error as Error).message}\n`);
    exit(1);
    return { kill: () => {} };
  }
  child.stdout?.setEncoding('utf8').on('data', (text: string) => handlers.output(text));
  child.stderr?.setEncoding('utf8').on('data', (text: string) => handlers.output(text));
  child.on('error', (error) => {
    handlers.output(`${error.message}\n`);
    exit(1);
  });
  child.on('close', (code) => exit(code));
  return { kill: () => killTree(child.pid) };
}

export function attachOperation(id: string, host: OperationHost, handlers: OperationHandlers): OperationProcess {
  return host.attach(id, hostHandlers(handlers));
}
