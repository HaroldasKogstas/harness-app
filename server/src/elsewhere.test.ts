import { expect, test, vi } from 'vitest';
import type { RegistryProcess } from '@harness/protocol/sessions';
import { createOwnedPids, openElsewhere } from './elsewhere.ts';

const process = (pid: number, sessionId: string, entrypoint: string, status: RegistryProcess['status'], waitingFor: RegistryProcess['waitingFor'] = null): RegistryProcess => ({
  pid,
  procStart: '1',
  sessionId,
  kind: 'interactive',
  entrypoint,
  status,
  waitingFor,
  statusUpdatedAt: null,
});

test('the process ID of an ended Engine is free again after a moment, so a CLI that gets the same ID counts as open elsewhere; a new Engine with the ID keeps it', () => {
  vi.useFakeTimers();
  const { pids, own } = createOwnedPids(1000);
  const first = own(42);
  const other = own(43);
  first();
  other();
  const second = own(43);

  expect([...pids]).toEqual([42, 43]);
  vi.advanceTimersByTime(1001);
  expect([...pids]).toEqual([43]);
  second();
  vi.advanceTimersByTime(1001);
  expect([...pids]).toEqual([]);
  vi.useRealTimers();
});

function fakeRegistry(start: RegistryProcess[]) {
  let current = start;
  const listeners = new Set<(processes: readonly RegistryProcess[]) => void>();
  return {
    processes: () => current,
    subscribe(listener: (processes: readonly RegistryProcess[]) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    change(next: RegistryProcess[]) {
      current = next;
      for (const listener of listeners) listener(current);
    },
  };
}

test('a registry process of another program makes its Session open elsewhere; a process that the Session host owns does not', () => {
  const registry = fakeRegistry([process(11, 's-app', 'claude-desktop', 'busy'), process(12, 's-cli', 'cli', 'waiting', 'permission prompt'), process(13, 's-own', 'sdk-ts', 'busy')]);
  const owned = new Set([13]);
  const elsewhere = openElsewhere({ registry, owned: () => owned, accepted: acceptedStore() });
  expect(elsewhere.all()).toEqual({ 's-app': { program: 'app', status: 'busy', waitingFor: null }, 's-cli': { program: 'cli', status: 'waiting', waitingFor: 'permission prompt' } });
  expect(elsewhere.get('s-own')).toBeNull();
});

test('each registry change tells the listeners which Sessions lock and which unlock', () => {
  const registry = fakeRegistry([process(11, 's-app', 'claude-desktop', 'busy')]);
  const elsewhere = openElsewhere({ registry, owned: () => new Set(), accepted: acceptedStore() });
  const seen: unknown[] = [];
  elsewhere.subscribe((sessionId, info) => seen.push([sessionId, info]));
  registry.change([process(11, 's-app', 'claude-desktop', 'idle'), process(12, 's-cli', 'cli', 'busy')]);
  registry.change([process(12, 's-cli', 'cli', 'busy')]);
  expect(seen).toEqual([
    ['s-app', { program: 'app', status: 'idle', waitingFor: null }],
    ['s-cli', { program: 'cli', status: 'busy', waitingFor: null }],
    ['s-app', null],
  ]);
});

function acceptedStore() {
  const rows = new Set<string>();
  const key = (sessionId: string, pid: number, procStart: string | null): string => `${sessionId}|${pid}|${procStart}`;
  return {
    has: (sessionId: string, pid: number, procStart: string | null) => rows.has(key(sessionId, pid, procStart)),
    add: (sessionId: string, pid: number, procStart: string | null) => void rows.add(key(sessionId, pid, procStart)),
    remove: (sessionId: string, pid: number, procStart: string | null) => void rows.delete(key(sessionId, pid, procStart)),
    rows,
  };
}

test('Open here anyway accepts an idle process: it no longer locks its Session, and a busy or waiting process cannot be accepted', () => {
  const registry = fakeRegistry([process(11, 's-app', 'claude-desktop', 'busy'), process(12, 's-cli', 'cli', 'idle')]);
  const accepted = acceptedStore();
  const elsewhere = openElsewhere({ registry, owned: () => new Set(), accepted });
  const seen: unknown[] = [];
  elsewhere.subscribe((sessionId, info) => seen.push([sessionId, info]));

  expect(elsewhere.accept('s-app')).toBe(false);
  expect(elsewhere.get('s-app')).not.toBeNull();
  expect(elsewhere.accept('s-cli')).toBe(true);
  expect(accepted.rows).toEqual(new Set(['s-cli|12|1']));
  expect(elsewhere.get('s-cli')).toBeNull();
  expect(elsewhere.all()).toEqual({ 's-app': { program: 'app', status: 'busy', waitingFor: null } });
  expect(seen).toEqual([['s-cli', null]]);
});

test('an accepted process that starts a turn or waits again locks its Session again, and stays so until a new accept', () => {
  const registry = fakeRegistry([process(12, 's-cli', 'cli', 'idle')]);
  const accepted = acceptedStore();
  const elsewhere = openElsewhere({ registry, owned: () => new Set(), accepted });
  elsewhere.accept('s-cli');
  registry.change([process(12, 's-cli', 'cli', 'busy')]);
  expect(elsewhere.get('s-cli')).toEqual({ program: 'cli', status: 'busy', waitingFor: null });
  registry.change([process(12, 's-cli', 'cli', 'idle')]);
  expect(elsewhere.get('s-cli')).toEqual({ program: 'cli', status: 'idle', waitingFor: null });
  expect(accepted.rows.size).toBe(0);
});
