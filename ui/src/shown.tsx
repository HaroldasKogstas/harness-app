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

export const useUncovered = (): boolean => use(InSight);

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

const MayRest = createContext(false);

export const restAfterMs = 5000;

export function useRests(): boolean {
  const inSight = useInSight();
  const out = use(MayRest) && !inSight;
  const [rests, setRests] = useState(false);
  useEffect(() => {
    if (!out) return;
    const timer = setTimeout(() => setRests(true), restAfterMs);
    return () => {
      clearTimeout(timer);
      setRests(false);
    };
  }, [out]);
  return out && rests;
}

export function RestsOutOfSight({ element, children }: { element(): HTMLElement | null | undefined; children: ReactNode }) {
  return (
    <MayRest value={true}>
      <SightOf element={element}>{children}</SightOf>
    </MayRest>
  );
}
