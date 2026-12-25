import { useEffect, type RefObject } from 'react';

const zoomOf = (element: Element): number => (element.currentCSSZoom ?? 1) / (document.documentElement.currentCSSZoom ?? 1);

function firstBelow(items: ArrayLike<Element>, line: number): Element | null {
  let low = 0;
  let high = items.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((items[middle] as Element).getBoundingClientRect().bottom > line) high = middle;
    else low = middle + 1;
  }
  return items[low] ?? null;
}

function readingAt(box: HTMLElement, files: HTMLElement): Element | null {
  const top = box.getBoundingClientRect().top;
  const file = firstBelow(files.children, top + 1);
  if (file === null || file.getBoundingClientRect().top >= top - 1) return file;
  const head = file.firstElementChild?.getBoundingClientRect().bottom ?? top;
  return firstBelow(file.querySelectorAll('[data-kind]'), Math.max(top, head) + 1) ?? file;
}

export function useSteadyPlace(scroll: RefObject<HTMLElement | null>, content: RefObject<HTMLElement | null>, on: boolean): void {
  useEffect(() => {
    const box = scroll.current;
    const files = content.current;
    if (!on || box === null || files === null || typeof ResizeObserver === 'undefined') return;
    const placeOf = (element: Element): number => element.getBoundingClientRect().top - files.getBoundingClientRect().top;
    let held: { element: Element; at: number } | null = null;
    const keep = (): void => {
      const element = readingAt(box, files);
      held = element === null ? null : { element, at: placeOf(element) };
    };
    const observer = new ResizeObserver(() => {
      const moved = held === null || !held.element.isConnected ? 0 : placeOf(held.element) - held.at;
      if (Math.abs(moved) > 0.5) box.scrollTop += moved / zoomOf(box);
      keep();
    });
    observer.observe(files);
    box.addEventListener('scroll', keep, { passive: true });
    keep();
    return () => {
      observer.disconnect();
      box.removeEventListener('scroll', keep);
    };
  }, [scroll, content, on]);
}
