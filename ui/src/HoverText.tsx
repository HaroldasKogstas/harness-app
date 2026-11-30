import { useEffect, useLayoutEffect, useRef, useState } from 'react';

export const hoverDelay = 500;

type Shown = { text: string; x: number; y: number };

const ownerOf = (target: EventTarget | null): HTMLElement | null => (target instanceof Element ? target.closest<HTMLElement>('[data-hover]') : null);

export function HoverText() {
  const [shown, setShown] = useState<Shown | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    let owner: HTMLElement | null = null;
    let timer: number | undefined;
    let at = { x: 0, y: 0 };
    const watch = new MutationObserver(() => {
      const text = owner?.getAttribute('data-hover') ?? '';
      setShown((now) => (now === null ? null : text === '' ? null : { ...now, text }));
    });
    const hide = (): void => {
      window.clearTimeout(timer);
      watch.disconnect();
      owner = null;
      setShown(null);
    };
    const over = (event: PointerEvent): void => {
      const next = ownerOf(event.target);
      if (next === owner) return;
      hide();
      if (next === null) return;
      owner = next;
      at = { x: event.clientX, y: event.clientY };
      watch.observe(next, { attributes: true, attributeFilter: ['data-hover'] });
      timer = window.setTimeout(() => {
        const text = next.isConnected ? (next.getAttribute('data-hover') ?? '') : '';
        if (text !== '') setShown({ text, x: at.x, y: at.y });
      }, hoverDelay);
    };
    const move = (event: PointerEvent): void => {
      at = { x: event.clientX, y: event.clientY };
    };
    const out = (event: PointerEvent): void => {
      if (event.relatedTarget === null) hide();
    };
    document.addEventListener('pointerover', over);
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerout', out);
    document.addEventListener('pointerdown', hide, true);
    document.addEventListener('wheel', hide, true);
    document.addEventListener('keydown', hide, true);
    window.addEventListener('blur', hide);
    return () => {
      hide();
      document.removeEventListener('pointerover', over);
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerout', out);
      document.removeEventListener('pointerdown', hide, true);
      document.removeEventListener('wheel', hide, true);
      document.removeEventListener('keydown', hide, true);
      window.removeEventListener('blur', hide);
    };
  }, []);

  useLayoutEffect(() => {
    const box = card.current;
    if (shown === null || box === null) {
      setPlace(null);
      return;
    }
    const width = box.offsetWidth;
    const height = box.offsetHeight;
    const below = shown.y + 18;
    const top = below + height <= window.innerHeight - 4 ? below : Math.max(4, shown.y - 8 - height);
    const left = Math.max(4, Math.min(shown.x, window.innerWidth - 4 - width));
    setPlace((now) => (now?.left === left && now.top === top ? now : { left, top }));
  }, [shown]);

  if (shown === null) return null;
  return (
    <div
      ref={card}
      role="tooltip"
      data-testid="hover-text"
      style={{ left: place?.left ?? shown.x, top: place?.top ?? shown.y + 18, visibility: place === null ? 'hidden' : undefined }}
      className="pointer-events-none fixed z-[100] max-w-[480px] rounded-[3px] border border-line2 bg-raised px-2 py-1 text-[12px] leading-[17px] whitespace-pre-line text-text shadow-(--shadow-float) [overflow-wrap:anywhere]"
    >
      {shown.text}
    </div>
  );
}
