import { expect, test, vi } from 'vitest';
import type { CoreServices, LimitView, ListedSession, UsageSums, ExtensionStore } from '@harness/extension-api';
import definition from './server.ts';
import { defaultChoices } from './shared.ts';

const noStore: ExtensionStore = { run: async () => {}, all: async () => [] };

const limit: LimitView = { limit: 'five_hour', name: '5-hour limit', percent: 40, resetsAt: 2000, asOf: 1000, source: 'usage-run', forecast: { percentAtReset: 120, reachesAt: 1800 } };
const sums: UsageSums = {
  buckets: [{ start: 0, stack: 'claude-opus-5-5', tokens: 10, cost: 0.1 }],
  projects: [{ project: 'C:\\work\\demo', tokens: 10, cost: 0.1, last: 5 }],
  sessions: [
    { sessionId: 'kept', name: 'Kept', project: 'C:\\work\\demo', tokens: 6, cost: 0.06, last: 5 },
    { sessionId: 'gone', name: 'Gone', project: 'C:\\work\\demo', tokens: 4, cost: 0.04, last: 3 },
  ],
  noPrice: [],
};

function fakeCore() {
  const usageListeners = new Set<() => void>();
  const limitListeners = new Set<(limit: LimitView) => void>();
  const stored = new Map<string, unknown>();
  const core = {
    sessions: { list: () => [{ sessionId: 'kept' } as ListedSession], links: () => ({ link: null, forks: [], children: [], chain: [], newest: '' }), subscribe: () => () => {} },
    usage: {
      totals: vi.fn(async (sessionId: string) => ({ input: 10, output: 5, cached: 85, total: 100, cost: 0.25, noPrice: [], workMs: sessionId.length, linesAdded: 3, linesRemoved: 1 })),
      sums: vi.fn(async () => sums),
      wordSums: vi.fn(async () => ({ buckets: [] })),
      stats: vi.fn(async (range: { from: number; to: number }) => ({ workMs: range.to - range.from, heatmap: [{ day: 1, tokens: 7 }] })),
      heatmap: vi.fn(async () => [{ day: 1, tokens: 7 }]),
      ranks: async () => ({ models: ['claude-opus-5-5', 'claude-haiku-5-5'], projects: ['C:\\work\\demo'] }),
      partialBefore: async () => 500,
      progress: async () => ({ filling: true, done: 2, total: 5 }),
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
    },
    away: { get: () => false, subscribe: () => () => {} },
    sessionFiles: { list: async () => ({ files: [], size: 0 }), copiedPart: async () => [] },
    deletes: { plan: async () => ({ sessions: [], count: 0, size: 0 }), run: async () => ({ moved: [], kept: [], size: 0 }) },
    search: { list: async () => ({ results: [], total: 0, resultProjects: 0, part: 0, projects: [] }), progress: () => ({ building: false, done: 0, total: 0 }), subscribe: () => () => {}, onChange: () => () => {} },
    marks: { all: () => ({ sessions: {}, projects: {} }), guard: () => ({ on: true }), set: () => {}, seen: () => {}, subscribe: () => () => {} },
    pageStates: { get: async (page: string) => stored.get(page) ?? null, set: async (page: string, state: unknown) => void stored.set(page, state) },
  } as unknown as CoreServices;
  return { core, usageListeners, limitListeners, stored };
}

test('the server half gives the newest Limit readings, the all-time ranks of the models and the Projects, the backfill progress with the partial date, and a new version at each change of the usage record', async () => {
  const { core, usageListeners, limitListeners } = fakeCore();
  const changed = vi.fn();
  const half = await definition.setup({ name: 'stats', core, store: noStore, settings: { get: () => undefined as never, subscribe: () => () => {} }, changed });

  expect(await half.data.limits()).toEqual([limit]);
  expect(await half.data.ranks()).toEqual({ models: ['claude-opus-5-5', 'claude-haiku-5-5'], projects: ['C:\\work\\demo'] });
  expect(await half.data.fill()).toEqual({ filling: true, done: 2, total: 5, partialBefore: 500, version: 0 });

  for (const listener of usageListeners) listener();
  for (const listener of limitListeners) listener(limit);

  expect(await half.data.fill()).toMatchObject({ version: 1 });
  expect(changed.mock.calls).toEqual([['fill'], ['summary'], ['ranks'], ['limits']]);
});

test('the server half tells the page and the summary of a change of the usage record at most every 5 s', async () => {
  const { core, usageListeners } = fakeCore();
  const changed = vi.fn();
  vi.useFakeTimers({ now: 100_000 });
  try {
    const half = await definition.setup({ name: 'stats', core, store: noStore, settings: { get: () => undefined as never, subscribe: () => () => {} }, changed });
    const change = (): void => {
      for (const listener of usageListeners) listener();
    };

    change();
    change();
    vi.advanceTimersByTime(4000);
    change();

    expect(changed.mock.calls).toEqual([['fill'], ['summary'], ['ranks']]);
    vi.advanceTimersByTime(1000);
    expect(changed.mock.calls).toEqual([['fill'], ['summary'], ['ranks'], ['fill'], ['summary'], ['ranks']]);
    expect(await half.data.fill()).toMatchObject({ version: 2 });
    vi.advanceTimersByTime(60_000);
    expect(changed).toHaveBeenCalledTimes(6);
  } finally {
    vi.useRealTimers();
  }
});

test('the sums mark each Session whose transcript is gone as deleted', async () => {
  const { core } = fakeCore();
  const half = await definition.setup({ name: 'stats', core, store: noStore, settings: { get: () => undefined as never, subscribe: () => () => {} }, changed: vi.fn() });

  const result = await half.actions.sums({ from: 0, to: 10, per: 'day', stackBy: 'model' });

  expect(core.usage.sums).toHaveBeenCalledWith({ from: 0, to: 10, per: 'day', stackBy: 'model' });
  expect(result.sessions.map((session) => [session.sessionId, session.deleted])).toEqual([
    ['kept', false],
    ['gone', true],
  ]);
});

test('the last choices of the graph stay in the page state row of the side store', async () => {
  const { core, stored } = fakeCore();
  const changed = vi.fn();
  const half = await definition.setup({ name: 'stats', core, store: noStore, settings: { get: () => undefined as never, subscribe: () => () => {} }, changed });
  expect(await half.data.lastChoices()).toBeNull();

  await half.actions.remember({ ...defaultChoices, per: 'week' });

  expect(stored.get('stats.main')).toEqual({ ...defaultChoices, per: 'week' });
  expect(await half.data.lastChoices()).toEqual({ ...defaultChoices, per: 'week' });
});

test('the other stats come from the usage record of the core, for the range of the graph', async () => {
  const { core } = fakeCore();
  const half = await definition.setup({ name: 'stats', core, store: noStore, settings: { get: () => undefined as never, subscribe: () => () => {} }, changed: vi.fn() });

  expect(await half.actions.stats({ from: 100, to: 400 })).toMatchObject({ workMs: 300 });
  expect(core.usage.stats).toHaveBeenCalledWith({ from: 100, to: 400 });
});

test('the summary gives the Usage and the Cost of today and of this week, from Monday, and the heatmap, and changes with the usage record', async () => {
  const { core, usageListeners } = fakeCore();
  const changed = vi.fn();
  const half = await definition.setup({ name: 'stats', core, store: noStore, settings: { get: () => undefined as never, subscribe: () => () => {} }, changed });
  vi.useFakeTimers({ now: new Date(2026, 10, 4, 15, 0), toFake: ['Date'] });
  try {
    vi.mocked(core.usage.sums).mockImplementation(async (query) => ({ ...sums, buckets: [{ start: query.from, stack: 'claude-opus-5-5', tokens: query.from === new Date(2026, 10, 4).getTime() ? 40 : 300, cost: query.from === new Date(2026, 10, 4).getTime() ? 0.4 : 3 }] }));

    expect(await half.data.summary()).toEqual({ today: { tokens: 40, cost: 0.4 }, week: { tokens: 300, cost: 3 }, heatmap: [{ day: 1, tokens: 7 }] });
    expect(vi.mocked(core.usage.sums).mock.calls.map(([query]) => [new Date(query.from).toDateString(), new Date(query.to).toDateString()])).toEqual([
      [new Date(2026, 10, 4).toDateString(), new Date(2026, 10, 5).toDateString()],
      [new Date(2026, 10, 2).toDateString(), new Date(2026, 10, 5).toDateString()],
    ]);
    expect(core.usage.stats).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
  for (const listener of usageListeners) listener();
  expect(changed.mock.calls).toEqual([['fill'], ['summary'], ['ranks']]);
});

test('the totals of one Session come from the usage record of the core, with the newest Limit readings', async () => {
  const { core } = fakeCore();
  const half = await definition.setup({ name: 'stats', core, store: noStore, settings: { get: () => undefined as never, subscribe: () => () => {} }, changed: vi.fn() });

  expect(await half.actions.session({ sessionId: 's-1' })).toEqual({ input: 10, output: 5, cached: 85, total: 100, cost: 0.25, noPrice: [], workMs: 3, linesAdded: 3, linesRemoved: 1, limits: [limit] });
  expect(core.usage.totals).toHaveBeenCalledWith('s-1');
});
