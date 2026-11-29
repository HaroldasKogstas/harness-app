import { expect, test } from 'vitest';
import { createStatsCounter, startOfLocalDay } from './stats.ts';

const commit = (name: string, email: string, iso: string, files: string[]): string => `\x1e${name}\x1f${email}\x1f${Date.parse(iso.replace(' ', 'T').replace(/ ([+-]\d{2})(\d{2})$/, '$1:$2')) / 1000}\x1f${iso}\n\n${files.join('\n')}\n`;

const output = [
  commit('Ann', 'ann@x.io', '2026-11-13 17:09:38 +0200', ['src/a.ts', 'src/b.ts']),
  commit('Bob', 'bob@x.io', '2026-11-11 09:00:00 -0500', ['src/a.ts']),
  commit('Ann', 'ANN@x.io', '2026-11-08 23:30:00 +0000', []),
  commit('Ann', 'ann@x.io', '2025-01-01 10:00:00 +0000', ['old.txt']),
].join('');

test('the counter gives the commits by author, by weekday and hour of the author time, the files by changes, and the days, from output that comes in parts', () => {
  const counter = createStatsCounter({ from: null, to: null });
  for (let at = 0; at < output.length; at += 7) counter.add(output.slice(at, at + 7));
  const stats = counter.result();

  expect(stats.total).toBe(4);
  expect(stats.authors).toEqual([
    { name: 'Ann', email: 'ann@x.io', commits: 3 },
    { name: 'Bob', email: 'bob@x.io', commits: 1 },
  ]);
  expect(stats.weekdays).toEqual([0, 0, 2, 0, 1, 0, 1]);
  expect(stats.hours[17]).toBe(1);
  expect(stats.hours[9]).toBe(1);
  expect(stats.hours[23]).toBe(1);
  expect(stats.hours[10]).toBe(1);
  expect(stats.files).toEqual([
    { path: 'src/a.ts', changes: 2 },
    { path: 'old.txt', changes: 1 },
    { path: 'src/b.ts', changes: 1 },
  ]);
  expect(stats.days.reduce((sum, row) => sum + row.commits, 0)).toBe(4);
  expect(stats.days[0]?.day).toBe(startOfLocalDay(Date.parse('2025-01-01T10:00:00Z')));
});

test('the counter counts only the commits whose author time is in the range', () => {
  const counter = createStatsCounter({ from: Date.parse('2026-11-09T00:00:00Z'), to: Date.parse('2026-11-13T00:00:00Z') });
  counter.add(output);
  const stats = counter.result();

  expect(stats.total).toBe(1);
  expect(stats.authors).toEqual([{ name: 'Bob', email: 'bob@x.io', commits: 1 }]);
  expect(stats.files).toEqual([{ path: 'src/a.ts', changes: 1 }]);
});
