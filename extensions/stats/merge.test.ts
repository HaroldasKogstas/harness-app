import { expect, test } from 'vitest';
import { mergeLimits, mergeStats, mergeSums, streaksOf, type HomeOf } from './merge.ts';
import type { Limit, Stats, Sums } from './shared.ts';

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
  const merged = mergeSums([{ device: null, value: sums(mine, 'a', 10) }, { device: 'travel-laptop', value: sums('D:\\code\\demo-game', 'b', 5) }], true, homeOf);
  expect(merged.buckets).toEqual([{ start: day(1), stack: mine, tokens: 15, cost: 2 }]);
  expect(merged.projects).toEqual([{ project: mine, tokens: 15, cost: 2, last: 10 }]);
  expect(merged.sessions.map((row) => [row.device, row.sessionId, row.project])).toEqual([[null, 'a', mine], ['travel-laptop', 'b', mine]]);
  expect(merged.noPrice).toEqual(['made-up-model']);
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
