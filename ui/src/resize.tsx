import { createContext, useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { windowSize } from './compact/mode.ts';

export const narrowestChat = 640;

export const narrowestGroup = 480;

export const narrowestMain = 360;

export const narrowestPane = 420;

const lowestChat = 260;

export type Limits = { min: number; max: number; initial: number };

export const sidebarLimits: Limits = { min: 200, max: Infinity, initial: 292 };
export const railLimits: Limits = { min: 240, max: Infinity, initial: 304 };
export const paneLimits: Limits = { min: 280, max: 1200, initial: 480 };
export const terminalLimits: Limits = { min: 120, max: 2000, initial: 260 };

export const railColumnMin = 160;

export const railColumnFit = 240;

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
  return { ...railLimits, initial: count * railLimits.initial + (count - 1) * railColumnGap };
}

export const sizeIn = (limits: Limits, size: number | null): number => Math.min(limits.max, Math.max(limits.min, size ?? limits.initial));

export const upTo = (limits: Limits, max: number | null): Limits => (max === null ? limits : { ...limits, max: Math.max(limits.min, max) });

const windowPadding = 16;

export const columnGap = 10;

export const sidebarRoom = (windowWidth: number, mainLeast: number): number => windowWidth - windowPadding - columnGap - mainLeast;

export const sidebarFits = (windowWidth: number, mainLeast: number): boolean => sidebarRoom(windowWidth, mainLeast) >= sidebarLimits.min;

export type SizeSet = { size: number; space: number };

const nearby = 100;

const staysHere = (kept: number | null, space: number | null, set: SizeSet | undefined): set is SizeSet => set !== undefined && set.size === kept && space !== null && space >= set.space - nearby;

export function restOf(wish: number, kept: number | null, space: number | null, set: SizeSet | undefined): number {
  return staysHere(kept, space, set) ? Math.min(wish, Math.max(0, set.space - set.size)) : wish;
}

export const heldOf = (held: number, kept: number | null, space: number | null, set: SizeSet | undefined): number => (staysHere(kept, space, set) ? 0 : held);

export function railFit(columns: number, kept: number | null, space: number | null, rest = narrowestChat - narrowestMain, most = Infinity, held = 0): { width: number; limits: Limits; room: boolean } {
  const limits = upTo(railLimitsOf(columns), space === null ? null : Math.min(space, most));
  const wanted = Math.min(most, sizeIn(limits, kept));
  const free = space === null ? Infinity : space - rest;
  const beside = free - held;
  const yielded = beside >= limits.initial ? beside : Math.min(railLimits.initial, beside >= railLimits.min ? beside : free);
  return { limits, width: Math.max(railLimits.min, wanted <= beside ? wanted : Math.min(wanted, yielded)), room: free >= railLimits.min };
}

export function sidebarFit(kept: number | null, space: number, rest = narrowestChat - narrowestMain): { width: number; limits: Limits } {
  const limits = upTo(sidebarLimits, space);
  const wanted = sizeIn(limits, kept);
  return { limits, width: Math.min(wanted, Math.max(sidebarLimits.initial, space - rest)) };
}

export const PaneLimitsContext = createContext<Limits>(paneLimits);

export const paneLimitsIn = (whole: number | null): Limits => upTo(paneLimits, whole === null ? null : Math.min(paneLimits.max, Math.max(narrowestPane, whole - columnGap - narrowestChat)));

export const paneAlone = (whole: number | null): boolean => whole !== null && whole > 0 && whole < narrowestMain + columnGap + narrowestPane;

export const PaneAloneContext = createContext(false);

export function useInnerWidth(): number {
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const resized = (): void => setWidth(window.innerWidth);
    window.addEventListener('resize', resized);
    return () => window.removeEventListener('resize', resized);
  }, []);
  return width;
}

const lowWindow = 1000;

const onResize = (changed: () => void): (() => void) => {
  window.addEventListener('resize', changed);
  return () => window.removeEventListener('resize', changed);
};

export const useLowWindow = (): boolean => useSyncExternalStore(onResize, () => windowSize().height < lowWindow);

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

export function followPointer(event: ReactPointerEvent<HTMLElement>, onMove: (moved: PointerEvent) => void, onEnd: (up: PointerEvent | null) => void): void {
  event.preventDefault();
  const edge = event.currentTarget;
  const pointer = event.pointerId;
  edge.setPointerCapture?.(pointer);
  edge.dataset.dragging = '';
  const move = (moved: PointerEvent): void => {
    if (moved.pointerId === pointer) onMove(moved);
  };
  const end = (ended: PointerEvent | FocusEvent): void => {
    const up = ended.type === 'blur' ? null : (ended as PointerEvent);
    if (up !== null && up.pointerId !== pointer) return;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    window.removeEventListener('blur', end);
    if (edge.hasPointerCapture?.(pointer)) edge.releasePointerCapture(pointer);
    delete edge.dataset.dragging;
    onEnd(up?.type === 'pointerup' ? up : null);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
  window.addEventListener('blur', end);
}

export function ResizeEdge({
  label,
  side,
  size,
  shown = () => size,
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
  shown?(): number;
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
    keyed.current = null;
    const vertical = side === 'top' || side === 'bottom';
    const start = vertical ? event.clientY : event.clientX;
    const from = shown();
    const top = Math.max(limits.min, Math.min(limits.max, from + room()));
    let last = from;
    const at = (moved: PointerEvent): number => {
      const delta = side === 'right' ? moved.clientX - start : side === 'left' ? start - moved.clientX : side === 'bottom' ? moved.clientY - start : start - moved.clientY;
      return Math.round(Math.min(top, Math.max(limits.min, from + delta)));
    };
    followPointer(
      event,
      (moved) => {
        last = at(moved);
        onDrag(last);
      },
      (up) => {
        if (up !== null) last = at(up);
        onDrag(null);
        if (last !== from) onSize(last);
      },
    );
  };
  const step = side === 'right' ? 1 : -1;
  const key = (event: KeyboardEvent<HTMLDivElement>): void => {
    const by = side === 'top' ? { ArrowUp: 10, ArrowDown: -10 }[event.key] : side === 'bottom' ? { ArrowUp: -10, ArrowDown: 10 }[event.key] : { ArrowRight: 10 * step, ArrowLeft: -10 * step }[event.key];
    if (by === undefined) return;
    event.preventDefault();
    const from = shown();
    const next = Math.min(Math.max(limits.min, Math.min(limits.max, from + room())), Math.max(limits.min, (keyed.current ?? from) + by));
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
