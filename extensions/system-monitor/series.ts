import type { SystemHistory } from '@harness/extension-api';

export function appendSample(series: SystemHistory, time: number, values: Readonly<Record<string, number>>): SystemHistory {
  const keys = Object.keys(series.values);
  const size = series.values[keys[0] ?? '']?.length ?? 0;
  const index = Math.floor((time - series.start) / series.step);
  if (size === 0 || index < 0) return series;
  const shift = Math.max(0, index - size + 1);
  const at = index - shift;
  const next: SystemHistory = { start: series.start + shift * series.step, step: series.step, values: {}, counts: {} };
  for (const key of keys) {
    const kept = Math.max(0, size - shift);
    const list = [...(series.values[key] ?? []).slice(size - kept), ...new Array<number | null>(size - kept).fill(null)];
    const tally = [...(series.counts[key] ?? []).slice(size - kept), ...new Array<number>(size - kept).fill(0)];
    const value = values[key];
    if (value !== undefined) {
      const count = tally[at] ?? 0;
      list[at] = ((list[at] ?? 0) * count + value) / (count + 1);
      tally[at] = count + 1;
    }
    next.values[key] = list;
    next.counts[key] = tally;
  }
  return next;
}

export const bridgedGap = 3000;

export function valueAt(series: SystemHistory, key: string, time: number): number | null {
  const list = series.values[key];
  if (list === undefined) return null;
  const place = (time - series.start) / series.step - 0.5;
  let low = Math.floor(place);
  let high = low + 1;
  const reach = Math.floor(bridgedGap / series.step);
  if ((list[low] ?? null) === null || (list[high] ?? null) === null) {
    while (low >= 0 && high - low <= reach + 1 && (list[low] ?? null) === null) low--;
    while (high < list.length && high - low <= reach + 1 && (list[high] ?? null) === null) high++;
    if (low < 0 || high >= list.length || high - low - 1 > reach) {
      const near = Math.floor(place);
      return place - near < 0.5 ? (list[near] ?? null) : (list[near + 1] ?? null);
    }
  }
  const a = list[low] ?? 0;
  const b = list[high] ?? 0;
  const part = (1 - Math.cos(((place - low) / (high - low)) * Math.PI)) / 2;
  return a + (b - a) * part;
}

export function lastOf(series: SystemHistory, key: string): number | null {
  const list = series.values[key] ?? [];
  for (let index = list.length - 1; index >= 0; index--) if (list[index] != null) return list[index] ?? null;
  return null;
}

export function highest(series: SystemHistory, keys: readonly string[]): number {
  let top = 0;
  for (const key of keys) for (const value of series.values[key] ?? []) if (value !== null && value > top) top = value;
  return top;
}
