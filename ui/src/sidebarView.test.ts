import { expect, test } from 'vitest';
import type { ListedSession, SessionState } from '@harness/protocol/sessions';
import { compareSessions, filterByState, filterSessions, sortProjects, type SessionKeys } from './sidebarView.ts';

function session(sessionId: string, fields: Partial<ListedSession> = {}): ListedSession {
  return { sessionId, file: `${sessionId}.jsonl`, name: null, project: null, folder: null, worktree: null, origin: 'cli', device: null, created: null, lastActivity: null, length: 0, link: null, ...fields };
}

const ids = (sessions: readonly ListedSession[]): string[] => sessions.map((item) => item.sessionId);
const keys = (viewed: Record<string, number> = {}): SessionKeys => ({ activity: (item) => item.lastActivity, length: (item) => item.length, viewed: (item) => viewed[item.sessionId] ?? null });

test('Last activity sorts newest first or oldest first, and a tie keeps one fixed order by ID', () => {
  const sessions = [session('b', { lastActivity: 5 }), session('a', { lastActivity: 5 }), session('c', { lastActivity: 9 })];
  expect(ids([...sessions].sort(compareSessions({ by: 'activity', direction: 'desc' }, keys())))).toEqual(['c', 'a', 'b']);
  expect(ids([...sessions].sort(compareSessions({ by: 'activity', direction: 'asc' }, keys())))).toEqual(['a', 'b', 'c']);
});

test('Created puts a missing time last in both directions', () => {
  const sessions = [session('none'), session('old', { created: 1 }), session('new', { created: 2 })];
  expect(ids([...sessions].sort(compareSessions({ by: 'created', direction: 'desc' }, keys())))).toEqual(['new', 'old', 'none']);
  expect(ids([...sessions].sort(compareSessions({ by: 'created', direction: 'asc' }, keys())))).toEqual(['old', 'new', 'none']);
});

test('Name sorts A to Z with no regard to case, and a Session with no name sorts by its short ID', () => {
  const sessions = [session('b', { name: 'beta' }), session('a', { name: 'Alpha' }), session('c', { name: 'alpha two' }), session('0aa00000')];
  expect(ids([...sessions].sort(compareSessions({ by: 'name', direction: 'asc' }, keys())))).toEqual(['0aa00000', 'a', 'c', 'b']);
  expect(ids([...sessions].sort(compareSessions({ by: 'name', direction: 'desc' }, keys())))).toEqual(['b', 'c', 'a', '0aa00000']);
});

test('Length and Last viewed sort by their keys', () => {
  const sessions = [session('a', { length: 3 }), session('b', { length: 10 }), session('c', { length: 1 })];
  expect(ids([...sessions].sort(compareSessions({ by: 'length', direction: 'desc' }, keys())))).toEqual(['b', 'a', 'c']);
  expect(ids([...sessions].sort(compareSessions({ by: 'viewed', direction: 'desc' }, keys({ c: 9, a: 2 }))))).toEqual(['c', 'a', 'b']);
});

test('Projects sort by name, by their newest Session, or by the drag order, where a Project with no place goes last by name', () => {
  const groups = [
    { path: 'p/b', name: 'beta', newest: 9 },
    { path: 'p/a', name: 'Alpha', newest: 1 },
    { path: 'p/c', name: 'gamma', newest: 5 },
  ];
  expect(sortProjects(groups, 'name', {}).map((group) => group.name)).toEqual(['Alpha', 'beta', 'gamma']);
  expect(sortProjects(groups, 'activity', {}).map((group) => group.name)).toEqual(['beta', 'gamma', 'Alpha']);
  expect(sortProjects(groups, 'drag', { 'p/c': 0, 'p/b': 1 }).map((group) => group.name)).toEqual(['gamma', 'beta', 'Alpha']);
});

test('The filter keeps each Session of a Project whose name matches and the matching Sessions of other Projects, or only one side in its two other modes', () => {
  const app = { path: 'p/app', name: 'StringApp', folderGone: false };
  const tool = { path: 'p/tool', name: 'Tool', folderGone: false };
  const sessions = [session('a1', { name: 'Fix login', project: app }), session('t1', { name: 'Add STRINGa view', project: tool }), session('t2', { name: 'Other', project: tool }), session('n1', { name: 'Loose' })];
  expect(ids(filterSessions(sessions, 'stringa', 'both'))).toEqual(['a1', 't1']);
  expect(ids(filterSessions(sessions, 'stringa', 'projects'))).toEqual(['a1']);
  expect(ids(filterSessions(sessions, 'stringa', 'sessions'))).toEqual(['t1']);
  expect(ids(filterSessions(sessions, 'no proj', 'both'))).toEqual(['n1']);
  expect(ids(filterSessions(sessions, '  ', 'projects'))).toEqual(['a1', 't1', 't2', 'n1']);
});

test('The state filter keeps the active Sessions, the unread Sessions, or both, and always keeps the Session that it is told to keep', () => {
  const state = (fields: Partial<SessionState>): SessionState => ({ state: 'idle', needs: null, tasks: false, busy: false, turnEnd: null, unread: false, ...fields });
  const sessions = ['run', 'need', 'task', 'unread', 'idle', 'none'].map((id) => session(id));
  const states = { run: state({ state: 'running' }), need: state({ state: 'needs-you' }), task: state({ busy: true }), unread: state({ unread: true }), idle: state({}) };
  expect(ids(filterByState(sessions, states, false, false, null))).toEqual(['run', 'need', 'task', 'unread', 'idle', 'none']);
  expect(ids(filterByState(sessions, states, true, false, null))).toEqual(['run', 'need', 'task']);
  expect(ids(filterByState(sessions, states, false, true, null))).toEqual(['unread']);
  expect(ids(filterByState(sessions, states, true, true, null))).toEqual(['run', 'need', 'task', 'unread']);
  expect(ids(filterByState(sessions, states, false, true, 'idle'))).toEqual(['unread', 'idle']);
});
