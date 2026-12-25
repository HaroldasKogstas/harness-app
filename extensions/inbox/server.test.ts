import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { expect, test, vi } from 'vitest';
import type { CoreServices, ExtensionStore, HarnessEvent, LimitHitEvent, LimitHitView, LimitView, ListedSession, ListSort, LiveEvent, PeerAlert, PeerAlertEnd, SessionListEvent, SessionState, SessionStateEvent } from '@harness/extension-api';
import { alertText, resetTime } from '@harness/extension-api';
import definition, { builtInSoundsIn, harnessRow, soundsFor, tables } from './server.ts';
import { countsOnPeer, defaultFilters, keepMs, muteForever, peerNotice, type Filters, type List } from './shared.ts';

function memoryStore(): ExtensionStore {
  const db = new DatabaseSync(':memory:');
  for (const step of tables) db.exec(step);
  return {
    run: async (sql, params = []) => {
      db.prepare(sql).run(...(params as SQLInputValue[]));
    },
    all: async <T>(sql: string, params: readonly unknown[] = []) => db.prepare(sql).all(...(params as SQLInputValue[])) as T[],
  };
}

const T = Date.now() - 10 * 60 * 1000;

const idle: SessionState = { state: 'idle', needs: null, tasks: false, busy: false, turnEnd: null, seenAt: null, viewing: false };

async function setup(options: { past?: (since: number) => LiveEvent[]; store?: ExtensionStore; states?: Map<string, SessionState>; deleted?: Set<string>; hits?: LimitHitView[]; harness?: HarnessEvent[]; readings?: LimitView[]; unimportant?: string[]; elsewhere?: string[]; claudeFolder?: string; builtInSounds?: string; statesReady?: Promise<void>; early?: boolean; lastInput?: () => number } = {}) {
  const live = new Set<(event: LiveEvent) => void>();
  const stateListeners = new Set<(event: SessionStateEvent) => void>();
  const states = options.states ?? new Map<string, SessionState>();
  const changed = vi.fn();
  const hitListeners = new Set<(event: LimitHitEvent) => void>();
  const limitListeners = new Set<(limit: LimitView) => void>();
  const harnessListeners = new Set<(event: HarnessEvent) => void>();
  const marked: Array<[string, string]> = [];
  const sessionListeners = new Set<(event: SessionListEvent) => void>();
  const peerListeners = new Set<(alert: PeerAlert) => void>();
  const endListeners = new Set<(end: PeerAlertEnd) => void>();
  const changesOf = vi.fn(async (sessionId: string) => (sessionId === 's1' ? { session: [], turns: [{ id: 'p1', index: 1, prompt: 'Go.', tools: [], files: [{ path: 'a.ts', hunks: [], added: 3, removed: 1, created: false, deleted: false, partial: false, subagent: false, binary: null }] }] } : null));
  let kept: unknown = null;
  const core = {
    liveEvents: { subscribe: (listener: (event: LiveEvent) => void) => (live.add(listener), () => live.delete(listener)), past: async (since: number) => options.past?.(since) ?? [] },
    states: { ready: options.statesReady, state: (sessionId: string) => states.get(sessionId) ?? idle, all: () => Object.fromEntries(states), subscribe: (listener: (event: SessionStateEvent) => void) => (stateListeners.add(listener), () => stateListeners.delete(listener)) },
    sessions: {
      get: (sessionId: string) => (options.deleted?.has(sessionId) === true ? undefined : sessionId === 'hidden' ? { sessionId, name: 'Buy the ring', project: { path: 'P:/motor', name: 'motor', folderGone: false }, incognito: true } : sessionId === 's1' ? { sessionId, name: 'Fix the parser', project: { path: 'P:/motor', name: 'motor', folderGone: false } } : { sessionId, name: null, project: null }),
      subscribe: (listener: (event: SessionListEvent) => void) => (sessionListeners.add(listener), () => sessionListeners.delete(listener)),
    },
    limits: {
      latest: async () => options.readings ?? [],
      hits: async () => options.hits ?? [],
      subscribe: (listener: (limit: LimitView) => void) => (limitListeners.add(listener), () => limitListeners.delete(listener)),
      subscribeHits: (listener: (event: LimitHitEvent) => void) => (hitListeners.add(listener), () => hitListeners.delete(listener)),
    },
    harnessEvents: { list: () => options.harness ?? [], subscribe: (listener: (event: HarnessEvent) => void) => (harnessListeners.add(listener), () => harnessListeners.delete(listener)) },
    marks: { seen: (sessionId: string, action: string) => (marked.push([sessionId, action]), () => void marked.push([sessionId, `undo ${action}`])), all: () => ({ sessions: Object.fromEntries((options.unimportant ?? []).map((id) => [id, { pinned: false, unimportant: true, archived: false }])), projects: {} }) },
    elsewhere: { get: (sessionId: string) => (options.elsewhere?.includes(sessionId) === true ? { program: 'cli', status: 'busy', waitingFor: null } : null) },
    claudeFolder: options.claudeFolder ?? '',
    builtInSounds: options.builtInSounds ?? '',
    away: { get: () => false, ...(options.lastInput === undefined ? {} : { lastInput: options.lastInput }) },
    changes: { of: changesOf },
    pageStates: { get: async () => kept, set: async (_page: string, value: unknown) => void (kept = value) },
    peerAlerts: { subscribe: (listener: (alert: PeerAlert) => void) => (peerListeners.add(listener), () => peerListeners.delete(listener)), subscribeEnds: (listener: (end: PeerAlertEnd) => void) => (endListeners.add(listener), () => endListeners.delete(listener)) },
  } as unknown as CoreServices;
  const half = await definition.setup({ name: 'inbox', core, store: options.store ?? memoryStore(), settings: { get: () => undefined as never, subscribe: () => () => {} }, changed });
  if (options.early !== true) await vi.waitFor(() => expect(changed).toHaveBeenCalled());
  const settle = (): Promise<void> => vi.waitFor(() => expect(changed).toHaveBeenCalled()).then(() => new Promise((resolve) => setTimeout(resolve, 10)));
  return {
    half,
    changed,
    changesOf,
    sessionEvent(event: SessionListEvent) {
      for (const listener of sessionListeners) listener(event);
    },
    peer(alert: PeerAlert) {
      for (const listener of peerListeners) listener(alert);
    },
    peerEnd(end: PeerAlertEnd) {
      for (const listener of endListeners) listener(end);
    },
    async emit(...events: LiveEvent[]) {
      changed.mockClear();
      for (const event of events) for (const listener of live) listener(event);
      await settle();
    },
    async state(sessionId: string, state: Partial<SessionState>) {
      const next = { ...idle, ...state };
      states.set(sessionId, next);
      changed.mockClear();
      for (const listener of stateListeners) listener({ type: 'session-state', sessionId, state: next });
      await settle();
    },
    marked,
    async hit(hit: LimitHitView) {
      changed.mockClear();
      for (const listener of hitListeners) listener({ type: 'limit-hit', hit });
      await settle();
    },
    async reading(limit: LimitView) {
      changed.mockClear();
      for (const listener of limitListeners) listener(limit);
      await settle();
    },
    async harness(event: HarnessEvent) {
      changed.mockClear();
      for (const listener of harnessListeners) listener(event);
      await settle();
    },
    events: async (filters: Partial<Filters> = {}, limit = 200, sort: ListSort | null = null) => half.actions.list({ filters: { ...defaultFilters, ...filters }, limit, sort }) as Promise<List>,
  };
}

const brief = (events: List) => ({
  waiting: events.waiting.map((row) => [row.kind, row.text, row.open, row.outcome]),
  list: events.list.map((row) => [row.kind, row.text, row.open, row.outcome]),
});

test('a Prompt, a Permission that you allow, and a turn end make three events, and the closed Permission shows Allowed', async () => {
  const inbox = await setup();
  await inbox.emit({ type: 'prompt', sessionId: 's1', at: T + 1, text: 'Push the branch.' }, { type: 'wait', sessionId: 's1', at: T + 2, kind: 'permission', text: 'Bash: git push' });
  expect(brief(await inbox.events())).toEqual({ waiting: [['permission', 'Bash: git push', true, null]], list: [['prompt', 'Push the branch.', false, null]] });

  await inbox.emit({ type: 'wait-end', sessionId: 's1', at: T + 3, outcome: 'Allowed' }, { type: 'finished', sessionId: 's1', at: T + 4, text: 'The branch is on the remote.', tasks: 0, start: 'prompt' });
  expect(brief(await inbox.events())).toEqual({
    waiting: [],
    list: [
      ['finished', 'The branch is on the remote.', false, null],
      ['permission', 'Bash: git push', false, 'Allowed'],
      ['prompt', 'Push the branch.', false, null],
    ],
  });
  const [row] = (await inbox.events()).list;
  expect(row).toMatchObject({ sessionId: 's1', project: { name: 'motor', path: 'P:/motor' }, name: 'Fix the parser', state: { state: 'idle' } });
});

test('with two open Permissions of one Session, the answer closes the row of the one that you answered', async () => {
  const inbox = await setup();
  await inbox.emit(
    { type: 'wait', sessionId: 's1', at: T + 1, kind: 'permission', text: 'Bash: git push', target: 'toolu_1' },
    { type: 'wait', sessionId: 's1', at: T + 2, kind: 'permission', text: 'Bash: npm publish', target: 'toolu_2' },
    { type: 'wait-end', sessionId: 's1', at: T + 3, outcome: 'Allowed', target: 'toolu_2' },
  );

  expect((await inbox.events()).waiting.map((row) => row.text)).toEqual(['Bash: git push']);
});

test('the Waiting for you block holds the open waits and errors oldest first, and the list below is newest first', async () => {
  const inbox = await setup();
  await inbox.emit(
    { type: 'wait', sessionId: 's2', at: T + 5, kind: 'question', text: 'Which file?' },
    { type: 'error', sessionId: 's1', at: T + 6, text: 'API error 529: overloaded' },
    { type: 'wait', sessionId: 's3', at: T + 7, kind: 'plan', text: 'Fix the parser.' },
    { type: 'prompt', sessionId: 's4', at: T + 8, text: '/compact' },
    { type: 'finished', sessionId: 's5', at: T + 9, text: 'Done.', tasks: 1, start: 'prompt' },
  );
  expect(brief(await inbox.events())).toEqual({
    waiting: [
      ['question', 'Which file?', true, null],
      ['error', 'API error 529: overloaded', true, null],
      ['plan', 'Fix the parser.', true, null],
    ],
    list: [
      ['finished', 'Done. · 1 task runs', false, null],
      ['prompt', '/compact', false, null],
    ],
  });
  expect((await inbox.events()).waiting.slice(0, 2)).toMatchObject([{ name: 's2', project: null }, { name: 'Fix the parser', project: { name: 'motor', path: 'P:/motor' } }]);
});

test('an Error closes at the next Prompt of its Session, and a wait that ends with no answer closes with no outcome', async () => {
  const inbox = await setup();
  await inbox.emit({ type: 'error', sessionId: 's1', at: T + 1, text: 'Claude Code stopped during the Turn.' }, { type: 'wait', sessionId: 's2', at: T + 2, kind: 'permission', text: 'Bash: rm -rf build' });
  await inbox.emit({ type: 'prompt', sessionId: 's1', at: T + 3, text: 'Try again.' }, { type: 'wait-end', sessionId: 's2', at: T + 4, outcome: null });
  expect(brief(await inbox.events())).toEqual({
    waiting: [],
    list: [
      ['prompt', 'Try again.', false, null],
      ['permission', 'Bash: rm -rf build', false, null],
      ['error', 'Claude Code stopped during the Turn.', false, null],
    ],
  });
});

test('each event follows the Session state: a wait closes when the Session no longer waits, and an Error when the Session shows no error', async () => {
  const inbox = await setup();
  await inbox.emit({ type: 'wait', sessionId: 's1', at: T + 1, kind: 'question', text: 'Which file?' }, { type: 'error', sessionId: 's2', at: T + 2, text: 'Not on the plan login.' });
  await inbox.state('s1', { state: 'needs-you', needs: { kind: 'question', detail: 'Which file?' } });
  await inbox.state('s2', { state: 'needs-you', needs: { kind: 'error', detail: null } });
  expect((await inbox.events()).waiting).toHaveLength(2);

  await inbox.state('s1', { state: 'needs-you', needs: { kind: 'question', detail: null }, completed: true });
  expect((await inbox.events()).waiting).toHaveLength(2);

  await inbox.state('s1', { state: 'running' });
  await inbox.state('s2', { state: 'idle' });
  expect((await inbox.events()).waiting).toEqual([]);
});

test('a rejected start of the Session states and a failed step do not stop the later events, and a failed Mute read ends nothing', async () => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const base = memoryStore();
    let fail = true;
    const store: ExtensionStore = {
      run: async (sql, params) => {
        if (fail && sql.startsWith('UPDATE ext_inbox_events SET open = 0')) throw new Error('The disk is full.');
        return base.run(sql, params);
      },
      all: async (sql, params) => (sql.includes("'mute_until'") ? Promise.reject(new Error('The store is locked.')) : base.all(sql, params)),
    };
    const inbox = await setup({ store, statesReady: Promise.reject(new Error('The states did not start.')) });
    await inbox.state('s1', { needs: null });
    fail = false;
    await inbox.emit({ type: 'prompt', sessionId: 's1', at: T + 1, text: 'Go on.' });
    expect(brief(await inbox.events()).list).toEqual([['prompt', 'Go on.', false, null]]);
    expect(errors).toHaveBeenCalled();
  } finally {
    errors.mockRestore();
  }
});

test('an Alert keeps the id of its event when another code module writes to the shared side store while the Inbox adds the event', async () => {
  const db = new DatabaseSync(':memory:');
  for (const step of tables) db.exec(step);
  db.exec('CREATE TABLE other (id INTEGER PRIMARY KEY)');
  let other = 1000;
  const store: ExtensionStore = {
    run: async (sql, params = []) => {
      db.prepare(sql).run(...(params as SQLInputValue[]));
      queueMicrotask(() => db.prepare('INSERT INTO other (id) VALUES (?)').run(++other));
    },
    all: async <T>(sql: string, params: readonly unknown[] = []) => db.prepare(sql).all(...(params as SQLInputValue[])) as T[],
  };
  const inbox = await setup({ store });
  await inbox.emit({ type: 'wait', sessionId: 's1', at: Date.now(), kind: 'permission', text: 'Bash: git push' });
  const [row] = (await inbox.events()).waiting;
  expect(((await inbox.half.data.alerts()) as Array<{ id: number; kind: string }>).map((alert) => [alert.id, alert.kind])).toEqual([[row?.id, 'permission']]);
});

test('the Alerts and the rows of an incognito Session hold no word of it, and each new question makes its own Alert', async () => {
  const inbox = await setup();
  const at = Date.now();
  await inbox.emit(
    { type: 'prompt', sessionId: 'hidden', at, text: 'Buy the ring.' },
    { type: 'wait', sessionId: 'hidden', at: at + 1, kind: 'question', text: 'Which ring?', target: 'q1' },
    { type: 'wait-end', sessionId: 'hidden', at: at + 2, outcome: 'The gold ring', target: 'q1' },
    { type: 'wait', sessionId: 'hidden', at: at + 3, kind: 'question', text: 'Which ring size?', target: 'q2' },
    { type: 'finished', sessionId: 'hidden', at: at + 4, text: 'The ring is ready.', tasks: 0, start: 'prompt', target: 'p1' },
    { type: 'finished', sessionId: 'hidden', at: at + 5, text: 'The second ring is ready.', tasks: 0, start: 'prompt', target: 'p2' },
    { type: 'error', sessionId: 'hidden', at: at + 6, text: 'The ring broke.' },
  );
  await inbox.hit({ sessionId: 'hidden', limit: 'five_hour', resetsAt: null, time: at + 7 });
  const alerts = (await inbox.half.data.alerts()) as Array<{ kind: string; name: string; project: string | null; text: string }>;
  expect(alerts.map((alert) => [alert.kind, alert.name, alert.project, alert.text])).toEqual([
    ['question', 'Incognito Session', null, 'An incognito Session needs you'],
    ['question', 'Incognito Session', null, 'An incognito Session needs you'],
    ['finished', 'Incognito Session', null, 'An incognito Session finished'],
    ['finished', 'Incognito Session', null, 'An incognito Session finished'],
    ['error', 'Incognito Session', null, 'An incognito Session stopped with an error'],
    ['limit', 'Limits', null, '5-hour limit reached'],
  ]);
  const { waiting, list } = await inbox.events();
  expect(JSON.stringify([...waiting, ...list].map((row) => [row.text, row.outcome, row.sessions]))).not.toMatch(/ring/i);
});

test('a wait that comes again after a restart opens its old event, not a new one', async () => {
  const inbox = await setup();
  await inbox.emit({ type: 'wait', sessionId: 's1', at: T + 1, kind: 'permission', text: 'Bash: git push' });
  await inbox.state('s1', { state: 'idle' });
  await inbox.emit({ type: 'wait', sessionId: 's1', at: T + 5, kind: 'permission', text: 'Bash: git push' });
  expect(brief(await inbox.events())).toEqual({ waiting: [['permission', 'Bash: git push', true, null]], list: [] });
});

test('an Alert event is unread until you see its Session after it, a Prompt is never unread, and the count holds the unread Alert events', async () => {
  const inbox = await setup();
  await inbox.emit(
    { type: 'prompt', sessionId: 's1', at: T + 10, text: 'Go.' },
    { type: 'finished', sessionId: 's1', at: T + 20, text: 'Done.', tasks: 0, start: 'prompt' },
    { type: 'finished', sessionId: 's2', at: T + 30, text: 'Also done.', tasks: 0, start: 'prompt' },
    { type: 'wait', sessionId: 's3', at: T + 40, kind: 'permission', text: 'Bash: npm test' },
  );
  await inbox.state('s1', { seenAt: T + 15 });
  await inbox.state('s2', { seenAt: T + 35 });
  const unread = async () => Object.fromEntries([...(await inbox.events()).waiting, ...(await inbox.events()).list].map((row) => [row.text, row.unread]));
  expect(await unread()).toEqual({ 'Go.': false, 'Done.': true, 'Also done.': false, 'Bash: npm test': true });
  expect(await inbox.half.data.unread()).toBe(2);

  await inbox.state('s3', { viewing: true, state: 'needs-you', needs: { kind: 'permission', detail: 'Bash: npm test' } });
  expect(await inbox.half.data.unread()).toBe(1);
});

function countedStore(): { store: ExtensionStore; sqls: string[] } {
  const base = memoryStore();
  const sqls: string[] = [];
  return { sqls, store: { run: (sql, params) => (sqls.push(sql), base.run(sql, params)), all: <T,>(sql: string, params?: Parameters<ExtensionStore['all']>[1]) => (sqls.push(sql), base.all<T>(sql, params)) } };
}

test('the unread count reads no event text, and it equals the unread rows of the list with read, unread, open, marked, viewed, Limit, and left rows', async () => {
  const { store, sqls } = countedStore();
  const inbox = await setup({ store, deleted: new Set(['s7']) });
  await inbox.emit(
    { type: 'finished', sessionId: 's1', at: T + 1, text: 'Seen.', tasks: 0, start: 'prompt' },
    { type: 'finished', sessionId: 's1', at: T + 30, text: 'Not seen.', tasks: 0, start: 'prompt' },
    { type: 'prompt', sessionId: 's1', at: T + 31, text: 'Go.' },
    { type: 'wait', sessionId: 's2', at: T + 2, kind: 'question', text: 'Which file?' },
    { type: 'error', sessionId: 's3', at: T + 3, text: 'API error.' },
    { type: 'finished', sessionId: 's4', at: T + 4, text: 'Marked one.', tasks: 0, start: 'prompt' },
    { type: 'finished', sessionId: 's4', at: T + 5, text: 'Marked two.', tasks: 0, start: 'prompt' },
    { type: 'finished', sessionId: 's5', at: T + 6, text: 'Viewed.', tasks: 0, start: 'prompt' },
    { type: 'prompt', sessionId: 's6', at: T + 7, text: 'Marked with no Alert.' },
    { type: 'finished', sessionId: 's7', at: T + 8, text: 'Left the list.', tasks: 0, start: 'prompt' },
  );
  await inbox.hit({ sessionId: 's1', limit: 'five_hour', resetsAt: null, time: T + 9 });
  await inbox.state('s1', { seenAt: T + 10 });
  await inbox.state('s4', { seenAt: T + 20, unread: true });
  await inbox.state('s5', { viewing: true });
  await inbox.state('s6', { seenAt: T + 20, unread: true });
  const listed = await inbox.events();
  const shown = [...listed.waiting, ...listed.list].filter((row) => row.unread).map((row) => row.text);
  expect(shown).toEqual(['Which file?', 'API error.', 'Not seen.', '5-hour limit reached', 'Marked two.']);

  sqls.length = 0;
  expect(await inbox.half.data.unread()).toBe(shown.length);
  expect(sqls.join('\n')).not.toMatch(/\btext\b/);
});

test('a burst of 600 Session list events makes one change of the Inbox data, so a watcher of the unread count reads the store a few times, not 600', async () => {
  const { store, sqls } = countedStore();
  const inbox = await setup({ store });
  await new Promise((resolve) => setTimeout(resolve, 50));
  inbox.changed.mockClear();
  inbox.changed.mockImplementation((data: string) => {
    if (data === 'unread') void inbox.half.data.unread();
  });
  sqls.length = 0;

  for (let n = 0; n < 600; n++) inbox.sessionEvent({ type: 'session-added', session: { sessionId: `s${n}` } as ListedSession });
  await vi.waitFor(() => expect(inbox.changed).toHaveBeenCalledWith('unread'));
  await new Promise((resolve) => setTimeout(resolve, 300));

  expect(inbox.changed.mock.calls.filter(([data]) => data === 'unread')).toHaveLength(1);
  expect(sqls.length).toBeLessThanOrEqual(3);
});

test('the alive mark for the missed events of the next start is written at most once in 5 seconds, not after each event', async () => {
  const { store, sqls } = countedStore();
  const inbox = await setup({ store });
  for (let n = 0; n < 10; n++) await inbox.emit({ type: 'prompt', sessionId: 's1', at: T + n, text: `Go ${n}.` });
  expect(sqls.filter((sql) => sql.startsWith("INSERT INTO ext_inbox_marks (name, value) VALUES ('alive'"))).toHaveLength(1);
});

test('the first start fills the last 30 days from the transcripts, all read; a later start adds only the missed events since the last run, with no second copy, and an old one is late', async () => {
  const store = memoryStore();
  const asked: number[] = [];
  const now = Date.now();
  const old = (minutes: number): number => now - minutes * 60 * 1000;
  const first = await setup({
    store,
    past: (since) => (asked.push(since), [{ type: 'prompt', sessionId: 's1', at: old(50), text: 'Old work.', key: 'p1' }, { type: 'finished', sessionId: 's1', at: old(49), text: 'Done.', tasks: 0, start: 'prompt', key: 'r1' }]),
  });
  expect(asked[0]).toBeGreaterThanOrEqual(now - 30 * 24 * 60 * 60 * 1000 - 1000);
  expect(asked[0]).toBeLessThanOrEqual(Date.now() - 30 * 24 * 60 * 60 * 1000);
  expect((await first.events()).list.map((row) => [row.text, row.unread, row.late])).toEqual([
    ['Done.', false, true],
    ['Old work.', false, true],
  ]);
  expect(await first.half.data.unread()).toBe(0);

  const second = await setup({
    store,
    past: (since) => (asked.push(since), [{ type: 'finished', sessionId: 's1', at: old(49), text: 'Done.', tasks: 0, start: 'prompt', key: 'r1' }, { type: 'finished', sessionId: 's2', at: old(5), text: 'Missed.', tasks: 0, start: 'scheduled', key: 'r9' }, { type: 'finished', sessionId: 's2', at: Date.now(), text: 'Just now.', tasks: 0, start: 'task', key: 'r10' }]),
  });
  expect(asked[1]).toBeGreaterThanOrEqual(now);
  expect((await second.events()).list.map((row) => [row.text, row.unread, row.late, row.turnStart])).toEqual([
    ['Just now.', true, false, 'task'],
    ['Missed.', true, true, 'scheduled'],
    ['Done.', false, true, 'prompt'],
    ['Old work.', false, true, null],
  ]);
});

test('a Session that waits when the Inbox starts gets its open wait, and a stale open wait of a Session that no longer waits closes', async () => {
  const store = memoryStore();
  const first = await setup({ store });
  await first.emit({ type: 'wait', sessionId: 's1', at: T + 1, kind: 'permission', text: 'Bash: git push' }, { type: 'wait', sessionId: 's2', at: T + 2, kind: 'question', text: 'Which file?' });

  const waiting = (kind: 'question' | 'plan', detail: string | null): SessionState => ({ ...idle, state: 'needs-you', needs: { kind, detail } });
  const restarted = await setup({ store, states: new Map([['s2', waiting('question', 'Which file?')], ['s3', waiting('plan', null)]]) });
  expect(brief(await restarted.events())).toEqual({
    waiting: [
      ['question', 'Which file?', true, null],
      ['plan', 'Plan', true, null],
    ],
    list: [['permission', 'Bash: git push', false, null]],
  });
});

const waitingFor = (kind: 'permission' | 'question' | 'plan', detail: string | null = null): SessionState => ({ ...idle, state: 'needs-you', needs: { kind, detail } });

test('a restart while a CLI Session waits on a question, whose state has no detail, keeps one open row and makes no second Alert', async () => {
  const store = memoryStore();
  const first = await setup({ store });
  await first.emit({ type: 'wait', sessionId: 's2', at: Date.now(), kind: 'question', text: 'Which file?' });
  expect((await first.half.data.alerts()) as unknown[]).toHaveLength(1);

  const restarted = await setup({ store, states: new Map([['s2', waitingFor('question')]]) });
  await restarted.emit({ type: 'wait', sessionId: 's2', at: Date.now(), kind: 'question', text: 'Which file?' });

  expect(brief(await restarted.events()).waiting).toEqual([['question', 'Which file?', true, null]]);
  expect((await restarted.half.data.alerts()) as unknown[]).toHaveLength(0);
});

test('the missed events wait for the Session states to start, so an open wait does not close for a state that is not known yet', async () => {
  const store = memoryStore();
  const first = await setup({ store });
  await first.emit({ type: 'wait', sessionId: 's2', at: Date.now(), kind: 'question', text: 'Which file?' });

  const states = new Map<string, SessionState>();
  const statesReady = new Promise<void>((resolve) =>
    setTimeout(() => {
      states.set('s2', waitingFor('question'));
      resolve();
    }, 50),
  );
  const restarted = await setup({ store, states, statesReady });
  await statesReady;
  await vi.waitFor(async () => expect(brief(await restarted.events()).waiting).toEqual([['question', 'Which file?', true, null]]));
});

test('an answer that comes while the Inbox still reads the missed events closes its wait at once, and the missed events add no second copy', async () => {
  const store = memoryStore();
  const first = await setup({ store });
  const at = Date.now();
  await first.emit({ type: 'wait', sessionId: 's1', at, kind: 'permission', text: 'Bash: git push', target: 't1' });

  let ready = (): void => {};
  const statesReady = new Promise<void>((resolve) => {
    ready = resolve;
  });
  const restarted = await setup({ store, early: true, statesReady, past: () => [{ type: 'finished', sessionId: 's1', at: at + 30, text: 'The branch is on the remote.', tasks: 0, start: 'prompt', key: 'r1', target: 'p1' }] });
  await restarted.emit(
    { type: 'wait', sessionId: 's1', at: at + 10, kind: 'permission', text: 'Bash: git push', target: 't1' },
    { type: 'wait-end', sessionId: 's1', at: at + 20, outcome: 'Allowed', target: 't1' },
    { type: 'finished', sessionId: 's1', at: at + 31, text: 'The branch is on the remote.', tasks: 0, start: 'unknown' },
  );
  const answered = {
    waiting: [],
    list: [
      ['finished', 'The branch is on the remote.', false, null],
      ['permission', 'Bash: git push', false, 'Allowed'],
    ],
  };
  expect(brief(await restarted.events())).toEqual(answered);

  ready();
  await vi.waitFor(async () => expect((await restarted.events()).list.map((row) => [row.kind, row.turnStart, row.target])).toEqual([['finished', 'prompt', 'p1'], ['permission', null, 't1']]));
  expect(brief(await restarted.events())).toEqual(answered);
  expect((await restarted.half.data.alerts()) as unknown[]).toHaveLength(1);
});

test('a missed event from before a new wait does not close that wait and gives it no second row', async () => {
  const now = Date.now();
  let ready = (): void => {};
  const statesReady = new Promise<void>((resolve) => {
    ready = resolve;
  });
  const store = memoryStore();
  await setup({ store });
  const restarted = await setup({
    store,
    early: true,
    statesReady,
    states: new Map([['s1', waitingFor('permission')]]),
    past: () => [
      { type: 'finished', sessionId: 's1', at: now - 3000, text: 'Part one is done.', tasks: 0, start: 'prompt', key: 'r1' },
      { type: 'prompt', sessionId: 's1', at: now - 2000, text: 'Go on.', key: 'p2' },
    ],
  });
  await restarted.emit({ type: 'wait', sessionId: 's1', at: now, kind: 'permission', text: 'Bash: npm test' });
  ready();
  await vi.waitFor(async () =>
    expect(brief(await restarted.events())).toEqual({
      waiting: [['permission', 'Bash: npm test', true, null]],
      list: [
        ['prompt', 'Go on.', false, null],
        ['finished', 'Part one is done.', false, null],
      ],
    }),
  );
});

test('two open waits of one Session that come again after a restart stay two rows, with no new Alert', async () => {
  const store = memoryStore();
  const first = await setup({ store });
  await first.emit({ type: 'wait', sessionId: 's1', at: Date.now(), kind: 'permission', text: 'Bash: a' }, { type: 'wait', sessionId: 's1', at: Date.now(), kind: 'permission', text: 'Bash: b' });

  const restarted = await setup({ store, states: new Map([['s1', waitingFor('permission')]]) });
  await restarted.emit({ type: 'wait', sessionId: 's1', at: Date.now(), kind: 'permission', text: 'Bash: a' }, { type: 'wait', sessionId: 's1', at: Date.now(), kind: 'permission', text: 'Bash: b' });

  expect(brief(await restarted.events()).waiting).toEqual([
    ['permission', 'Bash: a', true, null],
    ['permission', 'Bash: b', true, null],
  ]);
  expect((await restarted.half.data.alerts()) as unknown[]).toHaveLength(0);
});

test('a wait that is open and unseen at start gets its reminder 10 minutes after its first Alert', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout'], shouldAdvanceTime: true });
  try {
    const store = memoryStore();
    await store.run("INSERT INTO ext_inbox_events (kind, session_id, at, text, open) VALUES ('permission', 's1', ?, 'Bash: npm test', 1)", [Date.now() - 5 * 60 * 1000]);
    const inbox = await setup({ store, states: new Map([['s1', waitingFor('permission')]]) });
    expect((await inbox.half.data.alerts()) as unknown[]).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(5 * 60 * 1000 + 1000);
    await vi.waitFor(async () => expect(((await inbox.half.data.alerts()) as Array<{ sessionId: string; reminder: boolean }>).map((alert) => [alert.sessionId, alert.reminder])).toEqual([['s1', true]]));
  } finally {
    vi.useRealTimers();
  }
});

test('the end of a Harness turn that the missed events already hold makes no second Finished event', async () => {
  const inbox = await setup();
  await inbox.emit({ type: 'finished', sessionId: 's1', at: T + 1000, text: 'Done.', tasks: 0, start: 'prompt', key: 'r1' }, { type: 'finished', sessionId: 's1', at: T + 1500, text: 'Done.', tasks: 0, start: 'unknown' });
  expect(brief(await inbox.events()).list).toEqual([['finished', 'Done.', false, null]]);
});

test('a chip filters the block and the list, Needs you shows only the block, Unread only and the Project filter work with every chip, and the list loads in parts', async () => {
  const inbox = await setup();
  await inbox.emit(
    { type: 'prompt', sessionId: 's1', at: T + 1, text: 'Go.' },
    { type: 'error', sessionId: 's2', at: T + 2, text: 'API error' },
    { type: 'wait', sessionId: 's1', at: T + 3, kind: 'permission', text: 'Bash: npm test' },
    { type: 'finished', sessionId: 's2', at: T + 4, text: 'Done.', tasks: 0, start: 'prompt' },
  );
  await inbox.state('s2', { state: 'needs-you', needs: { kind: 'error', detail: null }, seenAt: T + 3 });
  const texts = (list: List) => [list.waiting.map((row) => row.text), list.list.map((row) => row.text)];

  expect(texts(await inbox.events())).toEqual([['API error', 'Bash: npm test'], ['Done.', 'Go.']]);
  expect(texts(await inbox.events({ chip: 'needs-you' }))).toEqual([['API error', 'Bash: npm test'], []]);
  expect(texts(await inbox.events({ chip: 'errors' }))).toEqual([['API error'], []]);
  expect(texts(await inbox.events({ chip: 'finished' }))).toEqual([[], ['Done.']]);
  expect(texts(await inbox.events({ chip: 'prompts' }))).toEqual([[], ['Go.']]);
  expect(texts(await inbox.events({ chip: 'other' }))).toEqual([[], []]);
  expect(texts(await inbox.events({ unread: true }))).toEqual([['Bash: npm test'], ['Done.']]);
  expect(texts(await inbox.events({ offProjects: ['P:/motor'] }))).toEqual([['API error'], ['Done.']]);
  expect((await inbox.events()).projects).toEqual([{ path: 'P:/motor', name: 'motor', sessions: 1 }]);
  const part = await inbox.events({}, 1);
  expect([texts(part), part.more]).toEqual([[['API error', 'Bash: npm test'], ['Done.']], true]);
});

test('a sort of the list orders all events before the first part, and with no sort the list stays newest first', async () => {
  const inbox = await setup();
  await inbox.emit({ type: 'prompt', sessionId: 's2', at: T + 1, text: 'A' }, { type: 'prompt', sessionId: 's1', at: T + 2, text: 'B' }, { type: 'prompt', sessionId: 's3', at: T + 3, text: 'C' });
  const texts = async (sort: ListSort | null, limit = 200) => (await inbox.events({}, limit, sort)).list.map((row) => row.text);
  expect(await texts(null)).toEqual(['C', 'B', 'A']);
  expect(await texts({ by: 'session', direction: 'asc' })).toEqual(['B', 'A', 'C']);
  expect(await texts({ by: 'session', direction: 'desc' }, 1)).toEqual(['C']);
  expect(await texts({ by: 'time', direction: 'asc' }, 2)).toEqual(['A', 'B']);
  expect(await texts({ by: 'project', direction: 'asc' })).toEqual(['B', 'C', 'A']);
});

test('with Unread only, each Session has one row, its most urgent unread event, with the count of its other unread events; with Unread only off, each event has its row', async () => {
  const inbox = await setup();
  await inbox.emit(
    { type: 'finished', sessionId: 's1', at: T + 1, text: 'Old done.', tasks: 0, start: 'prompt' },
    { type: 'error', sessionId: 's1', at: T + 2, text: 'Failed to authenticate.' },
    { type: 'finished', sessionId: 's1', at: T + 3, text: 'Done.', tasks: 0, start: 'prompt' },
    { type: 'finished', sessionId: 's2', at: T + 4, text: 'First.', tasks: 0, start: 'prompt' },
    { type: 'finished', sessionId: 's2', at: T + 5, text: 'Second.', tasks: 0, start: 'prompt' },
    { type: 'prompt', sessionId: 's2', at: T + 6, text: 'Go.' },
    { type: 'finished', sessionId: 's3', at: T + 7, text: 'Alone.', tasks: 0, start: 'prompt' },
  );
  await inbox.hit({ sessionId: 's1', limit: 'five_hour', resetsAt: null, time: T + 8 });
  const rows = (list: List) => [list.waiting.map((row) => [row.sessionId, row.text, row.moreUnread ?? 0]), list.list.map((row) => [row.sessionId, row.text, row.moreUnread ?? 0])];

  expect(rows(await inbox.events({ unread: true }))).toEqual([
    [['s1', 'Failed to authenticate.', 2]],
    [
      [null, '5-hour limit reached', 0],
      ['s3', 'Alone.', 0],
      ['s2', 'Second.', 1],
    ],
  ]);
  expect(rows(await inbox.events({ unread: true, chip: 'finished' }))).toEqual([
    [],
    [
      ['s3', 'Alone.', 0],
      ['s2', 'Second.', 1],
      ['s1', 'Done.', 1],
    ],
  ]);
  expect(rows(await inbox.events({ unread: true, chip: 'needs-you' }))).toEqual([[['s1', 'Failed to authenticate.', 0]], []]);
  expect(rows(await inbox.events()).flat()).toHaveLength(8);
  expect(await inbox.half.data.unread()).toBe(4);
});

test('with Unread only, a wait that you saw stays in the Waiting for you block until it is answered, and it counts neither on the button nor in the number of more unread events', async () => {
  const inbox = await setup();
  await inbox.emit(
    { type: 'finished', sessionId: 's1', at: T + 1, text: 'Old done.', tasks: 0, start: 'prompt' },
    { type: 'wait', sessionId: 's1', at: T + 2, kind: 'question', text: 'Which file?' },
    { type: 'finished', sessionId: 's2', at: T + 3, text: 'Done.', tasks: 0, start: 'prompt' },
  );
  const rows = async () => {
    const list = await inbox.events({ unread: true });
    return [list.waiting.map((row) => [row.text, row.unread, row.moreUnread ?? 0]), list.list.map((row) => row.text)];
  };
  expect(await rows()).toEqual([[['Which file?', true, 1]], ['Done.']]);

  await inbox.state('s1', { state: 'needs-you', needs: { kind: 'question', detail: null }, seenAt: T + 5 });
  expect(await rows()).toEqual([[['Which file?', false, 0]], ['Done.']]);
  expect(await inbox.half.data.unread()).toBe(1);

  await inbox.emit({ type: 'wait-end', sessionId: 's1', at: T + 6, outcome: 'Answered' });
  expect(await rows()).toEqual([[], ['Done.']]);
});

test('Mark as unread makes the newest Alert event of the Session unread, the mark actions go to the seen rule of the core, and Mark all as read marks each unread Session, also one with no event left', async () => {
  const inbox = await setup();
  await inbox.emit({ type: 'finished', sessionId: 's1', at: T + 1, text: 'One.', tasks: 0, start: 'prompt' }, { type: 'prompt', sessionId: 's1', at: T + 2, text: 'Go.' }, { type: 'finished', sessionId: 's1', at: T + 3, text: 'Two.', tasks: 0, start: 'prompt' });
  await inbox.state('s1', { seenAt: T + 10, unread: true });
  expect((await inbox.events()).list.map((row) => [row.text, row.unread])).toEqual([
    ['Two.', true],
    ['Go.', false],
    ['One.', false],
  ]);
  expect(await inbox.half.data.unread()).toBe(1);

  await inbox.half.actions.mark({ sessionId: 's1', action: 'completed' });
  await inbox.state('s4', { seenAt: null, unread: true });
  await inbox.half.actions.markAll({});
  expect(inbox.marked).toEqual([
    ['s1', 'completed'],
    ['s1', 'read'],
    ['s4', 'read'],
  ]);
});

test('Undo of Mark all as read takes back the mark of each Session, also after two clicks in two windows, and the count is the number of the Inbox button', async () => {
  const inbox = await setup();
  await inbox.emit({ type: 'finished', sessionId: 's1', at: T + 1, text: 'One.', tasks: 0, start: 'prompt' }, { type: 'finished', sessionId: 's1', at: T + 2, text: 'Two.', tasks: 0, start: 'prompt' }, { type: 'finished', sessionId: 's2', at: T + 3, text: 'Three.', tasks: 0, start: 'prompt' });
  const button = await inbox.half.data.unread();
  const first = await inbox.half.actions.markAll({});
  expect(first).toEqual({ sessions: ['s2', 's1'], events: [], count: button });

  await inbox.state('s1', { seenAt: T + 10 });
  await inbox.state('s2', { seenAt: T + 10 });
  expect(await inbox.half.actions.markAll({})).toEqual({ sessions: [], events: [], count: 0 });

  inbox.marked.length = 0;
  await inbox.half.actions.undoMarkAll(first);
  expect(inbox.marked).toEqual([
    ['s2', 'undo read'],
    ['s1', 'undo read'],
  ]);

  inbox.marked.length = 0;
  await inbox.half.actions.undoMarkAll({ sessions: ['s1'], events: [] });
  expect(inbox.marked).toEqual([['s1', 'unread']]);
});

test('Undo of Mark all as read puts an error back into Waiting for you, but not the one of a Session that you looked at since then', async () => {
  const inbox = await setup();
  const stopped: Partial<SessionState> = { state: 'needs-you', needs: { kind: 'error', detail: null }, unread: true };
  await inbox.state('s1', stopped);
  await inbox.state('s2', stopped);
  await inbox.emit({ type: 'error', sessionId: 's1', at: T + 1, text: 'One stopped.' }, { type: 'error', sessionId: 's2', at: T + 2, text: 'Two stopped.' });
  const first = (await inbox.half.actions.markAll({})) as { sessions: string[]; events: number[] };
  await inbox.state('s1', { completed: true, seenAt: T + 10 });
  await inbox.state('s2', { completed: true, seenAt: T + 10 });
  expect((await inbox.events()).waiting).toEqual([]);

  await inbox.state('s1', stopped);
  await inbox.half.actions.undoMarkAll(first);
  expect(brief(await inbox.events())).toEqual({ waiting: [['error', 'One stopped.', true, null]], list: [['error', 'Two stopped.', false, null]] });
});

test('an unread Session of another PC counts only while the Inbox there keeps its events', () => {
  const state: SessionState = { ...idle, unread: true, turnEnd: T };
  expect(countsOnPeer(state, T + keepMs)).toBe(true);
  expect(countsOnPeer(state, T + keepMs + 1)).toBe(false);
  expect(countsOnPeer({ ...idle, state: 'needs-you', needs: { kind: 'question', detail: null }, turnEnd: 0 }, T)).toBe(true);
  expect(countsOnPeer(idle, T)).toBe(false);
});

test('the page keeps its last filters, events older than 30 days leave, and the events of a Session that left the Session list hide', async () => {
  const store = memoryStore();
  const deleted = new Set<string>();
  const inbox = await setup({ store, deleted });
  await inbox.half.actions.remember({ ...defaultFilters, chip: 'errors' });
  expect(await inbox.half.data.last()).toEqual({ ...defaultFilters, chip: 'errors' });

  await inbox.emit({ type: 'prompt', sessionId: 's1', at: Date.now() - 31 * 24 * 60 * 60 * 1000, text: 'Old.' }, { type: 'prompt', sessionId: 's2', at: T + 1, text: 'Gone.' }, { type: 'prompt', sessionId: 's3', at: T + 2, text: 'Kept.' });
  deleted.add('s2');
  expect((await inbox.events()).list.map((row) => row.text)).toEqual(['Kept.']);
  deleted.delete('s2');
  expect((await inbox.events()).list.map((row) => row.text)).toEqual(['Kept.', 'Gone.']);

  await setup({ store });
  expect(await store.all('SELECT text FROM ext_inbox_events ORDER BY at')).toEqual([{ text: 'Gone.' }, { text: 'Kept.' }]);
});

test('a Finished row of a Turn that changed files gets the counts of its Turn diff', async () => {
  const inbox = await setup();
  await inbox.emit({ type: 'finished', sessionId: 's1', at: T + 1, text: 'Edited.', tasks: 0, start: 'prompt', target: 'p1' }, { type: 'finished', sessionId: 's2', at: T + 2, text: 'Talked.', tasks: 0, start: 'prompt', target: 'p9' });
  expect((await inbox.events()).list.map((row) => [row.text, row.counts])).toEqual([
    ['Talked.', null],
    ['Edited.', { files: 1, added: 3, removed: 1 }],
  ]);
});

test('a Finished event keeps the counts of its Turn diff, so a list reads no transcript, and an older row with no counts gets them in the background with one read of its Session', async () => {
  const store = memoryStore();
  const inbox = await setup({ store });
  await inbox.emit({ type: 'finished', sessionId: 's1', at: T + 1, text: 'Edited.', tasks: 0, start: 'prompt', target: 'p1' });
  inbox.changesOf.mockClear();
  await inbox.events();
  await inbox.events();
  expect(inbox.changesOf).not.toHaveBeenCalled();

  await store.run("INSERT INTO ext_inbox_events (kind, session_id, at, text, target) VALUES ('finished', 's1', ?, 'Older.', 'p1'), ('finished', 's1', ?, 'Oldest.', 'p0')", [T - 1, T - 2]);
  const next = await setup({ store });
  expect((await next.events()).list.map((row) => [row.text, row.counts])).toEqual([
    ['Edited.', { files: 1, added: 3, removed: 1 }],
    ['Older.', null],
    ['Oldest.', null],
  ]);
  await vi.waitFor(async () =>
    expect((await next.events()).list.map((row) => [row.text, row.counts])).toEqual([
      ['Edited.', { files: 1, added: 3, removed: 1 }],
      ['Older.', { files: 1, added: 3, removed: 1 }],
      ['Oldest.', null],
    ]),
  );
  await next.events();
  expect(next.changesOf).toHaveBeenCalledTimes(1);
});

test('a Limit hit makes one Limit reached event for its Limit and window, with the Sessions that it stopped; a forecast over 100% makes one forecast; both show under Other as Limits', async () => {
  const resets = Date.now() + 60 * 60 * 1000;
  const inbox = await setup({ readings: [{ limit: 'mystery', name: 'Mystery limit', percent: 40, resetsAt: resets, asOf: T, source: 'rate-limit-event', forecast: null }] });
  await inbox.hit({ sessionId: 's1', limit: 'five_hour', resetsAt: resets, time: T + 1 });
  await inbox.hit({ sessionId: 's2', limit: 'five_hour', resetsAt: resets, time: T + 2 });
  await inbox.hit({ sessionId: 's1', limit: 'mystery', resetsAt: resets, time: T + 3 });
  const reading: LimitView = { limit: 'seven_day', name: 'Weekly limit', percent: 70, resetsAt: resets, asOf: T + 4, source: 'rate-limit-event', forecast: { percentAtReset: 130, reachesAt: resets - 30 * 60 * 1000 } };
  await inbox.reading(reading);
  await inbox.reading({ ...reading, asOf: T + 5 });
  await inbox.reading({ ...reading, limit: 'five_hour', name: '5-hour limit', forecast: { percentAtReset: 90, reachesAt: null } });

  const other = await inbox.events({ chip: 'other' });
  expect(other.list.map((row) => [row.kind, row.text, row.name, row.sessions, row.unread])).toEqual([
    ['forecast', `Weekly limit: at this pace you reach it ${resetTime(resets - 30 * 60 * 1000, Date.now())}`, 'Limits', [], false],
    ['limit', `Mystery limit reached · resets ${resetTime(resets, T + 3)}`, 'Limits', ['Fix the parser'], true],
    ['limit', `5-hour limit reached · resets ${resetTime(resets, T + 1)}`, 'Limits', ['Fix the parser', 's2'], true],
  ]);
  expect((await inbox.events({ chip: 'finished' })).list).toEqual([]);
  expect(await inbox.half.data.unread()).toBe(2);

  const mystery = other.list[1]?.id ?? 0;
  await inbox.half.actions.markEvent({ id: mystery, read: true });
  expect(await inbox.half.data.unread()).toBe(1);
  await inbox.half.actions.markAll({});
  expect(await inbox.half.data.unread()).toBe(0);
  await inbox.half.actions.markEvent({ id: mystery, read: false });
  expect(await inbox.half.data.unread()).toBe(1);
});

test('the Limit hits that happened while the Harness was down come in at start', async () => {
  const store = memoryStore();
  await setup({ store });
  const inbox = await setup({ store, hits: [{ sessionId: 's1', limit: 'five_hour', resetsAt: null, time: Date.now() }] });
  expect((await inbox.events({ chip: 'other' })).list.map((row) => row.text)).toEqual(['5-hour limit reached']);
});

test('each Harness event of the core makes one Harness row with its place, also the events of this run from before the Inbox started', async () => {
  const at = Date.now();
  const inbox = await setup({ harness: [{ kind: 'settings', detail: 'settings.json has an error.', at }] });
  const electron: HarnessEvent = { kind: 'version', product: 'Electron', version: '44.8.0', url: 'https://releases.electronjs.org/release/v44.8.0', at: at + 1 };
  await inbox.harness(electron);
  await inbox.harness({ ...electron, at: at + 2 });
  await inbox.harness({ kind: 'rolled-back', build: 12, detail: 'The UI did not load.', at: at + 3 });
  await inbox.harness({ kind: 'crashed', part: 'engine server', detail: 'The engine server ended with code 1.', at: at + 4, place: 'C:/data/logs' });
  await inbox.harness({ kind: 'format-changed', format: 'registry', detail: 'A field is new.', at: at + 5, place: 'C:/data/logs' });
  await inbox.harness({ kind: 'updated', ok: true, detail: 'Updated to build 13.', at: at + 6 });
  await inbox.harness({ kind: 'updated', ok: false, detail: 'npm install failed.', at: at + 7 });
  expect((await inbox.events({ chip: 'other' })).list.map((row) => [row.text, row.target, row.name, row.unread])).toEqual([
    ['The update failed: npm install failed.', 'updates', 'Harness', false],
    ['Updated to build 13.', 'updates', 'Harness', false],
    ['A field is new.', 'C:/data/logs', 'Harness', false],
    ['The Harness crashed and restarted. Your Sessions kept running.', 'C:/data/logs', 'Harness', false],
    ['Build 12 failed and rolled back: The UI did not load.', 'builds', 'Harness', false],
    ['Electron 44.8.0 is out', 'https://releases.electronjs.org/release/v44.8.0', 'Harness', false],
    ['settings.json has an error.', 'settings', 'Harness', false],
  ]);
  expect(harnessRow({ kind: 'settings', detail: 'x', at: 1 })).toEqual({ text: 'x', key: 'settings:1:x', target: 'settings' });
});

test('the same bad settings.json edit, told again at each engine server start, stays one row, and a second bad edit with the same error is a new row', async () => {
  const store = memoryStore();
  const edit = Date.now();
  await setup({ store, harness: [{ kind: 'settings', detail: 'settings.json has an error.', at: edit }] });
  const again = await setup({ store, harness: [{ kind: 'settings', detail: 'settings.json has an error.', at: edit }] });
  expect((await again.events({ chip: 'other' })).list.map((row) => row.text)).toEqual(['settings.json has an error.']);
  await again.harness({ kind: 'settings', detail: 'settings.json has an error.', at: edit + 5000 });
  expect((await again.events({ chip: 'other' })).list.map((row) => row.text)).toEqual(['settings.json has an error.', 'settings.json has an error.']);
});

test('a Limit with no reading gets the name that the Stats page uses, also for a Weekly limit of a new model', async () => {
  const inbox = await setup({ hits: [{ sessionId: 's1', limit: 'seven_day_haiku', resetsAt: null, time: Date.now() }] });
  expect((await inbox.events({ chip: 'other' })).list.map((row) => row.text)).toEqual(['Weekly limit, Haiku reached']);
});

test('each new Alert event becomes an Alert with its kind, Session, Project, and row text, and the facts that the UI decides with', async () => {
  const states = new Map<string, SessionState>([['s3', { ...idle, viewing: true }]]);
  const inbox = await setup({ states, unimportant: ['s4'], elsewhere: ['s3'] });
  await inbox.emit(
    { type: 'prompt', sessionId: 's1', at: Date.now(), text: 'Go.' },
    { type: 'finished', sessionId: 's1', at: Date.now(), text: 'Done.', tasks: 0, start: 'scheduled' },
    { type: 'error', sessionId: 's3', at: Date.now(), text: 'API error' },
    { type: 'finished', sessionId: 's4', at: Date.now() - 3 * 60 * 1000, text: 'Old.', tasks: 0, start: 'prompt', key: 'r4' },
    { type: 'finished', sessionId: 's4', at: Date.now() - 3 * 60 * 1000, text: 'Old.', tasks: 0, start: 'prompt', key: 'r4' },
  );
  const list = (await inbox.half.data.alerts()) as Array<Record<string, unknown>>;
  expect(list.map(({ kind, sessionId, project, name, text, seen, elsewhere, unimportant, quiet, late }) => ({ kind, sessionId, project, name, text, seen, elsewhere, unimportant, quiet, late }))).toEqual([
    { kind: 'finished', sessionId: 's1', project: 'motor', name: 'Fix the parser', text: 'Done.', seen: false, elsewhere: false, unimportant: false, quiet: true, late: false },
    { kind: 'error', sessionId: 's3', project: null, name: 's3', text: 'API error', seen: true, elsewhere: true, unimportant: false, quiet: false, late: false },
    { kind: 'finished', sessionId: 's4', project: null, name: 's4', text: 'Old.', seen: false, elsewhere: false, unimportant: true, quiet: false, late: true },
  ]);
  expect(list.map((alert) => (alert.seq as number) - (list[0]?.seq as number))).toEqual([0, 1, 2]);
});

test('an alert from another PC becomes one Alert that names the Device and the Session and keeps the Device for the click', async () => {
  const inbox = await setup();
  const at = Date.now();
  inbox.peer({ device: 'dddddddd-0000-4000-8000-000000000001', deviceName: 'desk-pc', id: 7, sessionId: 'r1', name: 'Fix the build', project: 'demo', kind: 'finished', at, seen: false });
  const list = (await inbox.half.data.alerts()) as Array<Record<string, unknown>>;
  expect(list).toEqual([expect.objectContaining({ kind: 'finished', sessionId: 'r1', project: 'demo', name: 'desk-pc: Fix the build', text: 'Finished', at, seen: false, unimportant: false, quiet: false, late: false, device: 'dddddddd-0000-4000-8000-000000000001' })]);
});

test('an alert from another PC shows its text, its end closes the notification as a look at the Session does, and the next alert opens a new one', async () => {
  const inbox = await setup();
  const device = 'dddddddd-0000-4000-8000-000000000001';
  const alert: PeerAlert = { device, deviceName: 'desk-pc', id: 7, sessionId: 'r1', name: 'Fix the build', project: 'demo', kind: 'question', at: Date.now(), seen: false, text: 'Which build do you want?' };
  inbox.peer(alert);
  expect(await inbox.half.data.alerts()).toEqual([expect.objectContaining({ text: 'Which build do you want?' })]);
  expect(await inbox.half.data.viewing()).toEqual([]);
  inbox.peerEnd({ device, sessionId: 'r1' });
  expect(await inbox.half.data.viewing()).toEqual([peerNotice(device, 'r1')]);
  inbox.peer({ ...alert, id: 8 });
  expect(await inbox.half.data.viewing()).toEqual([]);
});

test('each run of the Inbox gives its Alerts its own run mark, so the page knows the counts start again', async () => {
  const store = memoryStore();
  const first = await setup({ store });
  await first.emit({ type: 'finished', sessionId: 's1', at: Date.now(), text: 'Done.', tasks: 0, start: 'prompt' });
  const again = await setup({ store });
  await again.emit({ type: 'finished', sessionId: 's2', at: Date.now(), text: 'Done again.', tasks: 0, start: 'prompt' });
  const [old] = (await first.half.data.alerts()) as Array<{ run: string }>;
  const [next] = (await again.half.data.alerts()) as Array<{ run: string }>;
  expect(old?.run).toEqual(expect.any(String));
  expect(next?.run).not.toBe(old?.run);
});

test('readNewestLimit marks only the newest Limit event read', async () => {
  const store = memoryStore();
  const inbox = await setup({ store });
  for (const at of [1, 2]) await store.run("INSERT INTO ext_inbox_events (kind, session_id, at, text) VALUES ('limit', NULL, ?, 'Limit reached')", [at]);
  await inbox.half.actions.readNewestLimit({});
  expect(await store.all('SELECT at, start_read FROM ext_inbox_events ORDER BY at')).toEqual([
    { at: 1, start_read: 0 },
    { at: 2, start_read: 1 },
  ]);
});

test('a Mute that a run before this one set ends with a muted change at its end time', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout'], shouldAdvanceTime: true });
  try {
    const store = memoryStore();
    await store.run("INSERT INTO ext_inbox_marks (name, value) VALUES ('mute_until', ?)", [Date.now() + 60_000]);
    const inbox = await setup({ store });
    inbox.changed.mockClear();
    await vi.advanceTimersByTimeAsync(62_000);
    expect(inbox.changed).toHaveBeenCalledWith('muted');
  } finally {
    vi.useRealTimers();
  }
});

test('an open wait that you have not seen alerts one more time after 10 minutes, and an answered one does not', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout'], shouldAdvanceTime: true });
  try {
    const inbox = await setup();
    await inbox.emit({ type: 'wait', sessionId: 's1', at: Date.now(), kind: 'permission', text: 'Bash: npm test' }, { type: 'wait', sessionId: 's2', at: Date.now(), kind: 'question', text: 'Which file?' });
    await inbox.emit({ type: 'wait-end', sessionId: 's2', at: Date.now(), outcome: 'Answered' });
    await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
    await vi.waitFor(async () => expect(((await inbox.half.data.alerts()) as unknown[]).length).toBe(3));
    const list = (await inbox.half.data.alerts()) as Array<{ sessionId: string; reminder: boolean }>;
    expect(list.map((alert) => [alert.sessionId, alert.reminder])).toEqual([
      ['s1', false],
      ['s2', false],
      ['s1', true],
    ]);
  } finally {
    vi.useRealTimers();
  }
});

test('the pick of a kind: Random takes the kind folder, else the top of the sound folder, else the built-in sounds; a named sound plays alone, and a missing one falls back to Random', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-sounds-'));
  try {
    const folder = path.join(base, 'sounds');
    const own = path.join(base, 'mine', 'chime.mp3');
    const shipped = path.join(base, 'shipped');
    for (const file of [path.join(folder, 'a.wav'), path.join(folder, 'b.mp3'), path.join(folder, 'notes.txt'), path.join(folder, 'error', 'oops.ogg'), own, path.join(shipped, 'message-1.wav'), path.join(shipped, 'message-2.wav')]) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, 'x');
    }
    fs.mkdirSync(path.join(folder, 'plan'));
    const builtIn = builtInSoundsIn(shipped);
    expect(builtIn.map((sound) => [sound.id, sound.name])).toEqual([
      ['message-1', 'Message 1'],
      ['message-2', 'Message 2'],
    ]);
    const shippedFiles = builtIn.map((sound) => sound.file);
    expect(soundsFor(folder, 'error', null, builtIn)).toEqual({ files: [path.join(folder, 'error', 'oops.ogg')], missing: false });
    expect(soundsFor(folder, 'plan', null, builtIn)).toEqual({ files: [path.join(folder, 'a.wav'), path.join(folder, 'b.mp3')], missing: false });
    expect(soundsFor(path.join(base, 'none'), 'plan', null, builtIn)).toEqual({ files: shippedFiles, missing: false });
    expect(soundsFor(folder, 'error', 'message-2', builtIn)).toEqual({ files: [path.join(shipped, 'message-2.wav')], missing: false });
    expect(soundsFor(folder, 'error', own, builtIn)).toEqual({ files: [own], missing: false });
    expect(soundsFor(folder, 'plan', path.join(base, 'mine', 'gone.wav'), builtIn)).toEqual({ files: [path.join(folder, 'a.wav'), path.join(folder, 'b.mp3')], missing: true });
    expect(soundsFor(path.join(base, 'none'), 'plan', 'message-9', builtIn)).toEqual({ files: shippedFiles, missing: true });
    const inbox = await setup({ claudeFolder: path.join(base, 'claude'), builtInSounds: shipped });
    expect(await inbox.half.actions.soundFiles({ folder: null, kind: 'limit' })).toEqual({ files: shippedFiles, missing: false });
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('Mute with no time mutes until you turn the sounds on and keeps it in the side store, so it survives a restart, and Open folder makes the subfolder of a kind', async () => {
  const store = memoryStore();
  const first = await setup({ store });
  expect(await first.half.data.muted()).toBeNull();
  const { until } = await first.half.actions.mute({ on: true });
  expect(until).toBe(muteForever);
  const again = await setup({ store });
  expect(await again.half.data.muted()).toBe(until);
  await again.half.actions.mute({ on: false });
  expect(await again.half.data.muted()).toBeNull();

  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-sounds-'));
  try {
    expect(await again.half.actions.openFolder({ folder, kind: 'plan' })).toEqual({ path: path.join(folder, 'plan') });
    expect(fs.statSync(path.join(folder, 'plan')).isDirectory()).toBe(true);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('the second end of one turn at the same moment, as the Engine reports it for a turn that a background task started, makes no second Alert', async () => {
  const inbox = await setup();
  const at = Date.now();
  await inbox.emit(
    { type: 'finished', sessionId: 's1', at, text: 'The report is back.', tasks: 0, start: 'handback' },
    { type: 'finished', sessionId: 's1', at, text: '', tasks: 2, start: 'handback' },
  );
  expect(((await inbox.half.data.alerts()) as Array<{ text: string }>).map((alert) => alert.text)).toEqual(['The report is back.']);
});

test('a Session in view counts as seen for an Alert only after an input in a Harness window in the last minute', async () => {
  let input = Date.now() - 2 * 60 * 1000;
  const states = new Map<string, SessionState>([['s1', { ...idle, viewing: true }]]);
  const inbox = await setup({ states, lastInput: () => input });
  await inbox.emit({ type: 'prompt', sessionId: 's1', at: Date.now(), text: 'Go.' }, { type: 'finished', sessionId: 's1', at: Date.now(), text: 'Done.', tasks: 0, start: 'prompt' });
  input = Date.now();
  await inbox.emit({ type: 'prompt', sessionId: 's1', at: Date.now(), text: 'Again.' }, { type: 'finished', sessionId: 's1', at: Date.now(), text: 'Done again.', tasks: 0, start: 'prompt' });
  expect(((await inbox.half.data.alerts()) as Array<{ text: string; seen: boolean }>).map((alert) => [alert.text, alert.seen])).toEqual([
    ['Done.', false],
    ['Done again.', true],
  ]);
});

test('a forecast makes one event for its Limit window also when the reset time moves by some milliseconds, and a start removes the extra events of an older build', async () => {
  const store = memoryStore();
  const resets = Math.ceil((Date.now() + 60 * 60 * 1000) / 60_000) * 60_000;
  const older = async (key: string): Promise<void> => store.run("INSERT INTO ext_inbox_events (kind, session_id, at, text, event_key) VALUES ('forecast', NULL, ?, 'Weekly limit', ?)", [Date.now() - 1000, key]);
  await older(`forecast:seven_day:${resets + 25}`);
  await older(`forecast:seven_day:${resets - 448}`);
  await older(`forecast:five_hour:${resets + 25}`);
  const inbox = await setup({ store });
  const forecast = { percentAtReset: 130, reachesAt: resets - 30 * 60 * 1000 };
  await inbox.reading({ limit: 'seven_day', name: 'Weekly limit', percent: 70, resetsAt: resets + 625, asOf: T, source: 'rate-limit-event', forecast });
  await inbox.reading({ limit: 'seven_day', name: 'Weekly limit', percent: 71, resetsAt: resets - 312, asOf: T, source: 'rate-limit-event', forecast });
  const rows = await store.all<{ event_key: string }>('SELECT event_key FROM ext_inbox_events ORDER BY id');
  expect(rows.map((row) => row.event_key)).toEqual([`forecast:seven_day:${resets}`, `forecast:five_hour:${resets}`]);
});

test('a row text has no Markdown marks, keeps a command as typed, shows the Prompt of a turn with no reply text, and names no old day as today', () => {
  const at = new Date(2026, 4, 11, 9).getTime();
  const later = new Date(2026, 4, 14, 9).getTime();
  expect(alertText('finished', '**Done.** See `a.ts`. · 1 task runs', at, 'Go.', at)).toBe('Done. See a.ts. · 1 task runs');
  expect(alertText('finished', 'Finished · 2 tasks run', at, '**Fix** the build', at)).toBe('Finished: Fix the build · 2 tasks run');
  expect(alertText('finished', '```', at, undefined, at)).toBe('Finished');
  expect(alertText('permission', 'Bash: rm **/a_b_c/*.log', at, undefined, at)).toBe('Bash: rm **/a_b_c/*.log');
  expect(alertText('error', '[ede_diagnostic] result_type=user stop_reason=null', at, undefined, at)).toBe('Claude Code stopped the Turn and gave no reason.');
  expect(alertText('limit', 'Weekly limit reached · resets today 14:05', at, undefined, at)).toBe('Weekly limit reached · resets today 14:05');
  expect(alertText('limit', 'Weekly limit reached · resets today 14:05', at, undefined, later)).toBe('Weekly limit reached · resets 14:05');
  expect(alertText('forecast', 'Weekly limit: at this pace you reach it tomorrow 02:20', at, undefined, later)).toBe('Weekly limit: at this pace you reach it 12 May 02:20');
});
