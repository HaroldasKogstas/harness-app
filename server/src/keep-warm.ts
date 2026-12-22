import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { cacheMs, keepWarmPing, keepWarmText, type KeepWarmView, type WarmCandidate, type WarmCause, type WarmSwitch } from '@harness/protocol/keep-warm';
import { limitMark, limitWait } from './keep-going.ts';
import { callEach } from './listeners.ts';

export const fullMargin = 5_000;
export const pingWaitMs = 5 * 60_000;
export const lateMs = 30_000;
export const coldsToStop = 2;
export const coldText = 'the cache is cold, so Keep warm waits for your next Prompt';
export const fullText = 'the context is near the point of the Auto-compact window, so a ping would compact the Session';
export const unreadText = 'the Engine did not report the point of the Auto-compact window, so a ping could compact the Session';
export const pointWaitMs = 60_000;
export const workText = 'the Session works';
export const stoppedText = 'Keep warm stopped: two pings in a row found the cache cold, so each ping paid for a full read of the context';

type Reading = Parameters<typeof limitWait>[0][number];

export type WarmFacts = { at: number; until: number; minutes: number; cacheAt: number | null; idle: boolean; blocked: string | null; full: boolean };

export type WarmStep = { next: number | null; blocked: string | null; send: boolean };

export function warmStep(facts: WarmFacts): WarmStep {
  const { at, cacheAt } = facts;
  if (facts.blocked !== null) return { next: null, blocked: facts.blocked, send: false };
  if (!facts.idle) return { next: null, blocked: workText, send: false };
  if (cacheAt === null || at - cacheAt >= cacheMs - lateMs) return { next: null, blocked: coldText, send: false };
  if (facts.full) return { next: null, blocked: fullText, send: false };
  const next = cacheAt + facts.minutes * 60_000;
  if (next >= facts.until) return { next: null, blocked: null, send: false };
  return { next, blocked: null, send: next <= at };
}

export async function pingCheck(read: () => Promise<{ autoCompactThreshold?: number; isAutoCompactEnabled: boolean } | null>, length: number | null, waitMs = pointWaitMs): Promise<string | null> {
  const late = new Promise<null>((resolve) => setTimeout(() => resolve(null), waitMs).unref());
  const usage = await Promise.race([read().catch(() => null), late]);
  if (usage === null || (usage.isAutoCompactEnabled && usage.autoCompactThreshold === undefined)) return unreadText;
  return usage.autoCompactThreshold !== undefined && usage.isAutoCompactEnabled && length !== null && length + fullMargin >= usage.autoCompactThreshold ? fullText : null;
}

export type PingUsage = { cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null };

export const coldPing = (usage: PingUsage): boolean => (usage.cache_creation_input_tokens ?? 0) > (usage.cache_read_input_tokens ?? 0);

export type CacheFacts = { sessionId: string; cacheAt: number | null; size: number; held: boolean };

export function warmCandidates(facts: readonly CacheFacts[], on: (sessionId: string) => boolean, at: number): WarmCandidate[] {
  return facts
    .flatMap(({ sessionId, cacheAt, size, held }) => (held || on(sessionId) || cacheAt === null || at - cacheAt >= cacheMs - lateMs ? [] : [{ sessionId, cacheAt, size }]))
    .sort((a, b) => a.cacheAt - b.cacheAt);
}

export type KeepWarmOptions = {
  db: DatabaseSync;
  now?: () => number;
  settings(): { hours: number; minutes: number };
  readings(): readonly Reading[];
  idle(sessionId: string): boolean;
  blocked(sessionId: string): string | null;
  cache(sessionId: string): Promise<{ at: number | null; full: boolean }>;
  check?(sessionId: string): Promise<string | null>;
  send(sessionId: string, text: string): void;
  onStopped(sessionId: string): void;
  known?(sessionId: string): boolean;
  nameOf?(sessionId: string): string | null;
  recent?(): Promise<CacheFacts[]>;
};

export type KeepWarm = {
  on(sessionId: string): boolean;
  set(sessionId: string, on: boolean, hours?: number, minutes?: number, cause?: WarmCause): void;
  switches(sessionId: string): WarmSwitch[];
  onSwitch(listener: (sessionId: string) => void): () => void;
  views(): Record<string, KeepWarmView>;
  quiet(sessionId: string): boolean;
  result(sessionId: string, usage: PingUsage, failed?: boolean): void;
  edge(sessionId: string, edge: 'tools' | 'end'): void;
  tick(): Promise<void>;
  request(input: unknown): Promise<{ ok: boolean; text: string }>;
  candidates(): Promise<WarmCandidate[]>;
  subscribe(listener: (views: Record<string, KeepWarmView>) => void): () => void;
};

export const KeepWarmRequest = z.object({
  action: z.enum(['on', 'off', 'status']),
  sessionId: z.string().min(1),
  hours: z.number().min(1 / 60).max(168).optional(),
  minutes: z.number().int().min(1).max(59).optional(),
});

export function openKeepWarm(options: KeepWarmOptions): KeepWarm {
  const { db } = options;
  const now = options.now ?? Date.now;
  const select = db.prepare('SELECT session_id, until_at, minutes FROM keep_warm');
  const insert = db.prepare('INSERT INTO keep_warm (session_id, until_at, minutes, set_at) VALUES (?, ?, ?, ?) ON CONFLICT (session_id) DO UPDATE SET until_at = excluded.until_at, minutes = excluded.minutes, set_at = excluded.set_at');
  const remove = db.prepare('DELETE FROM keep_warm WHERE session_id = ?');
  const record = db.prepare('INSERT INTO keep_warm_events (session_id, at, kind, until_at, minutes, cause) VALUES (?, ?, ?, ?, ?, ?)');
  const events = db.prepare('SELECT id, at, kind, until_at, minutes, cause FROM keep_warm_events WHERE session_id = ? ORDER BY at, id');
  const switchListeners = new Set<(sessionId: string) => void>();
  const pings = new Map<string, number>();
  const sentAt = new Map<string, number>();
  const colds = new Map<string, number>();
  const listeners = new Set<(views: Record<string, KeepWarmView>) => void>();
  let current: Record<string, KeepWarmView> = {};
  let shown = '';
  let chain = Promise.resolve();

  const rows = (): Map<string, { until: number; minutes: number }> => new Map(select.all().map((row) => [String(row.session_id), { until: Number(row.until_at), minutes: Number(row.minutes) }]));
  let switches = rows();

  function publish(next: Record<string, KeepWarmView>): void {
    current = next;
    const text = JSON.stringify(next);
    if (text === shown) return;
    shown = text;
    callEach(listeners, [next]);
  }

  function log(sessionId: string, at: number, on: boolean, until: number | null, minutes: number | null, cause: WarmCause): void {
    record.run(sessionId, at, on ? 'on' : 'off', until, minutes, cause);
    callEach(switchListeners, [sessionId]);
  }

  function off(sessionId: string, at: number, cause: WarmCause): void {
    if (Number(remove.run(sessionId).changes) > 0) log(sessionId, at, false, null, null, cause);
  }

  function forget(sessionId: string): void {
    colds.delete(sessionId);
    pings.delete(sessionId);
    sentAt.delete(sessionId);
  }

  async function pass(): Promise<void> {
    const at = now();
    switches = rows();
    const next: Record<string, KeepWarmView> = {};
    for (const [sessionId, row] of switches) {
      if (row.until <= at) {
        off(sessionId, row.until, 'ended');
        forget(sessionId);
        continue;
      }
      const sent = pings.get(sessionId);
      if (sent !== undefined && at - sent > pingWaitMs) pings.delete(sessionId);
      const cache = await options.cache(sessionId).catch(() => ({ at: null, full: false }));
      const wait = limitWait(options.readings(), at);
      const blocked = wait !== null ? `the ${wait.name} is at ${limitMark} % or more` : options.blocked(sessionId);
      const step = warmStep({ at, until: row.until, minutes: row.minutes, cacheAt: cache.at, idle: options.idle(sessionId), blocked, full: cache.full });
      next[sessionId] = { until: row.until, minutes: row.minutes, next: step.next, cacheAt: cache.at, blocked: step.blocked };
      const last = sentAt.get(sessionId);
      if (step.send && !pings.has(sessionId) && (last === undefined || at - last >= row.minutes * 60_000)) {
        const refused = options.check === undefined ? null : await options.check(sessionId).catch(() => unreadText);
        if (refused !== null) {
          next[sessionId] = { ...next[sessionId], next: null, blocked: refused };
          continue;
        }
        if (!rows().has(sessionId) || options.blocked(sessionId) !== null || !options.idle(sessionId)) continue;
        pings.set(sessionId, at);
        sentAt.set(sessionId, at);
        options.send(sessionId, keepWarmPing);
      }
    }
    switches = rows();
    publish(Object.fromEntries(Object.entries(next).filter(([sessionId]) => switches.has(sessionId))));
  }

  function tick(): Promise<void> {
    chain = chain.then(pass).catch(() => {});
    return chain;
  }

  function set(sessionId: string, on: boolean, hours?: number, minutes?: number, cause: WarmCause = 'you'): void {
    const at = now();
    if (on) {
      const defaults = options.settings();
      const until = at + Math.round((hours ?? defaults.hours) * 60) * 60_000;
      const every = minutes ?? defaults.minutes;
      const before = rows().get(sessionId);
      insert.run(sessionId, until, every, at);
      if (before?.until !== until || before.minutes !== every) log(sessionId, at, true, until, every, cause);
    } else off(sessionId, at, cause);
    switches = rows();
    forget(sessionId);
    void tick();
  }

  async function request(input: unknown): Promise<{ ok: boolean; text: string }> {
    const parsed = KeepWarmRequest.safeParse(input);
    if (!parsed.success) return { ok: false, text: 'The request is not valid. How long: 1 minute to 168 hours. Interval: 1 to 59 minutes.' };
    const { action, sessionId, hours, minutes } = parsed.data;
    if (options.known?.(sessionId) === false) return { ok: false, text: `No Session has the ID ${sessionId}.` };
    if (action !== 'status') set(sessionId, action === 'on', hours, minutes, 'agent');
    await tick();
    const name = options.nameOf?.(sessionId) ?? null;
    return { ok: true, text: `${name === null ? `Session ${sessionId}` : `Session "${name}" (${sessionId})`}: ${keepWarmText(current[sessionId], now())}` };
  }

  return {
    on: (sessionId) => switches.has(sessionId),
    set,
    switches: (sessionId) =>
      events.all(sessionId).map((row) => ({
        id: Number(row.id),
        at: Number(row.at),
        on: row.kind === 'on',
        until: row.until_at === null ? null : Number(row.until_at),
        minutes: row.minutes === null ? null : Number(row.minutes),
        cause: typeof row.cause === 'string' ? (row.cause as WarmCause) : null,
      })),
    onSwitch(listener) {
      switchListeners.add(listener);
      return () => switchListeners.delete(listener);
    },
    views: () => current,
    quiet: (sessionId) => pings.has(sessionId),
    result(sessionId, usage, failed = false) {
      if (!pings.has(sessionId)) return;
      if (!failed && !coldPing(usage)) {
        colds.delete(sessionId);
        return;
      }
      const count = (colds.get(sessionId) ?? 0) + 1;
      colds.set(sessionId, count);
      if (count < coldsToStop) return;
      set(sessionId, false, undefined, undefined, 'cold');
      options.onStopped(sessionId);
    },
    edge(sessionId, edge) {
      if (edge === 'end') pings.delete(sessionId);
    },
    tick,
    request,
    async candidates() {
      const facts = (await options.recent?.()) ?? [];
      switches = rows();
      return warmCandidates(facts, (sessionId) => switches.has(sessionId), now());
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
