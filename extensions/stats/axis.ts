import type { Per } from '@harness/extension-api';

export function bucketStart(time: number, per: Per): number {
  const date = new Date(time);
  if (per === 'year') return new Date(date.getFullYear(), 0, 1).getTime();
  if (per === 'month') return new Date(date.getFullYear(), date.getMonth(), 1).getTime();
  const back = per === 'week' ? (date.getDay() + 6) % 7 : 0;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - back).getTime();
}

function nextStart(start: number, per: Per): number {
  const date = new Date(start);
  if (per === 'year') return new Date(date.getFullYear() + 1, 0, 1).getTime();
  if (per === 'month') return new Date(date.getFullYear(), date.getMonth() + 1, 1).getTime();
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + (per === 'week' ? 7 : 1)).getTime();
}

export function slotsOf(starts: readonly number[], range: { from: number; to: number }, per: Per): number[] {
  const known = [...starts].sort((a, b) => a - b);
  const first = Math.min(...(range.from > 0 ? [bucketStart(range.from, per)] : []), ...known.slice(0, 1));
  if (!Number.isFinite(first)) return [];
  const last = Math.max(bucketStart(range.to - 1, per), ...known.slice(-1));
  const slots: number[] = [];
  for (let start = first; start <= last; start = nextStart(start, per)) slots.push(start);
  return slots;
}

export type ChartFirst = { range: string; per: Per; first: number | null };

export function sharedStarts(mine: { range: string; per: Per }, other: ChartFirst | null): number[] {
  return mine.range === 'all' && other !== null && other.range === 'all' && mine.per === other.per && other.first !== null ? [other.first] : [];
}

export function needsYear(slots: readonly number[], now: number): boolean {
  const years = new Set([...slots, now].map((start) => new Date(start).getFullYear()));
  return years.size > 1;
}

export function tickLabel(start: number, per: Per, withYear: boolean): string {
  const date = new Date(start);
  if (per === 'year') return String(date.getFullYear());
  const year = withYear ? { year: 'numeric' as const } : {};
  if (per === 'month') return date.toLocaleDateString(undefined, { month: 'short', ...year });
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...year });
}

export function fullLabel(start: number, per: Per): string {
  const date = new Date(start);
  if (per === 'year') return String(date.getFullYear());
  if (per === 'month') return date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const day = date.toLocaleDateString(undefined, { weekday: per === 'day' ? 'long' : undefined, month: 'long', day: 'numeric', year: 'numeric' });
  return per === 'week' ? `Week of ${day}` : day;
}

const niceSteps: Record<Per, readonly number[]> = { day: [1, 2, 3, 7, 14, 28, 56, 91, 182, 364], week: [1, 2, 4, 8, 13, 26, 52], month: [1, 2, 3, 6, 12], year: [1, 2, 5, 10] };

export type Tick = { index: number; left: number };

export function ticksOf(count: number, width: number, labelWidth: number, per: Per, gap = 12): Tick[] {
  if (count === 0 || width <= 0 || labelWidth <= 0) return [];
  const column = width / count;
  const wanted = Math.ceil((labelWidth + gap) / column);
  const step = niceSteps[per].find((nice) => nice >= wanted) ?? wanted;
  const ticks: Tick[] = [];
  let right = -Infinity;
  for (let index = 0; index < count; index += step) {
    const left = Math.min(Math.max((index + 0.5) * column - labelWidth / 2, 0), width - labelWidth);
    if (left < 0 || left < right + gap) continue;
    ticks.push({ index, left });
    right = left + labelWidth;
  }
  return ticks;
}
