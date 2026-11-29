import os from 'node:os';
import { afterEach, expect, test, vi } from 'vitest';
import type { CoreServices, GitFacts, LimitView, ListedSession, SessionListEvent, SessionStateEvent, ExtensionStore } from '@harness/extension-api';
import definition from './server.ts';

const noStore: ExtensionStore = { run: async () => {}, all: async () => [] };

afterEach(() => {
  vi.useRealTimers();
});

const listed = (sessionId: string, folder: string | null, name: string | null = 'A name'): ListedSession =>
  ({ sessionId, name, folder, file: '', project: null, worktree: null, origin: 'cli', device: null, created: null, lastActivity: null, length: 0 }) as ListedSession;

const limit: LimitView = { limit: 'five_hour', name: '5-hour limit', percent: 30, resetsAt: 2000, asOf: 1000, source: 'usage-run', forecast: null };

function fakeCore(list: ListedSession[]) {
  const sessionListeners = new Set<(event: SessionListEvent) => void>();
  const watched: string[] = [];
  const stopped: string[] = [];
  const gitListeners = new Map<string, () => void>();
  const facts: GitFacts = { branch: 'main', commit: null, worktree: null, added: 3, removed: 1 };
  const usageListeners = new Set<() => void>();
  const limitListeners = new Set<(limit: LimitView) => void>();
  const runListeners = new Set<() => void>();
  const stateListeners = new Set<(event: SessionStateEvent) => void>();
  const running = new Set<string>(['busy']);
  const contextListeners = new Set<(sessionId: string) => void>();
  const core = {
    context: {
      get: vi.fn(async (sessionId: string) => (sessionId === 'gone' ? null : { model: 'claude-opus-5-5', modelName: 'Opus 5.5', effort: 'max', fast: false, length: 93_000, window: 1_000_000, point: 800_000, percent: 9.3, usable: 11.625 })),
      subscribe(listener: (sessionId: string) => void) {
        contextListeners.add(listener);
        return () => contextListeners.delete(listener);
      },
    },
    usage: {
      totals: vi.fn(async (sessionId: string) => ({ input: 1200, output: 976_400, cached: 257_100_000, total: 258_077_600, cost: 36.21, noPrice: [], workMs: sessionId === 'busy' ? 60_000 : 0, linesAdded: 0, linesRemoved: 0, words: { you: { words: 0, chars: 0 }, claude: { words: 0, chars: 0 } } })),
      subscribe(listener: () => void) {
        usageListeners.add(listener);
        return () => usageListeners.delete(listener);
      },
    },
    limits: {
      latest: async () => [limit],
      subscribe(listener: (limit: LimitView) => void) {
        limitListeners.add(listener);
        return () => limitListeners.delete(listener);
      },
      failedAt: async () => 1000,
      subscribeRun(listener: () => void) {
        runListeners.add(listener);
        return () => runListeners.delete(listener);
      },
    },
    states: {
      state: (sessionId: string) => ({ state: running.has(sessionId) ? 'running' : 'idle', needs: null, tasks: false, busy: false, turnEnd: null }),
      all: () => ({}),
      subscribe(listener: (event: SessionStateEvent) => void) {
        stateListeners.add(listener);
        return () => stateListeners.delete(listener);
      },
    },
    sessions: {
      list: () => list,
      links: () => ({ link: null, forks: [], children: [], chain: [], newest: '' }),
      subscribe(listener: (event: SessionListEvent) => void) {
        sessionListeners.add(listener);
        return () => sessionListeners.delete(listener);
      },
    },
    git: {
      facts: vi.fn(async (folder: string) => (folder === 'C:\\no-git' ? null : facts)),
      watch(folder: string, listener: () => void) {
        watched.push(folder);
        gitListeners.set(folder, listener);
        return () => stopped.push(folder);
      },
    },
  } as unknown as CoreServices;
  return { core, sessionListeners, watched, stopped, gitListeners, facts, usageListeners, limitListeners, runListeners, stateListeners, contextListeners };
}

test('the Session data gives the name and the folder where the Session runs, and null for a Session that the list does not hold', async () => {
  const { core } = fakeCore([listed('s1', 'C:\\work\\demo', 'Plan the trip')]);
  const half = await definition.setup({ name: 'status-line', core, store: noStore, settings: { get: () => undefined as never, subscribe: () => () => {} }, changed: vi.fn() });

  expect(await half.data.session('s1')).toEqual({ name: 'Plan the trip', folder: 'C:\\work\\demo' });
  expect(await half.data.session('nope')).toBeNull();
});

test('the git data gives the git facts of the Session folder, watches that folder for file events, and keeps watches for the last 4 Sessions only', async () => {
  const list = Array.from({ length: 6 }, (_, index) => listed(`s${index}`, `C:\\work\\p${index}`));
  const { core, watched, stopped, gitListeners, facts } = fakeCore([...list, listed('none', null), listed('plain', 'C:\\no-git')]);
  const changed = vi.fn();
  const half = await definition.setup({ name: 'status-line', core, store: noStore, settings: { get: () => undefined as never, subscribe: () => () => {} }, changed });

  expect(await half.data.git('s0')).toEqual(facts);
  expect(await half.data.git('s0')).toEqual(facts);
  expect(watched).toEqual(['C:\\work\\p0']);
  gitListeners.get('C:\\work\\p0')?.();
  expect(changed).toHaveBeenCalledWith('git', 's0');

  for (const session of list.slice(1)) await half.data.git(session.sessionId);
  expect(stopped).toEqual(['C:\\work\\p0', 'C:\\work\\p1']);
  expect(await half.data.git('none')).toBeNull();
  expect(await half.data.git('plain')).toBeNull();
});

test('a rename or a /cd of a Session changes its Session data and its git data', async () => {
  const { core, sessionListeners } = fakeCore([listed('s1', 'C:\\work\\demo')]);
  const changed = vi.fn();
  await definition.setup({ name: 'status-line', core, store: noStore, settings: { get: () => undefined as never, subscribe: () => () => {} }, changed });

  for (const listener of sessionListeners) listener({ type: 'session-changed', session: listed('s1', 'C:\\work\\other') });

  expect(changed.mock.calls).toEqual([
    ['session', 's1'],
    ['git', 's1'],
  ]);
});

test('a new transcript line of a Session in the same folder changes its Session data but not its git data', async () => {
  const { core, sessionListeners } = fakeCore([listed('s1', 'C:\\work\\demo')]);
  const changed = vi.fn();
  const half = await definition.setup({ name: 'status-line', core, store: noStore, settings: { get: () => undefined as never, subscribe: () => () => {} }, changed });
  await half.data.git('s1');

  for (let index = 0; index < 5; index++) for (const listener of sessionListeners) listener({ type: 'session-changed', session: listed('s1', 'C:\\work\\demo') });

  expect(changed.mock.calls.filter(([data]) => data === 'git')).toEqual([]);
  expect(core.git.facts).toHaveBeenCalledTimes(1);
});

test('the memory data gives used and total memory of the PC, and it changes every 10 s', async () => {
  vi.useFakeTimers();
  const { core } = fakeCore([]);
  const changed = vi.fn();
  const half = await definition.setup({ name: 'status-line', core, store: noStore, settings: { get: () => undefined as never, subscribe: () => () => {} }, changed });

  const memory = await half.data.memory();
  expect(memory.total).toBe(os.totalmem());
  expect(memory.used).toBeGreaterThan(0);
  expect(memory.used).toBeLessThanOrEqual(os.totalmem());

  vi.advanceTimersByTime(10_000);
  expect(changed).toHaveBeenCalledWith('memory');
});

test('the totals give the usage of the Session with its work time, whether a turn runs, and the time of the reading, and they change at each change of the usage record or of the Session state', async () => {
  const { core, usageListeners, stateListeners } = fakeCore([listed('busy', 'C:\\work\\demo'), listed('calm', 'C:\\work\\demo')]);
  const changed = vi.fn();
  const half = await definition.setup({ name: 'status-line', core, store: noStore, settings: { get: () => undefined as never, subscribe: () => () => {} }, changed });

  expect(await half.data.totals('busy')).toMatchObject({ total: 258_077_600, cost: 36.21, workMs: 60_000, running: true, at: expect.any(Number) });
  expect(await half.data.totals('calm')).toMatchObject({ workMs: 0, running: false });

  for (const listener of usageListeners) listener();
  for (const listener of stateListeners) listener({ type: 'turn-finished', sessionId: 'calm', at: 5 });

  expect(changed.mock.calls).toEqual([
    ['totals', 'busy'],
    ['totals', 'calm'],
    ['totals', 'calm'],
  ]);
});

test('the Limits give the newest readings, and each new reading changes them', async () => {
  const { core, limitListeners } = fakeCore([]);
  const changed = vi.fn();
  const half = await definition.setup({ name: 'status-line', core, store: noStore, settings: { get: () => undefined as never, subscribe: () => () => {} }, changed });

  expect(await half.data.limits()).toEqual([limit]);
  for (const listener of limitListeners) listener(limit);
  expect(changed).toHaveBeenCalledWith('limits');
});

test('the usage run data gives the time of the last failed try of the /usage run, and each change of it changes the data', async () => {
  const { core, runListeners } = fakeCore([]);
  const changed = vi.fn();
  const half = await definition.setup({ name: 'status-line', core, store: noStore, settings: { get: () => undefined as never, subscribe: () => () => {} }, changed });

  expect(await half.data.usageRun()).toEqual({ failedAt: 1000 });
  for (const listener of runListeners) listener();
  expect(changed).toHaveBeenCalledWith('usageRun');
});

test('the context data of a Session comes from the core, and each change of it changes the data of that Session', async () => {
  const { core, contextListeners } = fakeCore([]);
  const changed = vi.fn();
  const half = await definition.setup({ name: 'status-line', core, store: noStore, settings: { get: () => undefined as never, subscribe: () => () => {} }, changed });

  expect(await half.data.context('s1')).toMatchObject({ modelName: 'Opus 5.5', effort: 'max', length: 93_000, usable: 11.625 });
  expect(await half.data.context('gone')).toBeNull();
  for (const listener of contextListeners) listener('s1');
  expect(changed).toHaveBeenCalledWith('context', 's1');
});
