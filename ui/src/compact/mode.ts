import { useLayoutEffect, useSyncExternalStore } from 'react';

export type LayoutMode = 'one' | 'two' | 'wide';

export const onePaneBelow = 600;

export const widePaneFrom = 1024;

export function layoutMode(width: number): LayoutMode {
  return width < onePaneBelow ? 'one' : width < widePaneFrom ? 'two' : 'wide';
}

const subscribe = (changed: () => void): (() => void) => {
  window.addEventListener('resize', changed);
  return () => window.removeEventListener('resize', changed);
};

const current = (): LayoutMode => layoutMode(window.innerWidth);

export function useLayoutMode(): LayoutMode {
  const mode = useSyncExternalStore(subscribe, current);
  useLayoutEffect(() => {
    document.documentElement.dataset['layout'] = mode;
  }, [mode]);
  return mode;
}

export const touchFirst = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
