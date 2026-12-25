import type { EngineState } from '@harness/protocol';
import type { DraftPart } from '@harness/protocol/draft';
import type { LaunchOptions } from '@harness/protocol/launch';
import type { CompactWindow } from '@harness/protocol/compact';
import type { LiveTurns } from './chat/chats.ts';
import type { Session } from './session.ts';
import { callEach } from './listeners.ts';

export const idleStopMs = 15 * 60_000;

export type MakeOptions = { id?: string; launch?: LaunchOptions; attach?: { sessionId: string; cwd: string | null; idle?: boolean; compact?: CompactWindow }; resume?: { sessionId: string; allowedTools: string[]; cut?: number } };

export type Engines = {
  start(launch?: LaunchOptions, id?: string): Session;
  resume(sessionId: string, launch: LaunchOptions, allowedTools: string[], cut?: number): Session;
  attach(sessionId: string, cwd: string | null, idle?: boolean, compact?: CompactWindow): Session;
  get(sessionId: string): Session | undefined;
  stop(sessionId: string, requested?: boolean): Promise<void>;
  retire(sessionId: string, reason?: string): void;
  unretire(sessionId: string, reason: string): void;
  hold(sessionId: string, held: boolean): void;
  sweep(now: number, shown: ReadonlySet<string>): string[];
  states(): Record<string, EngineState>;
  planOf(sessionId: string): string | null;
  subscribe(listener: (sessionId: string, engine: EngineState | null) => void): () => void;
  onUntaken(listener: (sessionId: string, parts: DraftPart[]) => void): () => void;
  live: LiveTurns;
  close(): Promise<void>;
};

const stateOf = (session: Session): EngineState => {
  const { state, stopReason, waits, mode } = session.view();
  return { state, stopReason, waits, ...(mode === undefined ? {} : { mode }) };
};

export function createEngines(make: (options: MakeOptions) => Session): Engines {
  const sessions = new Map<string, { session: Session; lastBusy: number; retired: Set<string>; held: boolean; unsubscribe: () => void }>();
  const listeners = new Set<(sessionId: string, engine: EngineState | null) => void>();
  const liveListeners = new Set<(sessionId: string) => void>();
  const heldAgain = new Set<string>();
  const untakenListeners = new Set<(sessionId: string, parts: DraftPart[]) => void>();

  function giveBack(session: Session): void {
    const parts = session.takeUntaken();
    if (parts.length > 0) callEach(untakenListeners, [session.id, parts]);
  }

  function track(session: Session): Session {
    let last = JSON.stringify(stateOf(session));
    const offState = session.subscribe(() => {
      if (session.view().state !== 'running') giveBack(session);
      const engine = stateOf(session);
      if (JSON.stringify(engine) === last) return;
      last = JSON.stringify(engine);
      callEach(listeners, [session.id, engine]);
    });
    const offLive = session.onLive(() => {
      callEach(liveListeners, [session.id]);
    });
    sessions.set(session.id, {
      session,
      lastBusy: Date.now(),
      retired: new Set(),
      held: heldAgain.delete(session.id),
      unsubscribe: () => {
        offState();
        offLive();
      },
    });
    return session;
  }

  async function stop(sessionId: string, requested = true): Promise<void> {
    const entry = sessions.get(sessionId);
    if (entry === undefined) return;
    sessions.delete(sessionId);
    entry.unsubscribe();
    giveBack(entry.session);
    callEach(listeners, [sessionId, null]);
    await entry.session.close(requested);
  }

  return {
    start: (launch, id) => track(make({ ...(launch === undefined ? {} : { launch }), ...(id === undefined ? {} : { id }) })),
    resume(sessionId, launch, allowedTools, cut) {
      const entry = sessions.get(sessionId);
      if (entry !== undefined && entry.session.view().state !== 'stopped') return entry.session;
      if (entry !== undefined) {
        sessions.delete(sessionId);
        entry.unsubscribe();
      }
      return track(make({ launch, resume: { sessionId, allowedTools, cut } }));
    },
    attach: (sessionId, cwd, idle, compact) => track(make({ attach: { sessionId, cwd, idle, ...(compact === undefined ? {} : { compact }) } })),
    get: (sessionId) => sessions.get(sessionId)?.session,
    stop,
    retire(sessionId, reason = 'engine') {
      sessions.get(sessionId)?.retired.add(reason);
    },
    unretire(sessionId, reason) {
      sessions.get(sessionId)?.retired.delete(reason);
    },
    hold(sessionId, held) {
      const entry = sessions.get(sessionId);
      if (entry !== undefined) entry.held = held;
    },
    sweep(now, shown) {
      const restart: string[] = [];
      for (const [sessionId, entry] of [...sessions]) {
        if (entry.session.busy() || entry.session.asking() || entry.session.hold() !== null) {
          entry.lastBusy = now;
        } else if (entry.retired.size > 0) {
          restart.push(sessionId);
          if (entry.held) heldAgain.add(sessionId);
          void stop(sessionId);
        } else if (shown.has(sessionId) || entry.held) {
          entry.lastBusy = now;
        } else if (now - entry.lastBusy >= idleStopMs) {
          void stop(sessionId);
        }
      }
      return restart;
    },
    planOf: (sessionId) => sessions.get(sessionId)?.session.view().waits.flatMap((wait) => (wait.kind === 'plan' ? [wait.plan] : []))[0] ?? null,
    states: () => Object.fromEntries([...sessions.values()].map(({ session }) => [session.id, stateOf(session)])),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onUntaken(listener) {
      untakenListeners.add(listener);
      return () => untakenListeners.delete(listener);
    },
    live: {
      get: (sessionId) => sessions.get(sessionId)?.session.live() ?? null,
      subscribe(listener) {
        liveListeners.add(listener);
        return () => liveListeners.delete(listener);
      },
    },
    async close() {
      await Promise.all([...sessions.values()].map(({ session }) => session.close()));
    },
  };
}
