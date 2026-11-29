import { expect, test } from 'vitest';
import { addColumn, columnsOf, moveElement, partsIntoLayout, placeElement, removeColumn, removeElement, resizePair, withParts } from './railColumns.ts';

const items = (columns: ReturnType<typeof columnsOf>): string[][] => columns.map((column) => column.items);

const base = columnsOf([['map'], ['a', 'b', 'c']], [2, null]);

test('a move inside a column puts the element before another element, or at the end', () => {
  expect(items(moveElement(base, 'c', { column: 1, before: 'a' }))).toEqual([['map'], ['c', 'a', 'b']]);
  expect(items(moveElement(base, 'a', { column: 1, before: null }))).toEqual([['map'], ['b', 'c', 'a']]);
  expect(items(moveElement(columnsOf([['x', 'off.y', 'z']], []), 'z', { column: 0, before: 'off.y' }))).toEqual([['x', 'z', 'off.y']]);
});

test('a move to another column keeps the widths, and a column that loses its last element goes away', () => {
  expect(moveElement(base, 'a', { column: 0, before: null })).toEqual([
    { items: ['map', 'a'], width: 2 },
    { items: ['b', 'c'], width: null },
  ]);
  expect(moveElement(base, 'map', { column: 1, before: 'b' })).toEqual([{ items: ['a', 'map', 'b', 'c'], width: null }]);
});

test('a move to an edge makes a new column there', () => {
  expect(moveElement(base, 'b', { fresh: 0 })).toEqual([
    { items: ['b'], width: null },
    { items: ['map'], width: 2 },
    { items: ['a', 'c'], width: null },
  ]);
  expect(items(moveElement(base, 'b', { fresh: 2 }))).toEqual([['map'], ['a', 'c'], ['b']]);
  expect(items(moveElement(base, 'map', { fresh: 2 }))).toEqual([['a', 'b', 'c'], ['map']]);
  expect(items(moveElement(base, 'map', { fresh: 0 }))).toEqual([['map'], ['a', 'b', 'c']]);
});

test('the preview of a move keeps the emptied column, so the column numbers stay the same during a drag', () => {
  expect(items(placeElement(base, 'map', { column: 1, before: null }))).toEqual([[], ['a', 'b', 'c', 'map']]);
});

test('Remove takes the element out and drops its emptied column, but keeps the last column and an empty column of its own', () => {
  expect(items(removeElement(base, 'map'))).toEqual([['a', 'b', 'c']]);
  expect(items(removeElement(columnsOf([['a'], []], []), 'a'))).toEqual([[]]);
  expect(items(removeElement(columnsOf([['a']], []), 'a'))).toEqual([[]]);
  expect(items(removeElement(columnsOf([['a', 'b'], []], []), 'a'))).toEqual([['b'], []]);
});

test('Add puts the element at the end of its column, and a rail part that is in no column joins the last column, or the place after the element before it in the default layout', () => {
  expect(items(placeElement(base, 'd', { column: 0, before: null }))).toEqual([['map', 'd'], ['a', 'b', 'c']]);
  expect(items(withParts(columnsOf([['a']], []), ['map', 'a']))).toEqual([['a', 'map']]);
  expect(items(withParts([], ['map']))).toEqual([['map']]);
  expect(items(withParts(columnsOf([['a', 'map', 'b'], ['c']], []), ['map', 'flame'], [['map', 'flame'], ['a']]))).toEqual([['a', 'map', 'flame', 'b'], ['c']]);
});

test('a column is added at the right up to 6 columns, and Remove column moves its elements to the neighbor', () => {
  expect(items(addColumn(base))).toEqual([['map'], ['a', 'b', 'c'], []]);
  const six = columnsOf([['a'], ['b'], ['c'], ['d'], ['e'], ['f']], []);
  expect(addColumn(six)).toHaveLength(6);
  expect(removeColumn(base, 1)).toEqual([{ items: ['map', 'a', 'b', 'c'], width: 2 }]);
  expect(items(removeColumn(base, 0))).toEqual([['map', 'a', 'b', 'c']]);
  expect(items(removeColumn(columnsOf([['a']], []), 0))).toEqual([['a']]);
});

test('a border drag shares the width of two columns and keeps their sum, and a reset makes them equal', () => {
  expect(resizePair(base, 0, 1, 0.25).map((column) => column.width)).toEqual([0.75, 2.25]);
  expect(resizePair(base, 0, 1, null).map((column) => column.width)).toEqual([1.5, 1.5]);
});

test('the one-time change of an older rail keeps what showed: Info off drops the Modules, a part that was off leaves the layout, and a column with nothing left goes away', () => {
  const parts = ['lot-map.map', 'flame-chart.flame', 'agents.flow'];
  const older = [['lot-map.map', 'flame-chart.flame'], ['rail.context', 'rail.env', 'off.module']];
  expect(partsIntoLayout(older, [], ['info', 'lot-map.map', 'flame-chart.flame'], parts)).toEqual({ layout: [['lot-map.map', 'flame-chart.flame'], ['rail.context', 'rail.env', 'off.module']], widths: [] });
  expect(partsIntoLayout(older, [], ['lot-map.map', 'agents.flow'], parts)).toEqual({ layout: [['lot-map.map'], ['agents.flow']], widths: [] });
  expect(partsIntoLayout(older, [1.5, 0.5], ['info'], parts)).toEqual({ layout: [['rail.context', 'rail.env', 'off.module']], widths: [0.5] });
  expect(partsIntoLayout([['rail.env'], []], [], ['info'], parts)).toEqual({ layout: [['rail.env'], []], widths: [] });
  expect(partsIntoLayout(older, [], [], parts)).toEqual({ layout: [[]], widths: [] });
});
