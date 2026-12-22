import { useLayoutEffect, useState } from 'react';

export type Place = { top: number; left: number; width: number; height: number };

export const zoomOf = (element: Element): number => (element.currentCSSZoom ?? 1) / (document.documentElement.currentCSSZoom ?? 1);

export function usePagePlace(anchor: { current: HTMLElement | null }, shown = true): Place | null {
  const [place, setPlace] = useState<Place | null>(null);
  useLayoutEffect(() => {
    const gitPage = anchor.current?.closest<HTMLElement>('[data-testid="git-page"]');
    if (!shown || gitPage == null) return;
    const measure = (): void => {
      const rect = gitPage.getBoundingClientRect();
      const zoom = zoomOf(gitPage);
      setPlace({ top: rect.top / zoom, left: rect.left / zoom, width: rect.width / zoom, height: rect.height / zoom });
    };
    measure();
    window.addEventListener('resize', measure);
    if (typeof ResizeObserver === 'undefined') return () => window.removeEventListener('resize', measure);
    const observer = new ResizeObserver(measure);
    observer.observe(gitPage);
    return () => {
      window.removeEventListener('resize', measure);
      observer.disconnect();
    };
  }, [anchor, shown]);
  return place;
}
