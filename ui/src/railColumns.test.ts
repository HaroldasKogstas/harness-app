import { expect, test } from 'vitest';
import { columnsOf, partsIntoLayout, withParts } from './railColumns.ts';

const items = (columns: ReturnType<typeof columnsOf>): string[][] => columns.map((column) => column.items);

test('a rail part that is in no column joins the last column, or the place after the element before it in the default layout', () => {
  expect(items(withParts(columnsOf([['a']], []), ['map', 'a']))).toEqual([['a', 'map']]);
  expect(items(withParts([], ['map']))).toEqual([['map']]);
  expect(items(withParts(columnsOf([['a', 'map', 'b'], ['c']], []), ['map', 'flame'], [['map', 'flame'], ['a']]))).toEqual([['a', 'map', 'flame', 'b'], ['c']]);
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
