import { useEffect, useLayoutEffect, type RefObject } from 'react';
import { touchFirst } from './compact/mode.ts';

type Box = { left: number; top: number; width: number; height: number };
type Point = { x: number; y: number };

const margin = 4;
const underPx = 6;

export function fitInside(box: Box, view: { width: number; height: number }, back: Point | null): Point & { maxHeight: number } {
  const maxHeight = view.height - 2 * margin;
  const place = (start: number, size: number, room: number, end: number | undefined): number => {
    const fitted = Math.min(size, room - 2 * margin);
    if (start + fitted <= room - margin) return Math.max(margin, start);
    if (end !== undefined && end - fitted >= margin) return end - fitted;
    return Math.max(margin, room - margin - fitted);
  };
  return { x: place(box.left, box.width, view.width, back?.x), y: place(box.top, Math.min(box.height, maxHeight), view.height, back?.y), maxHeight };
}

const comesFrom = new WeakMap<Element, Element | null>();

export function focusBefore(): Element | null {
  const active = document.activeElement;
  for (let node = active; node !== null; node = node.parentElement) if (comesFrom.has(node)) return comesFrom.get(node) ?? null;
  return active;
}

export function focusComesFrom(box: Element, before: Element | null): void {
  comesFrom.set(box, before);
}

export function focusBack(before: Element | null): void {
  if ((document.activeElement === null || document.activeElement === document.body) && before instanceof HTMLElement && before.isConnected) before.focus();
}

export const zoomOf = (element: Element): number => (element.currentCSSZoom ?? 1) / (document.documentElement.currentCSSZoom ?? 1);

const buttonOver = ({ x, y }: Point): DOMRect | undefined =>
  document
    .elementsFromPoint?.(x + underPx, y - underPx)
    .map((element) => element.closest('button')?.getBoundingClientRect())
    .find((rect) => rect !== undefined && rect.bottom <= y + 1);

export function useInside(ref: RefObject<HTMLElement | null>, at?: Point): void {
  useLayoutEffect(() => {
    const element = ref.current;
    if (element === null) return;
    const zoom = zoomOf(element);
    element.style.transform = '';
    element.style.maxHeight = `${(window.innerHeight - 2 * margin) / zoom}px`;
    const box = element.getBoundingClientRect();
    const opener = at === undefined ? element.parentElement?.getBoundingClientRect() : undefined;
    const back = at !== undefined ? { x: at.x, y: buttonOver(at)?.top ?? at.y } : opener === undefined ? null : { x: opener.right, y: opener.top - margin };
    const fit = fitInside(box, { width: window.innerWidth, height: window.innerHeight }, back);
    if (fit.x !== box.left || fit.y !== box.top) element.style.transform = `translate(${(fit.x - box.left) / zoom}px, ${(fit.y - box.top) / zoom}px)`;
  });
}

export function useOpenToRoom(ref: RefObject<HTMLElement | null>, prefer: 'up' | 'down' = 'up'): void {
  useLayoutEffect(() => {
    const element = ref.current;
    const opener = element?.parentElement;
    if (element == null || opener == null) return;
    const zoom = zoomOf(element);
    const scrolled = element.scrollTop;
    Object.assign(element.style, { top: '', bottom: '', marginTop: '', marginBottom: '', maxHeight: '' });
    const gap = parseFloat(getComputedStyle(element)[prefer === 'up' ? 'marginBottom' : 'marginTop']) * zoom;
    const height = element.getBoundingClientRect().height + gap;
    const box = opener.getBoundingClientRect();
    let top = margin;
    let bottom = window.innerHeight - margin;
    for (let node = opener.parentElement; node !== null; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.overflowY !== 'visible') {
        const clip = node.getBoundingClientRect();
        top = Math.max(top, clip.top + margin);
        bottom = Math.min(bottom, clip.bottom - margin);
      }
      if (style.position === 'fixed') break;
    }
    const above = box.top - top;
    const below = bottom - box.bottom;
    const down = prefer === 'up' ? height > above && below > above : height <= below || below >= above;
    if (down && prefer === 'up') Object.assign(element.style, { top: '100%', bottom: 'auto', marginTop: `${gap / zoom}px`, marginBottom: '0px' });
    if (!down && prefer === 'down') Object.assign(element.style, { top: 'auto', bottom: '100%', marginTop: '0px', marginBottom: `${gap / zoom}px` });
    element.style.maxHeight = `${((down ? below : above) - gap) / zoom}px`;
    element.scrollTop = scrolled;
  });
}

export function useRoomAbove(ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const element = ref.current;
    const anchor = element?.offsetParent;
    if (element == null || !(anchor instanceof HTMLElement)) return;
    const zoom = zoomOf(element);
    element.style.maxHeight = '';
    const style = getComputedStyle(element);
    const cap = parseFloat(style.maxHeight);
    const gap = parseFloat(style.marginBottom) * zoom;
    let top = margin;
    for (let node = anchor.parentElement; node !== null; node = node.parentElement) {
      const nodeStyle = getComputedStyle(node);
      if (nodeStyle.overflowY !== 'visible') top = Math.max(top, node.getBoundingClientRect().top + margin);
      if (nodeStyle.position === 'fixed') break;
    }
    const room = Math.max(0, (anchor.getBoundingClientRect().top - gap - top) / zoom);
    element.style.maxHeight = `${Number.isNaN(cap) ? room : Math.min(cap, room)}px`;
  });
}

export function useCloseOnLeave(ref: RefObject<HTMLElement | null>, onClose: () => void): void {
  useEffect(() => {
    const scrolled = (event: Event): void => {
      if (!(event.target instanceof Node && ref.current?.contains(event.target))) onClose();
    };
    const resized = (): void => {
      if (!touchFirst()) onClose();
    };
    window.addEventListener('blur', onClose);
    window.addEventListener('resize', resized);
    window.addEventListener('wheel', scrolled, true);
    return () => {
      window.removeEventListener('blur', onClose);
      window.removeEventListener('resize', resized);
      window.removeEventListener('wheel', scrolled, true);
    };
  }, [ref, onClose]);
}
