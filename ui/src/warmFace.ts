import { cacheMs, clockOf, keepWarmText, type KeepWarmView } from '@harness/protocol/keep-warm';

export const urgentMs = 2 * 60_000;
const hourMs = 60 * 60_000;

export const keepWarmOffText = (hours: number, minutes: number): string => `Keep warm: a ping each ${minutes} minutes for ${hours} ${hours === 1 ? 'hour' : 'hours'} keeps the cache of this Session.`;

const lasting = (hours: number): string => (hours < 1 ? `${Math.round(hours * 60)} minutes` : `${Number(hours.toFixed(1))} ${hours === 1 ? 'hour' : 'hours'}`);

export const keepWarmPlan = (hours: number, minutes: number): string => `Keep warm starts with this Session: a ping each ${minutes} minutes for ${lasting(hours)}.`;

export function cacheClock(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export function countdown(ms: number): string {
  if (ms < hourMs) return cacheClock(ms);
  const minutes = Math.ceil(ms / 60_000);
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
}

const shortStates: ReadonlyArray<readonly [RegExp, string]> = [
  [/session works/i, 'after this Turn'],
  [/cache is cold/i, 'cache cold'],
  [/did not report|not known when/i, 'point unknown'],
  [/auto-compact|almost full/i, 'context full'],
  [/limit|% or more/i, 'limit'],
  [/your answer/i, 'waits for you'],
  [/quit waits/i, 'quit waits'],
  [/restart waits/i, 'restart waits'],
  [/claude app/i, 'open in the app'],
  [/a cli/i, 'open in a CLI'],
  [/terminal/i, 'in the terminal'],
  [/cannot resume/i, 'cannot resume'],
  [/no transcript/i, 'no transcript'],
];

export const blockedState = (reason: string): string => shortStates.find(([pattern]) => pattern.test(reason))?.[1] ?? 'no ping now';

export type WarmFace = { on: boolean; lead: string; end: string; tone: 'faint' | 'urgent' | 'on' | 'blocked'; hover: string; wait: number | null };

export function nextChange(left: number): number | null {
  if (left <= 0) return null;
  const step = left > hourMs ? 60_000 : 1000;
  return left % step || step;
}

export function warmFace(view: KeepWarmView | undefined, cacheAt: number | null, now: number, hours: number, minutes: number): WarmFace {
  if (view === undefined) {
    const left = cacheAt === null ? 0 : cacheAt + cacheMs - now;
    if (left <= 0) return { on: false, lead: '', end: '', tone: 'faint', hover: keepWarmOffText(hours, minutes), wait: null };
    const whole = Math.ceil(left / 60_000);
    return {
      on: false,
      lead: cacheClock(left),
      end: '',
      tone: left <= urgentMs ? 'urgent' : 'faint',
      hover: `The cache of this Session ends in ${whole} ${whole === 1 ? 'minute' : 'minutes'}. Click to keep it warm: a ping each ${minutes} minutes for ${hours} ${hours === 1 ? 'hour' : 'hours'}.`,
      wait: nextChange(left),
    };
  }
  const end = `until ${clockOf(view.until, now)}`;
  const hover = keepWarmText(view, now);
  if (view.blocked !== null) return { on: true, lead: blockedState(view.blocked), end, tone: 'blocked', hover, wait: null };
  if (view.next === null) return { on: true, lead: 'no more pings', end, tone: 'on', hover, wait: null };
  const left = view.next - now;
  return { on: true, lead: `ping in ${countdown(left)}`, end, tone: 'on', hover, wait: nextChange(left) };
}

export function warmDetail(face: WarmFace, hours: number, minutes: number): string {
  if (face.on && face.lead !== '') return `${face.lead.charAt(0).toUpperCase()}${face.lead.slice(1)} · ${face.end}`;
  const plan = `A ping each ${minutes} minutes for ${lasting(hours)}`;
  return face.lead === '' ? plan : `The cache ends in ${face.lead}. ${plan}`;
}

export const fitWidth = (full: number, end: number, room: number): number => (full <= room ? full : end > 0 && full - end <= room ? full - end : 0);

export function pendingView(cacheAt: number | null, now: number, hours: number, minutes: number): KeepWarmView {
  const live = cacheAt !== null && now - cacheAt < cacheMs;
  return { until: now + hours * hourMs, minutes, next: live ? Math.max(now, cacheAt + minutes * 60_000) : null, cacheAt, blocked: live ? null : 'the cache is cold' };
}
