import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

const followMs = 1500;

export function PictureRow({ testId, count, noun, children }: { testId: string; count: number; noun: string; children: ReactNode }) {
  const row = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(false);
  const before = useRef(count);
  useLayoutEffect(() => {
    const element = row.current;
    const more = count > before.current;
    before.current = count;
    if (element === null || !more || typeof ResizeObserver === 'undefined') return;
    const sizes = new ResizeObserver(() => element.scrollTo({ left: element.scrollWidth }));
    sizes.observe(element);
    for (const child of element.children) sizes.observe(child);
    const stop = (): void => sizes.disconnect();
    const timer = setTimeout(stop, followMs);
    element.addEventListener('wheel', stop, { once: true });
    element.addEventListener('pointerdown', stop, { once: true });
    return () => {
      stop();
      clearTimeout(timer);
      element.removeEventListener('wheel', stop);
      element.removeEventListener('pointerdown', stop);
    };
  }, [count]);
  useLayoutEffect(() => {
    const element = row.current;
    if (element === null) return;
    const measure = (): void => setOver(element.scrollWidth > element.clientWidth + 1);
    const wheel = (event: WheelEvent): void => {
      if (event.ctrlKey || Math.abs(event.deltaY) <= Math.abs(event.deltaX) || element.scrollWidth <= element.clientWidth) return;
      event.preventDefault();
      element.scrollLeft += event.deltaY;
    };
    measure();
    const sizes = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure);
    sizes?.observe(element);
    const changes = new MutationObserver(measure);
    changes.observe(element, { childList: true, subtree: true });
    element.addEventListener('wheel', wheel, { passive: false });
    return () => {
      sizes?.disconnect();
      changes.disconnect();
      element.removeEventListener('wheel', wheel);
    };
  }, []);
  return (
    <div className="picture-strip flex min-w-0 items-center gap-2">
      <div ref={row} data-testid={testId} className="picture-row flex min-w-0 flex-1 items-end gap-1.5 overflow-x-auto">
        {children}
      </div>
      {over && (
        <span data-testid="picture-count" className="flex-none font-mono text-xs whitespace-nowrap text-faint">
          {count} {noun}
        </span>
      )}
    </div>
  );
}
