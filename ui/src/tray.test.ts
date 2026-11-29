import { expect, test } from 'vitest';
import type { ListedSession, SessionState } from '@harness/protocol/sessions';
import { trayState } from './tray.ts';

const listed = (sessionId: string, name: string | null): ListedSession => ({ sessionId, file: `${sessionId}.jsonl`, name, project: null, folder: null, worktree: null, origin: 'cli', device: null, created: null, lastActivity: null, length: 1, link: null });
const state = (kind: SessionState['state']): SessionState => ({ state: kind, needs: kind === 'needs-you' ? { kind: 'permission', detail: null } : null, tasks: false, busy: kind === 'running', turnEnd: null });

test('a Session whose turn ended while its background tasks run counts as running, and one that needs you counts only as needing you', () => {
  const tasks: SessionState = { state: 'idle', needs: null, tasks: true, busy: true, turnEnd: 1 };
  const waiting: SessionState = { ...state('needs-you'), tasks: true, busy: true };
  expect(trayState([listed('a', 'A'), listed('b', 'B'), listed('c', 'C')], { a: tasks, b: waiting, c: state('idle') }, new Map())).toEqual({ running: 1, needs: 1, needing: [{ sessionId: 'b', name: 'B' }] });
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
