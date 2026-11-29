import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import type { ProcessFact } from '@harness/protocol/processes';
import { keepGoingText, type KeepGoingView, type SessionState } from '@harness/protocol/sessions';
import { callEach } from './listeners.ts';
import type { Shutdown } from './shutdown.ts';

export const limitMark = 95;
export const afterResetMs = 60_000;
export const missesToStop = 3;
export const tickMs = 15_000;
export const stoppedText = 'Keep going stopped: the Session did not continue';

const watchedLimits = ['five_hour', 'seven_day'];

type Reading = { limit: string; name: string; percent: number; resetsAt: number | null };

export type KeepGoingOptions = {
  db: DatabaseSync;
  now?: () => number;
  settings(): { minutes: number; prompt: string };
  readings(): readonly Reading[];
  idle(sessionId: string): boolean;
  blocked(sessionId: string): string | null;
  send(sessionId: string, text: string): void;
  onStopped(sessionId: string): void;
  known?(sessionId: string): boolean;
  nameOf?(sessionId: string): string | null;
  findSession?(pid: number, enginePid?: number): Promise<string | null>;
};

export type KeepGoing = {
  on(sessionId: string): boolean;
  set(sessionId: string, on: boolean): void;
  views(): Record<string, KeepGoingView>;
  touch(sessionId: string): void;
  edge(sessionId: string, edge: 'tools' | 'end'): void;
  tick(): void;
  request(input: unknown): Promise<{ ok: boolean; text: string }>;
  subscribe(listener: (views: Record<string, KeepGoingView>) => void): () => void;
};

export const KeepGoingRequest = z.object({ action: z.enum(['on', 'off', 'status']), session: z.string().min(1).optional(), pid: z.number().int().positive(), enginePid: z.number().int().positive().optional() });

export function limitWait(readings: readonly Reading[], now: number): { name: string; until: number } | null {
  let found: { name: string; until: number } | null = null;
  for (const reading of readings) {
    if (!watchedLimits.includes(reading.limit) || reading.percent < limitMark || reading.resetsAt === null || reading.resetsAt + afterResetMs <= now) continue;
    const until = reading.resetsAt + afterResetMs;
    if (found === null || until > found.until) found = { name: reading.name, until };
  }
  return found;
}

export function shutdownBlock(shutdown: Pick<Shutdown, 'state'>): string | null {
  const state = shutdown.state();
  return state === null ? null : state.kind === 'quit' ? 'A Quit waits' : 'A Full restart waits';
}

const cardKinds: ReadonlyArray<string | undefined> = ['permission', 'question', 'plan'];

export function sessionIdle(engineBusy: boolean, state: Pick<SessionState, 'state' | 'busy' | 'tasks' | 'needs' | 'limitWait'>): boolean {
  return !engineBusy && !state.busy && !state.tasks && state.state !== 'running' && state.limitWait === undefined && !cardKinds.includes(state.needs?.kind);
}

export function sessionWait(engineWaits: boolean, state: Pick<SessionState, 'needs' | 'limitWait'>): string | null {
  if (state.limitWait !== undefined) return 'The Session waits for a Limit reset';
  return engineWaits || cardKinds.includes(state.needs?.kind) ? 'The Session waits for your answer' : null;
}

export function engineAncestor(table: ReadonlyMap<number, ProcessFact>, pid: number, engines: ReadonlyMap<number, string>, enginePid?: number): string | null {
  const named = enginePid === undefined ? null : (engines.get(enginePid) ?? null);
  const seen = new Set<number>();
  let child = table.get(pid);
  while (child !== undefined && !seen.has(child.pid)) {
    seen.add(child.pid);
    const engine = engines.get(child.pid);
    if (engine !== undefined) return engine;
    const parent = table.get(child.parent);
    if (parent === undefined || (parent.start !== null && child.start !== null && BigInt(parent.start) > BigInt(child.start))) return named;
    child = parent;
  }
  return named;
}

export function openKeepGoing(options: KeepGoingOptions): KeepGoing {
  const { db } = options;
  const now = options.now ?? Date.now;
  const started = now();
  const select = db.prepare('SELECT session_id FROM keep_going');
  const insert = db.prepare('INSERT INTO keep_going (session_id, set_at) VALUES (?, ?) ON CONFLICT (session_id) DO UPDATE SET set_at = excluded.set_at');
  const remove = db.prepare('DELETE FROM keep_going WHERE session_id = ?');
  const active = new Map<string, number>();
  const turns = new Map<string, { tool: boolean }>();
  const misses = new Map<string, number>();
  const listeners = new Set<(views: Record<string, KeepGoingView>) => void>();
  let shown = '';

  const read = (): Set<string> => new Set(select.all().map((row) => String(row.session_id)));
  let onIds = read();
  const ids = (): string[] => [...onIds];
  const isOn = (sessionId: string): boolean => onIds.has(sessionId);

  function viewOf(sessionId: string, at: number): KeepGoingView {
    const blocked = options.blocked(sessionId);
    if (blocked !== null) return { next: null, limit: null, blocked };
    if (!options.idle(sessionId)) return { next: null, limit: null, blocked: null };
    const due = (active.get(sessionId) ?? started) + options.settings().minutes * 60_000;
    const wait = limitWait(options.readings(), at);
    return wait !== null && wait.until > due ? { next: wait.until, limit: wait.name, blocked: null } : { next: due, limit: null, blocked: null };
  }

  function views(): Record<string, KeepGoingView> {
    const at = now();
    return Object.fromEntries(ids().map((sessionId) => [sessionId, viewOf(sessionId, at)]));
  }

  function publish(): void {
    const current = views();
    const text = JSON.stringify(current);
    if (text === shown) return;
    shown = text;
    callEach(listeners, [current]);
  }

  function set(sessionId: string, on: boolean): void {
    if (on) insert.run(sessionId, now());
    else remove.run(sessionId);
    onIds = read();
    active.set(sessionId, now());
    misses.delete(sessionId);
    turns.delete(sessionId);
    publish();
  }

  function miss(sessionId: string): void {
    turns.delete(sessionId);
    const count = (misses.get(sessionId) ?? 0) + 1;
    misses.set(sessionId, count);
    if (count < missesToStop) return;
    set(sessionId, false);
    options.onStopped(sessionId);
  }

  function tick(): void {
    const at = now();
    onIds = read();
    for (const sessionId of ids()) {
      if (options.blocked(sessionId) !== null || !options.idle(sessionId)) {
        active.set(sessionId, at);
        continue;
      }
      const next = viewOf(sessionId, at).next;
      if (next === null || next > at) continue;
      if (turns.has(sessionId)) miss(sessionId);
      if (!isOn(sessionId)) continue;
      turns.set(sessionId, { tool: false });
      active.set(sessionId, at);
      options.send(sessionId, options.settings().prompt);
    }
    publish();
  }

  async function request(input: unknown): Promise<{ ok: boolean; text: string }> {
    const parsed = KeepGoingRequest.safeParse(input);
    if (!parsed.success) return { ok: false, text: 'The request is not valid.' };
    const { action, session, pid, enginePid } = parsed.data;
    const sessionId = session ?? (await options.findSession?.(pid, enginePid)) ?? null;
    if (sessionId === null) return { ok: false, text: 'No Session found: the tool does not run inside an Engine of the Harness. Give --session <id>.' };
    if (options.known?.(sessionId) === false) return { ok: false, text: `No Session has the ID ${sessionId}.` };
    if (action !== 'status') set(sessionId, action === 'on');
    const name = options.nameOf?.(sessionId) ?? null;
    return { ok: true, text: `${name === null ? `Session ${sessionId}` : `Session "${name}" (${sessionId})`}: ${keepGoingText(views()[sessionId])}` };
  }

  return {
    on: isOn,
    set,
    views,
    touch(sessionId) {
      if (isOn(sessionId)) active.set(sessionId, now());
    },
    edge(sessionId, edge) {
      if (!isOn(sessionId)) return;
      active.set(sessionId, now());
      const turn = turns.get(sessionId);
      if (edge === 'tools') {
        if (turn !== undefined) turn.tool = true;
        return;
      }
      if (turn === undefined) misses.delete(sessionId);
      else if (turn.tool) {
        turns.delete(sessionId);
        misses.delete(sessionId);
      } else miss(sessionId);
      publish();
    },
    tick,
    request,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
