import { expect, test } from 'vitest';
import { coreBar, evenColumns, gridOf } from './draw.ts';
import { formatBytes, formatDuration, formatRate, formatRates, niceTop, shortRate, spaceTone } from './format.ts';
import { appendSample, valueAt } from './series.ts';

test('a short byte rate has four characters at most, so a narrow Module shows it whole', () => {
  expect(['0', '999', '1000', '1234', '15000', '999600', '1840000', '45e9'].map((each) => shortRate(Number(each)))).toEqual(['0B', '999B', '1.0k', '1.2k', '15k', '1.0M', '1.8M', '45G']);
  expect(shortRate(undefined)).toBe('—');
});

test('a byte rate has no hole between its number and its unit, and a pair of rates keeps one width, so the Module does not shake', () => {
  expect(['0', '999', '1000', '1234', '80000', '999600', '1234567', '45e9'].map((each) => formatRate(Number(each)))).toEqual(['0 B/s', '999 B/s', '1.0 kB/s', '1.2 kB/s', '80 kB/s', '1.0 MB/s', '1.2 MB/s', '45 GB/s']);
  expect(formatRate(undefined)).toBe('—');
  expect(formatRates('R', 0, 'W', 4_100_000)).toBe('   R 0 B/s  W 4.1 MB/s');
  expect([[0, 0], [999_000, 12], [undefined, 1e6]].map(([one, two]) => formatRates('R', one, 'W', two).length)).toEqual([22, 22, 22]);
});

test('a volume warns when it has little free space for its size, and a very large volume only when the free space itself is small', () => {
  const gib = 1024 ** 3;
  expect([spaceTone(30 * gib, 256 * gib), spaceTone(20 * gib, 256 * gib), spaceTone(10 * gib, 256 * gib)]).toEqual([null, '--chart-4', '--red']);
  expect([spaceTone(400 * gib, 4000 * gib), spaceTone(120 * gib, 20_000 * gib), spaceTone(45 * gib, 4000 * gib), spaceTone(19 * gib, 4000 * gib)]).toEqual([null, null, '--chart-4', '--red']);
  expect([spaceTone(undefined, 256 * gib), spaceTone(0, 0)]).toEqual([null, null]);
});

test('bytes, durations, and the top of a scale', () => {
  expect(formatBytes(34_252_000_000)).toBe('31.9 GB');
  expect(formatBytes(512)).toBe('512 B');
  expect(formatDuration(3 * 86_400 + 4 * 3600 + 5 * 60 + 6)).toBe('3d 04:05:06');
  expect(formatDuration(65)).toBe('0:01:05');
  expect([0, 7, 120, 260, 900_000].map((each) => niceTop(each, 10))).toEqual([10, 10, 200, 500, 1_000_000]);
});

test('a live sample adds to the mean of its bucket, and a sample after the last bucket moves the window', () => {
  const series = { start: 0, step: 1000, values: { cpu: [10, 20, null] }, counts: { cpu: [1, 2, 0] } };
  expect(appendSample(series, 1500, { cpu: 50 })).toEqual({ start: 0, step: 1000, values: { cpu: [10, 30, null] }, counts: { cpu: [1, 3, 0] } });
  expect(appendSample(series, 4200, { cpu: 40 })).toEqual({ start: 2000, step: 1000, values: { cpu: [null, null, 40] }, counts: { cpu: [0, 0, 1] } });
  expect(appendSample(series, 9000, {})).toEqual({ start: 7000, step: 1000, values: { cpu: [null, null, null] }, counts: { cpu: [0, 0, 0] } });
  expect(valueAt(series, 'cpu', 500)).toBe(10);
  expect(valueAt(series, 'cpu', 1000)).toBeCloseTo(15);
  expect(valueAt(series, 'cpu', 2600)).toBeNull();
});

test('a line bridges a 1 s bucket that a late sample left empty, but keeps a hole where the sampler did not run', () => {
  const late = { start: 0, step: 1000, values: { cpu: [10, null, 30, 30] }, counts: { cpu: [1, 0, 2, 1] } };
  expect(valueAt(late, 'cpu', 1500)).toBeCloseTo(20);
  expect(valueAt(late, 'cpu', 1000)).not.toBeNull();
  const stopped = { start: 0, step: 1000, values: { cpu: [10, null, null, null, null, null, 30] }, counts: { cpu: [1, 0, 0, 0, 0, 0, 1] } };
  expect(valueAt(stopped, 'cpu', 3500)).toBeNull();
  const long = { start: 0, step: 12000, values: { cpu: [10, null, 30] }, counts: { cpu: [1, 0, 1] } };
  expect(valueAt(long, 'cpu', 18000)).toBeNull();
});

test('the grid of a graph has lines down at a round step of time at least 48 px apart, and quarters only in a graph of 40 px or more', () => {
  expect(gridOf(240, 21, 60_000)).toEqual({ rows: 2, step: 15_000 });
  expect(gridOf(240, 72, 10_000)).toEqual({ rows: 4, step: 2000 });
  expect(gridOf(300, 72, 3_600_000)).toEqual({ rows: 4, step: 600_000 });
  expect(gridOf(40, 21, 60_000)).toEqual({ rows: 2, step: 60_000 });
});

test('the bars of the logical processors stand in rows of the same length', () => {
  expect([[338, 32], [300, 32], [240, 32], [170, 32], [338, 24], [338, 20], [338, 12], [338, 14], [0, 8]].map(([width, count]) => evenColumns(width ?? 0, count ?? 0, coreBar))).toEqual([16, 16, 8, 8, 12, 10, 12, 14, 1]);
  expect(evenColumns(200, 26, coreBar)).toBe(9);
});
