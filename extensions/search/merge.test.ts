import { expect, test } from 'vitest';
import type { SearchResult } from '@harness/extension-api';
import { mergeSources, resultOrder, type Source } from './merge.ts';

const result = (sessionId: string, score: number, lastActivity: number, weak = false): SearchResult => ({
  sessionId,
  origin: 'harness',
  name: `Fix the build ${sessionId}`,
  archived: false,
  unimportant: false,
  project: { name: 'demo-game', path: 'C:\\work\\demo' },
  lastActivity,
  created: lastActivity,
  length: 4,
  size: 100,
  hits: 1,
  snippets: [],
  match: { score, why: '' },
  ...(weak ? { weak: true } : {}),
});

const ids = (sources: readonly Source[], sort: Parameters<typeof resultOrder>[0] = 'match', reversed = false) => {
  const merged = mergeSources(sources, resultOrder(sort, reversed));
  return { rows: merged.rows.map((row) => `${row.device ?? 'here'}:${row.result.sessionId}`), short: merged.short };
};

test('the scores of each Device count on one scale: the raw score is the shown score times the top of its Device', () => {
  const here: Source = { device: null, results: [result('a1', 1, 10), result('a2', 0.5, 20)], total: 2, top: 0.4 };
  const laptop: Source = { device: 'travel-laptop', results: [result('b1', 1, 30), result('b2', 0.25, 40)], total: 2, top: 0.8 };
  expect(ids([here, laptop]).rows).toEqual(['travel-laptop:b1', 'here:a1', 'travel-laptop:b2', 'here:a2']);
  const merged = mergeSources([here, laptop], resultOrder('match', false));
  expect(merged.rows.map((row) => row.result.match?.score)).toEqual([1, 0.5, 0.25, 0.25]);
});

test('strong matches of all Devices come before the weak ones, also in a sort by date', () => {
  const here: Source = { device: null, results: [result('a1', 1, 10), result('a2', 0.9, 50, true)], total: 2, top: 1 };
  const laptop: Source = { device: 'travel-laptop', results: [result('b1', 0.2, 5), result('b2', 0.3, 60, true)], total: 2, top: 1 };
  expect(ids([here, laptop], 'activity').rows).toEqual(['here:a1', 'travel-laptop:b1', 'travel-laptop:b2', 'here:a2']);
  expect(ids([here, laptop], 'activity', true).rows).toEqual(['travel-laptop:b1', 'here:a1', 'here:a2', 'travel-laptop:b2']);
});

test('the merge stops where a Device has more results that are not read yet, and names that Device', () => {
  const here: Source = { device: null, results: [result('a1', 1, 10), result('a2', 0.8, 10), result('a3', 0.1, 10)], total: 3, top: 1 };
  const laptop: Source = { device: 'travel-laptop', results: [result('b1', 0.9, 10), result('b2', 0.7, 10)], total: 60, top: 1 };
  expect(ids([here, laptop])).toEqual({ rows: ['here:a1', 'travel-laptop:b1', 'here:a2', 'travel-laptop:b2'], short: ['travel-laptop'] });
  const done: Source = { ...laptop, total: 2 };
  expect(ids([here, done])).toEqual({ rows: ['here:a1', 'travel-laptop:b1', 'here:a2', 'travel-laptop:b2', 'here:a3'], short: [] });
});

test('a Device of an older build with no top keeps its own scale', () => {
  const here: Source = { device: null, results: [result('a1', 1, 10)], total: 1, top: 0.5 };
  const laptop: Source = { device: 'travel-laptop', results: [result('b1', 0.9, 10)], total: 1, top: null };
  expect(ids([here, laptop]).rows).toEqual(['here:a1', 'travel-laptop:b1']);
});
