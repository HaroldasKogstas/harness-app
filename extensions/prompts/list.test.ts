import { expect, test } from 'vitest';
import type { ListedSession, PromptRecord } from '@harness/extension-api';
import { entriesOf, filtered, projectsOf, sorted } from './list.ts';
import { defaultFilters, defaultSort, sessionLabel, type Filters } from './shared.ts';

const record = (key: string, fields: Partial<PromptRecord> = {}): PromptRecord => ({ key, place: 'sent', text: `Text of ${key}`, sessionId: 's1', uuid: key, project: null, time: 100, first: false, ...fields });

const listed = (sessionId: string, path: string, name: string): ListedSession => ({ sessionId, name, project: { path, name: path.split('\\').pop() ?? path, folderGone: false } }) as unknown as ListedSession;

const sessions = new Map([
  ['s1', listed('s1', 'C:\\work\\demo', 'Fix the build')],
  ['s2', listed('s2', 'C:\\work\\demo-game', 'Draw the map')],
]);

const records: PromptRecord[] = [
  record('a', { text: 'Fix the build', time: 300, first: true }),
  record('b', { text: '/clear', time: 400 }),
  record('c', { text: 'Run the tests and fix the build', time: 200, sessionId: 's2', first: true }),
  record('d', { text: 'Write the notes', place: 'tab', sessionId: null, uuid: null, project: 'c:/work/demo/', time: 500 }),
  record('e', { text: 'Old idea', place: 'kept', sessionId: null, uuid: null, project: null, time: null }),
  record('f', { text: 'Gone words', sessionId: 'gone', project: 'C:\\work\\old', time: 50, first: true }),
];

const entries = entriesOf(records, (sessionId) => sessions.get(sessionId));

const keys = (filters: Partial<Filters> = {}, sort = defaultSort) => sorted(filtered(entries, { ...defaultFilters, ...filters }), sort).rows.map((row) => row.key);

test('a row takes the name and Project of the Session list, a Draft path joins the same Project in another spelling, and a Session that is gone shows its ID', () => {
  expect(entries.map((entry) => [entry.key, entry.project?.path ?? null, entry.listed])).toEqual([
    ['a', 'C:\\work\\demo', true],
    ['b', 'C:\\work\\demo', true],
    ['c', 'C:\\work\\demo-game', true],
    ['d', 'C:\\work\\demo', false],
    ['e', null, false],
    ['f', 'C:\\work\\old', false],
  ]);
  expect(entries.map(sessionLabel)).toEqual(['Fix the build', 'Fix the build', 'Draw the map', 'New Session', 'New Session', 'Deleted Session']);
  expect(projectsOf(entries)).toEqual([
    { path: 'C:\\work\\demo', name: 'demo', sessions: 3 },
    { path: 'C:\\work\\demo-game', name: 'demo-game', sessions: 1 },
    { path: '', name: 'No Project', sessions: 1 },
    { path: 'C:\\work\\old', name: 'old', sessions: 1 },
  ]);
});

test('the default view shows the sent Prompts and the Drafts of all Projects, the newest first, with no time last, and hides the bare slash commands', () => {
  expect(keys()).toEqual(['d', 'a', 'c', 'f', 'e']);
  expect(keys({ commands: true })).toEqual(['d', 'b', 'a', 'c', 'f', 'e']);
  expect(keys({}, { by: 'date', direction: 'asc' })).toEqual(['f', 'c', 'a', 'd', 'e']);
  const view = sorted(filtered(entries, defaultFilters), defaultSort);
  expect([view.sent, view.drafts, view.groups]).toEqual([3, 2, []]);
});

test('the filters pick Sent or Drafts, the first Prompts, the Projects, and the words of the filter box', () => {
  expect(keys({ show: 'sent' })).toEqual(['a', 'c', 'f']);
  expect(keys({ show: 'drafts' })).toEqual(['d', 'e']);
  expect(keys({ first: true })).toEqual(['a', 'c', 'f']);
  expect(keys({ offProjects: ['C:\\work\\demo', ''] })).toEqual(['c', 'f']);
  expect(keys({ noProjects: true })).toEqual([]);
  expect(keys({ text: 'BUILD' })).toEqual(['a', 'c']);
  expect(keys({ text: 'build -tests' })).toEqual(['a']);
  expect(keys({ text: '"the notes"' })).toEqual(['d']);
});

test('the Project sort groups the rows by Project name with the newest first in a group, and the reverse order turns only the groups', () => {
  const view = sorted(filtered(entries, defaultFilters), { by: 'project', direction: 'asc' });
  expect(view.rows.map((row) => row.key)).toEqual(['d', 'a', 'c', 'e', 'f']);
  expect(view.groups).toEqual([
    { at: 0, label: 'demo', count: 2 },
    { at: 2, label: 'demo-game', count: 1 },
    { at: 3, label: 'No Project', count: 1 },
    { at: 4, label: 'old', count: 1 },
  ]);
  expect(keys({}, { by: 'project', direction: 'desc' })).toEqual(['f', 'e', 'c', 'd', 'a']);
});

test('the Session sort puts the Session with the newest Prompt first and its Prompts in the order of the conversation, and the Length sort puts the longest text first', () => {
  const extra = entriesOf([record('g', { text: 'Then check the logs', time: 350 })], (sessionId) => sessions.get(sessionId));
  const view = sorted(filtered([...entries, ...extra], defaultFilters), { by: 'session', direction: 'desc' });
  expect(view.rows.map((row) => row.key)).toEqual(['d', 'e', 'a', 'g', 'c', 'f']);
  expect(view.groups.map((group) => [group.label, group.count])).toEqual([
    ['New Session', 2],
    ['Fix the build', 2],
    ['Draw the map', 1],
    ['Deleted Session', 1],
  ]);
  expect(keys({}, { by: 'length', direction: 'desc' })).toEqual(['c', 'd', 'a', 'f', 'e']);
  expect(keys({}, { by: 'unknown', direction: 'desc' })).toEqual(keys());
});
