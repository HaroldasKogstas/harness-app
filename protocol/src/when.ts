export type When = number | string | Date;

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const minuteMs = 60_000;

const dateOf = (at: When): Date => (at instanceof Date ? at : new Date(at));
const two = (value: number): string => String(value).padStart(2, '0');
const known = (date: Date): boolean => !Number.isNaN(date.getTime());

export const sameDay = (a: When, b: When): boolean => dateOf(a).toDateString() === dateOf(b).toDateString();

export function clock(at: When): string {
  const date = dateOf(at);
  return known(date) ? `${two(date.getHours())}:${two(date.getMinutes())}` : '';
}

export function clockSeconds(at: When): string {
  const date = dateOf(at);
  return known(date) ? `${clock(date)}:${two(date.getSeconds())}` : '';
}

export function day(at: When, now: When = Date.now()): string {
  const date = dateOf(at);
  if (!known(date)) return '';
  const year = date.getFullYear();
  return `${date.getDate()} ${months[date.getMonth()]}${year === dateOf(now).getFullYear() ? '' : ` ${year}`}`;
}

export function dayWithYear(at: When): string {
  const date = dateOf(at);
  return known(date) ? `${date.getDate()} ${months[date.getMonth()]} ${date.getFullYear()}` : '';
}

export function stamp(at: When, now: When = Date.now()): string {
  const date = dateOf(at);
  if (!known(date)) return '';
  return sameDay(date, now) ? clock(date) : `${day(date, now)} ${clock(date)}`;
}

export function fullTime(at: When): string {
  const date = dateOf(at);
  return known(date) ? `${weekday(date)} ${dayWithYear(date)} ${clockSeconds(date)}` : '';
}

export function weekday(at: When): string {
  const date = dateOf(at);
  return known(date) ? weekdays[date.getDay()] ?? '' : '';
}

export function ago(at: When, now: When = Date.now()): string {
  const minutes = Math.floor((dateOf(now).getTime() - dateOf(at).getTime()) / minuteMs);
  if (Number.isNaN(minutes)) return '';
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h`;
  if (minutes < 7 * 24 * 60) return `${Math.floor(minutes / (24 * 60))}d`;
  return `${Math.floor(minutes / (7 * 24 * 60))}w`;
}
