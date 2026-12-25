import { expect, test } from 'vitest';
import type { ListedSession, SessionState } from '@harness/protocol/sessions';
import { nextWaiting, trayState, waitingSessions } from './tray.ts';

const listed = (sessionId: string, name: string | null): ListedSession => ({ sessionId, file: `${sessionId}.jsonl`, name, project: null, folder: null, worktree: null, origin: 'cli', device: null, created: null, lastActivity: null, length: 1, link: null });
const state = (kind: SessionState['state']): SessionState => ({ state: kind, needs: kind === 'needs-you' ? { kind: 'permission', detail: null } : null, tasks: false, busy: kind === 'running', turnEnd: null });

test('a Session whose turn ended while its background tasks run counts as running, and one that needs you counts only as needing you', () => {
  const tasks: SessionState = { state: 'idle', needs: null, tasks: true, busy: true, turnEnd: 1 };
  const waiting: SessionState = { ...state('needs-you'), tasks: true, busy: true };
  expect(trayState([listed('a', 'A'), listed('b', 'B'), listed('c', 'C')], { a: tasks, b: waiting, c: state('idle') }, new Map())).toEqual({ running: 1, needs: 1, needing: [{ sessionId: 'b', name: 'B' }] });
});

test('a muted Session that needs you is not in the count and not in the list of the tray', () => {
  const sessions = [listed('a', 'A'), listed('b', 'B')];
  const states = { a: state('needs-you'), b: state('needs-you') };
  expect(trayState(sessions, states, new Map(), { a: { pinned: false, unimportant: false, archived: false, muted: true } })).toMatchObject({ needs: 1, needing: [{ sessionId: 'b', name: 'B' }] });
});

test('the next Session that needs you comes after the one in front, the longest wait first, and after the last one the first comes again', () => {
  const sessions = [{ ...listed('a', 'A'), lastActivity: 30 }, { ...listed('b', 'B'), lastActivity: 10 }, { ...listed('c', 'C'), lastActivity: 99 }, listed('d', 'D')];
  const states = { a: state('needs-you'), b: state('needs-you'), c: state('needs-you'), d: state('idle') };
  const pageStart = new Map([['a', 50], ['b', 50], ['c', 50]]);
  const waiting = waitingSessions(sessions, states, pageStart);

  expect(waiting.map((session) => session.sessionId)).toEqual(['b', 'a', 'c']);
  expect([null, 'd', 'b', 'a', 'c'].map((front) => nextWaiting(waiting, front))).toEqual(['b', 'b', 'a', 'c', 'b']);
  expect(nextWaiting([], 'a')).toBeUndefined();
});

test('the tray state counts the running Sessions and the Sessions that need you, and lists up to 5 that need you, the longest wait first', () => {
  const sessions = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id) => listed(id, id === 'h' ? null : `Session ${id}`));
  const states = { a: state('running'), b: state('needs-you'), c: state('needs-you'), d: state('needs-you'), e: state('needs-you'), f: state('needs-you'), g: state('needs-you'), h: state('idle'), gone: state('running') };
  const since = new Map([['b', 6], ['c', 1], ['d', 5], ['e', 2], ['f', 4], ['g', 3]]);
  expect(trayState(sessions, states, since)).toEqual({
    running: 1,
    needs: 6,
    needing: [
      { sessionId: 'c', name: 'Session c' },
      { sessionId: 'e', name: 'Session e' },
      { sessionId: 'g', name: 'Session g' },
      { sessionId: 'f', name: 'Session f' },
      { sessionId: 'd', name: 'Session d' },
    ],
  });
});
