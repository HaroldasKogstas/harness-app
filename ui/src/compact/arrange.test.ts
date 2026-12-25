import { expect, test } from 'vitest';
import { leavesOf, type RailNode } from '@harness/protocol/rail-tree';
import { columnOfAll, firstOrderOf, fitRows, layoutWith, phoneStatus, treeWith } from './arrange.ts';

test('the ids in their new order give the new layout: one part moves, hides, or shows, each other part and each row break stays, and a row that is too full takes a new row', () => {
  const layout = ['a', 'b', 'c', '|', 'd', 'e'];
  expect(layoutWith(layout, ['b', 'c', 'd', 'a', 'e'], 'a')).toEqual(['b', 'c', '|', 'd', 'a', 'e']);
  expect(layoutWith(layout, ['e', 'a', 'b', 'c', 'd'], 'e')).toEqual(['e', 'a', 'b', 'c', '|', 'd']);
  expect(layoutWith(layout, ['a', 'b', 'c', 'd', 'e', 'f'], 'f')).toEqual(['a', 'b', 'c', '|', 'd', 'e', 'f']);
  expect(layoutWith(layout, ['a', 'c', 'd', 'e'], 'b')).toEqual(['a', 'c', '|', 'd', 'e']);

  const threeInARow = (ids: readonly string[], rows: number): number => {
    const lists = ids.join(' ').split(' | ').slice(0, rows);
    return lists.reduce((sum, list) => sum + Math.min(3, list.split(' ').filter(Boolean).length), 0);
  };
  expect(fitRows(layout, 2, threeInARow)).toEqual({ layout, rows: 2 });
  expect(fitRows(['a', 'b', 'c', 'x', '|', 'd', 'e'], 2, threeInARow)).toEqual({ layout: ['a', 'b', 'c', '|', 'x', 'd', 'e'], rows: 2 });
  expect(fitRows(['a', 'b', 'c', 'x', '|', 'd', 'e', 'f'], 2, threeInARow)).toEqual({ layout: ['a', 'b', 'c', '|', 'x', 'd', 'e', '|', 'f'], rows: 3 });

  const column = (...items: RailNode[]): RailNode => ({ dir: 'column', items, sizes: items.map(() => null) });
  const tree: RailNode = { dir: 'row', items: [column('a', 'b'), column('c', 'd')], sizes: [2, 1] };
  expect(treeWith(tree, ['b', 'c', 'a', 'd'], 'a')).toEqual({ dir: 'row', items: ['b', column('c', 'a', 'd')], sizes: [2, 1] });
  expect(leavesOf(treeWith(tree, ['d', 'a', 'b', 'c'], 'd'))).toEqual(['d', 'a', 'b', 'c']);
  expect(leavesOf(treeWith(tree, ['a', 'b', 'c', 'd', 'e'], 'e'))).toEqual(['a', 'b', 'c', 'd', 'e']);
  expect(leavesOf(treeWith(tree, ['a', 'c', 'd'], 'b'))).toEqual(['a', 'c', 'd']);
});

test('the first order of the phone starts with the context and the limits, it leaves the Session name out, and a part that the PC hides stays hidden', () => {
  expect(phoneStatus(['status-line.session', 'status-line.git', 'status-line.context', 'pulse', '|', 'status-line.weekly', 'gpu'])).toEqual(['status-line.context', 'status-line.weekly', 'status-line.git', 'pulse', '|', 'gpu']);
});

test('Reset in Arrange takes the kept first order, and a phone with no kept order has no Reset', () => {
  const first = { status: ['status-line.context', '|', 'gpu'], rows: 2, tree: columnOfAll(['a', 'b']) };
  expect(firstOrderOf(JSON.stringify(first))).toEqual(first);
  expect(firstOrderOf(JSON.stringify({ ...first, tree: null }))?.tree).toBeNull();
  for (const text of [null, '1', '{', '{"status":[],"rows":1}']) expect(firstOrderOf(text)).toBeNull();
});
