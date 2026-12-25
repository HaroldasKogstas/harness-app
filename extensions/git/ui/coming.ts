import { useSyncExternalStore } from 'react';

const arriveMs = 5000;
const listeners = new Set<() => void>();
let coming = 0;

function change(by: number): void {
  coming += by;
  for (const listener of [...listeners]) listener();
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function repoComes(): (found: boolean) => void {
  change(1);
  return (found) => (found ? void setTimeout(() => change(-1), arriveMs) : change(-1));
}

export const useRepoComing = (): boolean => useSyncExternalStore(subscribe, () => coming > 0);
