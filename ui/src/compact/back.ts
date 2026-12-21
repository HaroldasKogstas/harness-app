import { useEffect, useRef } from 'react';

export type Trap = { armed: boolean; leaving: boolean };

export const idleTrap: Trap = { armed: false, leaving: false };

export function trapStep(trap: Trap, depth: number): { trap: Trap; history: 'push' | 'back' | null } {
  if (trap.leaving) return { trap, history: null };
  if (depth > 0 && !trap.armed) return { trap: { armed: true, leaving: false }, history: 'push' };
  if (depth === 0 && trap.armed) return { trap: { armed: true, leaving: true }, history: 'back' };
  return { trap, history: null };
}

export function trapPop(trap: Trap): { trap: Trap; close: boolean } {
  return { trap: idleTrap, close: trap.armed && !trap.leaving };
}

export function useBackTrap(on: boolean, depth: number, closeTop: () => void): void {
  const trap = useRef<Trap>(idleTrap);
  const wanted = useRef(0);
  wanted.current = on ? depth : 0;
  const close = useRef(closeTop);
  close.current = closeTop;
  const sync = useRef(() => {
    const step = trapStep(trap.current, wanted.current);
    trap.current = step.trap;
    if (step.history === 'push') window.history.pushState({ harnessBack: true }, '');
    if (step.history === 'back') window.history.back();
  });
  useEffect(() => sync.current(), [on, depth]);
  useEffect(() => {
    const popped = (): void => {
      const step = trapPop(trap.current);
      trap.current = step.trap;
      if (step.close) close.current();
      window.setTimeout(() => sync.current(), 0);
    };
    window.addEventListener('popstate', popped);
    return () => window.removeEventListener('popstate', popped);
  }, []);
}
