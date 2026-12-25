import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import type { GitUi } from './Page.tsx';
import { paneSize, savedValue, type PaneRule } from './panes.ts';

export type Pane = PaneRule & { key: string; label: string; sized: 'first' | 'second' };

export function useLength(ref: RefObject<HTMLElement | null>, row: boolean): number | null {
  const [length, setLength] = useState<number | null>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (element === null) return;
    const measure = (): void => {
      const size = row ? element.clientWidth : element.clientHeight;
      setLength(size > 0 ? size : null);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [row]);
  return length;
}

export function useTall(ref: RefObject<HTMLElement | null>, below: number): boolean {
  const width = useLength(ref, true);
  const height = useLength(ref, false);
  return width !== null && height !== null && width < below && height > width;
}

export function usePaneValue(api: GitUi, key: string): { value: number | null; set(value: number | null): void } {
  const saved = api.useData('layout')?.panes[key] ?? null;
  const [held, setHeld] = useState<{ value: number | null } | null>(null);
  useEffect(() => setHeld(null), [saved, key]);
  return {
    value: held === null ? saved : held.value,
    set: (value) => {
      setHeld({ value });
      void api.call('setPane', { key, size: value });
    },
  };
}

export function Split({
  api,
  pane,
  row,
  first,
  second,
  divider = true,
  className = '',
  firstClass = '',
  secondClass = '',
}: {
  api: GitUi;
  pane: Pane;
  row: boolean;
  first: ReactNode;
  second: ReactNode;
  divider?: boolean;
  className?: string;
  firstClass?: string;
  secondClass?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const sizedPane = useRef<HTMLDivElement>(null);
  const space = useLength(box, row);
  const natural = useLength(sizedPane, row);
  const { value, set } = usePaneValue(api, pane.key);
  const [drag, setDrag] = useState<number | null>(null);
  const shown = drag ?? paneSize(pane, value, space);
  const firstSized = pane.sized === 'first';
  const least = row ? 'minWidth' : 'minHeight';
  const share = value ?? pane.initial;
  const sizedStyle: CSSProperties =
    shown !== null ? { flex: `0 0 ${shown}px` } : pane.unit === 'share' && share !== null ? { flex: `0 0 ${share * 100}%` } : { flex: '0 1 auto', [least]: pane.least };
  const restStyle: CSSProperties = shown === null && pane.initial === null ? { flex: '1 1 0', [least]: pane.restLeast } : { flex: '1 1 0' };
  const size = shown ?? natural ?? 0;
  const place: CSSProperties = { [row ? (firstSized ? 'left' : 'right') : firstSized ? 'top' : 'bottom']: size };
  const paneClass = 'flex min-h-0 min-w-0 flex-col overflow-clip';
  const line = divider ? (row ? 'border-r border-line' : 'border-b border-line') : '';
  return (
    <div ref={box} className={`relative flex min-h-0 min-w-0 ${row ? 'flex-row' : 'flex-col'} ${className}`}>
      <div ref={firstSized ? sizedPane : undefined} style={firstSized ? sizedStyle : restStyle} className={`${paneClass} ${line} ${firstClass}`}>
        {first}
      </div>
      <div ref={firstSized ? undefined : sizedPane} style={firstSized ? restStyle : sizedStyle} className={`${paneClass} ${secondClass}`}>
        {second}
      </div>
      <div style={place} className={`absolute ${row ? 'inset-y-0 w-0' : 'inset-x-0 h-0'}`}>
        <api.ResizeEdge
          label={pane.label}
          side={row ? (firstSized ? 'right' : 'left') : firstSized ? 'bottom' : 'top'}
          size={size}
          limits={{ min: pane.least, max: space === null ? Infinity : Math.max(pane.least, space - pane.restLeast), initial: paneSize(pane, null, space) ?? size }}
          onDrag={setDrag}
          onSize={(next) => set(next === null ? null : savedValue(pane, next, space))}
          className={row ? 'absolute inset-y-0 -left-1 z-10 w-1.5' : 'absolute inset-x-0 -top-1 z-10 h-1.5'}
          testId={`pane-edge-${pane.key}`}
        />
      </div>
    </div>
  );
}
