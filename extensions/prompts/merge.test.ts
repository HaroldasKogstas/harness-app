import { expect, test } from 'vitest';
import type { ListSort } from '@harness/extension-api';
import { sorted, type Entry } from './list.ts';
import { mergePrompts, ownRow, peerRow, type Source } from './merge.ts';
import { sessionLabel, type Row } from './shared.ts';

const row = (key: string, time: number | null, fields: Partial<Row> = {}): Row => ({ key, place: 'sent', text: `Prompt ${key}`, sessionId: 's1', uuid: null, session: 'Fix the build', listed: true, project: { path: 'C:\\work\\demo-game', name: 'demo-game' }, time, first: false, ...fields });

const home = () => ({ path: 'C:\\work\\demo-game', name: 'demo-game', here: true });

const entries = (rows: Row[]): Entry[] => rows.map((item) => ({ ...item, lower: item.text.toLowerCase(), bare: false }));

function source(device: string | null, rows: Row[], sort: ListSort, loaded = rows.length): Source {
  const view = sorted(entries(rows), sort);
  return { device, version: 1, total: rows.length, sent: view.sent, drafts: view.drafts, groups: view.groups, projects: [{ path: 'C:\\work\\demo-game', name: 'demo-game', sessions: rows.length }], rows: view.rows.slice(0, loaded).map((item) => (device === null ? ownRow(item) : peerRow(device, item, home))) };
}

const mine = [row('a', 400), row('b', 100), row('n', null, { place: 'tab' })];

const theirs = [row('a', 300, { sessionId: 's2', session: 'Draw the map', project: { path: 'D:\\code\\demo-game', name: 'demo-game' } }), row('c', 200, { sessionId: 's2', session: 'Draw the map', project: { path: 'D:\\code\\demo-game', name: 'demo-game' } })];

const keysOf = (sort: ListSort, loaded?: number): string[] => mergePrompts([source(null, mine, sort), source('laptop', theirs, sort, loaded)], sort).rows.map((item) => item.key);

test('the Prompts of two PCs make one list in each sort, and a joined Project is one group', () => {
  expect(keysOf({ by: 'date', direction: 'desc' })).toEqual(['a', 'laptop a', 'laptop c', 'b', 'n']);
  expect(keysOf({ by: 'date', direction: 'asc' })).toEqual(['b', 'laptop c', 'laptop a', 'a', 'n']);
  const byProject = mergePrompts([source(null, mine, { by: 'project', direction: 'asc' }), source('laptop', theirs, { by: 'project', direction: 'asc' })], { by: 'project', direction: 'asc' });
  expect(byProject.groups).toEqual([{ at: 0, label: 'demo-game', count: 5 }]);
  expect(byProject.projects).toEqual([{ path: 'C:\\work\\demo-game', name: 'demo-game', sessions: 5 }]);
  const bySession = mergePrompts([source(null, mine, { by: 'session', direction: 'desc' }), source('laptop', theirs, { by: 'session', direction: 'desc' })], { by: 'session', direction: 'desc' });
  expect(bySession.groups.map((group) => [group.label, group.count])).toEqual([['Fix the build', 3], ['Draw the map', 2]]);
  expect(sessionLabel(bySession.rows[3] as Row)).toBe('Draw the map');
});

test('the list stops where the rows of a PC are not loaded yet, names that PC, and counts all rows', () => {
  const sort: ListSort = { by: 'date', direction: 'desc' };
  const merged = mergePrompts([source(null, mine, sort), source('laptop', theirs, sort, 1)], sort);
  expect(merged.rows.map((item) => item.key)).toEqual(['a', 'laptop a']);
  expect(merged).toMatchObject({ short: ['laptop'], total: 5, sent: 4, drafts: 1 });
});
