import { expect, test } from 'vitest';
import { rangeBounds } from './search.ts';

test('the date ranges give the bounds of the Stats graph in local days, all time gives none, and custom gives its own days', () => {
  const now = new Date(2026, 10, 8, 15, 30).getTime();
  const day = (month: number, date: number): number => new Date(2026, month, date).getTime();
  expect(rangeBounds({ range: 'today', from: null, to: null }, now)).toEqual({ from: day(10, 8), to: day(10, 9) });
  expect(rangeBounds({ range: '7d', from: null, to: null }, now)).toEqual({ from: day(10, 2), to: day(10, 9) });
  expect(rangeBounds({ range: 'month', from: null, to: null }, now)).toEqual({ from: day(10, 1), to: day(10, 9) });
  expect(rangeBounds({ range: 'year', from: null, to: null }, now)).toEqual({ from: day(0, 1), to: day(10, 9) });
  expect(rangeBounds({ range: 'all', from: 1, to: 2 }, now)).toEqual({ from: null, to: null });
  expect(rangeBounds({ range: 'custom', from: 1, to: 2 }, now)).toEqual({ from: 1, to: 2 });
});
