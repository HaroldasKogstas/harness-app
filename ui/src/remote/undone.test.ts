import { expect, test } from 'vitest';
import type { ClientMessage } from '@harness/protocol';
import type { MarksView, SessionState } from '@harness/protocol/sessions';
import { createOutbox } from './outbox.ts';
import { goingNow, goingWith, marksWith, statesWith } from './undone.ts';

const none = { pinned: false, unimportant: false, archived: false };

const mark = (target: { session: string } | { project: string }, name: 'pinned' | 'unimportant' | 'archived' | 'muted', on: boolean): ClientMessage => ({ type: 'set-mark', target, mark: name, on });

test('a mark shows at once: a pin takes the last place and ends Unimportant, and each other mark stays', () => {
  const view: MarksView = { sessions: { a: { ...none, pinned: true, position: 4 }, b: { ...none, unimportant: true, muted: true } }, projects: { 'C:\\work\\demo': { pinned: false, unimportant: true } } };
  const next = marksWith(view, [mark({ session: 'b' }, 'pinned', true), mark({ session: 'c' }, 'archived', true), mark({ session: 'a' }, 'pinned', false), mark({ project: 'C:\\work\\demo' }, 'pinned', true)]);
  expect(next.sessions).toMatchObject({ a: { pinned: false }, b: { pinned: true, unimportant: false, muted: true, position: 5 }, c: { archived: true, pinned: false } });
  expect(next.projects['C:\\work\\demo']).toMatchObject({ pinned: true, unimportant: false });
  expect(marksWith(view, [])).toBe(view);
});

test('a read mark and Keep going show at once, and a Session that the window does not know gets no state', () => {
  const states = { a: { state: 'idle', needs: null, tasks: false, busy: false, turnEnd: 1, unread: true } } as Record<string, SessionState>;
  expect(statesWith(states, [{ type: 'session-seen', sessionId: 'a', action: 'read' }, { type: 'session-seen', sessionId: 'b', action: 'unread' }])).toEqual({ a: { ...states['a'], unread: false } });
  const going = { ...goingNow, next: 3 };
  expect(goingWith({ a: going }, [{ type: 'keep-going', sessionId: 'a', on: true }, { type: 'keep-going', sessionId: 'b', on: true }])).toEqual({ a: going, b: goingNow });
  expect(goingWith({ a: going }, [{ type: 'keep-going', sessionId: 'a', on: false }])).toEqual({});
});

test('a change shows until the PC has it', () => {
  const outbox = createOutbox('page');
  const pin = mark({ session: 'a' }, 'pinned', true);
  const empty = outbox.changes();
  const { held } = JSON.parse(outbox.pack(pin)) as { held: string };
  outbox.pack({ type: 'stop', sessionId: 'a' });
  expect(outbox.changes()).toEqual([pin]);
  expect(outbox.changes()).toBe(outbox.changes());
  outbox.got(held);
  expect(outbox.changes()).toEqual(empty);
});
