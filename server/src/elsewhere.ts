import type { DatabaseSync } from 'node:sqlite';
import type { SessionRegistry } from '@harness/extension-api';
import type { Elsewhere, RegistryProcess } from '@harness/protocol/sessions';
import { callEach } from './listeners.ts';

export type OpenElsewhere = {
  get(sessionId: string): Elsewhere | null;
  all(): Record<string, Elsewhere>;
  accept(sessionId: string): boolean;
  subscribe(listener: (sessionId: string, info: Elsewhere | null) => void): () => void;
};

export type AcceptedProcesses = {
  has(sessionId: string, pid: number, procStart: string | null): boolean;
  add(sessionId: string, pid: number, procStart: string | null): void;
  remove(sessionId: string, pid: number, procStart: string | null): void;
};

const active = (item: RegistryProcess): boolean => item.status === 'busy' || item.status === 'waiting';

export function openAcceptedProcesses(db: DatabaseSync): AcceptedProcesses {
  const select = db.prepare('SELECT 1 FROM accepted_processes WHERE session_id = ? AND pid = ? AND proc_start = ?');
  const insert = db.prepare('INSERT INTO accepted_processes (session_id, pid, proc_start) VALUES (?, ?, ?) ON CONFLICT DO NOTHING');
  const remove = db.prepare('DELETE FROM accepted_processes WHERE session_id = ? AND pid = ? AND proc_start = ?');
  return {
    has: (sessionId, pid, procStart) => select.get(sessionId, pid, procStart ?? '') !== undefined,
    add: (sessionId, pid, procStart) => void insert.run(sessionId, pid, procStart ?? ''),
    remove: (sessionId, pid, procStart) => void remove.run(sessionId, pid, procStart ?? ''),
  };
}

export function openElsewhere(options: { registry: SessionRegistry; owned(): ReadonlySet<number>; accepted: AcceptedProcesses }): OpenElsewhere {
  const { accepted } = options;

  function compute(processes: readonly RegistryProcess[]): Map<string, Elsewhere> {
    const owned = options.owned();
    const found = new Map<string, Elsewhere>();
    for (const item of processes) {
      if (owned.has(item.pid)) continue;
      if (accepted.has(item.sessionId, item.pid, item.procStart)) {
        if (!active(item)) continue;
        accepted.remove(item.sessionId, item.pid, item.procStart);
      }
      found.set(item.sessionId, { program: item.entrypoint === 'claude-desktop' ? 'app' : 'cli', status: item.status, waitingFor: item.waitingFor });
    }
    return found;
  }

  let current = compute(options.registry.processes());
  const listeners = new Set<(sessionId: string, info: Elsewhere | null) => void>();

  function update(): void {
    const next = compute(options.registry.processes());
    const changed = [...new Set([...current.keys(), ...next.keys()])].filter((sessionId) => JSON.stringify(current.get(sessionId) ?? null) !== JSON.stringify(next.get(sessionId) ?? null));
    current = next;
    for (const sessionId of changed) callEach(listeners, [sessionId, next.get(sessionId) ?? null]);
  }

  options.registry.subscribe(update);
  return {
    get: (sessionId) => compute(options.registry.processes()).get(sessionId) ?? null,
    all: () => Object.fromEntries(current),
    accept(sessionId) {
      const owned = options.owned();
      const others = options.registry.processes().filter((item) => item.sessionId === sessionId && !owned.has(item.pid));
      if (others.some(active)) return false;
      for (const item of others) accepted.add(sessionId, item.pid, item.procStart);
      update();
      return true;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
