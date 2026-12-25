import { touchFirst } from './mode.ts';

const least = 120;

const slideMs = 200;

const curves = { open: 'cubic-bezier(0, 0, .2, 1)', close: 'cubic-bezier(.4, 0, 1, 1)' };

const docks = '.chat-foot, .prompt-dock, .keyboard-dock';

const chatScroll = '[data-testid="chat-scroll"]';

const tops = new WeakMap<Element, number>();

const heights = new WeakMap<Element, number>();

const gaps = new WeakMap<Element, number>();

const gapOf = (dock: Element): number => window.innerHeight - dock.getBoundingClientRect().bottom;

const scrollerOf = (dock: Element): Element | null => dock.closest('[data-chat-view]')?.querySelector(chatScroll) ?? null;

function slideDock(dock: HTMLElement, by: number, height: number, top: number | undefined): void {
  const slide = (element: Element, from: number): Animation | null => {
    if (Math.abs(from) < 1) return null;
    const moving = element.animate([{ transform: `translateY(${from}px)` }, { transform: 'none' }], { duration: slideMs, easing: by < 0 ? curves.open : curves.close });
    moving.startTime = document.timeline.currentTime;
    return moving;
  };
  for (const each of dock.getAnimations()) each.cancel();
  const gap = gapOf(dock);
  const from = dock.offsetHeight - height - by + gap - (gaps.get(dock) ?? gap);
  gaps.set(dock, gap);
  const moving = slide(dock, from);
  dock.toggleAttribute('data-slides', moving !== null);
  moving?.addEventListener('finish', () => dock.toggleAttribute('data-slides', dock.getAnimations().some((each) => each.playState === 'running')));
  const scroller = scrollerOf(dock);
  if (scroller === null) return;
  if (dock.previousElementSibling !== null) slide(dock.previousElementSibling, from);
  const now = scroller.scrollTop;
  tops.set(scroller, now);
  for (const part of scroller.children) slide(part, now - (top ?? now));
}

export function slideWithKeyboard(): void {
  let size = { width: window.innerWidth, height: window.innerHeight };
  const watched = new ResizeObserver((entries) => {
    for (const { target } of entries) heights.set(target, (target as HTMLElement).offsetHeight);
  });
  document.addEventListener('focusin', ({ target }) => {
    const dock = target instanceof Element ? target.closest(docks) : null;
    if (dock === null) return;
    watched.observe(dock);
    if (!dock.hasAttribute('data-slides')) gaps.set(dock, gapOf(dock));
  });
  document.addEventListener(
    'scroll',
    ({ target }) => {
      if (target instanceof Element && target.matches(chatScroll)) tops.set(target, target.scrollTop);
    },
    { capture: true, passive: true },
  );
  window.addEventListener('resize', () => {
    const before = size;
    size = { width: window.innerWidth, height: window.innerHeight };
    const by = size.height - before.height;
    if (!touchFirst() || size.width !== before.width || Math.abs(by) < least || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (const dock of document.querySelectorAll<HTMLElement>(docks)) {
      if (!dock.checkVisibility()) continue;
      const height = heights.get(dock);
      const scroller = scrollerOf(dock);
      const top = scroller === null ? undefined : tops.get(scroller);
      const placed = new ResizeObserver(() => {
        placed.disconnect();
        slideDock(dock, by, height ?? dock.offsetHeight, top);
      });
      placed.observe(dock);
    }
  });
}
