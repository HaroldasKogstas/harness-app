import { expect, test } from 'vitest';
import { appendLeaf, barAt, barColumns, columnOf, lastColumnPath, leavesOf, placeLeaf, RailTree, removeLeaf, resizePair, setBar, setSize, sideOf, tidy, treeOfColumns, widthCount, type RailNode } from './rail-tree.ts';

const col = (...items: RailNode[]): RailNode => ({ dir: 'column', items, sizes: items.map(() => null) });

const two = treeOfColumns([['map', 'flame'], ['context', 'mcp', 'env']], [1.2, 0.8]);

test('the old form reads as one row of columns with the column widths as weights, and one column reads as the root column', () => {
  expect(two).toEqual({ dir: 'row', items: [col('map', 'flame'), col('context', 'mcp', 'env')], sizes: [1.2, 0.8] });
  expect(treeOfColumns([['map'], ['context']])).toEqual({ dir: 'row', items: ['map', 'context'], sizes: [null, null] });
  expect(treeOfColumns([['a', 'b']])).toEqual(col('a', 'b'));
  expect(treeOfColumns([[], ['a', 'b'], []])).toEqual(col('a', 'b'));
  expect(treeOfColumns([])).toBeNull();
});

test('a drop on the top or bottom of a Module puts it in the column above or below that Module', () => {
  expect(placeLeaf(two, 'env', { id: 'flame', side: 'top' })).toEqual({ dir: 'row', items: [col('map', 'env', 'flame'), col('context', 'mcp')], sizes: [1.2, 0.8] });
  expect(placeLeaf(two, 'context', { id: 'env', side: 'bottom' })).toEqual({ dir: 'row', items: [col('map', 'flame'), col('mcp', 'env', 'context')], sizes: [1.2, 0.8] });
});

test('a drop on the left or right of a Module in a column splits its place into a row, and in a row it gets the weight of that Module, so a run of drops gives columns of the same width', () => {
  expect(placeLeaf(two, 'env', { id: 'mcp', side: 'right' })).toEqual({
    dir: 'row',
    items: [col('map', 'flame'), { dir: 'column', items: ['context', { dir: 'row', items: ['mcp', 'env'], sizes: [1, 1] }], sizes: [null, null] }],
    sizes: [1.2, 0.8],
  });
  expect(placeLeaf({ dir: 'row', items: ['a', 'b'], sizes: [2, 1] }, 'c', { id: 'a', side: 'left' })).toEqual({ dir: 'row', items: ['c', 'a', 'b'], sizes: [2, 2, 1] });
  const run = ['gpu', 'disk', 'net'].reduce<RailNode | null>((tree, id, index) => placeLeaf(tree, id, { id: ['ram', 'gpu', 'disk'][index] ?? '', side: 'right' }), { dir: 'row', items: ['cpu', 'ram'], sizes: [null, null] });
  expect(run).toEqual({ dir: 'row', items: ['cpu', 'ram', 'gpu', 'disk', 'net'], sizes: [null, null, 1, 1, 1] });
});

test('a drop on an edge of the rail makes a full-width row at the top or bottom, or a full-height column at the left or right', () => {
  const below = placeLeaf(two, 'env', { edge: 'bottom' });
  expect(below).toEqual({ dir: 'column', items: [{ dir: 'row', items: [col('map', 'flame'), col('context', 'mcp')], sizes: [1.2, 0.8] }, 'env'], sizes: [null, null] });
  expect(placeLeaf(below, 'mcp', { edge: 'bottom' })).toEqual({ dir: 'column', items: [{ dir: 'row', items: [col('map', 'flame'), 'context'], sizes: [1.2, 0.8] }, 'env', 'mcp'], sizes: [null, null, null] });
  expect(placeLeaf(two, 'map', { edge: 'right' })).toEqual({ dir: 'row', items: ['flame', col('context', 'mcp', 'env'), 'map'], sizes: [1.2, 0.8, 1] });
  expect(placeLeaf(below, 'flame', { edge: 'left' })).toEqual({ dir: 'row', items: ['flame', { dir: 'column', items: [{ dir: 'row', items: ['map', col('context', 'mcp')], sizes: [1.2, 0.8] }, 'env'], sizes: [null, null] }], sizes: [1, 2] });
  expect(placeLeaf('a', 'b', { edge: 'top' })).toEqual(col('b', 'a'));
  expect(placeLeaf(null, 'a', { edge: 'top' })).toBe('a');
});

test('a drop on itself or on a Module that is gone changes nothing', () => {
  expect(placeLeaf(two, 'env', { id: 'env', side: 'left' })).toEqual(two);
  expect(placeLeaf(two, 'env', { id: 'gone', side: 'left' })).toEqual(two);
});

test('a remove closes up: a split with one child becomes that child, and a split in a split of the same direction merges into it', () => {
  const deep: RailNode = { dir: 'column', items: [{ dir: 'row', items: [col('a', 'b'), 'c'], sizes: [1, 1] }, 'd'], sizes: [300, null] };
  expect(removeLeaf(deep, 'c')).toEqual(col('a', 'b', 'd'));
  expect(removeLeaf(deep, 'd')).toEqual({ dir: 'row', items: [col('a', 'b'), 'c'], sizes: [1, 1] });
  expect(removeLeaf({ dir: 'row', items: ['a', { dir: 'column', items: [{ dir: 'row', items: ['b', 'c'], sizes: [1, 3] }, 'd'], sizes: [null, null] }], sizes: [1, 2] }, 'd')).toEqual({ dir: 'row', items: ['a', 'b', 'c'], sizes: [1, 0.5, 1.5] });
  expect(removeLeaf('a', 'a')).toBeNull();
  expect(tidy({ dir: 'row', items: ['a', 'a', { dir: 'column', items: [], sizes: [] }], sizes: [] })).toBe('a');
});

test('a deep tree keeps its shape through a move, and the width count is the most Modules side by side', () => {
  const deep: RailNode = { dir: 'column', items: [{ dir: 'row', items: [col('a', { dir: 'row', items: ['b', 'c'], sizes: [1, 1] }), 'd'], sizes: [1, 1] }, 'e'], sizes: [null, null] };
  expect(widthCount(deep)).toBe(3);
  expect(widthCount(deep, (id) => id !== 'c')).toBe(2);
  const moved = placeLeaf(deep, 'e', { id: 'b', side: 'bottom' });
  expect(moved).toEqual({ dir: 'row', items: [col('a', { dir: 'row', items: [col('b', 'e'), 'c'], sizes: [1, 1] }), 'd'], sizes: [1, 1] });
  expect(leavesOf(moved)).toEqual(['a', 'b', 'e', 'c', 'd']);
  expect(RailTree.safeParse(moved).success).toBe(true);
  expect(RailTree.safeParse({ dir: 'grid', items: [], sizes: [] }).success).toBe(false);
});

test('a divider shares the weight of two neighbors and keeps their sum, a reset makes them equal, and a fixed height sets or clears', () => {
  expect(resizePair(two ?? 'x', [], 0, 1, 0.25)).toEqual({ dir: 'row', items: [col('map', 'flame'), col('context', 'mcp', 'env')], sizes: [0.5, 1.5] });
  expect(resizePair(two ?? 'x', [], 0, 1, null)).toEqual({ dir: 'row', items: [col('map', 'flame'), col('context', 'mcp', 'env')], sizes: [1, 1] });
  const below = placeLeaf(two, 'env', { edge: 'bottom' }) ?? 'x';
  expect(setSize(below, [], 0, 420)).toMatchObject({ sizes: [420, null] });
  expect(resizePair(below, [0], 0, 1, 0.5)).toMatchObject({ items: [{ sizes: [1, 1] }, 'env'] });
});

test('Add puts the Module at the end of the column of the button, or by default at the end of the last column', () => {
  expect(lastColumnPath(two)).toEqual([1]);
  expect(appendLeaf(two, 'tasks')).toEqual({ dir: 'row', items: [col('map', 'flame'), col('context', 'mcp', 'env', 'tasks')], sizes: [1.2, 0.8] });
  expect(appendLeaf(two, 'tasks', [0])).toEqual({ dir: 'row', items: [col('map', 'flame', 'tasks'), col('context', 'mcp', 'env')], sizes: [1.2, 0.8] });
  expect(appendLeaf({ dir: 'row', items: ['a', 'b'], sizes: [1, 1] }, 'c')).toEqual({ dir: 'row', items: ['a', col('b', 'c')], sizes: [1, 1] });
  expect(appendLeaf(placeLeaf(two, 'env', { edge: 'bottom' }), 'tasks')).toMatchObject({ dir: 'column', items: [{ dir: 'row' }, 'env', 'tasks'] });
  expect(appendLeaf(null, 'a')).toBe('a');
});

test('the side of a Module: the outer quarters give left and right, else the upper or lower half', () => {
  expect([sideOf(0.1, 0.9), sideOf(0.9, 0.1), sideOf(0.5, 0.2), sideOf(0.5, 0.8)]).toEqual(['left', 'right', 'top', 'bottom']);
});

test('the scroll bar choice of a column stays with the column through a move, a resize, a removal, and a save', () => {
  const start = setBar(setBar(two ?? 'x', [0], 'hidden') ?? 'x', [1], 'shown');
  const bars = (tree: RailNode | null, ...ids: string[]) => ids.map((id) => barAt(tree, columnOf(tree, id) ?? []));
  expect(bars(start, 'map', 'flame', 'context')).toEqual(['hidden', 'hidden', 'shown']);
  expect(RailTree.parse(JSON.parse(JSON.stringify(start)))).toEqual(start);
  expect(bars(resizePair(start ?? 'x', [], 0, 1, 0.3), 'map', 'mcp')).toEqual(['hidden', 'shown']);
  expect(bars(setSize(start ?? 'x', [0], 0, 200), 'map')).toEqual(['hidden']);
  expect(bars(appendLeaf(start, 'new', [0]), 'new', 'mcp')).toEqual(['hidden', 'shown']);
  expect(bars(placeLeaf(start, 'new', { id: 'map', side: 'bottom' }), 'new', 'flame')).toEqual(['hidden', 'hidden']);
  expect(bars(placeLeaf(start, 'flame', { id: 'mcp', side: 'top' }), 'map', 'flame')).toEqual(['hidden', 'shown']);
  expect(bars(placeLeaf(start, 'env', { edge: 'bottom' }), 'map', 'context', 'env')).toEqual(['hidden', 'shown', 'hover']);
  const alone = removeLeaf(start, 'flame');
  expect(bars(alone, 'map', 'context')).toEqual(['hidden', 'shown']);
  expect(bars(placeLeaf(alone, 'env', { id: 'map', side: 'left' }), 'env', 'map', 'context')).toEqual(['hover', 'hidden', 'shown']);
  expect(placeLeaf(alone, 'env', { id: 'map', side: 'left' })).toMatchObject({ dir: 'row', items: ['env', { items: ['map'] }, { items: ['context', 'mcp'] }], sizes: [1.2, 1.2, 0.8] });
  expect(bars(removeLeaf(removeLeaf(alone, 'context'), 'mcp'), 'map', 'env')).toEqual(['hidden', 'shown']);
  expect(bars(placeLeaf(removeLeaf(removeLeaf(removeLeaf(alone, 'context'), 'mcp'), 'env'), 'map', { edge: 'top' }), 'map')).toEqual(['hidden']);
});

test('a column in a column follows the outer choice until it has its own, and the standard choice leaves no mark on a rail with no other choice', () => {
  const deep: RailNode = { dir: 'column', items: [{ dir: 'row', items: [col('a', 'b'), 'c'], sizes: [1, 1] }, 'd'], sizes: [null, null] };
  const outer = setBar(deep, [], 'hidden');
  expect([barAt(outer, [0, 0]), barAt(outer, [0, 1]), barAt(outer, [])]).toEqual(['hidden', 'hidden', 'hidden']);
  const own = setBar(outer ?? 'x', [0, 1], 'hover');
  expect([barAt(own, [0, 0]), barAt(own, [0, 1])]).toEqual(['hidden', 'hover']);
  expect(setBar(own ?? 'x', [0, 1], 'hidden')).toEqual(outer);
  expect(setBar(outer ?? 'x', [], 'hover')).toEqual(deep);
  const split = removeLeaf(outer, 'd');
  expect([barAt(split, [0]), barAt(split, [1])]).toEqual(['hidden', 'hidden']);
  expect([barColumns(split), barColumns(deep), barColumns(null)]).toEqual([[[0], [1]], [[]], []]);
});
