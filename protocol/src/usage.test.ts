import { expect, test } from 'vitest';
import { resetTime } from './usage.ts';

const at = (day: number, hour: number): number => new Date(2026, 11, day, hour, 0).getTime();
const time = (value: number): string => new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

test('a reset time names its day: today, tomorrow, the weekday within 7 days, else the date', () => {
  const now = at(9, 17);

  expect(resetTime(at(9, 23), now)).toBe(`today ${time(at(9, 23))}`);
  expect(resetTime(at(10, 2), now)).toBe(`tomorrow ${time(at(10, 2))}`);
  expect(resetTime(at(13, 2), now)).toBe(`${new Date(at(13, 2)).toLocaleDateString([], { weekday: 'short' })} ${time(at(13, 2))}`);
  expect(resetTime(at(16, 2), now)).toBe(`${new Date(at(16, 2)).toLocaleDateString([], { month: 'short', day: 'numeric' })} ${time(at(16, 2))}`);
  expect(resetTime(at(8, 2), now)).toBe(`${new Date(at(8, 2)).toLocaleDateString([], { month: 'short', day: 'numeric' })} ${time(at(8, 2))}`);
  expect(resetTime(new Date(2027, 0, 20, 2).getTime(), now)).toContain('2027');
});
