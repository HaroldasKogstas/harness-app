import { useEffect, useRef } from 'react';
import type { Tab } from '@harness/protocol/tabs';

const dwellMs = 50;

export function usePrefetch(tabs: readonly Tab[], sessionOf: (tab: Tab) => string | null, fetch: (sessionId: string) => void): void {
  const now = useRef({ tabs, sessionOf, fetch });
  now.current = { tabs, sessionOf, fetch };
  useEffect(() => {
    let under: string | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const over = (event: PointerEvent): void => {
      const item = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-tab], [data-session]') : null;
      const tab = now.current.tabs.find((each) => each.id === item?.dataset.tab);
      const sessionId = item?.dataset.session ?? (tab === undefined ? null : now.current.sessionOf(tab));
      if (sessionId === under) return;
      under = sessionId;
      clearTimeout(timer);
      if (sessionId !== null) timer = setTimeout(() => now.current.fetch(sessionId), dwellMs);
    };
    document.addEventListener('pointerover', over, { passive: true });
    return () => {
      clearTimeout(timer);
      document.removeEventListener('pointerover', over);
    };
  }, []);
}
