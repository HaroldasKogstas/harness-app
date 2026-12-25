import { clock, compareText, day, modelLabel, sameDay, weekday, wholeMinute } from '@harness/extension-api';
import type { Choices } from './shared.ts';

const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

export const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
export const whole = (value: number): string => value.toLocaleString('en-US');
export const cost = (value: number): string => dollars.format(value);
export const amount = (value: number, measure: Choices['measure']): string => (measure === 'cost' ? cost(value) : compact.format(value));
export const axisAmount = (value: number, measure: Choices['measure']): string => (measure === 'tokens' ? compact.format(value) : value < 1 ? cost(value) : `$${compact.format(value)}`);
export const counted = (count: number, one: string, many: string): string => `${whole(count)} ${count === 1 ? one : many}`;
export const percent = (share: number): string => (share > 0 && share < 0.005 ? '<1%' : `${Math.round(share * 100)}%`);

export function duration(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  const hours = Math.floor(minutes / 60);
  return hours === 0 ? `${minutes}m` : `${whole(hours)}h ${minutes % 60}m`;
}

const minuteMs = 60_000;
const hourMs = 60 * minuteMs;
const dayMs = 24 * hourMs;

function until(at: number, now: number): string {
  const left = at - now;
  if (left < hourMs) return `in ${Math.max(1, Math.round(left / minuteMs))} min`;
  if (left < 2 * dayMs) return `in ${counted(Math.floor(left / hourMs), 'hour', 'hours')}`;
  return `in ${Math.floor(left / dayMs)} days`;
}

export function whenText(time: number, now: number): string {
  const at = wholeMinute(time);
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const date = sameDay(at, now) ? 'today' : sameDay(at, tomorrow) ? 'tomorrow' : `${weekday(at)} ${day(at, now)}`;
  return at <= now ? `${date} ${clock(at)}` : `${date} ${clock(at)}, ${until(at, now)}`;
}

const originNames: Record<string, string> = { app: 'App', cli: 'CLI', rider: 'Rider', harness: 'Harness', unknown: 'Unknown' };
const tokenNames: Record<string, string> = { input: 'Input', output: 'Output', 'cache-reads': 'Cache reads', 'cache-writes': 'Cache writes', 'web-searches': 'Web searches' };
const agentNames: Record<string, string> = { main: 'Main Session', subagents: 'Subagents' };

const errorNames: Record<string, string> = { authentication_failed: 'Sign-in failed', oauth_org_not_allowed: 'Organization not allowed' };

export function errorName(error: string): string {
  const words = error.replace(/_/g, ' ');
  return errorNames[error] ?? `${words.slice(0, 1).toUpperCase()}${words.slice(1)}`;
}

export const originName = (origin: string): string => originNames[origin] ?? origin;
export const modelTitle = (model: string): string => (model === 'unknown' ? 'Unknown' : modelLabel(model));

const partsOf = (path: string): string[] => path.split(/[\\/]+/).filter(Boolean);

export function projectNames(paths: readonly string[]): (path: string) => string {
  const nameOf = (path: string, count: number): string => partsOf(path).slice(-count).join('\\') || path;
  const names = new Map<string, string>();
  for (const path of [...new Set(paths)].sort(compareText)) {
    let count = 1;
    const rivals = paths.filter((other) => other.toLowerCase() !== path.toLowerCase());
    while (count < partsOf(path).length && rivals.some((other) => nameOf(other, count).toLowerCase() === nameOf(path, count).toLowerCase())) count++;
    names.set(path, nameOf(path, count));
  }
  return (path) => names.get(path) ?? nameOf(path, 1);
}

export function stackTitles(stackBy: Choices['stackBy'], stacks: readonly string[]): (stack: string) => string {
  const project = stackBy === 'project' ? projectNames(stacks.filter((stack) => stack !== 'unknown')) : null;
  return (stack) => {
    if (stack === 'Other') return stack;
    if (stack === 'unknown') return stackBy === 'project' ? 'No Project' : 'Unknown';
    if (project !== null) return project(stack);
    if (stackBy === 'origin') return originName(stack);
    if (stackBy === 'token-type') return tokenNames[stack] ?? stack;
    if (stackBy === 'subagent') return agentNames[stack] ?? stack;
    const [model = stack, ...effort] = stack.split(' · ');
    return [modelTitle(model), ...effort].join(' · ');
  };
}
