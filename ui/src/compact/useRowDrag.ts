import { useEffect, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { zoomOf } from '../float.ts';

export const rowMark = 'data-arrange-row';

const widestBand = 72;

const fastest = 0.9;

const landMs = 140;

const calm = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const between = (value: number, least: number, most: number): number => Math.min(most, Math.max(least, value));

export function scrollerOf(element: HTMLElement): HTMLElement | null {
  for (let node = element.parentElement; node !== null; node = node.parentElement) if (node.scrollHeight > node.clientHeight && /auto|scroll/.test(getComputedStyle(node).overflowY)) return node;
  return null;
}

export function useRowDrag(list: RefObject<HTMLElement | null>, onDrop: (from: number, to: number) => void): (event: ReactPointerEvent<HTMLElement>) => void {
  const stop = useRef<((dropped: boolean) => void) | null>(null);
  const drop = useRef(onDrop);
  drop.current = onDrop;
  useEffect(() => () => stop.current?.(false), []);
  return (event) => {
    const root = list.current;
    const grip = event.currentTarget;
    const row = grip.closest<HTMLElement>(`[${rowMark}]`);
    if (root === null || row === null || event.button !== 0 || !event.isPrimary || stop.current !== null) return;
    const pointer = event.pointerId;
    const rows = [...root.querySelectorAll<HTMLElement>(`[${rowMark}]`)];
    const from = rows.indexOf(row);
    const tops = rows.map((item) => item.offsetTop);
    const home = tops[from] ?? 0;
    const least = (tops[0] ?? 0) - home;
    const most = (tops.at(-1) ?? 0) - home;
    const height = row.offsetHeight;
    const zoom = zoomOf(root);
    const scroller = scrollerOf(root);
    const start = { y: event.clientY, scroll: scroller?.scrollTop ?? 0 };
    const room = scroller?.getBoundingClientRect() ?? null;
    const band = Math.min(widestBand, (room?.height ?? 0) / 6);
    let upBand = room === null ? 0 : between(start.y - room.top - 4, 0, band);
    let downBand = room === null ? 0 : between(room.bottom - start.y - 4, 0, band);
    let scrolled = start.scroll;
    let y = start.y;
    let to = from;
    let shift = 0;
    let last = performance.now();
    let frame = 0;

    const draw = (): void => {
      shift = between((y - start.y) / zoom + ((scroller?.scrollTop ?? 0) - start.scroll), least, most);
      row.style.transform = `translateY(${shift}px)`;
      const next = between(from + Math.round(shift / height), 0, rows.length - 1);
      if (next === to) return;
      to = next;
      rows.forEach((item, index) => {
        if (item !== row) item.style.transform = index > from && index <= to ? `translateY(${-height}px)` : index < from && index >= to ? `translateY(${height}px)` : '';
      });
    };
    const tick = (now: number): void => {
      frame = requestAnimationFrame(tick);
      const passed = Math.min(50, now - last);
      last = now;
      if (scroller !== null && room !== null) {
        if (y > room.top + band) upBand = band;
        if (y < room.bottom - band) downBand = band;
        const up = room.top + upBand - y;
        const down = y - (room.bottom - downBand);
        const by = up > 0 && shift > least ? -Math.min(1, up / band) : down > 0 && shift < most ? Math.min(1, down / band) : 0;
        if (by === 0) scrolled = scroller.scrollTop;
        else {
          scrolled = between(scrolled + (by * fastest * passed) / zoom, 0, scroller.scrollHeight - scroller.clientHeight);
          scroller.scrollTop = scrolled;
        }
      }
      draw();
    };
    const finish = (dropped: boolean): void => {
      if (stop.current !== finish) return;
      stop.current = null;
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', cancel, true);
      window.removeEventListener('pointerdown', other, true);
      window.removeEventListener('blur', leave);
      window.removeEventListener('keydown', key, true);
      grip.removeEventListener('lostpointercapture', cancel);
      if (dropped) draw();
      const lands = dropped ? to : from;
      const seen = home + shift;
      if (dropped) delete root.dataset['arranging'];
      delete row.dataset['lifted'];
      if (dropped && to !== from) flushSync(() => drop.current(from, to));
      for (const item of rows) item.style.transform = '';
      if (grip.hasPointerCapture(pointer)) grip.releasePointerCapture(pointer);
      const rest = seen - (tops[lands] ?? home);
      if (rest !== 0 && row.isConnected && !calm()) row.animate?.([{ transform: `translateY(${rest}px)`, zIndex: 1 }, { transform: 'none', zIndex: 1 }], { duration: landMs, easing: 'ease-out' });
      if (!dropped) window.setTimeout(() => stop.current === null && delete root.dataset['arranging'], landMs);
    };
    const move = (moved: PointerEvent): void => {
      if (moved.pointerId === pointer) y = moved.clientY;
    };
    const up = (ended: PointerEvent): void => {
      if (ended.pointerId !== pointer) return;
      y = ended.clientY;
      finish(true);
    };
    const cancel = (ended: PointerEvent): void => {
      if (ended.pointerId === pointer) finish(false);
    };
    const other = (second: PointerEvent): void => {
      if (second.pointerId !== pointer) finish(false);
    };
    const leave = (): void => finish(false);
    const key = (pressed: KeyboardEvent): void => {
      if (pressed.key !== 'Escape') return;
      pressed.preventDefault();
      pressed.stopImmediatePropagation();
      finish(false);
    };
    stop.current = finish;
    grip.setPointerCapture(pointer);
    root.dataset['arranging'] = '';
    row.dataset['lifted'] = '';
    getSelection()?.removeAllRanges();
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', cancel, true);
    window.addEventListener('pointerdown', other, true);
    window.addEventListener('blur', leave);
    window.addEventListener('keydown', key, true);
    grip.addEventListener('lostpointercapture', cancel);
    frame = requestAnimationFrame(tick);
  };
}
