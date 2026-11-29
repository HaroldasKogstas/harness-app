import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ShellRow } from '@harness/protocol';
import type { CommandHandlers, CommandLink } from './host-link.ts';
import { callEach } from './listeners.ts';

export type ShellMessage = { text: string; query: boolean };
export type ShellRows = ShellRow[];

type Run = { row: ShellRow; sessionId: string; stdout: string; stderr: string; stopped: boolean; kill(): void };

export type Shells = {
  start(sessionId: string, command: string, cwd: string): void;
  stop(sessionId: string): void;
  running(sessionId: string): boolean;
  all(): Record<string, ShellRows>;
  reattach(): Promise<void>;
  subscribe(listener: (sessionId: string, rows: ShellRows) => void): () => void;
  onDone(listener: (sessionId: string, messages: ShellMessage[]) => void): () => void;
};

export function createShells(options: { link: CommandLink; shell(command: string): { command: string; args: string[] }; respond(): boolean; now?: () => number }): Shells {
  const runs = new Map<string, Run>();
  const listeners = new Set<(sessionId: string, rows: ShellRows) => void>();
  const doneListeners = new Set<(sessionId: string, messages: ShellMessage[]) => void>();
  const now = options.now ?? Date.now;
  const rowsOf = (sessionId: string): ShellRows => [...runs.values()].filter((run) => run.sessionId === sessionId).map((run) => run.row);
  const changed = (sessionId: string): void => callEach(listeners, [sessionId, rowsOf(sessionId)]);

  function track(id: string, sessionId: string, command: string, folder: string, at: number, open: (handlers: CommandHandlers) => { kill(): void }): void {
    const run: Run = { row: { id, command, folder, time: new Date(at).toISOString(), output: '', error: false }, sessionId, stdout: '', stderr: '', stopped: false, kill: () => {} };
    runs.set(id, run);
    run.kill = open({
      output(stream, text) {
        if (stream === 'stdout') run.stdout += text;
        else run.stderr += text;
        run.row = { ...run.row, output: run.row.output + text, error: run.row.error || stream === 'stderr' };
        changed(sessionId);
      },
      exit() {
        runs.delete(id);
        changed(sessionId);
        const messages = [
          { text: `<bash-input>${command}</bash-input>`, query: false },
          { text: `<bash-stdout>${run.stdout.trimEnd()}</bash-stdout><bash-stderr>${run.stderr.trimEnd()}</bash-stderr>`, query: options.respond() && !run.stopped },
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
