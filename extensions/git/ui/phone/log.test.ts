import { expect, test } from 'vitest';
import { runsOf } from './log.ts';

test('the rows of near hits come in one call, and far hits and long rows of hits in more', () => {
  expect(runsOf([5, 3, 9, 40, 41])).toEqual([
    [3, 9],
    [40, 41],
  ]);
  expect(runsOf([])).toEqual([]);
  expect(runsOf(Array.from({ length: 250 }, (_, at) => at))).toEqual([
    [0, 199],
    [200, 249],
  ]);
});
