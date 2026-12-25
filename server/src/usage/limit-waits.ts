import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import type { DraftPart } from '@harness/protocol/draft';
import { plainModel } from '@harness/protocol/launch';
import type { HarnessStateInput } from '../states/session-states.ts';
import type { LimitHit, UsageRecord } from './usage-record.ts';
import { limitName } from './limits.ts';

export const continueText = 'Continue from where you left off.';

export const againMs = 60_000;

export type LimitWaitsOptions = {
  hits: Pick<UsageRecord, 'onRejected' | 'limitHits' | 'repliedAfter' | 'modelBefore'>;
  readings: { latest(): ReadonlyArray<{ limit: string; resetsAt: number | null }> };
  sessions: { get(sessionId: string): { send(parts: readonly DraftPart[]): boolean } | undefined; hold(sessionId: string, held: boolean): void };
  states: { harness(sessionId: string): Pick<HarnessStateInput, 'limitWait' | 'detach'>; state(sessionId: string): { limitWait?: number } };
  schedule?: (run: () => void, at: number) => () => void;
  now?: () => number;
  onReset?: (sessionId: string) => void;
  flush?: (sessionId: string) => boolean;
  ours?: (sessionId: string) => boolean;
  resume?: (sessionId: string) => void;
  resolve?: () => Readonly<Record<string, string>>;
};

const atTime = (run: () => void, at: number): (() => void) => {
  const timer = setTimeout(run, Math.max(0, at - Date.now()));
  return () => clearTimeout(timer);
};

const sharedLimits = new Set(['five_hour', 'seven_day']);

export const goesOn =(message: SDKMessage): boolean =>
  (message.type === 'assistant' && message.parent_tool_use_id === null && message.error === undefined && message.message.model !== '<synthetic>') ||
  (message.type === 'result' && message.subtype === 'success' && !message.is_error && message.num_turns > 0);

const staysStopped = (message: SDKMessage): boolean => message.type === 'result' && message.subtype === 'success' && (message.is_error ? message.api_error_status === 429 : message.num_turns === 0);

export function openLimitWaits(options: LimitWaitsOptions): { resume(): void; message(sessionId: string, message: SDKMessage): void; model(sessionId: string, model: string): void; close(): void } {
  const waits = new Map<string, { cancel(): void; resetsAt: number; at: number; name: string | null; model: string | null; shared: boolean }>();
  const ended = new Map<string, number>();
  const continued = new Map<string, number>();
  const models = new Map<string, string>();
  const same = (a: string, b: string): boolean => plainModel(a, options.resolve?.()) === plainModel(b, options.resolve?.());
  const schedule = options.schedule ?? atTime;

  const wentOn = (hit: LimitHit): boolean => hit.time !== null && (hit.time < (ended.get(hit.sessionId) ?? -Infinity) || options.hits.repliedAfter(hit.sessionId, hit.time));

  function onHit(hit: LimitHit): void {
    const engine = options.sessions.get(hit.sessionId) !== undefined;
    const reading = options.readings.latest().find((item) => item.limit === hit.limit)?.resetsAt ?? null;
    const resetsAt = reading === null ? hit.resetsAt : Math.max(reading, hit.resetsAt ?? 0);
    if ((!engine && options.ours?.(hit.sessionId) !== true) || resetsAt === null || wentOn(hit)) return;
    const known = waits.get(hit.sessionId);
    if (known?.resetsAt === resetsAt && options.states.state(hit.sessionId).limitWait === known.at) return;
    known?.cancel();
    const at = resetsAt <= (continued.get(hit.sessionId) ?? -Infinity) ? Math.max(resetsAt, (options.now ?? Date.now)() + againMs) : resetsAt;
    const name = limitName(hit.limit);
    options.states.harness(hit.sessionId).limitWait(at, name);
    options.sessions.hold(hit.sessionId, true);
    waits.set(hit.sessionId, {
      resetsAt,
      at,
      name,
      shared: sharedLimits.has(hit.limit),
      model:models.get(hit.sessionId) ?? options.hits.modelBefore(hit.sessionId, hit.time ?? Date.now()),
      cancel: schedule(() => {
        waits.delete(hit.sessionId);
        continued.set(hit.sessionId, resetsAt);
        options.sessions.hold(hit.sessionId, false);
        if (options.states.state(hit.sessionId).limitWait !== at) return;
        const session = options.sessions.get(hit.sessionId);
        if (session === undefined) options.states.harness(hit.sessionId).detach();
        else options.states.harness(hit.sessionId).limitWait(null);
        if (session !== undefined && options.flush?.(hit.sessionId) !== true) session.send([{ kind: 'text', text: continueText }]);
        if (session === undefined && !engine) options.resume?.(hit.sessionId);
        options.onReset?.(hit.sessionId);
      }, at),
    });
  }

  function end(sessionId: string): void {
    const wait = waits.get(sessionId);
    if (wait === undefined) return;
    wait.cancel();
    waits.delete(sessionId);
    ended.set(sessionId, Date.now());
    options.sessions.hold(sessionId, false);
    if (options.states.state(sessionId).limitWait !== undefined) options.states.harness(sessionId).limitWait(null);
    options.flush?.(sessionId);
    options.onReset?.(sessionId);
  }

  function resume(): void {
    const now = Date.now();
    const newest = new Map<string, LimitHit>();
    for (const hit of options.hits.limitHits()) if (hit.resetsAt !== null && hit.resetsAt > now && (newest.get(hit.sessionId)?.resetsAt ?? 0) < hit.resetsAt) newest.set(hit.sessionId, hit);
    for (const hit of newest.values()) onHit(hit);
  }

  const unsubscribe = options.hits.onRejected(onHit);
  resume();
  return {
    resume,
    message(sessionId, message) {
      if (message.type === 'assistant' && message.parent_tool_use_id === null && message.message.model !== '<synthetic>') models.set(sessionId, message.message.model);
      const wait = waits.get(sessionId);
      if (wait === undefined) return;
      if (goesOn(message)) end(sessionId);
      else if (staysStopped(message)) options.states.harness(sessionId).limitWait(wait.at, wait.name);
    },
    model(sessionId, model) {
      const wait = waits.get(sessionId);
      if (wait !== undefined && !wait.shared && (wait.model === null || !same(wait.model, model))) end(sessionId);
    },
    close() {
      unsubscribe();
      for (const wait of waits.values()) wait.cancel();
      waits.clear();
    },
  };
}
