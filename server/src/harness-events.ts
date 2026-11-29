import type { HarnessEvent, HarnessEvents } from '@harness/extension-api';
import type { Log } from '@harness/protocol/log';
import { callEach } from './listeners.ts';

export type NewHarnessEvent = HarnessEvent extends infer E ? (E extends unknown ? Omit<E, 'at' | 'place'> & { at?: number } : never) : never;

export type CoreHarnessEvents = HarnessEvents & { emit(event: NewHarnessEvent): void };

export function createHarnessEvents(log?: Log, logs?: string): CoreHarnessEvents {
  const events: HarnessEvent[] = [];
  const listeners = new Set<(event: HarnessEvent) => void>();
  return {
    list: () => [...events],
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    emit(event) {
      const full = { ...event, at: event.at ?? Date.now(), ...(logs !== undefined && (event.kind === 'crashed' || event.kind === 'format-changed') ? { place: logs } : {}) } as HarnessEvent;
      events.push(full);
      log?.('harness-event', full);
      callEach(listeners, [full]);
    },
  };
}
