import { expect, test } from 'vitest';
import { mergeLists, type Source } from './merge.ts';
import type { List, Row } from './shared.ts';

const row = (id: number, at: number, fields: Partial<Row> = {}): Row => ({ id, kind: 'finished', sessionId: `s${id}`, at, text: `Event ${id}`, open: false, outcome: null, unread: false, late: false, turnStart: null, target: null, project: { name: 'demo-game', path: 'C:\\work\\demo-game' }, name: `Session ${id}`, sessions: [], counts: null, state: null, ...fields });

const list = (rows: Row[], more = false, waiting: Row[] = []): List => ({ waiting, list: rows, more, projects: [{ path: rows[0]?.project?.path ?? '', name: 'demo-game', sessions: rows.length }] });

const here = (given: List): Source => ({ device: null, list: given, home: (project) => project });

const there = (given: List): Source => ({ device: 'travel-laptop', list: given, home: () => ({ path: 'C:\\work\\demo-game', name: 'demo-game' }) });

const theirs = { project: { name: 'game', path: 'D:\\code\\game' } };

test('the rows of two PCs make one list by time, with one Project for the joined folders, and a row after the last read row of a PC waits', () => {
  const merged = mergeLists([here(list([row(4, 400), row(1, 100)], false, [row(9, 90)])), there(list([row(4, 300, theirs), row(3, 200, theirs)], true, [row(8, 80, theirs)]))], 10, null);
  expect(merged.list.map((item) => [item.device, item.id])).toEqual([[null, 4], ['travel-laptop', 4], ['travel-laptop', 3]]);
  expect(merged.waiting.map((item) => item.id)).toEqual([8, 9]);
  expect(merged.more).toBe(true);
  expect(merged.projects).toEqual([{ path: 'C:\\work\\demo-game', name: 'demo-game', sessions: 4 }]);
});

test('a Limit counts for the account, so the same Limit row of two PCs shows once, is read when one PC read it, and marks both', () => {
  const limit = { kind: 'limit' as const, sessionId: null, project: null, text: '5-hour limit reached · resets today 15:00' };
  const merged = mergeLists([here(list([row(1, 100, { ...limit, unread: true, sessions: ['Build'] })])), there(list([row(7, 101, { ...limit, unread: false, sessions: ['Test'] }), row(6, 50, { ...limit, text: 'Weekly limit reached' })]))], 10, null);
  expect(merged.list.map((item) => [item.text, item.unread, item.copies, item.sessions])).toEqual([
    [limit.text, false, [{ device: 'travel-laptop', id: 7 }, { device: null, id: 1 }], ['Test', 'Build']],
    ['Weekly limit reached', false, [{ device: 'travel-laptop', id: 6 }], []],
  ]);
});
