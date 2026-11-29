import { useSyncExternalStore } from 'react';
import { sessionGuard, type Elsewhere, type GuardAnswer, type GuardedAction } from '@harness/protocol/sessions';

let elsewhere: Readonly<Record<string, Elsewhere>> = {};
let inTerminal: ReadonlySet<string> = new Set();
let cannotResume: Readonly<Record<string, string>> = {};
let version = 0;
const guardListeners = new Set<() => void>();

export function setGuardState(next: Readonly<Record<string, Elsewhere>>, fallbacks: readonly string[] = [], blocked: Readonly<Record<string, string>> = {}): void {
  elsewhere = next;
  inTerminal = new Set(fallbacks);
  cannotResume = blocked;
  version++;
  for (const listener of guardListeners) listener();
}

export const guardOf = (sessionId: string | null): ((action: GuardedAction) => GuardAnswer) => sessionGuard(sessionId === null ? null : (elsewhere[sessionId] ?? null), sessionId !== null && inTerminal.has(sessionId), sessionId === null ? null : (cannotResume[sessionId] ?? null));

export function useGuard(sessionId: string | null): (action: GuardedAction) => GuardAnswer {
  useSyncExternalStore(
    (listener) => {
      guardListeners.add(listener);
      return () => guardListeners.delete(listener);
    },
    () => version,
  );
  return guardOf(sessionId);
}
