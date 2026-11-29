import { expect, test } from 'vitest';
import { bucketsOf, createHistory } from './history.ts';

test('the buckets end with the bucket of now, have no more points than asked plus 2 for the lag of the graph, in steps of the sample interval', () => {
  expect(bucketsOf({ keys: [], range: 10_000, points: 300 }, 100_500, 1000)).toEqual({ start: 89_000, step: 1000, count: 12 });
  expect(bucketsOf({ keys: [], range: 3_600_000, points: 300 }, 7_200_000, 1000)).toEqual({ start: 3_588_000, step: 12_000, count: 302 });
  expect(bucketsOf({ keys: [], range: 60_000, points: 7 }, 60_000, 1000)).toEqual({ start: -18_000, step: 9000, count: 9 });
});

test('a bucket is the mean of its samples, a bucket with no sample is null, and the ring forgets the oldest samples', () => {
  const history = createHistory(5);
  for (const [time, value] of [
    [1000, 10],
    [2000, 20],
    [3000, 30],
    [4500, 40],
    [5000, 50],
    [6000, 60],
  ] as const) {
    history.add(time, { cpu: value, ...(time === 5000 ? {} : { disk: value / 10 }) });
  }
  expect(history.buckets({ keys: ['cpu', 'disk', 'gone'], range: 6000, points: 3 }, 6500, 1000)).toEqual({
    start: -2000,
    step: 2000,
    values: { cpu: [null, null, 25, 45, 60], disk: [null, null, 2.5, 4, 6], gone: [null, null, null, null, null] },
    counts: { cpu: [0, 0, 2, 2, 1], disk: [0, 0, 2, 1, 1], gone: [0, 0, 0, 0, 0] },
  });
});
