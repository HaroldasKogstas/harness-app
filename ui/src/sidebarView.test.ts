import { expect, test } from 'vitest';
import type { ListedSession, SessionState } from '@harness/protocol/sessions';
import { compareSessions, deviceSections, dropOrder, filterByState, filterSessions, foldAll, projectSections, sortProjects, stepOrder, type SessionKeys } from './sidebarView.ts';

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

test('Ungrouped pinned Projects come first, then each group in its order with its Projects in their order, then the rest with the unimportant ones last', () => {
  const project = (name: string, newest: number) => ({ path: `C:/work/${name}`, name, newest });
  const projects = [project('demo-game', 6), project('demo-tool', 5), project('demo-app', 4), project('demo-web', 3), project('demo-old', 2), project('demo-docs', 1), project('demo-lost', 0)];
  const views = {
    'C:/work/demo-game': { collapsed: false, more: false, group: 'games', position: 1 },
    'C:/work/demo-app': { collapsed: false, more: false, group: 'games', position: 0 },
    'C:/work/demo-web': { collapsed: false, more: false, group: 'tools' },
    'C:/work/demo-lost': { collapsed: false, more: false, group: 'gone' },
  };
  const groups = [
    { id: 'tools', name: 'Tools', folded: false },
    { id: 'games', name: 'Games', folded: true },
    { id: 'empty', name: 'Empty', folded: false },
  ];
  const marks = { 'C:/work/demo-game': { pinned: true, unimportant: false }, 'C:/work/demo-docs': { pinned: true, unimportant: false }, 'C:/work/demo-tool': { pinned: false, unimportant: true } };
  const sections = projectSections(projects, 'activity', views, groups, marks);
  expect(sections.pinned.map((item) => item.name)).toEqual(['demo-docs']);
  expect(sections.groups.map(({ group, projects: members }) => [group.name, members.map((item) => item.name)])).toEqual([
    ['Tools', ['demo-web']],
    ['Games', ['demo-app', 'demo-game']],
    ['Empty', []],
  ]);
  expect(sections.rest.map((item) => item.name)).toEqual(['demo-old', 'demo-lost', 'demo-tool']);
});

test('A drop puts the dragged item after a lower target or before a higher one, an item from another list goes before the target or last, and a step stops at the ends', () => {
  expect(dropOrder(['a', 'b', 'c'], 'a', 'c')).toEqual(['b', 'c', 'a']);
  expect(dropOrder(['a', 'b', 'c'], 'c', 'a')).toEqual(['c', 'a', 'b']);
  expect(dropOrder(['a', 'b'], 'x', 'b')).toEqual(['a', 'x', 'b']);
  expect(dropOrder(['a', 'b'], 'x', null)).toEqual(['a', 'b', 'x']);
  expect(stepOrder(['a', 'b', 'c'], 'b', -1)).toEqual(['b', 'a', 'c']);
  expect(stepOrder(['a', 'b', 'c'], 'c', 1)).toEqual(['a', 'b', 'c']);
});

test('Fold all closes each open Project, and when all are closed it opens all but the unimportant ones', () => {
  const marks = { quiet: { pinned: false, unimportant: true }, gone: { pinned: false, unimportant: true } };
  const closed = { collapsed: true, more: false };
  const views = { b: closed, quiet: { collapsed: false, more: false, opened: true } };
  expect(foldAll(['a', 'b', 'quiet', 'gone'], views, marks)).toEqual({
    open: true,
    changes: [
      ['a', { collapsed: true }],
      ['quiet', { opened: false }],
    ],
  });
  expect(foldAll(['a', 'b', 'quiet', 'gone'], { a: closed, b: closed }, marks)).toEqual({
    open: false,
    changes: [
      ['a', { collapsed: false }],
      ['b', { collapsed: false }],
    ],
  });
});

test('Device sorts the Sessions of this Device first, then each other Device in its rank, and the newest Session first inside one Device', () => {
  const rank: Record<string, number> = { r1: 1, r2: 1, s1: 2 };
  const sessions = [session('r1', { lastActivity: 9 }), session('l1', { lastActivity: 1 }), session('s1', { lastActivity: 50 }), session('l2', { lastActivity: 7 }), session('r2', { lastActivity: 20 }), session('l3')];
  const byDevice: SessionKeys = { ...keys(), device: (item) => rank[item.sessionId] ?? 0 };
  expect(ids([...sessions].sort(compareSessions({ by: 'device', direction: 'asc' }, byDevice)))).toEqual(['l2', 'l1', 'l3', 'r2', 'r1', 's1']);
  expect(ids([...sessions].sort(compareSessions({ by: 'device', direction: 'desc' }, byDevice)))).toEqual(['s1', 'r2', 'r1', 'l2', 'l1', 'l3']);
});

test('Grouping by Device puts this Device first, then the other Devices by name, and leaves out a Device with no Session', () => {
  const own = { id: 'own', name: 'desk-pc' };
  const others = [
    { id: 'b', name: 'travel-laptop' },
    { id: 'a', name: 'Attic-pc' },
    { id: 'c', name: 'pocket-phone' },
  ];
  const deviceOf = (item: ListedSession): string | null => (item.sessionId.includes(':') ? (item.sessionId.split(':')[0] ?? null) : null);
  const sections = deviceSections([session('b:1'), session('l1'), session('a:1'), session('x:1'), session('b:2')], deviceOf, own, others);
  expect(sections.map((section) => [section.device.name, ids(section.sessions)])).toEqual([
    ['desk-pc', ['l1', 'x:1']],
    ['Attic-pc', ['a:1']],
    ['travel-laptop', ['b:1', 'b:2']],
  ]);
  expect(deviceSections([session('b:1')], deviceOf, own, others).map((section) => section.device.id)).toEqual(['b']);
});
