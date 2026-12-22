import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { CoreServices, HarnessEvent, RegistryProcess, SessionListEvent, SessionRegistry, TranscriptEvent } from '@harness/extension-api';
import { createHarnessEvents, type CoreHarnessEvents } from './harness-events.ts';
import { migrations } from './migrations.ts';
import { createSentPrompts } from './sent-prompts.ts';
import { createCoreServices, type StatsServices } from './services.ts';
import { openSessionList, type CoreSessionList } from './sessions/session-list.ts';
import { openSideStore, type SideStore } from './side-store.ts';
import { openSessionStates } from './states/session-states.ts';
import { readSession } from './transcript/reader.ts';
import { watchTranscripts, type TranscriptWatcher } from './transcript/watcher.ts';
import { noSeen } from '../../test/helpers/no-seen.ts';

let tmp: string;
let projectDir: string;
let store: SideStore;
let watcher: TranscriptWatcher;
let sessionList: CoreSessionList;
let harnessEvents: CoreHarnessEvents;
let services: CoreServices;
let registryListeners: Set<(processes: readonly RegistryProcess[]) => void>;

const busy: RegistryProcess = {
  pid: 4242,
  procStart: '134379624699089776',
  sessionId: '5e55a0f1-0000-4000-8000-000000000001',
  kind: 'interactive',
  entrypoint: 'cli',
  status: 'busy',
  waitingFor: null,
  statusUpdatedAt: 1793534564151,
};

const usageListeners = new Set<() => void>();
const contextListeners = new Set<(sessionId: string, pointMoved: boolean) => void>();
const stats: StatsServices = {
  usage: {
    totals: (sessionId) => ({ input: sessionId.length, output: 2, cached: 3, total: 5 + sessionId.length, cost: 0.5, noPrice: [], workMs: 7, linesAdded: 1, linesRemoved: 0, words: { you: { words: 0, chars: 0 }, claude: { words: 0, chars: 0 } } }),
    sums: (query) => ({ buckets: [{ start: query.from, stack: query.stackBy, tokens: 9, cost: 0.1 }], projects: [], sessions: [], noPrice: [] }),
    wordSums: () => ({ buckets: [] }),
    stats: (range) => ({ ...{ heatmap: [], streaks: { current: 0, longest: 0, activeDays: 0 }, sessionsByOrigin: {}, promptsByOrigin: {}, workMs: 0, peakHour: null, linesByProject: [], models: [], favoriteModel: null, efforts: [], fastShare: 0, cacheShare: 0, averageContext: 0, tools: [], subagents: 0, webSearches: 0, webFetches: 0, compactions: { manual: 0, auto: 0 }, apiErrors: [], limitHits: 0, records: { biggestDay: null, longestSession: null, costliestSession: null }, limitHistory: [] }, workMs: range.to - range.from }),
    heatmap: () => [],
    ranks: () => ({ models: ['claude-opus-5-5'], projects: [] }),
    partialBefore: () => 42,
    progress: () => ({ filling: true, done: 1, total: 3 }),
    onChange(listener) {
      usageListeners.add(listener);
      return () => usageListeners.delete(listener);
    },
  },
  limits: { latest: () => [], subscribe: () => () => {}, failedAt: () => null, subscribeRun: () => () => {} },
  pageStates: { get: async () => null, set: async () => {} },
  hits: { list: () => [], subscribe: () => () => {} },
  context: {
    get: async (sessionId) => (sessionId === 'gone' ? null : { model: 'claude-opus-5-5', modelName: 'Opus 5.5', effort: 'max', fast: false, length: 93_000, window: 1_000_000, point: null, percent: 9.3, usable: null }),
    subscribe(listener) {
      contextListeners.add(listener);
      return () => contextListeners.delete(listener);
    },
  },
};

beforeEach(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-services-'));
  projectDir = path.join(tmp, 'claude', 'projects', 'C--work-demo');
  fs.mkdirSync(projectDir, { recursive: true });
  store = openSideStore(path.join(tmp, 'data'), migrations);
  watcher = watchTranscripts({ claudeFolder: path.join(tmp, 'claude'), db: store.db });
  sessionList = openSessionList({ claudeFolder: path.join(tmp, 'claude'), db: store.db, transcripts: watcher, device: 'PC-1' });
  harnessEvents = createHarnessEvents();
  registryListeners = new Set();
  const registry: SessionRegistry = {
    processes: () => [busy],
    subscribe(listener) {
      registryListeners.add(listener);
      return () => registryListeners.delete(listener);
    },
  };
  services = createCoreServices(watcher, sessionList, createSentPrompts(store.db), harnessEvents, registry, openSessionStates({ transcripts: watcher, sessions: { ready: Promise.resolve(), list: () => [] }, registry }), stats, noSeen);
  await watcher.ready;
  await sessionList.ready;
});

afterEach(async () => {
  await sessionList.close();
  await watcher.close();
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
});

test('the core services give Extensions the transcript reader', async () => {
  const file = path.join(projectDir, '5e55a0f1-0000-4000-8000-000000000001.jsonl');
  fs.copyFileSync(path.join(import.meta.dirname, '..', '..', 'test', 'fixtures', 'transcripts', 'reader', 'compaction.jsonl'), file);

  const model = await services.transcripts.readSession(file);

  expect(model.mainLine).toEqual((await readSession(file)).mainLine);
});

test('a read of a transcript that is not there gives an empty Session, and a read of a transcript that moved to another project folder gives the moved one', async () => {
  const lone = path.join(projectDir, '5e55a0f1-0000-4000-8000-0000000000aa.jsonl');
  const old = path.join(projectDir, '5e55a0f1-0000-4000-8000-000000000001.jsonl');
  const moved = path.join(tmp, 'claude', 'projects', 'C--work-other', path.basename(old));
  fs.mkdirSync(path.dirname(moved));
  fs.writeFileSync(moved, `${JSON.stringify({ type: 'user', uuid: 'p1', parentUuid: null, message: { role: 'user', content: 'Hello' }, origin: { kind: 'human' } })}\n`);
  let place = old;
  const list = { ...sessionList, get: (sessionId: string) => (sessionId === path.basename(old, '.jsonl') ? ({ sessionId, file: place } as ReturnType<CoreSessionList['get']>) : undefined) };
  const reader = createCoreServices(watcher, list, createSentPrompts(store.db), harnessEvents, services.registry, services.states, stats, noSeen);

  expect(await reader.transcripts.readSession(lone)).toMatchObject({ lines: [], turns: [], mainLine: [] });
  const read = reader.transcripts.readSession(old);
  setTimeout(() => (place = moved), 300);
  expect((await read).mainLine).toEqual(['p1']);
});

test('the core services give Extensions the line events of the transcript watcher', async () => {
  const events: TranscriptEvent[] = [];
  const unsubscribe = services.transcripts.subscribe((event) => events.push(event));
  const file = path.join(projectDir, '5e55a0f1-0000-4000-8000-000000000001.jsonl');

  fs.writeFileSync(file, `${JSON.stringify({ type: 'user', uuid: 'p1', parentUuid: null, message: { role: 'user', content: 'Hello' }, origin: { kind: 'human' } })}\n`);

  await vi.waitFor(() =>
    expect(events).toEqual([
      expect.objectContaining({ type: 'added' }),
      expect.objectContaining({ type: 'lines', lines: [expect.objectContaining({ uuid: 'p1', kind: 'prompt' })] }),
    ]),
  );
  unsubscribe();
});

test('the core services give Extensions the Harness events, with the time of each event', () => {
  const seen: HarnessEvent[] = [];
  const unsubscribe = services.harnessEvents.subscribe((event) => seen.push(event));
  const before = Date.now();

  harnessEvents.emit({ kind: 'format-changed', format: 'app-record', detail: 'lastFocusedAt' });

  expect(seen).toEqual([{ kind: 'format-changed', format: 'app-record', detail: 'lastFocusedAt', at: expect.any(Number) }]);
  expect(seen[0]?.at).toBeGreaterThanOrEqual(before);
  expect(services.harnessEvents.list()).toEqual(seen);
  unsubscribe();
});

test('the core services give Extensions the Session list and its live events', async () => {
  const events: SessionListEvent[] = [];
  const unsubscribe = services.sessions.subscribe((event) => events.push(event));

  fs.writeFileSync(
    path.join(projectDir, '5e55a0f1-0000-4000-8000-000000000001.jsonl'),
    `${JSON.stringify({ type: 'user', uuid: 'p1', parentUuid: null, entrypoint: 'cli', message: { role: 'user', content: 'Hello' }, origin: { kind: 'human' } })}\n`,
  );

  await vi.waitFor(() => expect(events).toEqual([{ type: 'session-added', session: expect.objectContaining({ sessionId: '5e55a0f1-0000-4000-8000-000000000001', name: 'Hello', origin: 'cli' }) }]));
  expect(services.sessions.list()).toEqual([expect.objectContaining({ name: 'Hello' })]);
  unsubscribe();
});

test('the transcript reader of the core services adds the older transcripts of an app rewind as side paths', async () => {
  const line = (uuid: string, parentUuid: string | null, text: string): string =>
    `${JSON.stringify({ type: 'user', uuid, parentUuid, message: { role: 'user', content: text }, origin: { kind: 'human' } })}\n`;
  const older = path.join(projectDir, '5e55a0f1-0000-4000-8000-000000000001.jsonl');
  const newest = path.join(projectDir, '5e55a0f1-0000-4000-8000-000000000002.jsonl');
  fs.writeFileSync(older, line('p1', null, 'Start') + line('p2', 'p1', 'The old way'));
  fs.writeFileSync(newest, line('p1', null, 'Start') + line('n2', 'p1', 'The new way'));
  const withOlder = createCoreServices(watcher, { ...sessionList, olderFiles: (sessionId) => (sessionId === path.basename(newest, '.jsonl') ? [older] : []) }, createSentPrompts(store.db), harnessEvents, services.registry, services.states, stats, noSeen);

  const model = await withOlder.transcripts.readSession(newest);

  expect(model.mainLine).toEqual(['p1', 'n2']);
  expect(model.sidePaths).toEqual([{ leavesAt: 'p1', lines: ['p2'] }]);
});

test('the core services give Extensions the live registry facts of each Session and their changes', () => {
  const changes: Array<readonly RegistryProcess[]> = [];
  services.registry.subscribe((processes) => changes.push(processes));

  for (const listener of registryListeners) listener([]);

  expect(services.registry.processes()).toEqual([busy]);
  expect(changes).toEqual([[]]);
});

test('the core services give Extensions the usage totals, the sums, the all-time ranks, the partial date, the backfill progress, and the change events of the usage record', async () => {
  const changes: number[] = [];
  const unsubscribe = services.usage.subscribe(() => changes.push(1));

  expect(await services.usage.totals('abc')).toMatchObject({ input: 3, total: 8, cost: 0.5, workMs: 7 });
  expect((await services.usage.sums({ from: 10, to: 20, per: 'day', stackBy: 'model' })).buckets).toEqual([{ start: 10, stack: 'model', tokens: 9, cost: 0.1 }]);
  expect((await services.usage.stats({ from: 10, to: 25 })).workMs).toBe(15);
  expect(await services.usage.ranks()).toEqual({ models: ['claude-opus-5-5'], projects: [] });
  expect(await services.usage.partialBefore()).toBe(42);
  expect(await services.usage.progress()).toEqual({ filling: true, done: 1, total: 3 });
  for (const listener of usageListeners) listener();
  unsubscribe();
  for (const listener of usageListeners) listener();
  expect(changes).toEqual([1]);
});

test('the core gives the context data of a Session to Extensions, and tells them when it changes', async () => {
  const changed: string[] = [];
  services.context.subscribe((sessionId) => changed.push(sessionId));

  expect(await services.context.get('s1')).toMatchObject({ modelName: 'Opus 5.5', length: 93_000, window: 1_000_000 });
  expect(await services.context.get('gone')).toBeNull();
  for (const listener of contextListeners) listener('s1', false);
  expect(changed).toEqual(['s1']);
});
