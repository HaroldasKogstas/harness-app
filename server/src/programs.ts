import { execFile, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import type { GitReadResult, Programs } from '@harness/extension-api';
import { systemTool } from '@harness/protocol/config';
import { programOf, type Command, type StartProgram } from './session-actions.ts';

export type ProgramsOptions = { start: StartProgram; rider(): Command | null; env(): Record<string, string>; readLimitMs?: number };

const readPrograms = new Set(['gh']);
const readBytes = 4 * 1024 * 1024;
const readsAtOnce = 2;
const noRider = 'No rider64.exe found. Set the Rider path in the General section of the Settings page.';

function stopTree(child: ChildProcess): void {
  if (child.pid === undefined) return;
  try {
    execFile(systemTool('taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});
  } catch {}
}

function ghCommand(program: string): [string, string[]] {
  const fixture = program === 'gh' ? process.env.HARNESS_DEV_GH : undefined;
  if (fixture === undefined) return [program, []];
  return fs.existsSync(fixture) ? [process.execPath, [fixture]] : [fixture, []];
}

export function createPrograms(options: ProgramsOptions): Programs {
  const limitMs = options.readLimitMs ?? 30_000;
  let running = 0;
  const waiting: Array<() => void> = [];
  const slot = async (): Promise<() => void> => {
    if (running >= readsAtOnce) await new Promise<void>((resolve) => waiting.push(resolve));
    running++;
    return () => {
      running--;
      waiting.shift()?.();
    };
  };

  return {
    async start({ command, args, cwd, wait }) {
      const program = command === 'rider' ? options.rider() : { command, args: [] };
      if (program === null) return { error: noRider, code: null };
      if (wait !== true) return { error: await options.start(programOf(program, args, { ...(cwd === undefined ? {} : { cwd }), env: options.env(), label: command, checkCode: false })), code: null };
      return new Promise((resolve) => {
        const child = spawn(program.command, [...program.args, ...args], { cwd, env: options.env(), stdio: 'ignore', windowsHide: false });
        child.on('error', (error) => resolve({ error: error.message, code: null }));
        child.on('exit', (code) => resolve({ error: null, code }));
      });
    },
    async read({ program, args, folder, input }) {
      if (!readPrograms.has(program)) return { ok: false, reason: 'failed', code: null, stderr: `${program} is not a program that the Harness reads.` };
      const free = await slot();
      try {
        return await new Promise<GitReadResult>((resolve) => {
          let stdout = '';
          let stderr = '';
          let cut = false;
          let late = false;
          const [command, prefix] = ghCommand(program);
          const child = spawn(command, [...prefix, ...args], { cwd: folder ?? undefined, env: { ...options.env(), GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', NO_COLOR: '1' }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
          const timer = setTimeout(() => {
            late = true;
            stopTree(child);
          }, limitMs);
          child.stdout.setEncoding('utf8').on('data', (text: string) => {
            if (cut) return;
            stdout += text;
            if (stdout.length <= readBytes) return;
            stdout = stdout.slice(0, readBytes);
            cut = true;
            stopTree(child);
          });
          child.stderr.setEncoding('utf8').on('data', (text: string) => {
            stderr = `${stderr}${text}`.slice(-64 * 1024);
          });
          child.on('error', (error) => {
            clearTimeout(timer);
            resolve({ ok: false, reason: 'failed', code: null, stderr: error.message });
          });
          child.on('close', (code) => {
            clearTimeout(timer);
            if (late) resolve({ ok: false, reason: 'timeout', code: null, stderr });
            else if (code === 0 || cut) resolve({ ok: true, stdout, cut });
            else resolve({ ok: false, reason: 'failed', code, stderr });
          });
          child.stdin.on('error', () => {});
          child.stdin.end(input);
        });
      } finally {
        free();
      }
    },
  };
}
