import type { LimitView } from '@harness/protocol';
import type { Log } from '@harness/protocol/log';
import { limitKind, limitName } from '@harness/protocol/usage';
import { compareText } from '@harness/protocol/list-sort';
import { callEach } from '../listeners.ts';
import type { UsageRecord } from './usage-record.ts';
import type { UsageRun } from './usage-run.ts';

export type LimitSource = 'usage-run' | 'rate-limit-event' | 'app-history';

export type Reading = { limit: string; percent: number; resetsAt: number | null; asOf: number; source: LimitSource };

export type Forecast = { percentAtReset: number; reachesAt: number | null };

export type Limit = LimitView;

export type LimitReadings = {
  latest(): Limit[];
  subscribe(listener: (limit: Limit) => void): () => void;
  failedAt(): number | null;
  subscribeRun(listener: () => void): () => void;
  add(readings: readonly Reading[]): void;
  windowShown(shown: boolean): void;
  away(away: boolean): void;
  hold(on: boolean): void;
  close(): void;
};

export type LimitReadingsOptions = {
  record: Pick<UsageRecord, 'addReadings' | 'latestReadings'>;
  runUsage(signal: AbortSignal): Promise<UsageRun>;
  runLimitMs?: number;
  log?: Log;
};

export { limitKind, limitName };

export const usageRunLimitMs = 60_000;

const minute = 60_000;
const hour = 60 * minute;
const period = 5 * minute;

export const windowOf = (limit: string): number | null => (limit === 'five_hour' ? 5 * hour : limit.startsWith('seven_day') ? 7 * 24 * hour : null);

export function forecastOf(reading: Reading): Forecast | null {
  const window = windowOf(reading.limit);
  if (window === null || reading.resetsAt === null) return null;
  const windowStart = reading.resetsAt - window;
  const elapsed = reading.asOf - windowStart;
  if (elapsed < (window === 5 * hour ? 30 * minute : 12 * hour)) return null;
  if (reading.percent <= 0) return { percentAtReset: 0, reachesAt: null };
  const percentAtReset = (reading.percent * window) / elapsed;
  return { percentAtReset, reachesAt: percentAtReset > 100 ? windowStart + (100 * elapsed) / reading.percent : null };
}

const obj = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
const num = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);

export function readingsOfRateLimit(info: unknown, asOf: number): Reading[] {
  const found = new Map<string, Reading>();
  const take = (limit: string, window: Record<string, unknown> | undefined): void => {
    const utilization = num(window?.utilization);
    if (utilization === undefined || found.has(limit)) return;
    const resetsAt = num(window?.resetsAt);
    found.set(limit, { limit, percent: utilization * 100, resetsAt: resetsAt === undefined ? null : resetsAt * 1000, asOf, source: 'rate-limit-event' });
  };
  for (const [limit, window] of Object.entries(obj(obj(info)?.unifiedWindows) ?? {})) take(limit, obj(window));
  const own = obj(info)?.rateLimitType;
  if (typeof own === 'string') take(own, obj(info));
  return [...found.values()];
}

function kindOf(row: Record<string, unknown>): string {
  const kind = String(row.kind);
  if (kind === 'session') return 'five_hour';
  if (kind === 'weekly_all') return 'seven_day';
  const model = String(obj(obj(obj(row.scope)?.model))?.display_name ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  return kind === 'weekly_scoped' && model !== '' ? `seven_day_${model}` : kind;
}

export function readingsOfUsageReport(report: unknown, asOf: number): Reading[] | null {
  const rateLimits = obj(obj(report)?.rate_limits);
  const limits = rateLimits?.limits;
  if (!Array.isArray(limits)) return null;
  const extra = obj(rateLimits?.extra_usage);
  const used = num(extra?.used_credits);
  const cap = num(extra?.monthly_limit);
  const credits: Reading[] = extra?.is_enabled === true && used !== undefined && cap !== undefined && cap > 0 ? [{ limit: 'overage', percent: (used / cap) * 100, resetsAt: null, asOf, source: 'usage-run' }] : [];
  const rows = limits.flatMap((item): Reading[] => {
    const row = obj(item);
    const percent = num(row?.percent);
    if (row === undefined || percent === undefined || typeof row.kind !== 'string') return [];
    const resetsAt = typeof row.resets_at === 'string' ? Date.parse(row.resets_at) : NaN;
    return [{ limit: kindOf(row), percent, resetsAt: Number.isFinite(resetsAt) ? resetsAt : null, asOf, source: 'usage-run' }];
  });
  return [...rows, ...credits];
}

const usageLine = /^Current (session|week)(?: \(([^)]+)\))?: (\d+(?:\.\d+)?)% used\b(.*)$/;
const resetText = /\bresets (?:([A-Z][a-z]{2}) (\d{1,2})(?:,| at) )?(\d{1,2})(?::(\d{2}))? ?(am|pm)\b/i;
const monthNames = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function resetOf(text: string, asOf: number): number | null {
  const found = resetText.exec(text);
  if (found === null) return null;
  const [, monthName, date, hours, minutes = '0', half = ''] = found;
  const now = new Date(asOf);
  const hour = (Number(hours) % 12) + (half.toLowerCase() === 'pm' ? 12 : 0);
  if (monthName === undefined) {
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, Number(minutes)).getTime();
    return today > asOf ? today : new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, hour, Number(minutes)).getTime();
  }
  const month = monthNames.indexOf(monthName.toLowerCase());
  if (month < 0) return null;
  const year = now.getFullYear() + (month < now.getMonth() ? 1 : 0);
  return new Date(year, month, Number(date), hour, Number(minutes)).getTime();
}

export function readingsOfUsageText(text: string | null, asOf: number): Reading[] | null {
  const readings = (text ?? '').split('\n').flatMap((line): Reading[] => {
    const found = usageLine.exec(line.trim());
    if (found === null) return [];
    const [, window, scope = 'all models', percent, rest = ''] = found;
    const model = scope.toLowerCase().replace(/ only$/, '').replace(/[^a-z0-9]/g, '');
    const limit = window === 'session' ? 'five_hour' : model === 'allmodels' ? 'seven_day' : `seven_day_${model}`;
    return [{ limit, percent: Number(percent), resetsAt: resetOf(rest, asOf), asOf, source: 'usage-run' }];
  });
  return readings.length === 0 ? null : readings;
}

export function limitNow(reading: Reading, lastRun: number, now: number): Limit {
  const name = limitName(reading.limit);
  if (reading.limit === 'five_hour' && lastRun > reading.asOf) return { ...reading, name, percent: 0, resetsAt: null, asOf: lastRun, forecast: null, applies: false };
  if (reading.resetsAt !== null && reading.resetsAt <= now) return { ...reading, name, percent: 0, resetsAt: null, forecast: null };
  const forecast = reading.percent >= 100 ? null : forecastOf(reading);
  return { ...reading, name, forecast: forecast !== null && forecast.reachesAt !== null && forecast.reachesAt <= now ? null : forecast };
}

export function openLimitReadings(options: LimitReadingsOptions): LimitReadings {
  const merged = (reading: Reading): Reading => ({ ...reading, limit: limitKind(reading.limit) });
  const newest = new Map<string, Reading>();
  for (const reading of options.record.latestReadings().map(merged)) if ((newest.get(reading.limit)?.asOf ?? -Infinity) < reading.asOf) newest.set(reading.limit, reading);
  const listeners = new Set<(limit: Limit) => void>();
  const runListeners = new Set<() => void>();
  let shown = false;
  let away = false;
  let held = false;
  let lastAttempt = -Infinity;
  let lastRun = Math.max(-Infinity, ...[...newest.values()].filter((reading) => reading.source === 'usage-run').map((reading) => reading.asOf));
  let failures = 0;
  let failedAt: number | null = null;
  let busy = false;
  let closed = false;
  let timer: NodeJS.Timeout | undefined;
  let resetTimer: NodeJS.Timeout | undefined;
  let resetsSeen = Date.now();

  const view = (reading: Reading): Limit => limitNow(reading, lastRun, Date.now());

  const active = (): boolean => (shown && !away) || held;

  function ended(failed: boolean): void {
    failures = failed ? failures + 1 : 0;
    const next = failed ? lastAttempt : null;
    if (next === failedAt) return;
    failedAt = next;
    callEach(runListeners, []);
  }

  function watchResets(): void {
    clearTimeout(resetTimer);
    resetTimer = undefined;
    const next = Math.min(...[...newest.values()].map((reading) => reading.resetsAt ?? Infinity).filter((at) => at > resetsSeen));
    if (closed || !Number.isFinite(next)) return;
    resetTimer = setTimeout(
      () => {
        const now = Date.now();
        if (now < next) return watchResets();
        for (const reading of newest.values()) if (reading.resetsAt !== null && reading.resetsAt > resetsSeen && reading.resetsAt <= now) callEach(listeners, [view(reading)]);
        resetsSeen = now;
        watchResets();
      },
      Math.min(2 ** 31 - 1, Math.max(0, next - Date.now())),
    );
  }

  function add(readings: readonly Reading[]): void {
    options.record.addReadings(readings);
    const fiveHour = newest.get('five_hour');
    const appliedBefore = fiveHour === undefined ? true : view(fiveHour).applies !== false;
    for (const reading of readings.map(merged)) {
      if (reading.source === 'usage-run') lastRun = Math.max(lastRun, reading.asOf);
      const known = newest.get(reading.limit);
      if (known !== undefined && known.asOf >= reading.asOf) continue;
      newest.set(reading.limit, reading);
      callEach(listeners, [view(reading)]);
    }
    const fiveHourNow = newest.get('five_hour');
    if (fiveHourNow === fiveHour && fiveHour !== undefined && appliedBefore !== (view(fiveHour).applies !== false)) callEach(listeners, [view(fiveHour)]);
    watchResets();
  }

  function schedule(): void {
    clearTimeout(timer);
    timer = undefined;
    if (closed || busy || !active()) return;
    const due = Math.max(lastRun + period, lastAttempt + Math.min(hour, period * 2 ** failures));
    timer = setTimeout(() => void run(), Math.max(0, due - Date.now()));
  }

  async function run(): Promise<void> {
    if (busy || closed) return;
    busy = true;
    lastAttempt = Date.now();
    try {
      const abort = new AbortController();
      let timer: NodeJS.Timeout | undefined;
      const late = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          abort.abort();
          reject(new Error(`The /usage run took more than ${(options.runLimitMs ?? usageRunLimitMs) / 1000} s.`));
        }, options.runLimitMs ?? usageRunLimitMs);
      });
      const done = await Promise.race([options.runUsage(abort.signal), late]).finally(() => clearTimeout(timer));
      if (done.readings !== null && !closed) add(done.readings);
      if (done.readings === null) options.log?.('usage-run-refused', { subtype: done.subtype, isError: done.isError, result: done.result });
      ended(done.readings === null);
    } catch (error) {
      options.log?.('usage-run-failed', { error: String(error) });
      ended(true);
    } finally {
      busy = false;
      schedule();
    }
  }

  watchResets();

  return {
    latest: () => [...newest.values()].sort((a, b) => compareText(a.limit, b.limit)).map(view),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    failedAt: () => failedAt,
    subscribeRun(listener) {
      runListeners.add(listener);
      return () => runListeners.delete(listener);
    },
    add(readings) {
      add(readings);
      schedule();
    },
    windowShown(value) {
      shown = value;
      schedule();
    },
    away(value) {
      away = value;
      schedule();
    },
    hold(value) {
      if (held === value) return;
      held = value;
      schedule();
    },
    close() {
      closed = true;
      clearTimeout(timer);
      clearTimeout(resetTimer);
    },
  };
}

export function limitHitOf(info: unknown, sessionId: string, at: number): { sessionId: string; limit: string; resetsAt: number | null; time: number } | null {
  const fields = obj(info);
  const resetsAt = num(fields?.resetsAt);
  if (fields?.status !== 'rejected' || (typeof fields.rateLimitType !== 'string' && resetsAt === undefined)) return null;
  return { sessionId, limit: typeof fields.rateLimitType === 'string' ? limitKind(fields.rateLimitType) : 'unknown', resetsAt: resetsAt === undefined ? null : resetsAt * 1000, time: at };
}
