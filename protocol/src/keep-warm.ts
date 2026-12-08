export const keepWarmPing = 'Keep warm ping from the Harness. Answer with the one word "ok" and do nothing else.';

export const cacheMs = 60 * 60_000;
export const cacheNoticeMs = 50 * 60_000;
export const keepWarmMinMs = 60_000;
export const keepWarmMaxMs = 7 * 24 * 60 * 60_000;

export const isKeepWarmPing = (text: string): boolean => text.trim() === keepWarmPing;

export type KeepWarmView = { until: number; minutes: number; next: number | null; cacheAt: number | null; blocked: string | null };

export type WarmCandidate = { sessionId: string; cacheAt: number; size: number };

export type WarmCause = 'you' | 'agent' | 'all' | 'ended' | 'cold';

export type WarmSwitch = { id: number; at: number; on: boolean; until: number | null; minutes: number | null; cause: WarmCause | null };

export type KeepWarmArgs = { action: 'off' } | { action: 'on'; ms?: number; minutes?: number };

export const keepWarmForm = 'Use /keep-warm [how long] [interval], for example /keep-warm 5h, /keep-warm 24h 30m, or /keep-warm off. How long: 1m to 7 days, a plain number is hours. Interval: 1 to 59 minutes.';

export function parseKeepWarm(arg: string): KeepWarmArgs | null {
  const words = arg.trim().toLowerCase().split(/\s+/).filter((word) => word !== '');
  if (words.length === 1 && words[0] === 'off') return { action: 'off' };
  if (words.length === 1 && words[0] === 'on') return { action: 'on' };
  if (words.length > 2) return null;
  const [length, every] = words;
  const args: { action: 'on'; ms?: number; minutes?: number } = { action: 'on' };
  if (length !== undefined) {
    const found = /^(\d+(?:\.\d+)?)([hm]?)$/.exec(length);
    if (found === null) return null;
    const ms = Math.round(Number(found[1]) * (found[2] === 'm' ? 1 : 60)) * 60_000;
    if (ms < keepWarmMinMs || ms > keepWarmMaxMs) return null;
    args.ms = ms;
  }
  if (every !== undefined) {
    const found = /^(\d+)m?$/.exec(every);
    if (found === null) return null;
    const minutes = Number(found[1]);
    if (minutes < 1 || minutes > 59) return null;
    args.minutes = minutes;
  }
  return args;
}

export const clockOf = (at: number, now: number): string =>
  new Date(at).toLocaleString([], at - now > 20 * 60 * 60_000 ? { weekday: 'short', hour: '2-digit', minute: '2-digit' } : { hour: '2-digit', minute: '2-digit' });

export function keepWarmText(view: KeepWarmView | undefined, now = Date.now()): string {
  if (view === undefined) return 'Keep warm is off.';
  const until = `Keep warm until ${clockOf(view.until, now)}`;
  if (view.blocked !== null) return `${until} · no ping now: ${view.blocked}`;
  if (view.next === null) return `${until} · no more pings`;
  return `${until} · next ping ${clockOf(view.next, now)}`;
}

export function isPingContent(content: unknown): boolean {
  if (typeof content === 'string') return isKeepWarmPing(content);
  if (!Array.isArray(content)) return false;
  const texts = content.flatMap((block: unknown) => (block !== null && typeof block === 'object' && (block as { type?: unknown }).type === 'text' && typeof (block as { text?: unknown }).text === 'string' ? [(block as { text: string }).text] : []));
  return texts.length > 0 && isKeepWarmPing(texts.join('\n'));
}
