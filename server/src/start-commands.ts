import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type { StartAsk } from '@harness/protocol/launch';
import type { Shell } from '@harness/protocol/settings';
import type { CommandLink } from './host-link.ts';
import { shellCommand } from './terminals.ts';

export const startLimitMs = 120_000;

export const oldHostReason = 'The Start command needs a Full restart of the Harness first.';

export function startCheck(keeps: () => Promise<boolean>): () => Promise<string | null> {
  let kept = false;
  return async () => {
    kept ||= await keeps();
    return kept ? null : oldHostReason;
  };
}

const tailChars = 4000;

export type ShellLine = { command: string; args: string[]; verbatim?: boolean };

export function startShell(shell: Shell, places: { programFiles: string; systemRoot: string }, command: string): ShellLine {
  const program = shellCommand(shell, places).command;
  if (shell === 'cmd') return { command: program, args: ['/d', '/s', '/c', `"${command}"`], verbatim: true };
  if (shell === 'git-bash') return { command: program, args: ['--login', '-c', command] };
  return { command: program, args: ['-NoLogo', '-Command', command] };
}

export type StartEvents = { output(text: string): void; exit(code: number | null): void };

export type StartRunner = (command: string, folder: string, events: StartEvents) => { kill(): void };

export function hostStartRunner(link: Pick<CommandLink, 'spawn'>, line: (command: string) => ShellLine): StartRunner {
  return (command, folder, events) => link.spawn({ id: randomUUID(), session: 'start-command', label: command, cwd: folder, keep: true, ...line(command) }, { output: (_stream, text) => events.output(text), exit: (code) => events.exit(code) });
}

const plain = (text: string): string => text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\r\n?/g, '\n');

export type StartChoice = 'yes' | 'no' | 'wait';

export function runStartFlow(options: { run: StartRunner; command: string; folder: string; limitMs: number; show(ask: StartAsk | null, answer: (choice: StartChoice) => void): void }): Promise<boolean> {
  return new Promise((resolve) => {
    let output = '';
    let phase: StartAsk['phase'] = 'running';
    let code: number | null = null;
    let running = true;
    let done = false;
    let timer: NodeJS.Timeout | undefined;
    let run: { kill(): void } | null = null;
    const show = (): void => options.show({ kind: 'start', command: options.command, folder: options.folder, phase, output, code }, answer);
    const finish = (go: boolean): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (running) run?.kill();
      options.show(null, answer);
      resolve(go);
    };
    const wait = (): void => {
      timer = setTimeout(() => {
        if (!running || done) return;
        phase = 'slow';
        show();
      }, options.limitMs);
    };
    function answer(choice: StartChoice): void {
      if (done) return;
      if (choice === 'wait' && phase === 'slow') {
        phase = 'running';
        wait();
        show();
      } else if (choice !== 'wait') {
        finish(choice === 'yes');
      }
    }
    wait();
    show();
    run = options.run(options.command, options.folder, {
      output(text) {
        output = (output + plain(text)).slice(-tailChars);
        if (!done) show();
      },
      exit(exitCode) {
        running = false;
        if (done) return;
        clearTimeout(timer);
        if (exitCode === 0) return finish(true);
        phase = 'failed';
        code = exitCode;
        show();
      },
    });
  });
}

const noise = /^\s*(\+ .*|At .+ char:\d+|at .+|Node\.js v[\d.]+)?$/;
const wrappedMost = 4;

export function whyFailed(output: string): string {
  const lines = output.split('\n');
  const last = lines.findLastIndex((line) => !noise.test(line));
  let first = last;
  while (first > 0 && last - first < wrappedMost && lines[first - 1]?.endsWith(' ') === true) first--;
  return lines
    .slice(Math.max(first, 0), last + 1)
    .map((line) => line.trim())
    .join(' ');
}

export function runStartOnce(run: StartRunner, command: string, folder: string, limitMs: number): Promise<{ ok: boolean; text: string }> {
  return new Promise((resolve) => {
    let output = '';
    const name = path.basename(folder);
    const timer = setTimeout(() => resolve({ ok: true, text: `The Start command still runs in ${name} after ${Math.round(limitMs / 1000)} s. It goes on in the background.` }), limitMs);
    run(command, folder, {
      output: (text) => void (output = (output + plain(text)).slice(-tailChars)),
      exit(code) {
        clearTimeout(timer);
        const last = whyFailed(output);
        if (code === 0) resolve({ ok: true, text: `The Start command ran in ${name}.` });
        else resolve({ ok: false, text: `The Start command failed in ${name} (${code === null ? 'it did not start' : `code ${code}`})${last === '' ? '.' : `: ${last}`}` });
      },
    });
  });
}
