import { pers, ranges, type Choices } from './shared.ts';

export const rangeNames: Record<(typeof ranges)[number], string> = { today: 'Today', '7d': '7 days', '30d': '30 days', month: 'This month', year: 'This year', all: 'All time', custom: 'Custom' };
export const perNames: Record<(typeof pers)[number], string> = { day: 'Day', week: 'Week', month: 'Month', year: 'Year' };

function startOfDay(time: number): number {
  const date = new Date(time);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

export function rangeOf(choices: Pick<Choices, 'range' | 'from' | 'to'>, now: number): { from: number; to: number } {
  const today = startOfDay(now);
  const tomorrow = new Date(new Date(today).setDate(new Date(today).getDate() + 1)).getTime();
  const date = new Date(today);
  if (choices.range === 'today') return { from: today, to: tomorrow };
  if (choices.range === '7d') return { from: new Date(date.setDate(date.getDate() - 6)).getTime(), to: tomorrow };
  if (choices.range === '30d') return { from: new Date(date.setDate(date.getDate() - 29)).getTime(), to: tomorrow };
  if (choices.range === 'month') return { from: new Date(date.getFullYear(), date.getMonth(), 1).getTime(), to: tomorrow };
  if (choices.range === 'year') return { from: new Date(date.getFullYear(), 0, 1).getTime(), to: tomorrow };
  if (choices.range === 'all') return { from: 0, to: tomorrow };
  const [first, end] = [choices.from ?? 0, choices.to ?? today].sort((a, b) => a - b);
  const last = new Date(end ?? today);
  return { from: first ?? 0, to: new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1).getTime() };
}

export function customOf(range: { from: number; to: number }, first: number | null): { range: 'custom'; from: number | null; to: number } {
  return { range: 'custom', from: range.from > 0 ? range.from : first, to: startOfDay(range.to - 1) };
}

export const dateValue = (time: number | null): string => {
  if (time === null) return '';
  const date = new Date(time);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

export const timeOfDate = (value: string): number | null => (value === '' ? null : new Date(`${value}T00:00:00`).getTime());
