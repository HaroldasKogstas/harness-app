import { day, dayWithYear, weekday, type Per } from '@harness/extension-api';

const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthOf = (date: Date): string => months[date.getMonth()] ?? '';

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

export function needsYear(slots: readonly number[], now: number): boolean {
  const years = new Set([...slots, now].map((start) => new Date(start).getFullYear()));
  return years.size > 1;
}

export function tickLabel(start: number, per: Per, withYear: boolean): string {
  const date = new Date(start);
  if (per === 'year') return String(date.getFullYear());
  if (per === 'month') return withYear ? `${monthOf(date).slice(0, 3)} ${date.getFullYear()}` : monthOf(date).slice(0, 3);
  return withYear ? dayWithYear(date) : day(date, date);
}

export function fullLabel(start: number, per: Per): string {
  const date = new Date(start);
  if (per === 'year') return String(date.getFullYear());
  if (per === 'month') return `${monthOf(date)} ${date.getFullYear()}`;
  return per === 'week' ? `Week of ${dayWithYear(date)}` : `${weekday(date)} ${dayWithYear(date)}`;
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

export function scaleOf(highest: number, whole = false, most = 5): number[] {
  if (!(highest > 0)) return [];
  const rough = highest / most;
  const power = 10 ** Math.floor(Math.log10(rough));
  const nice = ([1, 2, 5, 10].find((step) => step * power >= rough * (1 - 1e-9)) ?? 10) * power;
  const step = whole ? Math.max(1, nice) : nice;
  return Array.from({ length: Math.ceil(highest / step - 1e-9) }, (_, index) => Number(((index + 1) * step).toPrecision(6)));
}
