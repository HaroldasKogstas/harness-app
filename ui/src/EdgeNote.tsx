import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Icon } from './icons.tsx';

export type Urgent = 'needs' | 'unread';

export type EdgeSide = 'above' | 'below';

type Shown = { kind: Urgent; count: number } | null;

const edge = 10;

const headEdge = 38;

const frameOf = (list: HTMLElement | null): HTMLElement | null => list?.closest<HTMLElement>('[data-testid="sidebar-modules"]') ?? null;

function outOfView(list: HTMLElement | null, side: EdgeSide): HTMLElement[] {
  const view = frameOf(list)?.getBoundingClientRect();
  if (list === null || view === undefined) return [];
  return [...list.querySelectorAll<HTMLElement>('[data-urgent]')].filter((part) => {
    const rect = part.getBoundingClientRect();
    return side === 'above' ? rect.bottom <= view.top + (part.hasAttribute('data-session') ? headEdge : edge) : rect.top >= view.bottom - edge;
  });
}

function countOf(parts: readonly HTMLElement[]): Shown {
  const kind: Urgent = parts.some((part) => part.dataset['urgent'] === 'needs') ? 'needs' : 'unread';
  const count = parts.reduce((sum, part) => sum + (part.dataset['urgent'] === kind ? Number(part.dataset['urgentCount'] ?? 1) : 0), 0);
  return count === 0 ? null : { kind, count };
}

export function EdgeNote({ list, side, off, fade }: { list: RefObject<HTMLElement | null>; side: EdgeSide; off: boolean; fade: boolean }) {
  const [shown, setShown] = useState<Shown>(null);
  const measure = (): void => {
    const next = off ? null : countOf(outOfView(list.current, side));
    setShown((now) => (now?.kind === next?.kind && now?.count === next?.count ? now : next));
  };
  const latest = useRef(measure);
  latest.current = measure;
  useLayoutEffect(() => latest.current());
  useLayoutEffect(() => void list.current?.toggleAttribute(`data-note-${side}`, shown !== null), [list, side, shown]);
  useEffect(() => {
    const frame = frameOf(list.current);
    if (list.current === null || frame === null || typeof ResizeObserver === 'undefined') return;
    let asked = 0;
    const ask = (): void => {
      cancelAnimationFrame(asked);
      asked = requestAnimationFrame(() => latest.current());
    };
    const sizes = new ResizeObserver(ask);
    sizes.observe(frame);
    sizes.observe(list.current);
    frame.addEventListener('scroll', ask, { passive: true });
    return () => {
      cancelAnimationFrame(asked);
      sizes.disconnect();
      frame.removeEventListener('scroll', ask);
    };
  }, [list]);
  const go = (): void => {
    const parts = outOfView(list.current, side).filter((part) => part.dataset['urgent'] === shown?.kind);
    (side === 'above' ? parts.at(-1) : parts[0])?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  return (
    <div className={`pointer-events-none sticky z-10 h-0 ${side === 'above' ? 'top-0 -mb-2' : 'bottom-0 -mt-2'}`}>
      {shown !== null && fade && <div className={`edge-fade absolute inset-x-0 h-12 ${side === 'above' ? 'top-0 rotate-180' : 'bottom-0'}`} />}
      {shown !== null && (
        <button
          type="button"
          tabIndex={-1}
          data-testid={`edge-${side}`}
          onClick={go}
          className={`pointer-events-auto absolute flex h-6 items-center gap-1.5 rounded-[3px] border bg-raised px-2 text-sm whitespace-nowrap shadow-(--shadow-float) hover:bg-hover ${fade ? `left-1/2 -translate-x-1/2 ${side === 'above' ? 'top-1' : 'bottom-1'}` : 'top-[5px] right-[92px]'} ${shown.kind === 'needs' ? 'border-acc text-acc2' : 'border-line2 text-text'}`}
        >
          <Icon name="down" className={`size-3 ${side === 'above' ? 'rotate-180' : ''}`} />
          {`${shown.count} `}
          <span className={fade ? '' : 'hidden @min-[290px]:inline'}>{shown.kind === 'unread' ? 'unread' : shown.count === 1 ? 'needs you' : 'need you'}</span>
        </button>
      )}
    </div>
  );
}
