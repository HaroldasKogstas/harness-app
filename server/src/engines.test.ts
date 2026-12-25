import { expect, test } from 'vitest';
import { emptySession, type SessionEvent } from '@harness/protocol';
import { createEngines, idleStopMs } from './engines.ts';
import type { Session } from './session.ts';

type FakeSession = Session & { closed: boolean; setBusy(busy: boolean): void; setAsking(asking: boolean): void };

function fakeSession(id: string): FakeSession {
  let busy = false;
  let asking = false;
  const listeners = new Set<(event: SessionEvent) => void>();
  const session: FakeSession = {
    id,
    closed: false,
    setBusy(next) {
      busy = next;
    },
    setAsking(next) {
      asking = next;
    },
    view: () => emptySession,
    nextMode: () => undefined,
    send: () => true,
    queue: () => true,
    append() {},
    cancel() {},
    interrupt() {},
    async afterDialog() {},
    async contextDetail() {
      return null;
    },
    async mcp() {
      return null;
    },
    async mcpReconnect() {},
    async mcpToggle() {},
    tasks: () => null,
    async stopTask() {},
    async taskOutput() {
      return '';
    },
    answer: () => false,
    mode() {},
    change: async () => null,
    compactStart: () => null,
    usage: async () => null,
    busy: () => busy,
    asking: () => asking,
    hold: () => (busy ? 'turn' : null),
    untaken: () => [],
    takeUntaken: () => [],
    sending: () => [],
    generateTitle() {},
    rewindFiles: async () => ({ canRewind: true }),
    askSide: async () => null,
    remoteControl: async () => null,
    live: () => null,
    onLive: () => () => {},
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async close() {
      session.closed = true;
    },
  };
  return session;
}

function setup() {
  const made: Array<{ session: FakeSession; options: unknown }> = [];
  let next = 0;
  const engines = createEngines((options) => {
    const id = options.resume?.sessionId ?? options.attach?.sessionId ?? `new-${next++}`;
    const session = fakeSession(id);
    made.push({ session, options });
    return session;
  });
  const gone: string[] = [];
  engines.subscribe((sessionId, engine) => {
    if (engine === null) gone.push(sessionId);
  });
  return { engines, made, gone };
}

test('a resume makes one Engine for the Session with the stored launch options and grants, and a second resume gives the same Engine', () => {
  const { engines, made } = setup();
  const launch = { cwd: 'C:/work/demo', model: 'sonnet', effort: null, permissionMode: 'acceptEdits' as const, additionalDirectories: [], title: null };
  const first = engines.resume('s1', launch, ['Bash(git push:*)']);
  expect(engines.resume('s1', launch, [])).toBe(first);
  expect(made.map((item) => item.options)).toEqual([{ launch, resume: { sessionId: 's1', allowedTools: ['Bash(git push:*)'] } }]);
});

test('an idle Engine that no Tab shows stops after 15 minutes; a shown or busy Engine stays', () => {
  const { engines, made, gone } = setup();
  const launch = { cwd: 'C:/work/demo', model: null, effort: null, permissionMode: null, additionalDirectories: [], title: null };
  engines.resume('shown', launch, []);
  engines.resume('busy', launch, []);
  engines.resume('hidden', launch, []);
  const busy = made[1]?.session as FakeSession;
  busy.setBusy(true);
  const start = Date.now();
  engines.sweep(start + idleStopMs - 1000, new Set(['shown']));
  expect(gone).toEqual([]);
  engines.sweep(start + idleStopMs + 1000, new Set(['shown']));
  expect(gone).toEqual(['hidden']);
  expect(made[2]?.session.closed).toBe(true);
  expect(engines.get('hidden')).toBeUndefined();
  busy.setBusy(false);
  engines.sweep(start + idleStopMs + 2000, new Set(['shown']));
  expect(gone).toEqual(['hidden']);
  engines.sweep(start + 2 * idleStopMs + 3000, new Set(['shown']));
  expect(gone).toEqual(['hidden', 'busy']);
});

test('stop ends an Engine at once, and an Engine of an older version stops when it goes idle, also while a Tab shows it', () => {
  const { engines, made, gone } = setup();
  engines.attach('old', null);
  const old = made[0]?.session as FakeSession;
  old.setBusy(true);
  engines.retire('old');
  engines.sweep(Date.now(), new Set(['old']));
  expect(gone).toEqual([]);
  old.setBusy(false);
  engines.sweep(Date.now(), new Set(['old']));
  expect(gone).toEqual(['old']);
  const fresh = engines.start();
  void engines.stop(fresh.id);
  expect(gone).toEqual(['old', fresh.id]);
});

test('the 15 idle minutes count from the time that the last Tab showed the Session', () => {
  const { engines, gone } = setup();
  const launch = { cwd: 'C:/work/demo', model: null, effort: null, permissionMode: null, additionalDirectories: [], title: null };
  engines.resume('long', launch, []);
  const start = Date.now();
  engines.sweep(start + 2 * 60 * 60_000, new Set(['long']));

  engines.sweep(start + 2 * 60 * 60_000 + 60_000, new Set());
  expect(gone).toEqual([]);
  engines.sweep(start + 2 * 60 * 60_000 + idleStopMs + 1000, new Set());
  expect(gone).toEqual(['long']);
});

test('a retire mark has a reason, and taking one reason away keeps the mark of another reason', () => {
  const { engines } = setup();
  engines.attach('window', null);
  engines.attach('both', null);
  engines.retire('window', 'compact');
  engines.unretire('window', 'compact');
  engines.retire('both');
  engines.retire('both', 'compact');
  engines.unretire('both', 'compact');

  expect(engines.sweep(Date.now(), new Set())).toEqual(['both']);
});

test('the sweep gives the idle Engines of an older version that it stopped, so they restart at once', () => {
  const { engines } = setup();
  engines.attach('old', null);
  engines.attach('new', null);
  engines.retire('old');

  expect(engines.sweep(Date.now(), new Set())).toEqual(['old']);
  expect(engines.sweep(Date.now(), new Set())).toEqual([]);
});

test('a Session that a Limit wait holds stays, also after 15 idle minutes with no Tab', () => {
  const { engines, gone } = setup();
  engines.attach('waits', null);
  engines.hold('waits', true);

  engines.sweep(Date.now() + idleStopMs + 1000, new Set());
  expect(gone).toEqual([]);
  engines.hold('waits', false);
  engines.sweep(Date.now() + 3 * idleStopMs, new Set());
  expect(gone).toEqual(['waits']);
});

test('a Session that a Limit wait holds keeps the hold when a retire mark starts its Engine again, so its Engine is there at the reset', () => {
  const { engines, gone } = setup();
  const launch = { cwd: 'C:/work/demo', model: null, effort: null, permissionMode: null, additionalDirectories: [], title: null };
  engines.attach('waits', null);
  engines.hold('waits', true);
  engines.retire('waits', 'compact');
  const now = Date.now();

  expect(engines.sweep(now, new Set())).toEqual(['waits']);
  engines.resume('waits', launch, []);
  engines.sweep(now + idleStopMs + 1000, new Set());
  expect(gone).toEqual(['waits']);
  expect(engines.get('waits')).toBeDefined();
  engines.hold('waits', false);
  engines.sweep(now + 3 * idleStopMs, new Set());
  expect(gone).toEqual(['waits', 'waits']);
});

test('a side question in flight keeps the Engine through the sweep, for a retire mark of an update or of the Auto-compact window and for the idle stop', () => {
  const { engines, made, gone } = setup();
  engines.attach('update', null);
  engines.attach('compact', null);
  engines.attach('idle', null);
  for (const item of made) item.session.setAsking(true);
  engines.retire('update');
  engines.retire('compact', 'compact');
  const now = Date.now();

  expect(engines.sweep(now + idleStopMs + 1000, new Set())).toEqual([]);
  expect(gone).toEqual([]);
  for (const item of made) item.session.setAsking(false);
  expect(engines.sweep(now + 3 * idleStopMs, new Set())).toEqual(['update', 'compact']);
  expect(gone).toEqual(['update', 'compact', 'idle']);
});
