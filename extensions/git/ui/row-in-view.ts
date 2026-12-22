import { useLayoutEffect, useRef, type RefObject } from 'react';

export function useRowInView(index: number): RefObject<HTMLDivElement | null> {
  const list = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (index >= 0) list.current?.querySelector('[role="option"][aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [index]);
  return list;
}
