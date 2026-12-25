import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ClientMessage, ServerMessage } from '@harness/protocol';
import type { DevicesView, DeviceView, PeerSession } from '@harness/protocol/devices';
import { createPeerCommands, withWishes, type Wish } from './peerCommands.ts';
import { olderDevices, peerPart, withPeers } from './sidebar.ts';
import type { DevicesState } from './state.ts';

const laptop = '0b000000-0000-4000-8000-0000000000aa';
const key = (id: string): string => `peer:${laptop}:${id}`;
const session = (sessionId: string, given: Partial<PeerSession> = {}): PeerSession => ({ sessionId, name: sessionId, project: { path: 'D:\\code\\demo', name: 'demo' }, folder: 'D:\\code\\demo', created: 1, lastActivity: 5, origin: 'cli', length: 1, marks: {}, ...given });
const stateOf = (sessions: PeerSession[]): DevicesState => ({
  view: { self: { deviceId: 'desk', name: 'desk-pc', icon: 'tower', color: '#5b8def', kind: 'pc', origin: null }, devices: [{ deviceId: laptop, name: 'travel-laptop', icon: 'laptop', color: '#5b8def', kind: 'pc', state: 'trusted', online: true } as DeviceView] } as DevicesView,
  peers: { [laptop]: { type: 'peer-sessions', device: laptop, online: true, sessions, states: {} } },
  remote: null,
});

function start(first: DevicesState) {
  const log = { sent: [] as ClientMessage[], delivered: [] as ServerMessage[], told: [] as Array<[string | null, string]>, opened: [] as unknown[] };
  let state = first;
  let wishes: readonly Wish[] = [];
  const commands = createPeerCommands({
    post: (message) => log.sent.push(message),
    deliver: (message) => log.delivered.push(message),
    tell: (id, text) => log.told.push([id, text]),
    forked: (...given) => log.opened.push(given),
    unity: () => {},
    nextId: () => 7,
    nameOf: () => 'travel-laptop',
    warm: () => ({ until: 1, minutes: 1, next: null, cacheAt: null, blocked: null }),
    changed: (next) => (wishes = next),
  });
  const see = (sessions: PeerSession[]): void => {
    state = stateOf(sessions);
    commands.settle(state);
  };
  commands.settle(state);
  return { ...log, commands, see, shown: () => peerPart(withWishes(state, wishes), 'all', new Map(), olderDevices(state)), answer: (message: ServerMessage) => commands.receive({ type: 'peer-message', device: laptop, message }) };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

test('a new name shows at once, and goes back with the reason when the home PC refuses it or its channel fails', () => {
  const app = start(stateOf([session('s1')]));
  const names = (): unknown[] => app.shown().sessions.map((item) => item.name);
  app.commands.take({ type: 'session-rename', sessionId: key('s1'), name: 'Fix the build' });
  expect(app.sent).toEqual([{ type: 'peer-send', device: laptop, message: { type: 'session-rename', sessionId: 's1', name: 'Fix the build' } }]);
  expect(names()).toEqual(['Fix the build']);
  app.answer({ type: 'session-rename-result', sessionId: 's1', error: 'The Claude app has this Session open' });
  expect(names()).toEqual(['s1']);
  expect(app.delivered).toEqual([{ type: 'session-rename-result', sessionId: key('s1'), error: 'The Claude app has this Session open' }]);

  app.commands.take({ type: 'set-mark', target: { session: key('s1') }, mark: 'pinned', on: true });
  expect(app.shown().marks[key('s1')]?.pinned).toBe(true);
  app.commands.receive({ type: 'peer-channel', device: laptop, state: 'failed', error: 'travel-laptop is offline' });
  expect(app.shown().marks[key('s1')]).toBeUndefined();
  expect(app.told).toEqual([[key('s1'), 'travel-laptop is offline']]);

  app.commands.take({ type: 'session-rename', sessionId: key('s1'), name: 'Kept' });
  app.answer({ type: 'session-rename-result', sessionId: 's1', error: null });
  app.see([session('s1', { name: 'Kept' })]);
  app.see([session('s1', { name: 'Renamed there' })]);
  expect(names()).toEqual(['Renamed there']);
});

test('a mark that the home PC never confirms goes back after 30 seconds, and stays in this window when an older Harness cannot confirm it', () => {
  const pin: ClientMessage = { type: 'set-mark', target: { session: key('s1') }, mark: 'pinned', on: true };
  const now = start(stateOf([session('s1')]));
  now.commands.take(pin);
  vi.advanceTimersByTime(31_000);
  expect(now.shown().marks).toEqual({});
  expect(now.told).toEqual([[key('s1'), 'travel-laptop gave no answer. The command can still run there when it answers again.']]);

  const { marks: _marks, ...plain } = session('s1');
  const older = start(stateOf([plain]));
  older.commands.take(pin);
  vi.advanceTimersByTime(31_000);
  expect(older.shown().marks[key('s1')]?.pinned).toBe(true);
  expect(older.told).toEqual([]);
  expect(older.shown().devices?.of(key('s1'))?.older).toBe(true);
});

test('a read mark shows at once, stays until the home PC says the same, and says nothing when no answer comes', () => {
  const state = (unread: boolean): DevicesState => {
    const first = stateOf([session('s1')]);
    return { ...first, peers: { [laptop]: { ...first.peers[laptop]!, states: { s1: { state: 'idle', needs: null, tasks: false, busy: false, turnEnd: 1, unread } } } } };
  };
  const app = start(state(true));
  const unread = (): unknown => app.shown().states[key('s1')]?.unread;
  app.commands.take({ type: 'session-seen', sessionId: key('s1'), action: 'read' });
  expect(unread()).toBe(false);
  app.commands.take({ type: 'session-seen', sessionId: key('s1'), action: 'unread' });
  expect(unread()).toBe(true);
  app.commands.take({ type: 'session-seen', sessionId: key('s1'), action: 'read' });
  vi.advanceTimersByTime(31_000);
  expect(unread()).toBe(true);
  expect(app.told).toEqual([]);
});

test('a mark stays through a break of the line: it goes out again until the home PC has it, and after 30 seconds it goes back with the reason', () => {
  const pin: ClientMessage = { type: 'set-mark', target: { session: key('s1') }, mark: 'pinned', on: true };
  const lost: ServerMessage = { type: 'peer-channel', device: laptop, state: 'failed', error: 'travel-laptop does not answer.', lost: true };
  const app = start(stateOf([session('s1')]));
  const pinned = (): unknown => app.shown().marks[key('s1')]?.pinned;
  app.commands.take(pin);
  app.commands.receive(lost);
  expect(pinned()).toBe(true);
  vi.advanceTimersByTime(600);
  app.commands.receive(lost);
  vi.advanceTimersByTime(1_100);
  expect(app.sent).toHaveLength(3);
  app.see([session('s1', { marks: { pinned: true } })]);
  vi.advanceTimersByTime(60_000);
  expect(app.sent).toHaveLength(3);
  expect(app.told).toEqual([]);

  const off = start(stateOf([session('s1')]));
  off.commands.take(pin);
  off.commands.take({ type: 'fork', id: 3, source: key('s1'), start: { kind: 'end' }, tab: 'here' });
  off.commands.receive(lost);
  expect(off.told).toEqual([[key('s1'), 'travel-laptop does not answer.']]);
  for (let round = 0; round < 40; round += 1) {
    vi.advanceTimersByTime(1_000);
    off.commands.receive(lost);
  }
  expect(off.shown().marks).toEqual({});
  expect(off.told).toHaveLength(2);
  expect(off.sent.length).toBeLessThan(12);
});

test('a deleted Session leaves the list at once, a Fork answer opens the new Session, and only a command to this PC stays here', async () => {
  const app = start(stateOf([session('s1'), session('s2')]));
  app.commands.take({ type: 'delete-run', id: 3, sessionIds: [key('s1')] });
  app.answer({ type: 'delete-result', id: 3, result: { moved: ['s1'], kept: [], size: 9 } });
  expect(app.shown().sessions.map((item) => item.sessionId)).toEqual([key('s2')]);
  expect(app.delivered).toEqual([{ type: 'delete-result', id: 3, result: { moved: [key('s1')], kept: [], size: 9 } }]);
  const forked = app.commands.run({ type: 'fork', source: key('s2'), start: { kind: 'end' }, tab: 'new' });
  expect(app.sent.at(-1)).toEqual({ type: 'peer-send', device: laptop, message: { type: 'fork', id: 7, source: 's2', start: { kind: 'end' }, tab: 'new' } });
  app.answer({ type: 'fork-result', id: 7, sessionId: 's3', error: null });
  expect(await forked).toBeNull();
  expect(app.opened).toEqual([[laptop, 's3', { type: 'fork', id: 7, source: 's2', start: { kind: 'end' }, tab: 'new' }]]);
  expect(app.commands.take({ type: 'keep-going', sessionId: 's9', on: true })).toBe(false);
  expect(app.commands.take({ type: 'pin-order', sessions: ['s9', key('s2')] })).toBe(false);
});

test('the marks, the switches, and the Fork link of a Session of another PC come into the lists of this PC, and a pin keeps the place that this PC gave it', () => {
  const going = { next: null, limit: null, blocked: null };
  const part = peerPart(stateOf([session('s1', { marks: { pinned: true }, keepGoing: going }), session('s2', { marks: { archived: true }, link: { kind: 'fork', source: 's1', forkPoint: null } })]), 'all');
  const own = { sessions: new Map(), states: {}, marks: { sessions: { mine: { pinned: true, unimportant: false, archived: false, position: 0 }, [key('s1')]: { pinned: false, unimportant: false, archived: false, position: 1 } }, projects: {} }, keepGoing: {}, keepWarm: {}, admin: {} };
  const known = withPeers(own, part);
  expect(known.marks.sessions[key('s1')]).toEqual({ pinned: true, unimportant: false, archived: false, position: 1 });
  expect(known.marks.sessions[key('s2')]?.archived).toBe(true);
  expect(known.keepGoing[key('s1')]).toEqual(going);
  expect(known.sessions.get(key('s2'))?.link).toEqual({ kind: 'fork', source: key('s1'), forkPoint: null });
});
