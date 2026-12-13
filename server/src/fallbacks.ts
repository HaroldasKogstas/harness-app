import fs from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import type { LaunchOptions } from '@harness/protocol/launch';
import type { CompactWindow } from '@harness/protocol/compact';
import type { RegistryProcess } from '@harness/protocol/sessions';
import { callEach } from './listeners.ts';
import type { Terminals } from './terminals.ts';

export type LaunchChanges = { model?: string; permissionMode?: string };

export type FallbackState = { sessionId: string; status: RegistryProcess['status'] };

export type Fallbacks = {
  all(): string[];
  states(): FallbackState[];
  offReason(sessionId: string): string | null;
  move(sessionId: string): Promise<string | null>;
  back(sessionId: string): string | null;
  busy(sessionId: string): 'turn' | null;
  moved(moves: ReadonlyArray<{ from: string; to: string }>): void;
  subscribe(listener: () => void): () => void;
};

export type FallbackOptions = {
  db: DatabaseSync;
  cli: { command: string; args: string[] };
  terminals: Pick<Terminals, 'run' | 'input' | 'setOpen' | 'subscribe'>;
  engines: { hold(sessionId: string): 'turn' | 'task' | null; waiting(sessionId: string): boolean; stop(sessionId: string): Promise<void> };
  elsewhere(sessionId: string): boolean;
  launchOf(sessionId: string): LaunchOptions;
  grantsOf(sessionId: string): string[];
  compactWindow?(sessionId: string): CompactWindow;
  registry: { processes(): readonly RegistryProcess[]; subscribe?(listener: () => void): () => void };
  owned: Set<number>;
  transcriptOf(sessionId: string): string | null;
  saveLaunch(sessionId: string, changes: LaunchChanges): void;
};

export function launchArgs(sessionId: string, launch: LaunchOptions, grants: readonly string[], compactWindow?: CompactWindow): string[] {
  return [
    '--resume',
    sessionId,
    ...(launch.model === null ? [] : ['--model', launch.model]),
    ...(launch.effort === null ? [] : ['--effort', launch.effort]),
    ...(launch.permissionMode === null ? [] : ['--permission-mode', launch.permissionMode]),
    ...(launch.additionalDirectories.length === 0 ? [] : ['--add-dir', ...launch.additionalDirectories]),
    ...(grants.length === 0 ? [] : ['--allowedTools', ...grants]),
    ...(compactWindow === undefined ? [] : ['--autocompact', String(compactWindow)]),
  ];
}

export function launchChangesOf(file: string, from: number): LaunchChanges {
  let text = '';
  try {
    const all = fs.readFileSync(file);
    text = all.subarray(Math.min(from, all.length)).toString('utf8');
  } catch {
    return {};
  }
  const changes: LaunchChanges = {};
  for (const line of text.split('\n')) {
    let parsed: { type?: string; permissionMode?: unknown; message?: { model?: unknown } };
    try {
      parsed = JSON.parse(line) as typeof parsed;
    } catch {
      continue;
    }
    if (parsed.type === 'user' && typeof parsed.permissionMode === 'string') changes.permissionMode = parsed.permissionMode;
    const model = parsed.message?.model;
    if (parsed.type === 'assistant' && typeof model === 'string' && !model.startsWith('<')) changes.model = model;
  }
  return changes;
}

export function createFallbacks(options: FallbackOptions): Fallbacks {
  const { db } = options;
  const rows = db.prepare('SELECT session_id, terminal, transcript_size FROM terminal_fallbacks');
  const insert = db.prepare('INSERT INTO terminal_fallbacks (session_id, terminal, transcript_size) VALUES (?, ?, ?) ON CONFLICT (session_id) DO UPDATE SET terminal = excluded.terminal, transcript_size = excluded.transcript_size');
  const remove = db.prepare('DELETE FROM terminal_fallbacks WHERE session_id = ?');
  const listeners = new Set<() => void>();
  const changed = (): void => callEach(listeners, []);
  const pids = new Map<string, number>();

  const terminalOf = (sessionId: string): string | null => {
    const row = rows.all().find((item) => String(item.session_id) === sessionId);
    return row === undefined ? null : String(row.terminal);
  };
  const sessionOf = (terminal: string): { sessionId: string; from: number } | null => {
    const row = rows.all().find((item) => String(item.terminal) === terminal);
    return row === undefined ? null : { sessionId: String(row.session_id), from: Number(row.transcript_size ?? 0) };
  };
  const statusOf = (sessionId: string): RegistryProcess['status'] => {
    const pid = pids.get(sessionId);
    return options.registry.processes().find((item) => item.sessionId === sessionId && (pid === undefined || item.pid === pid))?.status ?? null;
  };

  options.registry.subscribe?.(() => changed());

  options.terminals.subscribe((event) => {
    if (event.type === 'started') {
      const found = sessionOf(event.id);
      if (found === null) return;
      pids.set(found.sessionId, event.pid);
      options.owned.add(event.pid);
      return;
    }
    if (event.type !== 'ended') return;
    const found = sessionOf(event.id);
    if (found === null) return;
    remove.run(found.sessionId);
    const pid = pids.get(found.sessionId);
    if (pid !== undefined) options.owned.delete(pid);
    pids.delete(found.sessionId);
    const file = options.transcriptOf(found.sessionId);
    options.saveLaunch(found.sessionId, file === null ? {} : launchChangesOf(file, found.from));
    changed();
  });

  const offReason = (sessionId: string): string | null => {
    if (terminalOf(sessionId) !== null) return 'The Session already runs in the terminal pane.';
    if (options.elsewhere(sessionId)) return 'Another program has this Session open.';
    const hold = options.engines.hold(sessionId);
    if (hold === 'turn') return 'A turn runs.';
    if (hold === 'task') return 'A background task runs.';
    if (options.engines.waiting(sessionId)) return 'The Session waits for you.';
    return null;
  };

  return {
    all: () => rows.all().map((row) => String(row.session_id)),
    states: () => rows.all().map((row) => ({ sessionId: String(row.session_id), status: statusOf(String(row.session_id)) })),
    offReason,
    async move(sessionId) {
      const off = offReason(sessionId);
      if (off !== null) return off;
      await options.engines.stop(sessionId);
      const launch = options.launchOf(sessionId);
      const file = options.transcriptOf(sessionId);
      let size = 0;
      try {
        size = file === null ? 0 : fs.statSync(file).size;
      } catch {}
      const id = options.terminals.run(sessionId, { command: options.cli.command, args: [...options.cli.args, ...launchArgs(sessionId, launch, options.grantsOf(sessionId), options.compactWindow?.(sessionId))], name: 'claude', folder: launch.cwd, env: { DISABLE_AUTOUPDATER: '1' }, persist: true }, { cols: 120, rows: 30 });
      insert.run(sessionId, id, size);
      options.terminals.setOpen(sessionId, true);
      changed();
      return null;
    },
    back(sessionId) {
      const terminal = terminalOf(sessionId);
      if (terminal === null) return 'The Session does not run in the terminal pane.';
      const status = statusOf(sessionId);
      if (status === 'busy') return 'The CLI works. Move back when it is idle.';
      if (status === 'waiting') return 'The CLI waits for you. Move back when it is idle.';
      options.terminals.input(terminal, '/exit\r');
      return null;
    },
    busy: (sessionId) => (terminalOf(sessionId) !== null && statusOf(sessionId) === 'busy' ? 'turn' : null),
    moved(moves) {
      for (const { from, to } of moves) {
        const pid = pids.get(from);
        if (pid === undefined) continue;
        pids.delete(from);
        pids.set(to, pid);
        changed();
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
