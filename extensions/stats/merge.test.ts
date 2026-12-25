import { expect, test } from 'vitest';
import { fitsRange } from './joined.ts';
import { gapOf, mergeLimits, mergeStats, mergeSummary, mergeSums, sinceSlot, streaksOf, type HomeOf } from './merge.ts';
import { rangeAt, rangeOver } from './range.ts';
import type { Limit, Stats, Summary, Sums } from './shared.ts';

const day = (date: number): number => new Date(2026, 9, date).getTime();

const mine = 'C:\\work\\demo-game';

const homeOf: HomeOf = (device, path) => (device !== null && path === 'D:\\code\\demo-game' ? mine : path);

const hours = (at: number, ms: number): number[] => Array.from({ length: 24 }, (_, hour) => (hour === at ? ms : 0));

const stats = (days: number[], fields: Partial<Stats> = {}): Stats => ({
  heatmap: days.map((date) => ({ day: day(date), tokens: 100, cost: 1 })),
  streaks: { current: 0, longest: days.length, activeDays: days.length },
  sessionsByOrigin: { app: 2 },
  promptsByOrigin: { app: 5 },
  workMs: 1000,
  peakHour: 9,
  linesByProject: [{ project: mine, added: 10, removed: 1 }],
  models: [{ model: 'claude-opus-5', tokens: 100, share: 1 }],
  favoriteModel: 'claude-opus-5',
  efforts: [{ effort: 'high', share: 1 }],
  fastShare: 0,
  cacheShare: 0.5,
  averageContext: 100,
  tools: [{ name: 'Edit', calls: 3 }],
  subagents: 1,
  webSearches: 0,
  webFetches: 0,
  compactions: { manual: 1, auto: 0 },
  apiErrors: [],
  limitHits: 0,
  records: { biggestDay: { day: day(1), tokens: 100 }, longestSession: { sessionId: 'a', name: 'A', workMs: 500 }, costliestSession: { sessionId: 'a', name: 'A', cost: 2 } },
  limitHistory: [{ limit: 'five_hour', name: '5-hour limit', end: day(2), percent: 30 }],
  weights: { context: 100, replies: 1, hours: hours(9, 1000) },
  ...fields,
});

test('the sums of two PCs add up per slot and per stack, the joined Project is one row, and each Session keeps its PC', () => {
  const sums = (project: string, sessionId: string, tokens: number): Sums => ({ buckets: [{ start: day(1), stack: project, tokens, cost: 1 }], projects: [{ project, tokens, cost: 1, last: tokens }], sessions: [{ sessionId, name: null, project, deleted: false, tokens, cost: 1, last: tokens }], noPrice: ['made-up-model'] });
  const merged = mergeSums([{ device: null, value: sums(mine, 'a', 10) }, { device: 'travel-laptop', value: sums('D:\\code\\demo-game', 'b', 5) }], 'project', homeOf);
  expect(merged.buckets).toEqual([{ start: day(1), stack: mine, tokens: 15, cost: 2 }]);
  expect(merged.projects).toEqual([{ project: mine, tokens: 15, cost: 2, last: 10 }]);
  expect(merged.sessions.map((row) => [row.device, row.sessionId, row.project])).toEqual([[null, 'a', mine], ['travel-laptop', 'b', mine]]);
  expect(merged.noPrice).toEqual(['made-up-model']);
});

test('a PC in another time zone keeps its own days, also the home PC of a phone: each day is one column with the whole sum', () => {
  const hour = 3_600_000;
  const at = (gap: number): Sums => ({ buckets: [5, 6].map((date) => ({ start: day(date) + gap * hour, stack: 'claude-opus-5', tokens: 100, cost: 1 })), projects: [], sessions: [], noPrice: [] });
  for (const [home = 0, other = 0] of [[-10, -10], [7, 0], [0, -10]])
    expect(mergeSums([{ device: null, value: at(home) }, { device: 'travel-laptop', value: at(other) }], 'model', homeOf).buckets.map(({ start, tokens }) => [start, tokens])).toEqual([[day(5), 200], [day(6), 200]]);
  const use = { tokens: 100, cost: 1 };
  const summary = (gap: number): Summary => ({ today: use, week: use, month: use, year: use, total: use, heatmap: [{ day: day(6) + gap * hour, ...use }] });
  expect([-10, 0, 7].map((gap) => gapOf(summary(gap)) / hour)).toEqual([-10, 0, 7]);
  const now = day(6) - 8 * hour;
  const week = { range: '7d', from: null, to: null } as const;
  expect(rangeAt(week, now, -10 * hour)).toEqual({ from: day(0) - 10 * hour, to: day(7) - 10 * hour });
  expect(rangeAt(week, now, 0)).toEqual({ from: day(-1), to: day(6) });
  expect(rangeOver(week, now, [0, -10 * hour])).toEqual({ from: day(-1), to: day(7) });
  expect(rangeAt({ ...week, range: 'all' }, now, -10 * hour).from).toBe(0);
  expect(streaksOf([day(4), day(5), day(6)], now).current).toBe(3);
});

test('a streak comes from the joined days, not from the larger number', () => {
  const two = mergeStats([{ device: null, value: stats([1, 2, 5]) }, { device: 'travel-laptop', value: stats([3, 4]) }], homeOf, day(6));
  expect(two?.streaks).toEqual({ current: 5, longest: 5, activeDays: 5 });
  expect(streaksOf([day(1), day(2), day(4)], day(9))).toEqual({ current: 0, longest: 2, activeDays: 3 });
  expect(streaksOf([24, 25, 26].map(day), day(26)).current).toBe(3);
});

test('shares and averages count each PC by its weight, records keep their PC, and the same Limit window shows once', () => {
  const laptop = stats([2], {
    models: [{ model: 'claude-sonnet-5', tokens: 300, share: 1 }],
    efforts: [{ effort: 'low', share: 1 }],
    fastShare: 1,
    cacheShare: 0.9,
    linesByProject: [{ project: 'D:\\code\\demo-game', added: 5, removed: 5 }],
    records: { biggestDay: null, longestSession: { sessionId: 'b', name: 'B', workMs: 900 }, costliestSession: null },
    limitHistory: [{ limit: 'five_hour', name: '5-hour limit', end: day(2) + 60_000, percent: 80 }],
    weights: { context: 300, replies: 1, hours: hours(21, 5000) },
  });
  const merged = mergeStats([{ device: null, value: stats([1]) }, { device: 'travel-laptop', value: laptop }], homeOf, day(2));
  expect(merged).toMatchObject({ onePc: false, favoriteModel: 'claude-sonnet-5', fastShare: 0.75, averageContext: 200, peakHour: 21, workMs: 2000, sessionsByOrigin: { app: 4 }, linesByProject: [{ project: mine, added: 15, removed: 6 }], efforts: [{ effort: 'low', share: 0.75 }, { effort: 'high', share: 0.25 }], tools: [{ name: 'Edit', calls: 6 }] });
  expect(merged?.cacheShare).toBeCloseTo(0.8);
  expect(merged?.records.longestSession).toMatchObject({ sessionId: 'b', device: 'travel-laptop' });
  expect(merged?.records.costliestSession).toMatchObject({ sessionId: 'a', device: null });
  expect(merged?.limitHistory).toEqual([{ limit: 'five_hour', name: '5-hour limit', end: day(2), percent: 80 }]);
});

test('a PC of an older version gives no weights, so the parts that cannot be added show this PC and say it', () => {
  const { weights: _weights, ...older } = stats([2], { cacheShare: 0.9, peakHour: 21, averageContext: 900 });
  expect(mergeStats([{ device: null, value: stats([1]) }, { device: 'travel-laptop', value: older }], homeOf, day(2))).toMatchObject({ onePc: true, cacheShare: 0.5, averageContext: 100, peakHour: 9, workMs: 2000 });
});

test('a Limit counts for the account, so the newest reading of each Limit shows once', () => {
  const limit = (name: string, percent: number, asOf: number): Limit => ({ limit: name, name, percent, resetsAt: null, asOf, source: 'usage-run', forecast: null });
  expect(mergeLimits([{ device: null, value: [limit('five_hour', 10, 1), limit('seven_day', 20, 9)] }, { device: 'travel-laptop', value: [limit('five_hour', 30, 5), limit('seven_day', 15, 2)] }]).map((item) => [item.limit, item.percent])).toEqual([['five_hour', 30], ['seven_day', 20]]);
});

const one = (tokens: number) => ({ tokens, cost: 0 });

test('the last known summary of a PC that is off since yesterday counts its days again: its today is over', () => {
  const now = new Date(2026, 9, 14, 9).getTime();
  const own: Summary = { today: one(1), week: one(2), month: one(3), year: one(4), total: one(5), heatmap: [{ day: day(14), ...one(1) }] };
  const laptop: Summary = { today: one(100), week: one(100), month: one(130), year: one(130), total: one(900), heatmap: [{ day: day(1), ...one(30) }, { day: day(13), ...one(100) }] };
  const merged = (since: number) => mergeSummary([{ device: null, value: own }, { device: 'travel-laptop', value: laptop, since }], now);
  expect(merged(new Date(2026, 9, 13, 20).getTime())).toMatchObject({ today: one(1), week: one(102), month: one(133), year: one(134), total: one(905) });
  expect(merged(new Date(2026, 9, 14, 1).getTime()).today).toEqual(one(101));
});

test('the last known sums of a range stand for the same range a few days later, without the days before it, and never for another range', () => {
  const range = (from: number, to: number, change = {}) => ({ from: day(from), to: day(to), per: 'day', stackBy: 'model', ...change });
  const at = day(20) + 1000;
  expect(fitsRange(range(1, 21), range(1, 21), at)).toBe(true);
  expect(fitsRange(range(1, 21), range(1, 24), at)).toBe(true);
  expect(fitsRange(range(1, 21), range(3, 23), at)).toBe(true);
  expect(fitsRange(range(1, 21), range(15, 23), at)).toBe(false);
  expect(fitsRange(range(20, 21), range(21, 22), at)).toBe(false);
  expect(fitsRange(range(1, 10), range(1, 21), at)).toBe(false);
  expect(fitsRange(range(1, 21), range(1, 21, { stackBy: 'project' }), at)).toBe(false);
  const value = { buckets: [{ start: day(1) }, { start: day(3) }] };
  expect(sinceSlot([{ device: 'travel-laptop', value, since: at }, { device: 'old-tower', value }], day(3)).map((part) => part.value.buckets.length)).toEqual([1, 2]);
});
