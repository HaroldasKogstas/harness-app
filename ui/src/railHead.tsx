import { createContext, use, useLayoutEffect, type RefObject } from 'react';

export type RailTop = { width(width: number | null): void };

export const RailTopContext = createContext<RailTop | null>(null);

export function useRailWidth(box: RefObject<HTMLElement | null>): void {
  const report = use(RailTopContext)?.width;
  useLayoutEffect(() => {
    const element = box.current;
    if (report === undefined || element === null) return;
    const measure = (): void => report(element.offsetWidth);
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(element);
    return () => {
      observer?.disconnect();
      report(null);
    };
  }, [box, report]);
}
