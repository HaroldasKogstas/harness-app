import { formatTime } from './chat/format.ts';
const year = 365 * 24 * 60 * 60 * 1000;

export const muteForever = (until: number, now: number): boolean => until - now > year;

export function muteLeft(until: number, now: number): string | null {
  if (muteForever(until, now)) return null;
  const minutes = Math.max(1, Math.ceil((until - now) / 60_000));
  return minutes <= 60 ? `${minutes}m` : `${Math.ceil(minutes / 60)}h`;
}

export function muteHint(until: number | null, now: number): string {
  if (until === null) return 'Mute the sounds for 1 hour. Right-click for other times.';
  if (muteForever(until, now)) return 'Sounds muted until you turn them on. Click to turn sounds on.';
  return `Sounds muted until ${formatTime(new Date(until).toISOString())}. Click to turn sounds on.`;
}
