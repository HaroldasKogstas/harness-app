import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { StatementSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { SessionState, SessionStateEvent, TranscriptEvent } from '@harness/extension-api';
import type { TabsState } from '@harness/protocol/tabs';
import type { AppFacts } from '../app-data/app-records.ts';
import { migrations } from '../migrations.ts';
import { moveSessionRows, openSideStore, type SideStore } from '../side-store.ts';
import { openSeen, type Seen } from './seen.ts';
import type { CoreSessionStates } from './session-states.ts';

const idle: SessionState = { state: 'idle', needs: null, tasks: false, busy: false, turnEnd: null };
const minute = 60_000;

let tmp: string;
let store: SideStore;
let clock: number;
let raw: Map<string, SessionState>;
let rawListeners: Set<(event: SessionStateEvent) => void>;
let lineListeners: Set<(event: TranscriptEvent) => void>;
let facts: Map<string, AppFacts>;
let appListeners: Set<(sessionIds: ReadonlySet<string>) => void>;
let tabs: TabsState;
let tabListeners: Set<(state: TabsState) => void>;
let listed: string[];
let seen: Seen;
let events: SessionStateEvent[];
const win = {};
const phoneWindow = 'remote:pocket-phone:main';

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-seen-'));
  store = openSideStore(tmp, migrations);
  clock = Date.UTC(2026, 10, 7, 12);
  raw = new Map();
  rawListeners = new Set();
  lineListeners = new Set();
  facts = new Map();
  appListeners = new Set();
  tabs = { tabs: [{ id: 't1', sessionId: null, page: null }], active: 't1', closed: [] };
  tabListeners = new Set();
  listed = [];
  events = [];
});

afterEach(() => {
  seen.close();
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
});

const rawStates = (): CoreSessionStates => ({
  ready: Promise.resolve(),
  state: (sessionId) => raw.get(sessionId) ?? idle,
  all: () => Object.fromEntries(raw),
  subscribe(listener) {
    rawListeners.add(listener);
    return () => rawListeners.delete(listener);
  },
  harness: () => {
    throw new Error('not used');
  },
  subscribeEvents: () => () => {},
  recheck: () => {},
  close: () => {},
});

async function open(): Promise<void> {
  seen?.close();
  seen = openSeen({
    db: store.db,
    states: rawStates(),
    phoneWindow: (window) => window === phoneWindow,
    now: () => clock,
    sessions: { ready: Promise.resolve(), list: () => listed.map((sessionId) => ({ sessionId })) },
    transcripts: {
      subscribe(listener) {
        lineListeners.add(listener);
        return () => lineListeners.delete(listener);
      },
    },
    appRecords: {
      facts: (sessionId) => facts.get(sessionId) ?? null,
      subscribe(listener) {
        appListeners.add(listener);
        return () => appListeners.delete(listener);
      },
    },
    tabs: {
      state: () => tabs,
      subscribe(listener) {
        tabListeners.add(listener);
        return () => tabListeners.delete(listener);
      },
    },
  });
  seen.subscribe((event) => events.push(event));
  await seen.ready;
}

function setRaw(sessionId: string, change: Partial<SessionState>): void {
  const state = { ...(raw.get(sessionId) ?? idle), ...change };
  raw.set(sessionId, state);
  for (const listener of rawListeners) listener({ type: 'session-state', sessionId, state });
}

function finish(sessionId: string): void {
  setRaw(sessionId, { state: 'idle', turnEnd: clock });
  for (const listener of rawListeners) listener({ type: 'turn-finished', sessionId, at: clock });
}

function show(sessionId: string | null, page: string | null = null): void {
  tabs = { ...tabs, tabs: [{ id: 't1', sessionId, page: page === null ? null : { id: page } }] };
  for (const listener of tabListeners) listener(tabs);
}

function prompt(sessionId: string, at: number): void {
  const event = {
    type: 'lines',
    file: { kind: 'transcript', sessionId, path: `${sessionId}.jsonl` },
    from: 0,
    to: 10,
    lines: [{ uuid: 'p', parent: null, type: 'user', kind: 'prompt', timestamp: new Date(at).toISOString() }],
    customTitles: [],
    aiTitles: [],
    queue: [],
  } as unknown as TranscriptEvent;
  for (const listener of lineListeners) listener(event);
}

const unread = (sessionId: string): boolean => seen.state(sessionId).unread === true;

test('at the first start, each Session found is seen at that time, and a Session that ends a turn later with no look is Unread', async () => {
  raw.set('a', { ...idle, turnEnd: clock - 10 * minute });
  listed = ['a'];
  await open();
  expect(unread('a')).toBe(false);

  clock += minute;
  finish('b');
  expect(unread('b')).toBe(true);
  expect(events.filter((event) => event.type === 'session-state').at(-1)).toMatchObject({ sessionId: 'b', state: { unread: true } });

  raw.set('c', { ...idle, turnEnd: clock });
  listed = ['a', 'b', 'c'];
  await open();
  expect(unread('c')).toBe(true);
});

test('an older Session that comes to this PC after the first start is not Unread, because its turn ended before the first start', async () => {
  await open();
  const start = clock;
  clock += minute;
  setRaw('copied', { turnEnd: start - 7 * 24 * 60 * minute });
  expect(seen.state('copied').unread).toBe(false);
  finish('copied');
  expect(seen.state('copied').unread).toBe(true);
});

test('a Session is seen only while the active Tab shows it, with no page in front, in a focused window', async () => {
  await open();
  show('a');
  seen.view(win, { focused: false, away: false });
  finish('a');
  expect(unread('a')).toBe(true);

  seen.view(win, { focused: true, away: false });
  expect(unread('a')).toBe(false);

  show('a', 'settings');
  clock += minute;
  finish('a');
  expect(unread('a')).toBe(true);

  show('a');
  expect(unread('a')).toBe(false);
  expect(seen.state('a')).toMatchObject({ viewing: true });
  clock += minute;
  finish('a');
  show(null);
  expect(unread('a')).toBe(false);
  expect(seen.state('a')).toMatchObject({ lastViewed: clock, seenAt: clock, viewing: false });
});

test('with Tab groups, the active Tab of each group counts as shown, so a Session in a group out of focus does not turn Unread', async () => {
  await open();
  seen.view(win, { focused: true, away: false });
  tabs = {
    tabs: [
      { id: 't1', sessionId: 'a', page: null },
      { id: 't2', sessionId: 'b', page: null },
      { id: 't3', sessionId: 'c', page: null },
    ],
    active: 't1',
    closed: [],
    layout: { kind: 'split', id: 's', dir: 'row', ratio: 0.5, first: { kind: 'group', id: 'g1', tabs: ['t1'], active: 't1' }, second: { kind: 'group', id: 'g2', tabs: ['t2', 't3'], active: 't2' } },
  };
  for (const listener of tabListeners) listener(tabs);
  clock += minute;
  finish('a');
  finish('b');
  finish('c');
  expect([unread('a'), unread('b'), unread('c')]).toEqual([false, false, true]);
  expect(seen.state('b')).toMatchObject({ viewing: true });
});

test('a look needs an input on a PC, but on a phone the Session on its screen is enough', async () => {
  await open();
  const start = clock;
  show('s1');
  seen.view(win, { focused: true, away: false, input: start });
  expect(seen.viewers('s1')).toEqual(['main']);
  clock += minute;
  finish('s1');
  expect(unread('s1')).toBe(false);
  expect(seen.lookedAt('s1')).toBe(start);
  seen.view(win, { focused: true, away: true, input: start });
  expect(seen.viewers('s1')).toEqual([]);
  expect(seen.lookedAt('s1')).toBe(start);
  clock += minute;
  const phone = {};
  seen.view(phone, { focused: true, away: false, window: phoneWindow, input: 0 });
  expect(seen.viewers('s1')).toEqual([phoneWindow]);
  expect(seen.lookedAt('s1')).toBe(clock);
  const looked = clock;
  clock += minute;
  seen.view(phone, { focused: false, away: false, window: phoneWindow, input: 0 });
  expect(seen.viewers('s1')).toEqual([]);
  expect(seen.lookedAt('s1')).toBe(looked);
  await open();
  expect(seen.lookedAt('s1')).toBe(clock);
});

test('a turn that ends while you are away leaves the Session Unread, also when its Tab shows, until you come back', async () => {
  await open();
  show('a');
  seen.view(win, { focused: true, away: false });
  const changes: boolean[] = [];
  seen.subscribeAway((away) => changes.push(away));

  clock += minute;
  seen.view(win, { focused: true, away: true });
  expect(seen.away()).toBe(true);
  clock += minute;
  finish('a');
  expect(unread('a')).toBe(true);

  clock += minute;
  seen.view(win, { focused: true, away: false });
  expect(unread('a')).toBe(false);
  expect(changes).toEqual([true, false]);
});

test('a later lastFocusedAt of the app record and a new Prompt from a CLI clear Unread', async () => {
  await open();
  finish('a');
  finish('b');
  expect([unread('a'), unread('b')]).toEqual([true, true]);

  facts.set('a', { lastFocusedAt: clock + 1000, lastTurnEdgeAt: null, link: null, priorCliSessionIds: [], rewindEdges: [] });
  for (const listener of appListeners) listener(new Set(['a']));
  expect(unread('a')).toBe(false);

  prompt('b', clock + 2000);
  expect(unread('b')).toBe(false);
});

test('Mark as unread holds until you see the Session again, and Mark as read clears it', async () => {
  await open();
  show('a');
  seen.view(win, { focused: true, away: false });
  seen.mark('a', 'unread');
  expect(unread('a')).toBe(true);

  show(null);
  show('a');
  expect(unread('a')).toBe(false);

  seen.mark('b', 'unread');
  expect(unread('b')).toBe(true);
  seen.mark('b', 'read');
  expect(unread('b')).toBe(false);

  seen.mark('c', 'unread');
  prompt('c', clock + 1000);
  expect(unread('c')).toBe(false);
});

test('the undo of a mark gives the Session its state of before: the time of the last look, an error that needs you, and the mark as unread; a look after the mark wins', async () => {
  await open();
  const look = clock;
  seen.mark('a', 'read');
  clock += 5 * minute;
  setRaw('a', { state: 'needs-you', needs: { kind: 'error', detail: null }, turnEnd: clock });
  const before = seen.state('a');
  expect(before).toMatchObject({ state: 'needs-you', unread: true, seenAt: look });

  clock += minute;
  const undo = seen.mark('a', 'read');
  expect(seen.state('a')).toMatchObject({ state: 'idle', completed: true, unread: false, seenAt: clock });
  seen.reload();
  undo();
  expect(seen.state('a')).toEqual(before);

  seen.mark('b', 'unread');
  seen.mark('b', 'read')();
  expect(unread('b')).toBe(true);

  const late = seen.mark('a', 'read');
  clock += minute;
  show('a');
  seen.view(win, { focused: true, away: false });
  const after = seen.state('a');
  late();
  expect(seen.state('a')).toEqual(after);

  const turn = seen.mark('c', 'completed');
  setRaw('c', { state: 'running', needs: null });
  setRaw('c', { state: 'needs-you', needs: { kind: 'question', detail: null } });
  turn();
  expect(seen.state('c')).toMatchObject({ state: 'needs-you', completed: false });
});

test('Mark as completed clears Needs you until the Session needs you again, and the side store keeps it', async () => {
  await open();
  setRaw('a', { state: 'needs-you', needs: { kind: 'cut-off', detail: null } });
  seen.mark('a', 'completed');
  expect(seen.state('a')).toMatchObject({ state: 'idle', needs: null, completed: true, unread: false });

  await open();
  expect(seen.state('a')).toMatchObject({ state: 'idle', completed: true });

  setRaw('a', { state: 'running', needs: null });
  setRaw('a', { state: 'needs-you', needs: { kind: 'permission', detail: null } });
  expect(seen.state('a')).toMatchObject({ state: 'needs-you', completed: false });
});

test('the seen rule keeps its marks in memory: state and all read no SQL, and a reload takes the rows that a rewind moved in the side store', async () => {
  raw.set('a', { ...idle, turnEnd: clock + minute });
  raw.set('b', { ...idle, turnEnd: clock + minute });
  await open();
  clock += 2 * minute;
  seen.mark('a', 'read');
  const gets = vi.spyOn(StatementSync.prototype, 'get');
  const alls = vi.spyOn(StatementSync.prototype, 'all');
  try {
    for (let index = 0; index < 1000; index++) {
      seen.state('a');
      seen.all();
    }
    expect(gets.mock.calls.length + alls.mock.calls.length).toBe(0);
  } finally {
    gets.mockRestore();
    alls.mockRestore();
  }
  expect([unread('a'), unread('b')]).toEqual([false, true]);

  moveSessionRows(store.db, [{ from: 'a', to: 'b' }]);
  seen.reload();
  expect([unread('a'), unread('b')]).toEqual([true, false]);
});

test('Mark as completed does nothing while the Session does not need you', async () => {
  await open();
  seen.mark('a', 'completed');
  setRaw('a', { state: 'needs-you', needs: { kind: 'error', detail: null } });
  expect(seen.state('a')).toMatchObject({ state: 'needs-you', completed: false });
});

test('an error or a cut-off that you saw stops to need you when you leave the Session, and Mark as read clears it; a wait stays, and a new error needs you again', async () => {
  await open();
  seen.view(win, { focused: true, away: false });
  setRaw('a', { state: 'needs-you', needs: { kind: 'error', detail: null }, turnEnd: clock });
  show('a');
  expect(seen.state('a')).toMatchObject({ state: 'needs-you' });
  seen.view(win, { focused: true, away: true });
  expect(seen.state('a')).toMatchObject({ state: 'needs-you' });
  seen.view(win, { focused: true, away: false });
  show(null);
  expect(seen.state('a')).toMatchObject({ state: 'idle', needs: null, completed: true });

  setRaw('a', { state: 'running', needs: null });
  setRaw('a', { state: 'needs-you', needs: { kind: 'cut-off', detail: null } });
  expect(seen.state('a')).toMatchObject({ state: 'needs-you', completed: false });
  seen.mark('a', 'read');
  expect(seen.state('a')).toMatchObject({ state: 'idle', completed: true, unread: false });

  setRaw('b', { state: 'needs-you', needs: { kind: 'permission', detail: null } });
  show('b');
  show(null);
  seen.mark('b', 'read');
  expect(seen.state('b')).toMatchObject({ state: 'needs-you', completed: false, unread: false });
});
