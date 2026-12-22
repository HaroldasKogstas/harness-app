import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';

export const narrowestChat = 640;

export const narrowestMain = 360;

const lowestChat = 200;

export type Limits = { min: number; max: number; initial: number };

export const sidebarLimits: Limits = { min: 200, max: Infinity, initial: 292 };
export const railLimits: Limits = { min: 240, max: Infinity, initial: 304 };
export const paneLimits: Limits = { min: 280, max: 1200, initial: 480 };
export const terminalLimits: Limits = { min: 120, max: 2000, initial: 260 };

export const railColumnMin = 160;

const overlayChat = 200;

const overlayEdge = 10;

export function overlayLimits(space: number | null): Limits {
  if (space === null) return railLimits;
  const initial = Math.max(0, Math.min(railLimits.initial, Math.floor(space * 0.6) - overlayEdge));
  const min = Math.min(railLimits.min, initial);
  return { min, max: Math.max(min, space - overlayChat - overlayEdge), initial };
}

export const railColumnGap = 10;

export function railLimitsOf(columns: number): Limits {
  const count = Math.max(1, columns);
  return { min: Math.max(railLimits.min, count * railColumnMin + (count - 1) * railColumnGap), max: railLimits.max, initial: count * railLimits.initial + (count - 1) * railColumnGap };
}

export const sizeIn = (limits: Limits, size: number | null): number => Math.min(limits.max, Math.max(limits.min, size ?? limits.initial));

export const upTo = (limits: Limits, max: number | null): Limits => (max === null ? limits : { ...limits, max: Math.max(limits.min, max) });

const windowPadding = 16;

const columnGap = 10;

export const sidebarRoom = (windowWidth: number, mainLeast: number): number => windowWidth - windowPadding - columnGap - mainLeast;

export const sidebarFits = (windowWidth: number, mainLeast: number): boolean => sidebarRoom(windowWidth, mainLeast) >= sidebarLimits.min;

export function railFit(columns: number, kept: number | null, space: number | null): { width: number; limits: Limits } {
  const limits = upTo(railLimitsOf(columns), space);
  const calm = kept === null && space !== null ? Math.max(limits.min, space - (narrowestChat - narrowestMain)) : Infinity;
  return { limits, width: Math.max(railLimits.min, Math.min(sizeIn(limits, kept), space ?? Infinity, calm)) };
}

export function useInnerWidth(): number {
  const [width, setWidth] = useState(window.innerWidth);
  useEffect(() => {
    const resized = (): void => setWidth(window.innerWidth);
    window.addEventListener('resize', resized);
    return () => window.removeEventListener('resize', resized);
  }, []);
  return width;
}

function shown(...testIds: string[]): HTMLElement | null {
  for (const testId of testIds) {
    const element = document.querySelector<HTMLElement>(`[data-group-focus="true"] [data-testid="${testId}"]`) ?? document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
    if (element !== null && element.offsetWidth > 0) return element;
  }
  return null;
}

export function chatRoom(): number {
  const chat = shown('chat-column', 'main-area');
  return chat === null ? Infinity : Math.max(0, chat.offsetWidth - narrowestChat);
}

export function chatHeightRoom(): number {
  const chat = shown('chat-column');
  const terminal = shown('terminal-pane');
  return chat === null || terminal === null ? Infinity : Math.max(0, chat.offsetHeight - terminal.offsetHeight - lowestChat);
}

export function ResizeEdge({
  label,
  side,
  size,
  limits,
  room = () => Infinity,
  onDrag,
  onSize,
  className = '',
  testId,
}: {
  label: string;
  side: 'left' | 'right' | 'top' | 'bottom';
  size: number;
  limits: Limits;
  room?(): number;
  onDrag(size: number | null): void;
  onSize(size: number | null): void;
  className?: string;
  testId?: string;
}) {
  const keyed = useRef<number | null>(null);
  useEffect(() => {
    if (keyed.current === size) keyed.current = null;
  }, [size]);
  const down = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    event.preventDefault();
    keyed.current = null;
    const edge = event.currentTarget;
    const pointer = event.pointerId;
    edge.setPointerCapture?.(pointer);
    edge.dataset.dragging = '';
    const vertical = side === 'top' || side === 'bottom';
    const start = vertical ? event.clientY : event.clientX;
    const top = Math.max(limits.min, Math.min(limits.max, size + room()));
    let last = size;
    const at = (moved: PointerEvent): number => {
      const delta = side === 'right' ? moved.clientX - start : side === 'left' ? start - moved.clientX : side === 'bottom' ? moved.clientY - start : start - moved.clientY;
      return Math.round(Math.min(top, Math.max(limits.min, size + delta)));
    };
    const move = (moved: PointerEvent): void => {
      last = at(moved);
      onDrag(last);
    };
    const end = (): void => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('blur', end);
      if (edge.hasPointerCapture?.(pointer)) edge.releasePointerCapture(pointer);
      delete edge.dataset.dragging;
      onDrag(null);
    };
    const up = (moved: PointerEvent): void => {
      end();
      onSize(at(moved));
    };
    const cancel = (): void => {
      end();
      if (last !== size) onSize(last);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('blur', cancel);
  };
  const step = side === 'right' ? 1 : -1;
  const key = (event: KeyboardEvent<HTMLDivElement>): void => {
    const by = side === 'top' ? { ArrowUp: 10, ArrowDown: -10 }[event.key] : side === 'bottom' ? { ArrowUp: -10, ArrowDown: 10 }[event.key] : { ArrowRight: 10 * step, ArrowLeft: -10 * step }[event.key];
    if (by === undefined) return;
    event.preventDefault();
    const next = Math.min(Math.max(limits.min, Math.min(limits.max, size + room())), Math.max(limits.min, (keyed.current ?? size) + by));
    keyed.current = next;
    onSize(next);
  };
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation={side === 'top' || side === 'bottom' ? 'horizontal' : 'vertical'}
      aria-label={label}
      aria-valuenow={size}
      aria-valuemin={limits.min}
      aria-valuemax={Number.isFinite(limits.max) ? limits.max : undefined}
      data-testid={testId}
      onPointerDown={down}
      onKeyDown={key}
      onBlur={() => (keyed.current = null)}
      onDoubleClick={() => {
        keyed.current = null;
        onSize(null);
      }}
      className={`resize-edge ${side === 'top' || side === 'bottom' ? 'cursor-row-resize' : 'cursor-col-resize'} ${className}`}
    />
  );
}
