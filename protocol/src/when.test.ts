import { expect, test } from 'vitest';
import { ago, clock, clockSeconds, day, dayWithYear, fullTime, stamp, weekday } from './when.ts';

const now = new Date(2026, 11, 22, 3, 14, 9);

test('a time has 24 hours and no seconds, and a day comes before its month', () => {
  expect(clock(now)).toBe('03:14');
  expect(clock(new Date(2026, 11, 22, 15, 5))).toBe('15:05');
  expect(clockSeconds(now)).toBe('03:14:09');
  expect(weekday(now)).toBe('Tue');
  expect(dayWithYear(now)).toBe('22 Dec 2026');
  expect(fullTime(now)).toBe('Tue 22 Dec 2026 03:14:09');
});

test('a day names its year only when it is not the year of now', () => {
  expect(day(new Date(2026, 11, 5), now)).toBe('5 Dec');
  expect(day(new Date(2025, 11, 5), now)).toBe('5 Dec 2025');
});

test('a stamp of today is only the clock', () => {
  expect(stamp(new Date(2026, 11, 22, 0, 5), now)).toBe('00:05');
  expect(stamp(new Date(2026, 11, 21, 23, 59), now)).toBe('21 Dec 23:59');
  expect(stamp(new Date(2025, 11, 22, 3, 14), now)).toBe('22 Dec 2025 03:14');
});

test('an age is one short word, and a time in the future is now', () => {
  const at = now.getTime();
  expect(ago(at - 30_000, now)).toBe('now');
  expect(ago(at + 30_000, now)).toBe('now');
  expect(ago(at - 59 * 60_000, now)).toBe('59m');
  expect(ago(at - 61 * 60_000, now)).toBe('1h');
  expect(ago(at - 25 * 3_600_000, now)).toBe('1d');
  expect(ago(at - 8 * 24 * 3_600_000, now)).toBe('1w');
});

test('a time that is not valid gives an empty text', () => {
  for (const format of [clock, clockSeconds, dayWithYear, fullTime, weekday]) expect(format('no date')).toBe('');
  expect([day('no date', now), stamp('no date', now), ago('no date', now)]).toEqual(['', '', '']);
});
