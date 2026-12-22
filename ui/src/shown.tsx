import { createContext, use, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';

let inShell = true;

const listeners = new Set<() => void>();

const tell = (): void => {
  for (const listener of [...listeners]) listener();
};

export function setWindowShown(shown: boolean): void {
  inShell = shown;
  tell();
}

const subscribe = (listener: () => void): (() => void) => {
  if (listeners.size === 0) document.addEventListener('visibilitychange', tell);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) document.removeEventListener('visibilitychange', tell);
  };
};

const isShown = (): boolean => inShell && document.visibilityState === 'visible';

const InSight = createContext(true);

export const useInSight = (): boolean => useSyncExternalStore(subscribe, isShown) && use(InSight);

export function Covered({ covered, children }: { covered: boolean; children: ReactNode }) {
  const outer = use(InSight);
  return <InSight value={outer && !covered}>{children}</InSight>;
}

export function SightOf({ element, children }: { element(): HTMLElement | null | undefined; children: ReactNode }) {
  const outer = use(InSight);
  const [inSight, setInSight] = useState(true);
  useEffect(() => {
    const place = element();
    if (place == null || typeof IntersectionObserver !== 'function') return;
    const observer = new IntersectionObserver((entries) => setInSight(entries.at(-1)?.isIntersecting !== false));
    observer.observe(place);
    return () => observer.disconnect();
  }, []);
  return <InSight value={outer && inSight}>{children}</InSight>;
}
