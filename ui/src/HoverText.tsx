import { useEffect, useLayoutEffect, useRef, useState } from 'react';

export const hoverDelay = 500;
export const hoverAgain = 300;

type Box = { left: number; top: number; right: number; bottom: number };
type Shown = { text: string; x: number; y: number; box: Box | null };

const gap = 6;
const edge = 4;
const lowPart = 52;
const smallPart = 60;
const shortPart = 260;

const ownerOf = (target: EventTarget | null): HTMLElement | null => {
  const found = target instanceof Element ? target.closest<HTMLElement>('[data-hover], [title]') : null;
  return found instanceof HTMLIFrameElement ? null : found;
};

const squash = (text: string): string => text.replace(/\s+/g, '');

const clips = (element: Element): boolean => {
  const wide = element.scrollWidth > element.clientWidth + 1;
  const high = element.scrollHeight > element.clientHeight + 1;
  if (!wide && !high) return false;
  const style = getComputedStyle(element);
  return (wide && style.overflowX !== 'visible') || (high && style.overflowY !== 'visible');
};

function cut(owner: HTMLElement): boolean {
  if ([owner, ...owner.querySelectorAll('*')].some(clips)) return true;
  let around = owner.parentElement;
  while (around !== null && !clips(around)) around = around.parentElement;
  return around !== null && owner.getBoundingClientRect().right > around.getBoundingClientRect().right + 1;
}

export function repeats(owner: HTMLElement, text: string): boolean {
  const seen = squash(owner.textContent ?? '');
  return seen !== '' && text.split(/\n| · /).every((part) => seen.includes(squash(part))) && !cut(owner);
}

export function hoverPlace(shown: Omit<Shown, 'text'>, card: { width: number; height: number }, view: { width: number; height: number }): { left: number; top: number } {
  const { box, x, y } = shown;
  const wide = box === null ? 0 : box.right - box.left;
  const left = box === null || wide > shortPart ? x : wide > smallPart ? box.left : (box.left + box.right - card.width) / 2;
  const below = box === null ? y + 18 : box.bottom + gap;
  const above = box === null ? y - 8 - card.height : box.top - gap - card.height;
  return {
    left: Math.round(Math.max(edge, Math.min(left, view.width - edge - card.width))),
    top: Math.round(below + card.height <= view.height - edge ? below : Math.max(edge, above)),
  };
}

const isShort = (box: Box): boolean => box.bottom > box.top && box.bottom - box.top <= lowPart;

export function HoverText() {
  const [shown, setShown] = useState<Shown | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    let owner: HTMLElement | null = null;
    let title: string | null = null;
    let timer: number | undefined;
    let open = false;
    let closedAt = -Infinity;
    let at = { x: 0, y: 0 };
    const take = (): void => {
      const now = owner?.getAttribute('title') ?? null;
      if (now === null) title = null;
      else if (now !== '') {
        title = now;
        owner?.setAttribute('title', '');
      }
    };
    const textNow = (): string => owner?.getAttribute('data-hover') ?? title ?? '';
    const close = (): void => {
      window.clearTimeout(timer);
      closedAt = open ? performance.now() : -Infinity;
      open = false;
      setShown(null);
    };
    const watch = new MutationObserver(() => {
      take();
      if (!open) return;
      const text = textNow();
      if (text === '') close();
      else setShown((now) => (now === null ? null : { ...now, text }));
    });
    const leave = (): void => {
      close();
      watch.disconnect();
      if (title !== null && owner?.getAttribute('title') === '') owner.setAttribute('title', title);
      owner = null;
      title = null;
    };
    const show = (): void => {
      const text = owner?.isConnected === true ? textNow() : '';
      if (owner === null || text === '' || repeats(owner, text)) return;
      const box = owner.getBoundingClientRect();
      open = true;
      setShown({ text, ...at, box: isShort(box) ? box : null });
    };
    const over = (event: PointerEvent): void => {
      const next = event.pointerType === 'touch' ? null : ownerOf(event.target);
      if (next === owner) return;
      leave();
      if (next === null) return;
      owner = next;
      at = { x: event.clientX, y: event.clientY };
      take();
      watch.observe(next, { attributes: true, attributeFilter: ['data-hover', 'title'] });
      const soon = performance.now() - closedAt < hoverAgain && next.offsetWidth <= shortPart;
      timer = window.setTimeout(show, soon ? 0 : hoverDelay);
    };
    const move = (event: PointerEvent): void => {
      at = { x: event.clientX, y: event.clientY };
    };
    const out = (event: PointerEvent): void => {
      if (event.relatedTarget === null) leave();
    };
    const dismiss = (): void => {
      close();
      closedAt = -Infinity;
    };
    document.addEventListener('pointerover', over);
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerout', out);
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('wheel', dismiss, true);
    document.addEventListener('keydown', dismiss, true);
    window.addEventListener('blur', leave);
    return () => {
      leave();
      document.removeEventListener('pointerover', over);
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerout', out);
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('wheel', dismiss, true);
      document.removeEventListener('keydown', dismiss, true);
      window.removeEventListener('blur', leave);
    };
  }, []);

  useLayoutEffect(() => {
    const box = card.current;
    if (shown === null || box === null) {
      setPlace(null);
      return;
    }
    const next = hoverPlace(shown, { width: box.offsetWidth, height: box.offsetHeight }, { width: window.innerWidth, height: window.innerHeight });
    setPlace((now) => (now?.left === next.left && now.top === next.top ? now : next));
  }, [shown]);

  if (shown === null) return null;
  const [first, ...rest] = shown.text.split('\n');
  return (
    <div
      ref={card}
      role="tooltip"
      data-testid="hover-text"
      style={{ left: place?.left ?? shown.x, top: place?.top ?? shown.y + 18, visibility: place === null ? 'hidden' : undefined }}
      className="pointer-events-none fixed z-[100] w-max max-w-[min(480px,calc(100vw-8px))] rounded-[3px] border border-line2 bg-raised px-2 py-1 text-sm leading-[17px] whitespace-pre-line text-text shadow-(--shadow-float) [overflow-wrap:anywhere]"
    >
      {first}
      {rest.length > 0 && <span className="text-muted">{`\n${rest.join('\n')}`}</span>}
    </div>
  );
}
