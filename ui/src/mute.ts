import { formatStamp } from './chat/format.ts';
const year = 365 * 24 * 60 * 60 * 1000;

export const muteForever = (until: number, now: number): boolean => until - now > year;

export const maxMuteHours = 999;

export function muteHours(text: string): number | null {
  const value = text.trim().replace(',', '.');
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(value)) return null;
  const hours = Number(value);
  return hours > 0 && hours <= maxMuteHours ? hours : null;
}

export function muteLeft(until: number, now: number): string | null {
  if (muteForever(until, now)) return null;
  const minutes = Math.max(1, Math.ceil((until - now) / 60_000));
  return minutes <= 60 ? `${minutes}m` : `${Math.ceil(minutes / 60)}h`;
}

export function muteHint(until: number | null, now: number): string {
  if (until === null) return 'Mute the sounds until you turn them on. Right-click for a time.';
  if (muteForever(until, now)) return 'Sounds are muted. Click to turn sounds on.';
  return `Sounds muted until ${formatStamp(new Date(until).toISOString(), new Date(now))}. Click to turn sounds on.`;
}
