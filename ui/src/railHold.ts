import { useEffect, useRef, useState, type RefObject } from 'react';
import { zoomOf } from './float.ts';

const key = 'harness.railHeights';

const loadMs = 1500;

export const lateMs = 1000;

const settleMs = 1000;

type Kept = Record<string, { height: number; session: boolean }>;

function read(): Kept {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? '{}');
    if (typeof parsed !== 'object' || parsed === null) return {};
    return Object.fromEntries(Object.entries(parsed as Partial<Kept>).flatMap(([id, item]) => (typeof item?.height === 'number' && item.height > 0 ? [[id, { height: item.height, session: item.session === true }]] : [])));
  } catch {
    return {};
  }
}

let kept: Kept | undefined;

export function useRailHold(sections: RefObject<Map<string, HTMLElement>>, session: string | null, late: boolean, followsSession: (id: string) => boolean): (id: string) => number | undefined {
  kept ??= read();
  const [loading, setLoading] = useState(true);
  const now = useRef({ session, followsSession });
  now.current = { session, followsSession };
  useEffect(() => {
    const timer = setTimeout(() => setLoading(false), loadMs);
    return () => clearTimeout(timer);
  }, []);
  const observer = useRef<ResizeObserver | null>(null);
  useEffect(() => {
    if (loading || typeof ResizeObserver === 'undefined') return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const keep = (): void => {
      timer = undefined;
      const next = { ...kept };
      for (const [id, element] of sections.current) {
        const follows = now.current.followsSession(id);
        const height = Math.round((element.getBoundingClientRect().height / zoomOf(element)) * 100) / 100;
        if (height > 0 && element.style.minHeight === '' && element.dataset['folded'] === undefined && element.querySelector('[data-testid="wait"]') === null && (!follows || now.current.session !== null)) next[id] = { height, session: follows };
      }
      if (JSON.stringify(next) === JSON.stringify(kept)) return;
      kept = next;
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {}
    };
    observer.current = new ResizeObserver(() => {
      timer ??= setTimeout(keep, settleMs);
    });
    return () => {
      clearTimeout(timer);
      observer.current?.disconnect();
      observer.current = null;
    };
  }, [loading, sections]);
  useEffect(() => {
    for (const element of sections.current.values()) observer.current?.observe(element);
  });
  return (id) => (loading || ((late || session === null) && kept?.[id]?.session === true) ? kept?.[id]?.height : undefined);
}
