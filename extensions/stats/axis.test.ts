import { expect, test } from 'vitest';
import { fullLabel, needsYear, sharedStarts, slotsOf, tickLabel, ticksOf } from './axis.ts';

const day = (date: string): number => new Date(`${date}T00:00:00`).getTime();

test('the slots run from the range start, or from the first bucket for all time, to the end of the range, with a slot for each day that has no use', () => {
  expect(slotsOf([day('2026-11-10'), day('2026-11-12')], { from: day('2026-11-09'), to: day('2026-11-14') }, 'day')).toEqual([day('2026-11-09'), day('2026-11-10'), day('2026-11-11'), day('2026-11-12'), day('2026-11-13')]);
  expect(slotsOf([day('2026-11-11')], { from: 0, to: day('2026-11-14') }, 'day')).toEqual([day('2026-11-11'), day('2026-11-12'), day('2026-11-13')]);
  expect(slotsOf([], { from: 0, to: day('2026-11-14') }, 'day')).toEqual([]);
  expect(slotsOf([day('2026-09-01')], { from: 0, to: day('2026-11-14') }, 'month')).toEqual([day('2026-09-01'), day('2026-10-01'), day('2026-11-01')]);
  expect(slotsOf([day('2026-11-02')], { from: day('2026-11-01'), to: day('2026-11-14') }, 'week')).toEqual([day('2026-10-26'), day('2026-11-02'), day('2026-11-09')]);
});

test('with all time and the same Per, the Usage chart and the Words chart start at the first day of the data of both, also when one chart has no data on that day', () => {
  const usage = [day('2026-07-13'), day('2026-07-20')];
  const words = [day('2026-07-12'), day('2026-07-19')];
  const range = { from: 0, to: day('2026-07-22') };
  const usageSlots = slotsOf([...usage, ...sharedStarts({ range: 'all', per: 'day' }, { range: 'all', per: 'day', first: words[0] ?? null })], range, 'day');
  const wordSlots = slotsOf([...words, ...sharedStarts({ range: 'all', per: 'day' }, { range: 'all', per: 'day', first: usage[0] ?? null })], range, 'day');
  expect(usageSlots).toEqual(wordSlots);
  expect(usageSlots[0]).toBe(day('2026-07-12'));
  expect(sharedStarts({ range: 'all', per: 'day' }, { range: 'all', per: 'month', first: day('2026-07-01') })).toEqual([]);
  expect(sharedStarts({ range: '30d', per: 'day' }, { range: 'all', per: 'day', first: day('2026-07-01') })).toEqual([]);
});

test('a label shows the year only when the slots reach into another year than this one, and the hover gives the full date', () => {
  const now = day('2026-11-13');
  expect(needsYear([day('2026-07-01'), day('2026-11-13')], now)).toBe(false);
  expect(needsYear([day('2025-12-30'), day('2026-01-02')], now)).toBe(true);
  expect(tickLabel(day('2026-11-12'), 'day', false)).not.toContain('2026');
  expect(tickLabel(day('2026-11-12'), 'day', true)).toContain('2026');
  expect(tickLabel(day('2026-11-01'), 'month', false)).not.toContain('2026');
  expect(tickLabel(day('2026-01-01'), 'year', false)).toBe('2026');
  expect(fullLabel(day('2026-11-12'), 'day')).toBe(new Date(day('2026-11-12')).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }));
  expect(fullLabel(day('2026-11-09'), 'week')).toMatch(/^Week of .*2026/);
});

test('with 150 days and more, the ticks thin out until each label shows whole, with no overlap, inside the width', () => {
  for (const [count, width] of [
    [150, 900],
    [150, 1400],
    [400, 900],
    [1200, 2400],
    [7, 900],
    [1, 900],
  ] as const) {
    const label = 56;
    const ticks = ticksOf(count, width, label, 'day');
    expect(ticks.length).toBeGreaterThan(0);
    for (const [index, tick] of ticks.entries()) {
      expect(tick.left).toBeGreaterThanOrEqual(0);
      expect(tick.left + label).toBeLessThanOrEqual(width);
      const previous = ticks[index - 1];
      if (previous !== undefined) expect(tick.left).toBeGreaterThanOrEqual(previous.left + label + 12);
    }
  }
  expect(ticksOf(7, 900, 56, 'day').map((tick) => tick.index)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  expect(ticksOf(150, 900, 56, 'day').length).toBeLessThanOrEqual(Math.floor(900 / 68));
  expect(ticksOf(0, 900, 56, 'day')).toEqual([]);
  expect(ticksOf(10, 0, 56, 'day')).toEqual([]);
});
