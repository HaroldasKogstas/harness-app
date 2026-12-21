import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { closeTopPopup, popupCount, watchPopups } from '../popups.ts';
import { useBackTrap } from './back.ts';

export type Screen = 'list' | 'view';

export function usePhoneNav(one: boolean, viewKey: string | null, trap: boolean): [Screen, (screen: Screen) => void] {
  const [screen, setScreen] = useState<Screen>(one ? 'list' : 'view');
  const last = useRef(viewKey);
  useEffect(() => {
    const before = last.current;
    last.current = viewKey;
    if (before !== null && viewKey !== null && before !== viewKey) setScreen('view');
  }, [viewKey]);
  const popups = useSyncExternalStore(watchPopups, popupCount);
  const layered = one && screen === 'view';
  useBackTrap(trap, popups + (layered ? 1 : 0), () => {
    if (!closeTopPopup() && layered) setScreen('list');
  });
  return [screen, setScreen];
}

export const opensView = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest('[role="option"][data-session], [data-testid="page-buttons"] button, [data-opens-view]') !== null;
