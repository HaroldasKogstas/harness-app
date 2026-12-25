import { useSyncExternalStore } from 'react';
import type { MenuEntry } from '@harness/extension-api';

const key = 'git-phone-wrap';
const listeners = new Set<() => void>();
let wrap: boolean | null = null;

function read(): boolean {
  try {
    return window.localStorage.getItem(key) !== 'off';
  } catch {
    return true;
  }
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useWrap = (): boolean => useSyncExternalStore(subscribe, () => (wrap ??= read()));

export function setWrap(on: boolean): void {
  wrap = on;
  try {
    window.localStorage.setItem(key, on ? 'on' : 'off');
  } catch {}
  for (const listener of [...listeners]) listener();
}

export const wrapEntry = (on: boolean): MenuEntry => ({ id: 'wrap', label: 'Wrap Long Lines', toggle: true, checked: on, run: () => setWrap(!on) });
