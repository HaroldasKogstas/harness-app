import type { Origin } from '@harness/protocol/sessions';

export function formatDuration(ms: number): string {
  const seconds = ms > 0 ? Math.max(1, Math.round(ms / 1000)) : 0;
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export function formatTokens(count: number): string {
  if (count < 1000) return String(count);
  const [value, unit] = count < 1_000_000 ? [count / 1000, 'k'] : [count / 1_000_000, 'M'];
  return `${value.toFixed(1).replace(/\.0$/, '')}${unit}`;
}

export function oneLine(text: string): string {
  const [first = '', ...rest] = text.trim().split(/\r?\n/);
  const line = first.replace(/\s+/g, ' ').trimEnd();
  return rest.length > 0 ? `${line}…` : line;
}

export function formatTime(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
}

export function formatStamp(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (date.toDateString() === now.toDateString()) return formatTime(iso);
  return `${new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(date)} ${formatTime(iso)}`;
}

export function formatFullStamp(iso: string): string {
  return new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
}

export function formatStart(iso: string, now = new Date()): string {
  const date = new Date(iso);
  const options: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' };
  if (date.getFullYear() !== now.getFullYear()) options.year = 'numeric';
  const parts = new Intl.DateTimeFormat('en-GB', options).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes): string[] => parts.filter((item) => item.type === type).map((item) => item.value);
  return [...part('weekday'), ...part('day'), ...part('month'), ...part('year'), formatTime(iso)].join(' ');
}

const families = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/;
const oldFamilies = /^claude-(\d+)(?:-(\d{1,2}))?-([a-z]+)(?:-\d{8})?$/;

export function modelName(id: string): string {
  const capital = (family: string): string => family.charAt(0).toUpperCase() + family.slice(1);
  const match = families.exec(id);
  if (match !== null) return `${capital(match[1] ?? '')} ${match[2]}${match[3] === undefined ? '' : `.${match[3]}`}`;
  const old = oldFamilies.exec(id);
  if (old !== null) return `${capital(old[3] ?? '')} ${old[1]}${old[2] === undefined ? '' : `.${old[2]}`}`;
  return id;
}

const places: Record<Origin, string> = { app: 'the Claude app', cli: 'the CLI', rider: 'Rider', harness: 'the Harness' };

export function originText(origin: Origin, version: string | null): string {
  return `started in ${places[origin]}${version === null ? '' : ` (${version})`}`;
}
