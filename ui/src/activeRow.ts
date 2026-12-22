import { useEffect, useRef, type RefObject } from 'react';

const roomAround = 96;

const footRoom = 24;

let shownLast: string | null = null;

export function useActiveRow(list: RefObject<HTMLElement | null>, sessionId: string | null): void {
  const wanted = useRef<string | null>(null);
  useEffect(() => {
    const element = list.current;
    const frame = element?.closest<HTMLElement>('[data-testid="sidebar-modules"]');
    if (element == null || frame == null || typeof ResizeObserver === 'undefined') return;
    wanted.current = shownLast === sessionId ? null : sessionId;
    shownLast = sessionId;
    const show = (): void => {
      if (wanted.current === null || frame.matches(':hover')) return;
      const row = element.querySelector<HTMLElement>(`[data-session="${CSS.escape(wanted.current)}"]`);
      if (row === null) return;
      const at = row.getBoundingClientRect();
      const room = frame.getBoundingClientRect();
      if (at.top >= room.top && at.bottom <= room.bottom - footRoom) return;
      const partly = at.bottom > room.top && at.top < room.bottom;
      row.style.scrollMarginBlock = partly ? `0 ${footRoom}px` : `${Math.max(0, Math.min(roomAround, (room.height - at.height) / 3))}px`;
      row.scrollIntoView({ block: 'nearest' });
      row.style.scrollMarginBlock = '';
    };
    const leave = (): void => {
      wanted.current = null;
    };
    show();
    const sizes = new ResizeObserver(show);
    sizes.observe(element);
    sizes.observe(frame);
    frame.addEventListener('mouseleave', show);
    for (const kind of ['wheel', 'pointerdown', 'keydown'] as const) frame.addEventListener(kind, leave, { passive: true });
    return () => {
      sizes.disconnect();
      frame.removeEventListener('mouseleave', show);
      for (const kind of ['wheel', 'pointerdown', 'keydown'] as const) frame.removeEventListener(kind, leave);
    };
  }, [list, sessionId]);
}
