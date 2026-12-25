import { expect, test } from 'vitest';
import type { ListedSession, SessionState } from '@harness/protocol/sessions';
import { defaultSettings } from '@harness/protocol/settings';
import { doingNow, phoneParts, type PhoneListInput, type PhonePart } from './phoneList.ts';

const game = { path: 'C:\\work\\demo-game', name: 'demo-game', folderGone: false };

const tool = { path: 'C:\\work\\demo-tool', name: 'demo-tool', folderGone: false };

function session(sessionId: string, lastActivity: number, fields: Partial<ListedSession> = {}): ListedSession {
  return { sessionId, file: `${sessionId}.jsonl`, name: sessionId, project: game, folder: null, worktree: null, origin: 'cli', device: null, created: null, lastActivity, length: 0, link: null, ...fields };
}

const state = (fields: Partial<SessionState>): SessionState => ({ state: 'idle', needs: null, tasks: false, busy: false, turnEnd: null, unread: false, ...fields });

const mark = { pinned: false, unimportant: false, archived: false };

function parts(sessions: ListedSession[], fields: Partial<PhoneListInput> = {}): string[] {
  const input: PhoneListInput = {
    sessions,
    states: {},
    held: new Map(),
    projectViews: {},
    view: { ...defaultSettings, sessionsPerProject: 5, projectSort: 'activity' },
    marks: { sessions: {}, projects: {} },
    groups: [],
    devices: undefined,
    filter: '',
    keys: { activity: (item) => item.lastActivity, length: (item) => item.length, viewed: () => null },
    keep: null,
    ...fields,
  };
  const line = (part: PhonePart): string => {
    if (part.kind === 'title') return `# ${part.text}`;
    if (part.kind === 'archive') return `${part.count} in the Archive`;
    if (part.kind === 'group') return `group ${part.group.name}`;
    const rows = part.rows.map((row) => `${row.nested ? '>' : ''}${row.session.sessionId}`).join(' ');
    return [part.head === null ? part.label : `${part.head.name} (${part.head.count})${part.head.gone ? ', folder gone' : ''}`, rows, part.hidden > 0 ? `+${part.hidden}` : '', part.fold === null ? '' : `low ${part.fold.count}`].filter((text) => text !== '').join(': ');
  };
  return phoneParts(input).map(line);
}

const seven = [9, 8, 7, 6, 5, 4, 3].map((time) => session(`g${time}`, time));

test('the phone list shows the pinned Sessions first, then each Project with its newest Sessions, and the archived ones only when they are on', () => {
  const sessions = [session('t1', 20, { project: tool }), ...seven, session('old', 1)];
  const marks = { sessions: { g3: { ...mark, pinned: true }, old: { ...mark, archived: true } }, projects: {} };
  const list = ['# Pinned', 'Pinned: g3', '# Projects', 'demo-tool (1): t1', 'demo-game (6): g9 g8 g7 g6 g5: +1'];
  expect(parts(sessions, { marks })).toEqual(list);
  expect(parts(sessions, { marks, view: { ...defaultSettings, sessionsPerProject: 5, projectSort: 'activity', showArchived: true } })).toEqual([...list, '# Archived', 'Archived: old']);
});

test('a filter counts the archived Sessions that match in one row, and a list with no filter or with the archived ones on has no such row', () => {
  const marks = { sessions: { g8: { ...mark, archived: true }, g7: { ...mark, archived: true } }, projects: {} };
  expect(parts(seven.slice(0, 3), { marks, filter: 'g' })).toEqual(['demo-game (1): g9', '2 in the Archive']);
  expect(parts(seven.slice(0, 3), { marks, filter: 'g8' })).toEqual(['1 in the Archive']);
  expect(parts(seven.slice(0, 3), { marks })).toEqual(['demo-game (1): g9']);
  expect(parts(seven.slice(0, 3), { marks, filter: 'g8', view: { ...defaultSettings, showArchived: true } })).toEqual(['# Archived', 'Archived: g8']);
});

test('a Session that runs or that is open in a Tab stays in the list below the limit of its Project', () => {
  expect(parts(seven, { states: { g3: state({ state: 'running' }) } })).toEqual(['demo-game (7): g9 g8 g7 g6 g5 g3: +1']);
  expect(parts(seven, { held: new Map([['g4', 'tab']]) })).toEqual(['demo-game (7): g9 g8 g7 g6 g5 g4: +1']);
});

test('a folded Project shows no Session, and a filter opens it', () => {
  const projectViews = { [game.path]: { collapsed: true, more: false } };
  expect(parts(seven, { projectViews })).toEqual(['demo-game (7)']);
  expect(parts(seven, { projectViews, filter: 'g4' })).toEqual(['demo-game (1): g4']);
});

test('a Project whose folder is gone says so, and the group of a Device with such a Project does not', () => {
  const sessions = [session('g1', 2), session('old', 1, { project: { path: 'C:\\work\\old-game', name: 'old-game', folderGone: true } })];
  expect(parts(sessions)).toEqual(['demo-game (1): g1', 'old-game (1), folder gone: old']);
  expect(parts(sessions, { view: { ...defaultSettings, grouping: 'device' } })).toEqual(['This Device (2): g1 old']);
});

test('the unimportant Sessions of a Project stand behind one fold', () => {
  const marks = { sessions: { g9: { ...mark, unimportant: true } }, projects: {} };
  expect(parts(seven.slice(0, 3), { marks })).toEqual(['demo-game (3): g8 g7: low 1']);
});

test('the second line of a row says what the Session waits for or does now, and nothing for an idle one', () => {
  expect(doingNow(state({ state: 'needs-you', needs: { kind: 'permission', detail: null } }))).toEqual({ text: 'Needs your permission', tone: 'needs' });
  expect(doingNow(state({ state: 'running' }))).toEqual({ text: 'Working', tone: 'run' });
  expect(doingNow(state({}))).toBeNull();
  expect(doingNow(undefined)).toBeNull();
});
