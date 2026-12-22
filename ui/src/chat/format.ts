import type { Origin } from '@harness/protocol/sessions';
import { clock, day, weekday } from '@harness/protocol/when';

export { stamp as formatStamp } from '@harness/protocol/when';

export function formatDuration(ms: number): string {
  const seconds = ms > 0 ? Math.max(1, Math.round(ms / 1000)) : 0;
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export function formatTokens(count: number): string {
  if (count < 1000) return String(count);
  const [value, unit] = count < 999_950 ? [count / 1000, 'k'] : [count / 1_000_000, 'M'];
  return `${value.toFixed(1).replace(/\.0$/, '')}${unit}`;
}

export function oneLine(text: string): string {
  const [first = '', ...rest] = text.trim().split(/\r?\n/);
  const line = first.replace(/\s+/g, ' ').trimEnd();
  return rest.length > 0 ? `${line}…` : line;
}

export const formatStart = (iso: string, now: Date = new Date()): string => [weekday(iso), day(iso, now), clock(iso)].join(' ');

const families = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?(?:\[1m\])?$/;
const oldFamilies = /^claude-(\d+)(?:-(\d{1,2}))?-([a-z]+)(?:-\d{8})?$/;

export function modelName(id: string): string {
  const capital = (family: string): string => family.charAt(0).toUpperCase() + family.slice(1);
  const match = families.exec(id);
  if (match !== null) return `${capital(match[1] ?? '')} ${match[2]}${match[3] === undefined ? '' : `.${match[3]}`}`;
  const old = oldFamilies.exec(id);
  if (old !== null) return `${capital(old[3] ?? '')} ${old[1]}${old[2] === undefined ? '' : `.${old[2]}`}`;
  return id;
}

const effortWords = /^Set (?:the )?effort(?: level)? to `?([\w-]+)`?/;
const modelWords = /^Set (?:the )?model to `?([^`\n]+?)`?(?= and saved| with | ·|\.?(?:\n|$))/;

const shownModel = (name: string): string => {
  const known = modelName(name.trim());
  return known.charAt(0).toUpperCase() + known.slice(1);
};

export function settingLine(command: string, output: string, sending = false): string | null {
  const [, name, arg = ''] = /^\/(model|effort)(?:\s+(\S+))?\s*$/.exec(command.trim()) ?? [];
  if (name === undefined) return null;
  if (sending && arg !== '') return name === 'model' ? `Model: ${shownModel(arg)}` : `Effort: ${arg}`;
  if (/^Kept the model/.test(output)) return 'Model: not changed';
  const said = (name === 'model' ? modelWords : effortWords).exec(output)?.[1];
  if (said === undefined) return null;
  const effort = name === 'model' ? (/ with `?([\w-]+)`? effort/.exec(output)?.[1] ?? /· `?([\w-]+)`? effort/.exec(output)?.[1]) : undefined;
  return [name === 'model' ? `Model: ${shownModel(said)}` : `Effort: ${said}`, ...(effort === undefined ? [] : [`effort ${effort}`]), ...(/default for new sessions|Saved as the default/i.test(output) ? ['also the default for new Sessions'] : [])].join(' · ');
}

const places: Record<Origin, string> = { app: 'the Claude app', cli: 'the CLI', rider: 'Rider', harness: 'the Harness' };

export function originText(origin: Origin, version: string | null): string {
  return `started in ${places[origin]}${version === null ? '' : ` (${version})`}`;
}
