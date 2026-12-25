import { useEffect, useRef, useState } from 'react';
import { phoneApp } from '../bridge.ts';
import { popupCount } from '../popups.ts';
import { frameLink } from '../remote/frameLink.ts';
import { frameDepth, hostTakesBack, popFrame } from './frameBar.ts';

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

const leftTrap = (): Trap => (phoneApp() === undefined && (window.history.state as { harnessBack?: boolean } | null)?.harnessBack === true ? { armed: true, leaving: false } : idleTrap);

export function useBackTrap(on: boolean, depth: number, closeTop: () => void): void {
  const [first] = useState(leftTrap);
  const trap = useRef<Trap>(first);
  const inner = frameDepth.use();
  const host = hostTakesBack.use();
  const steps = on ? depth + inner : 0;
  const own = frameLink === null || host === false ? steps : 0;
  const wanted = useRef(0);
  wanted.current = own;
  const close = useRef(closeTop);
  close.current = () => (inner > 0 && popupCount() === 0 ? popFrame() : closeTop());
  const sync = useRef(() => {
    const step = trapStep(trap.current, wanted.current);
    trap.current = step.trap;
    if (step.history === 'push') window.history.pushState({ harnessBack: true }, '');
    if (step.history === 'back') window.history.back();
  });
  useEffect(() => sync.current(), [own]);
  useEffect(() => {
    if (host === true) frameLink?.depth(steps);
  }, [host, steps]);
  useEffect(() => frameLink?.onPop(() => close.current()), []);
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
