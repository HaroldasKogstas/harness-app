import { useEffect, useLayoutEffect, useRef, useState, type DragEvent, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { zoomOf } from './float.ts';

const threshold = 4;
const scrollBand = 40;
const flipMs = 150;

type Drag<P> = { id: string; place: P | null; width: number; height: number };

type Box = { left: number; top: number; width: number; height: number };

function shiftOf(element: HTMLElement): { x: number; y: number } {
  const transform = getComputedStyle(element).transform;
  if (transform === '' || transform === 'none' || typeof DOMMatrixReadOnly === 'undefined') return { x: 0, y: 0 };
  const matrix = new DOMMatrixReadOnly(transform);
  const zoom = zoomOf(element);
  return { x: matrix.m41 * zoom, y: matrix.m42 * zoom };
}

function layoutBox(element: HTMLElement): Box {
  const box = element.getBoundingClientRect();
  const shift = shiftOf(element);
  return { left: box.left - shift.x, top: box.top - shift.y, width: box.width, height: box.height };
}

export function nextBelow(items: readonly HTMLElement[], y: number): HTMLElement | null {
  return (
    items.find((item) => {
      const box = layoutBox(item);
      return box.top + box.height / 2 > y;
    }) ?? null
  );
}

function scrollerAt(x: number, y: number): HTMLElement | null {
  let element = document.elementFromPoint?.(x, y) ?? null;
  while (element !== null) {
    if (element instanceof HTMLElement && element.scrollHeight > element.clientHeight && /auto|scroll/.test(getComputedStyle(element).overflowY)) return element;
    element = element.parentElement;
  }
  return null;
}

function ghostOf(source: HTMLElement, box: DOMRect): HTMLElement {
  const zoom = zoomOf(source);
  const ghost = document.createElement('div');
  ghost.className = 'drag-ghost';
  ghost.dataset.testid = 'drag-ghost';
  ghost.setAttribute('aria-hidden', 'true');
  const copy = source.cloneNode(true) as HTMLElement;
  for (const name of ['aria-label', 'data-module', 'data-drag-item', 'data-rail-part', 'id']) copy.removeAttribute(name);
  copy.style.zoom = String(zoom);
  copy.style.width = `${box.width / zoom}px`;
  copy.style.height = `${box.height / zoom}px`;
  copy.style.margin = '0';
  ghost.append(copy);
  return ghost;
}

function swallowClick(): void {
  const swallow = (event: MouseEvent): void => {
    event.stopPropagation();
    event.preventDefault();
  };
  window.addEventListener('click', swallow, { capture: true, once: true });
  setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);
}

export function useDrag<P>(placeAt: (id: string, x: number, y: number) => P | null, onDrop: (id: string, place: P) => void) {
  const [drag, setDrag] = useState<Drag<P> | null>(null);
  const latest = useRef({ placeAt, onDrop });
  latest.current = { placeAt, onDrop };
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const grip = (id: string) => ({
    onDragStart: (event: DragEvent) => event.preventDefault(),
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
      if (event.button !== 0 || stop.current !== null) return;
      if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"]') !== null) return;
      const handle = event.currentTarget;
      const source = handle.closest<HTMLElement>('[data-drag-item]') ?? handle;
      const pointer = event.pointerId;
      const start = { x: event.clientX, y: event.clientY };
      let at = start;
      let offset = { x: 0, y: 0 };
      let ghost: HTMLElement | null = null;
      let place: P | null = null;
      let frame = 0;
      const follow = (): void => {
        if (ghost !== null) ghost.style.transform = `translate(${at.x - offset.x}px, ${at.y - offset.y}px)`;
      };
      const update = (): void => {
        const next = latest.current.placeAt(id, at.x, at.y);
        if (JSON.stringify(next) === JSON.stringify(place)) return;
        place = next;
        setDrag((current) => current && { ...current, place: next });
      };
      const scroll = (): void => {
        frame = requestAnimationFrame(scroll);
        const scroller = scrollerAt(at.x, at.y);
        if (scroller === null) return;
        const box = scroller.getBoundingClientRect();
        const by = at.y < box.top + scrollBand ? at.y - box.top - scrollBand : at.y > box.bottom - scrollBand ? at.y - box.bottom + scrollBand : 0;
        if (by === 0) return;
        scroller.scrollTop += by / 4;
        update();
      };
      const begin = (): void => {
        const box = source.getBoundingClientRect();
        const zoom = zoomOf(source);
        offset = { x: start.x - box.left, y: start.y - box.top };
        ghost = ghostOf(source, box);
        document.body.append(ghost);
        follow();
        handle.setPointerCapture?.(pointer);
        document.documentElement.dataset.dragging = '';
        getSelection()?.removeAllRanges();
        setDrag({ id, place: null, width: box.width / zoom, height: box.height / zoom });
        update();
        frame = requestAnimationFrame(scroll);
      };
      const end = (): void => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', end);
        window.removeEventListener('blur', end);
        window.removeEventListener('keydown', key, true);
        cancelAnimationFrame(frame);
        if (handle.hasPointerCapture?.(pointer)) handle.releasePointerCapture(pointer);
        delete document.documentElement.dataset.dragging;
        stop.current = null;
        if (ghost === null) return;
        ghost.remove();
        setDrag(null);
      };
      const move = (moved: PointerEvent): void => {
        if (moved.pointerId !== pointer) return;
        at = { x: moved.clientX, y: moved.clientY };
        if (ghost !== null) {
          follow();
          update();
        } else if (Math.hypot(at.x - start.x, at.y - start.y) >= threshold) begin();
      };
      const up = (moved: PointerEvent): void => {
        if (moved.pointerId !== pointer) return;
        const dragged = ghost !== null;
        const dropped = place;
        end();
        if (!dragged) return;
        swallowClick();
        if (dropped !== null) latest.current.onDrop(id, dropped);
      };
      const key = (pressed: KeyboardEvent): void => {
        if (pressed.key !== 'Escape') return;
        if (ghost !== null) {
          pressed.preventDefault();
          pressed.stopImmediatePropagation();
        }
        end();
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', end);
      window.addEventListener('blur', end);
      window.addEventListener('keydown', key, true);
      stop.current = end;
    },
  });
  return { drag, grip };
}

type Spot = { parent: Element | null; x: number; y: number };

function spotOf(item: HTMLElement): Spot {
  const parent = item.parentElement;
  const box = item.getBoundingClientRect();
  const frame = parent?.getBoundingClientRect();
  const zoom = zoomOf(item);
  return { parent, x: box.left - (frame?.left ?? 0) + (parent?.scrollLeft ?? 0) * zoom, y: box.top - (frame?.top ?? 0) + (parent?.scrollTop ?? 0) * zoom };
}

export function useFlip(root: RefObject<HTMLElement | null>, key: string): void {
  const last = useRef(new Map<string, Spot>());
  useLayoutEffect(() => {
    const items = root.current?.querySelectorAll<HTMLElement>('[data-drag-item]') ?? [];
    const next = new Map<string, Spot>();
    for (const item of items) {
      const id = item.dataset.dragItem ?? '';
      const before = last.current.get(id);
      const shift = shiftOf(item);
      item.style.transition = '';
      item.style.transform = '';
      const spot = spotOf(item);
      next.set(id, spot);
      if (before === undefined || before.parent !== spot.parent) continue;
      const dx = before.x + shift.x - spot.x;
      const dy = before.y + shift.y - spot.y;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
      const zoom = zoomOf(item);
      item.style.transform = `translate(${dx / zoom}px, ${dy / zoom}px)`;
      void item.offsetWidth;
      item.style.transition = `transform ${flipMs}ms ease`;
      item.style.transform = '';
    }
    last.current = next;
  }, [root, key]);
}
