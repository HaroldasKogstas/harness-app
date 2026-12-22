import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ShellRow } from '@harness/protocol';
import type { CommandHandlers, CommandLink } from './host-link.ts';
import { callEach } from './listeners.ts';

export type ShellMessage = { text: string; query: boolean };
export type ShellRows = ShellRow[];

export const shellKept = 15_000;

export const shellShowMs = 100;

type Kept = { head: string; tail: string; cut: number };

type Run = { row: ShellRow; sessionId: string; all: Kept; stdout: Kept; stderr: Kept; stopped: boolean; kill(): void };

const nothing = (): Kept => ({ head: '', tail: '', cut: 0 });

function add(kept: Kept, text: string): void {
  const room = shellKept - kept.head.length;
  kept.head += text.slice(0, room);
  kept.tail += text.slice(room);
  if (kept.tail.length <= 2 * shellKept) return;
  kept.cut += kept.tail.length - shellKept;
  kept.tail = kept.tail.slice(-shellKept);
}

function textOf({ head, tail, cut }: Kept): string {
  const left = cut + Math.max(0, tail.length - shellKept);
  return left === 0 ? head + tail : `${head}\n\n… ${left.toLocaleString('en-US')} characters left out …\n\n${tail.slice(-shellKept)}`;
}

export type Shells = {
  start(sessionId: string, command: string, cwd: string): void;
  stop(sessionId: string): void;
  running(sessionId: string): boolean;
  all(): Record<string, ShellRows>;
  reattach(): Promise<void>;
  subscribe(listener: (sessionId: string, rows: ShellRows) => void): () => void;
  onDone(listener: (sessionId: string, messages: ShellMessage[]) => void): () => void;
  keep(sessionId: string, messages: readonly ShellMessage[]): void;
  takeKept(sessionId: string): ShellMessage[];
};

export function createShells(options: { link: CommandLink; shell(command: string): { command: string; args: string[] }; respond(): boolean; now?: () => number }): Shells {
  const runs = new Map<string, Run>();
  const listeners = new Set<(sessionId: string, rows: ShellRows) => void>();
  const doneListeners = new Set<(sessionId: string, messages: ShellMessage[]) => void>();
  const kept = new Map<string, ShellMessage[]>();
  const now = options.now ?? Date.now;
  const rowsOf = (sessionId: string): ShellRows => [...runs.values()].filter((run) => run.sessionId === sessionId).map((run) => run.row);
  const shownAt = new Map<string, number>();
  const late = new Map<string, NodeJS.Timeout>();

  function changed(sessionId: string): void {
    clearTimeout(late.get(sessionId));
    late.delete(sessionId);
    const rows = rowsOf(sessionId);
    if (rows.length === 0) shownAt.delete(sessionId);
    else shownAt.set(sessionId, performance.now());
    callEach(listeners, [sessionId, rows]);
  }

  function soon(sessionId: string): void {
    if (late.has(sessionId)) return;
    const wait = (shownAt.get(sessionId) ?? -Infinity) + shellShowMs - performance.now();
    if (wait <= 0) changed(sessionId);
    else late.set(sessionId, setTimeout(() => changed(sessionId), wait).unref());
  }

  function track(id: string, sessionId: string, command: string, folder: string, at: number, open: (handlers: CommandHandlers) => { kill(): void }): void {
    const run: Run = { row: { id, command, folder, time: new Date(at).toISOString(), output: '', error: false }, sessionId, all: nothing(), stdout: nothing(), stderr: nothing(), stopped: false, kill: () => {} };
    runs.set(id, run);
    run.kill = open({
      output(stream, text) {
        add(run[stream], text);
        add(run.all, text);
        run.row = { ...run.row, output: textOf(run.all), error: run.row.error || stream === 'stderr' };
        soon(sessionId);
      },
      exit(_code, signal) {
        if (signal === 'refused') add(run.stderr, 'The command did not start.');
        runs.delete(id);
        changed(sessionId);
        const messages = [
          { text: `<bash-input>${command}</bash-input>`, query: false },
          { text: `<bash-stdout>${textOf(run.stdout).trimEnd()}</bash-stdout><bash-stderr>${textOf(run.stderr).trimEnd()}</bash-stderr>`, query: options.respond() && !run.stopped },
        ];
        callEach(doneListeners, [sessionId, messages]);
      },
    }).kill;
    changed(sessionId);
  }

  return {
    start(sessionId, command, cwd) {
      const id = randomUUID();
      track(id, sessionId, command, cwd, now(), (handlers) => options.link.spawn({ id, session: sessionId, label: command, cwd, ...options.shell(command) }, handlers));
    },
    stop(sessionId) {
      for (const run of runs.values()) {
        if (run.sessionId !== sessionId) continue;
        run.stopped = true;
        run.kill();
      }
    },
    running: (sessionId) => [...runs.values()].some((run) => run.sessionId === sessionId),
    all: () => Object.fromEntries([...new Set([...runs.values()].map((run) => run.sessionId))].map((sessionId) => [sessionId, rowsOf(sessionId)])),
    async reattach() {
      for (const item of await options.link.list()) {
        if (!runs.has(item.id)) track(item.id, item.session, item.label, item.cwd, item.startedAt, (handlers) => options.link.attach(item.id, handlers));
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onDone(listener) {
      doneListeners.add(listener);
      return () => doneListeners.delete(listener);
    },
    keep: (sessionId, messages) => void kept.set(sessionId, [...(kept.get(sessionId) ?? []), ...messages]),
    takeKept(sessionId) {
      const messages = kept.get(sessionId) ?? [];
      kept.delete(sessionId);
      return messages;
    },
  };
}

function gitBash(env: Record<string, string | undefined>): string {
  const set = env.CLAUDE_CODE_GIT_BASH_PATH;
  if (set !== undefined && set !== '') return set;
  for (const folder of (env.Path ?? env.PATH ?? '').split(';')) {
    if (folder === '' || !fs.existsSync(path.join(folder, 'git.exe'))) continue;
    for (const up of ['..', path.join('..', '..')]) {
      const bash = path.join(folder, up, 'bin', 'bash.exe');
      if (fs.existsSync(bash)) return bash;
    }
  }
  return 'bash.exe';
}

export function shellOf(defaultShell: string | null, env: Record<string, string | undefined> = process.env): (command: string) => { command: string; args: string[] } {
  if (defaultShell === 'powershell') return (command) => ({ command: 'powershell.exe', args: ['-NoProfile', '-Command', command] });
  const bash = gitBash(env);
  return (command) => ({ command: bash, args: ['-c', command] });
}
