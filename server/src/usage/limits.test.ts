import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { migrations } from '../migrations.ts';
import { openSideStore, type SideStore } from '../side-store.ts';
import { forecastOf, limitHitOf, limitName, limitNow, openLimitReadings, readingsOfRateLimit, readingsOfUsageReport, readingsOfUsageText, type LimitReadings, type Reading } from './limits.ts';
import { openUsageRecord, type UsageRecord } from './usage-record.ts';

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
const start = Date.parse('2026-11-01T10:00:00Z');

let tmp: string;
let store: SideStore;
let record: UsageRecord;
let readings: LimitReadings | undefined;
let runs: number;
let answer: () => Promise<Reading[] | null>;

beforeEach(async () => {
  vi.useFakeTimers({ now: start, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-limits-'));
  store = openSideStore(path.join(tmp, 'data'), migrations);
  record = openUsageRecord({
    db: store.db,
    transcripts: { subscribe: () => () => {} },
    sessions: { list: () => [], subscribe: () => () => {} },
    device: 'PC-1',
    claudeFolder: path.join(tmp, 'claude'),
    appDataFolder: null,
    events: { emit: () => {} },
  });
  vi.useRealTimers();
  await record.ready;
  vi.useFakeTimers({ now: start, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  runs = 0;
  signals = [];
  logged.length = 0;
  fields.length = 0;
  answer = async () => [{ limit: 'five_hour', percent: 10, resetsAt: Date.now() + 2 * hour, asOf: Date.now(), source: 'usage-run' }];
});

afterEach(async () => {
  readings?.close();
  readings = undefined;
  vi.useRealTimers();
  await record.close();
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

let signals: AbortSignal[] = [];

const logged: string[] = [];
const fields: unknown[] = [];

function open(): LimitReadings {
  readings = openLimitReadings({
    record,
    runUsage: async (signal) => {
      runs++;
      signals.push(signal);
      const found = await answer();
      return found === null ? { readings: null, subtype: 'error_during_execution', isError: true, result: 'Not logged in' } : { readings: found, subtype: 'success', isError: false, result: '' };
    },
    log: (event, detail) => {
      logged.push(event);
      fields.push(detail);
    },
  });
  return readings;
}

test('each rateLimitType is its own Limit with its name, and a kind that the Harness does not know shows under its own name', () => {
  expect(['five_hour', 'seven_day', 'seven_day_opus', 'seven_day_sonnet', 'seven_day_overage_included', 'overage', 'new_kind'].map(limitName)).toEqual([
    '5-hour limit',
    'Weekly limit',
    'Weekly limit, Opus',
    'Weekly limit, Sonnet',
    'Weekly limit, Fable',
    'Usage credits',
    'new_kind',
  ]);
});

test('a rate_limit_event gives a reading for each Limit with a percent, from its unified windows and its own Limit', () => {
  const info = {
    status: 'allowed',
    rateLimitType: 'seven_day_opus',
    utilization: 0.5,
    resetsAt: 1793500000,
    unifiedWindows: { five_hour: { utilization: 0.12, resetsAt: 1793487000, status: 'allowed' }, seven_day: { utilization: 0.74, resetsAt: 1793491200, status: 'allowed' }, other: { status: 'allowed' } },
  };

  expect(readingsOfRateLimit(info, start)).toEqual([
    { limit: 'five_hour', percent: 12, resetsAt: 1793487000000, asOf: start, source: 'rate-limit-event' },
    { limit: 'seven_day', percent: 74, resetsAt: 1793491200000, asOf: start, source: 'rate-limit-event' },
    { limit: 'seven_day_opus', percent: 50, resetsAt: 1793500000000, asOf: start, source: 'rate-limit-event' },
  ]);
  expect(readingsOfRateLimit({ status: 'allowed', rateLimitType: 'five_hour' }, start)).toEqual([]);
});

test('the usage_report of a /usage run gives a reading for each Limit row', () => {
  const report = {
    session: { total_cost_usd: 0 },
    rate_limits: {
      limits: [
        { kind: 'session', group: 'session', percent: 31, resets_at: '2026-11-01T12:00:00Z', severity: 'normal', is_active: true },
        { kind: 'weekly_all', group: 'weekly', percent: 64, resets_at: '2026-11-03T08:00:00Z', severity: 'normal', is_active: false },
        { kind: 'weekly_scoped', group: 'weekly', percent: 12, resets_at: null, scope: { model: { display_name: 'Opus' } }, severity: 'normal', is_active: false },
        { kind: 'brand_new', group: 'weekly', percent: 5, resets_at: null, severity: 'normal', is_active: false },
      ],
    },
  };

  expect(readingsOfUsageReport(report, start)).toEqual([
    { limit: 'five_hour', percent: 31, resetsAt: Date.parse('2026-11-01T12:00:00Z'), asOf: start, source: 'usage-run' },
    { limit: 'seven_day', percent: 64, resetsAt: Date.parse('2026-11-03T08:00:00Z'), asOf: start, source: 'usage-run' },
    { limit: 'seven_day_opus', percent: 12, resetsAt: null, asOf: start, source: 'usage-run' },
    { limit: 'brand_new', percent: 5, resetsAt: null, asOf: start, source: 'usage-run' },
  ]);
  expect(readingsOfUsageReport({ session: {}, rate_limits: null }, start)).toBeNull();
});

test('a scoped weekly row of any model is its own weekly Limit, and the usage credits come from the used credits of the monthly limit while they are on', () => {
  const report = {
    rate_limits: {
      limits: [{ kind: 'weekly_scoped', group: 'weekly', percent: 3, resets_at: '2026-11-08T00:00:00+00:00', scope: { model: { display_name: 'Fable' }, surface: null }, severity: 'normal', is_active: false }],
      extra_usage: { is_enabled: true, monthly_limit: 5000, used_credits: 1250, utilization: null, currency: 'USD' },
    },
  };

  const found = readingsOfUsageReport(report, start) ?? [];

  expect(found.map((reading) => [reading.limit, limitName(reading.limit), reading.percent])).toEqual([
    ['seven_day_fable', 'Weekly limit, Fable', 3],
    ['overage', 'Usage credits', 25],
  ]);
  expect(readingsOfUsageReport({ rate_limits: { limits: [], extra_usage: { is_enabled: false, monthly_limit: null, used_credits: null, utilization: null } } }, start)).toEqual([]);
});

test('the burn forecast is the percent at the reset time at the current pace, with the time of the Limit above 100%, and the usage credits have none', () => {
  const reading = (limit: string, percent: number, resetsAt: number): Reading => ({ limit, percent, resetsAt, asOf: start, source: 'usage-run' });

  expect(forecastOf(reading('five_hour', 20, start + 4 * hour))).toEqual({ percentAtReset: 100, reachesAt: null });
  expect(forecastOf(reading('five_hour', 50, start + 4 * hour))).toEqual({ percentAtReset: 250, reachesAt: start + hour });
  expect(forecastOf(reading('seven_day', 10, start + 6 * day))).toEqual({ percentAtReset: 70, reachesAt: null });
  expect(forecastOf(reading('overage', 10, start + day))).toBeNull();
});

test('the burn forecast waits for 30 minutes of a 5-hour Limit window and 12 hours of a weekly Limit window', () => {
  const reading = (limit: string, percent: number, resetsAt: number): Reading => ({ limit, percent, resetsAt, asOf: start, source: 'usage-run' });

  expect(forecastOf(reading('five_hour', 9, start + 5 * hour - 7 * minute))).toBeNull();
  expect(forecastOf(reading('five_hour', 9, start + 4.5 * hour))).toEqual({ percentAtReset: 90, reachesAt: null });
  expect(forecastOf(reading('seven_day', 5, start + 7 * day - 11 * hour))).toBeNull();
  expect(forecastOf(reading('seven_day_fable', 5, start + 7 * day - 11 * hour))).toBeNull();
  expect(forecastOf(reading('seven_day', 5, start + 7 * day - 12 * hour))?.reachesAt).toBeNull();
});

test('the /usage run goes every 5 minutes while the window shows, one at a time, and the usage record keeps every reading', async () => {
  const limits = open();
  expect(runs).toBe(0);

  limits.windowShown(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(runs).toBe(1);
  await vi.advanceTimersByTimeAsync(5 * minute);
  expect(runs).toBe(2);
  await vi.advanceTimersByTimeAsync(5 * minute);
  expect(runs).toBe(3);

  limits.windowShown(false);
  await vi.advanceTimersByTimeAsync(20 * minute);
  expect(runs).toBe(3);
  expect(record.limitReadings().filter((row) => row.source === 'usage-run')).toHaveLength(3);
});

test('no /usage run goes while the user is Away, and one run goes at once when he comes back', async () => {
  const limits = open();
  limits.windowShown(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(runs).toBe(1);

  limits.away(true);
  await vi.advanceTimersByTimeAsync(8 * hour);
  expect(runs).toBe(1);
  limits.away(false);
  await vi.advanceTimersByTimeAsync(0);
  expect(runs).toBe(2);
});

test('only one run goes at a time, and a refused run keeps the last reading with its "as of" time', async () => {
  let finish: (value: Reading[] | null) => void = () => {};
  answer = () => new Promise((resolve) => (finish = resolve));
  const limits = open();
  limits.windowShown(true);
  await vi.advanceTimersByTimeAsync(0);
  limits.windowShown(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(runs).toBe(1);

  finish([{ limit: 'five_hour', percent: 10, resetsAt: start + hour, asOf: start, source: 'usage-run' }]);
  await vi.advanceTimersByTimeAsync(5 * minute);
  finish(null);
  await vi.advanceTimersByTimeAsync(0);

  expect(limits.latest()).toEqual([{ limit: 'five_hour', name: '5-hour limit', percent: 10, resetsAt: start + hour, asOf: start, source: 'usage-run', forecast: forecastOf({ limit: 'five_hour', percent: 10, resetsAt: start + hour, asOf: start, source: 'usage-run' }) }]);
});

test('for each Limit the newest reading wins, from any source, and each new reading goes out as a live event', () => {
  const limits = open();
  const events: string[] = [];
  limits.subscribe((limit) => events.push(`${limit.limit} ${limit.percent}`));

  limits.add([
    { limit: 'seven_day', percent: 40, resetsAt: start + day, asOf: start - minute, source: 'usage-run' },
    { limit: 'seven_day', percent: 41, resetsAt: start + day, asOf: start, source: 'rate-limit-event' },
    { limit: 'seven_day', percent: 39, resetsAt: start + day, asOf: start - 2 * minute, source: 'app-history' },
  ]);

  expect(limits.latest().map((limit) => [limit.limit, limit.percent, limit.source])).toEqual([['seven_day', 41, 'rate-limit-event']]);
  expect(events).toEqual(['seven_day 40', 'seven_day 41']);
  readings?.close();
  expect(open().latest().map((limit) => limit.percent)).toEqual([41]);
});

test('no 5-hour limit applies when a /usage run after the newest 5-hour reading gave no 5-hour row, and that differs from a 5-hour window that ended with no new one', () => {
  const fiveHour = (percent: number, resetsAt: number | null, asOf = start, source: Reading['source'] = 'rate-limit-event'): Reading => ({ limit: 'five_hour', percent, resetsAt, asOf, source });
  const shown = (reading: Reading, lastRun: number, now: number) => {
    const { percent, resetsAt, asOf, forecast, applies } = limitNow(reading, lastRun, now);
    return { percent, resetsAt, asOf, forecast, applies };
  };

  expect(shown(fiveHour(29, start + 2 * hour), start + hour, start + hour)).toEqual({ percent: 0, resetsAt: null, asOf: start + hour, forecast: null, applies: false });
  expect(shown(fiveHour(29, start + 2 * hour), start + 18 * hour, start + 18 * hour).applies).toBe(false);
  expect(shown(fiveHour(29, start + 2 * hour, start, 'usage-run'), start, start + minute)).toMatchObject({ percent: 29, resetsAt: start + 2 * hour, applies: undefined });
  expect(shown(fiveHour(29, start + 2 * hour, start + 2 * minute), start + minute, start + 3 * minute)).toMatchObject({ percent: 29, applies: undefined });
  expect(shown(fiveHour(29, start + 2 * hour), -Infinity, start + 3 * hour)).toEqual({ percent: 0, resetsAt: null, asOf: start, forecast: null, applies: undefined });
  expect(shown(fiveHour(0, null, start, 'usage-run'), start, start + minute)).toEqual({ percent: 0, resetsAt: null, asOf: start, forecast: null, applies: undefined });
  expect(limitNow({ limit: 'seven_day', percent: 14, resetsAt: start + day, asOf: start - hour, source: 'rate-limit-event' }, start, start).applies).toBeUndefined();
});

test('a /usage run with no 5-hour row sends the 5-hour limit out as not applied, a new 5-hour reading brings it back, and a reset time that passes sends the Limit out at 0%', async () => {
  const limits = open();
  const events: string[] = [];
  limits.subscribe((limit) => events.push(`${limit.limit} ${limit.percent} ${limit.resetsAt === null ? 'none' : 'reset'}${limit.applies === false ? ' off' : ''}`));

  limits.add([fiveHourAt(29, start + hour, start - minute)]);
  limits.add([{ limit: 'seven_day', percent: 14, resetsAt: start + 6 * day, asOf: start, source: 'usage-run' }]);
  expect(limits.latest().find((limit) => limit.limit === 'five_hour')).toMatchObject({ percent: 0, resetsAt: null, asOf: start, applies: false });
  limits.add([fiveHourAt(3, start + 5 * hour, start + minute)]);
  await vi.advanceTimersByTimeAsync(5 * hour + minute);

  expect(events).toEqual(['five_hour 29 reset', 'seven_day 14 reset', 'five_hour 0 none off', 'five_hour 3 reset', 'five_hour 0 none']);
});

const fiveHourAt = (percent: number, resetsAt: number, asOf: number): Reading => ({ limit: 'five_hour', percent, resetsAt, asOf, source: 'rate-limit-event' });

test('a seven_day_overage_included reading is a reading of the Fable weekly limit, so readings of both kinds give one Fable Limit with the newest value', () => {
  const limits = open();
  const resetsAt = start + 3 * day;
  limits.add([
    { limit: 'seven_day_overage_included', percent: 99, resetsAt, asOf: start - day, source: 'rate-limit-event' },
    { limit: 'seven_day_fable', percent: 100, resetsAt, asOf: start, source: 'usage-run' },
  ]);
  limits.add([{ limit: 'seven_day_overage_included', percent: 98, resetsAt, asOf: start - hour, source: 'rate-limit-event' }]);

  expect(limits.latest().map((limit) => [limit.limit, limit.name, limit.percent])).toEqual([['seven_day_fable', 'Weekly limit, Fable', 100]]);
  limits.add([{ limit: 'seven_day_overage_included', percent: 3, resetsAt: resetsAt + 7 * day, asOf: start + minute, source: 'rate-limit-event' }]);
  expect(limits.latest().map((limit) => [limit.limit, limit.percent])).toEqual([['seven_day_fable', 3]]);
  readings?.close();
  expect(open().latest().map((limit) => [limit.limit, limit.percent])).toEqual([['seven_day_fable', 3]]);
  expect(limitHitOf({ status: 'rejected', rateLimitType: 'seven_day_overage_included', resetsAt: 1793505600 }, 's1', start)?.limit).toBe('seven_day_fable');
});

test('a forecast never shows a time in the past, and a Limit at 100% has no forecast', () => {
  const weekly = (percent: number, asOf: number): Reading => ({ limit: 'seven_day', percent, resetsAt: start + 2 * day, asOf, source: 'usage-run' });

  expect(limitNow(weekly(99, start), start, start).forecast?.reachesAt).toBeGreaterThan(start);
  expect(limitNow(weekly(99, start), start, start + day).forecast).toBeNull();
  expect(limitNow(weekly(100, start), start, start).forecast).toBeNull();
});

test('a rate_limit_event with status rejected is a Limit hit of its Session with its Limit and its reset time, and an allowed one, or one with no Limit and no reset time, is none', () => {
  expect(limitHitOf({ status: 'rejected', rateLimitType: 'five_hour', resetsAt: 1793505600 }, 's1', start)).toEqual({ sessionId: 's1', limit: 'five_hour', resetsAt: 1793505600000, time: start });
  expect(limitHitOf({ status: 'rejected', resetsAt: 1793505600 }, 's1', start)).toEqual({ sessionId: 's1', limit: 'unknown', resetsAt: 1793505600000, time: start });
  expect(limitHitOf({ status: 'rejected', isUsingOverage: false }, 's1', start)).toBeNull();
  expect(limitHitOf({ status: 'allowed_warning', rateLimitType: 'five_hour', utilization: 0.9 }, 's1', start)).toBeNull();
});

test('a /usage run that never ends is aborted after its time limit, so busy clears and the next run starts', async () => {
  answer = () => new Promise(() => {});
  const limits = open();
  limits.windowShown(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(runs).toBe(1);

  await vi.advanceTimersByTimeAsync(60_000);
  expect(signals[0]?.aborted).toBe(true);
  expect(logged).toContain('usage-run-failed');

  await vi.advanceTimersByTimeAsync(9 * minute);
  expect(runs).toBe(2);
});

test('a rate_limit_event reading does not put off the /usage run, so the Limits that only the run reports stay at most 5 minutes old', async () => {
  const limits = open();
  limits.windowShown(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(runs).toBe(1);

  for (let at = 1; at <= 5; at++) {
    await vi.advanceTimersByTimeAsync(minute);
    limits.add([{ limit: 'five_hour', percent: 10 + at, resetsAt: start + hour, asOf: Date.now(), source: 'rate-limit-event' }]);
  }

  expect(runs).toBe(2);
});

test('failed /usage runs in a row double the wait up to 1 hour, log the result of the run, and show the time of the last failed try, and a run that works goes back to 5 minutes', async () => {
  answer = async () => null;
  const limits = open();
  const changes: Array<number | null> = [];
  limits.subscribeRun(() => changes.push(limits.failedAt()));
  expect(limits.failedAt()).toBeNull();
  limits.windowShown(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(runs).toBe(1);
  expect(limits.failedAt()).toBe(start);
  expect(logged).toEqual(['usage-run-refused']);
  expect(fields).toEqual([{ subtype: 'error_during_execution', isError: true, result: 'Not logged in' }]);

  const runsAfter = async (minutes: number): Promise<number> => {
    await vi.advanceTimersByTimeAsync(minutes * minute);
    return runs;
  };
  expect([await runsAfter(9), await runsAfter(1)]).toEqual([1, 2]);
  expect([await runsAfter(19), await runsAfter(1)]).toEqual([2, 3]);
  expect([await runsAfter(39), await runsAfter(1)]).toEqual([3, 4]);
  expect([await runsAfter(59), await runsAfter(1)]).toEqual([4, 5]);
  expect([await runsAfter(59), await runsAfter(1)]).toEqual([5, 6]);
  expect(limits.failedAt()).toBe(Date.now());

  answer = async () => [{ limit: 'five_hour', percent: 10, resetsAt: Date.now() + 2 * hour, asOf: Date.now(), source: 'usage-run' }];
  expect([await runsAfter(59), await runsAfter(1)]).toEqual([6, 7]);
  expect(limits.failedAt()).toBeNull();
  expect([await runsAfter(4), await runsAfter(1)]).toEqual([7, 8]);
  expect(changes).toHaveLength(7);
  expect(changes.at(-1)).toBeNull();
});

test('the text of a /usage run gives the readings when the run has no report', () => {
  const asOf = new Date(2026, 10, 3, 3, 0).getTime();
  const text = [
    'You are currently using your subscription to power your Claude Code usage',
    '',
    'Current session: 12.5% used · resets 2am (Europe/Berlin)',
    'Current week (all models): 18% used · day 3 of 7 · resets Nov 7, 2:10pm (Europe/Berlin)',
    'Current week (Fable): 9% used · resets Jan 2, 12am (Europe/Berlin)',
    'Current week (Sonnet only): 0% used',
    '',
    'Last 24h · 120 requests · 4 sessions',
    '  80%  Long sessions',
  ].join('\n');

  expect(readingsOfUsageText(text, asOf)?.map((reading) => [reading.limit, reading.percent, reading.resetsAt])).toEqual([
    ['five_hour', 12.5, new Date(2026, 10, 4, 2, 0).getTime()],
    ['seven_day', 18, new Date(2026, 10, 7, 14, 10).getTime()],
    ['seven_day_fable', 9, new Date(2027, 0, 2, 0, 0).getTime()],
    ['seven_day_sonnet', 0, null],
  ]);
  expect(readingsOfUsageText('Last 24h · 120 requests', asOf)).toBeNull();
});
