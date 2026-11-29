import type { DraftPart } from '@harness/protocol/draft';
import type { HarnessStateInput } from '../states/session-states.ts';
import type { LimitHit, UsageRecord } from './usage-record.ts';
import { limitName } from './limits.ts';

export const continueText = 'Continue from where you left off.';

export type LimitWaitsOptions = {
  hits: Pick<UsageRecord, 'onRejected' | 'limitHits'>;
  readings: { latest(): ReadonlyArray<{ limit: string; resetsAt: number | null }> };
  sessions: { get(sessionId: string): { send(parts: readonly DraftPart[]): boolean } | undefined; hold(sessionId: string, held: boolean): void };
  states: { harness(sessionId: string): Pick<HarnessStateInput, 'limitWait' | 'detach'>; state(sessionId: string): { limitWait?: number } };
  schedule?: (run: () => void, at: number) => () => void;
  onReset?: (sessionId: string) => void;
  flush?: (sessionId: string) => boolean;
  ours?: (sessionId: string) => boolean;
  resume?: (sessionId: string) => void;
};

const atTime = (run: () => void, at: number): (() => void) => {
  const timer = setTimeout(run, Math.max(0, at - Date.now()));
  return () => clearTimeout(timer);
};

export function openLimitWaits(options: LimitWaitsOptions): { resume(): void; close(): void } {
  const waits = new Map<string, { cancel(): void; resetsAt: number }>();
  const schedule = options.schedule ?? atTime;

  function onHit(hit: LimitHit): void {
    const engine = options.sessions.get(hit.sessionId) !== undefined;
    const reading = options.readings.latest().find((item) => item.limit === hit.limit)?.resetsAt ?? null;
    const resetsAt = reading === null ? hit.resetsAt : Math.max(reading, hit.resetsAt ?? 0);
    if ((!engine && options.ours?.(hit.sessionId) !== true) || resetsAt === null) return;
    if (waits.get(hit.sessionId)?.resetsAt === resetsAt && options.states.state(hit.sessionId).limitWait === resetsAt) return;
    waits.get(hit.sessionId)?.cancel();
    options.states.harness(hit.sessionId).limitWait(resetsAt, limitName(hit.limit));
    options.sessions.hold(hit.sessionId, true);
    waits.set(hit.sessionId, {
      resetsAt,
      cancel: schedule(() => {
        waits.delete(hit.sessionId);
        options.sessions.hold(hit.sessionId, false);
        if (options.states.state(hit.sessionId).limitWait !== resetsAt) return;
        const session = options.sessions.get(hit.sessionId);
        if (session === undefined) options.states.harness(hit.sessionId).detach();
        else options.states.harness(hit.sessionId).limitWait(null);
        if (session !== undefined && options.flush?.(hit.sessionId) !== true) session.send([{ kind: 'text', text: continueText }]);
        if (session === undefined && !engine) options.resume?.(hit.sessionId);
        options.onReset?.(hit.sessionId);
      }, resetsAt),
    });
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
    close() {
      unsubscribe();
      for (const wait of waits.values()) wait.cancel();
      waits.clear();
    },
  };
}
