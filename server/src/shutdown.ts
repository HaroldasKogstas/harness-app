import path from 'node:path';
import type { GitOperationView } from '@harness/extension-api';
import type { ShutdownState } from '@harness/protocol';
import type { PipeMessage } from '@harness/protocol/pipe';
import { callEach } from './listeners.ts';

export type { ShutdownState };

export type ShutdownKind = ShutdownState['kind'];

export type Shutdown = {
  start(kind: ShutdownKind, quiet: boolean): void;
  now(): void;
  cancel(): void;
  active(): boolean;
  holds(): boolean;
  state(): ShutdownState | null;
  subscribe(listener: (state: ShutdownState | null) => void): () => void;
};

type ShutdownEngines = {
  ids(): string[];
  hold(sessionId: string): 'turn' | 'task' | null;
  waiting(sessionId: string): boolean;
  queued?(sessionId: string): boolean;
  stop(sessionId: string): Promise<void>;
  subscribe(listener: (sessionId: string) => void): () => void;
};

type Commands = NonNullable<ShutdownState['commands']>;

export const recheckMs = 5_000;

type ShutdownOperations = { operations(): readonly GitOperationView[]; subscribeOperations(listener: () => void): () => void };

export function createShutdown(options: { engines: ShutdownEngines; toHost(message: PipeMessage): void; commands?: () => Promise<Commands>; operations?: ShutdownOperations; adminOn?: () => boolean }): Shutdown {
  let wait: { kind: ShutdownKind; quiet: boolean; busy: ShutdownState['busy']; commands: Commands | null; done: boolean } | null = null;
  const listeners = new Set<(state: ShutdownState | null) => void>();
  let timer: ReturnType<typeof setInterval> | null = null;
  const stopTimer = (): void => {
    if (timer !== null) clearInterval(timer);
    timer = null;
  };
  const running = (): Commands => (options.operations?.operations() ?? []).filter((operation) => operation.endedAt === null).map((operation) => ({ id: operation.id, sessionId: '', name: `the Git operation ${operation.title} in ${path.basename(operation.folder)}`, kind: 'git' as const }));
  const all = (commands: Commands): Commands => [...commands, ...running()];
  const state = (): ShutdownState | null => {
    if (wait === null || wait.quiet) return null;
    const commands = wait.commands === null ? [] : all(wait.commands);
    return { kind: wait.kind, busy: wait.busy, ...(commands.length === 0 ? {} : { commands }) };
  };
  const emit = (): void => {
    callEach(listeners, [state()]);
  };
  const finish = (): void => {
    if (wait === null || wait.done) return;
    wait.done = true;
    stopTimer();
    const cut = options.engines.ids().filter((sessionId) => options.engines.hold(sessionId) !== null || options.engines.waiting(sessionId));
    for (const sessionId of cut) void options.engines.stop(sessionId);
    options.toHost({ __host: wait.kind === 'quit' ? 'quit' : 'full-restart', cut });
  };
  const check = (): void => {
    if (wait === null || wait.done || (wait.quiet && options.adminOn?.() === true)) return;
    const busy: ShutdownState['busy'] = [];
    let queued = false;
    for (const sessionId of options.engines.ids()) {
      const hold = options.engines.hold(sessionId);
      if (hold !== null) busy.push({ sessionId, hold });
      else if (wait.quiet && options.engines.queued?.(sessionId) === true) queued = true;
      else if (!options.engines.waiting(sessionId)) void options.engines.stop(sessionId);
    }
    if (JSON.stringify(busy) !== JSON.stringify(wait.busy)) {
      wait.busy = busy;
      emit();
    }
    if (busy.length === 0 && !queued && wait.commands !== null && running().length === 0 && (wait.quiet || wait.commands.length === 0)) finish();
  };
  options.engines.subscribe(() => check());
  let shownOperations = '';
  options.operations?.subscribeOperations(() => {
    const now = JSON.stringify(running());
    if (now === shownOperations) return;
    shownOperations = now;
    if (wait === null || wait.done) return;
    emit();
    check();
  });
  return {
    start(kind, quiet) {
      const started: NonNullable<typeof wait> = { kind, quiet, busy: [], commands: options.commands === undefined ? [] : null, done: false };
      wait = started;
      stopTimer();
      timer = setInterval(check, recheckMs);
      timer.unref?.();
      check();
      const took = (commands: Commands): void => {
        if (wait !== started) return;
        started.commands = commands;
        emit();
        check();
      };
      void options.commands?.().then(took, () => took([]));
    },
    now: finish,
    cancel() {
      stopTimer();
      wait = null;
      emit();
    },
    active: () => wait !== null,
    holds: () => wait !== null && !wait.quiet,
    state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
