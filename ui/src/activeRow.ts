import { useEffect, useRef, type RefObject } from 'react';
import type { ListedSession } from '@harness/protocol/sessions';

const roomAround = 96;

const footRoom = 24;

const placeKey = 'sidebar-place';

const placeMs = 3000;

const rowsMs = 600;

const nearlyAll = 0.9;

type Place = { session: string | null; top: number; height: number };

let shownLast: string | null = null;

let before = placeBefore();

let firstAt: number | null = null;

function placeBefore(): Place | null {
  try {
    return JSON.parse(sessionStorage.getItem(placeKey) ?? 'null') as Place | null;
  } catch {
    return null;
  }
}

export function useActiveRow(list: RefObject<HTMLElement | null>, sessionId: string | null, sessions: readonly ListedSession[], on = true): void {
  const wanted = useRef<string | null>(null);
  const mayKeep = useRef(false);
  mayKeep.current = sessionId === null || sessions.some((session) => session.sessionId === sessionId && session.incognito !== true);
  useEffect(() => {
    const element = list.current;
    const frame = element?.closest<HTMLElement>('[data-testid="sidebar-modules"]');
    if (!on || element == null || frame == null || typeof ResizeObserver === 'undefined') return;
    if (sessionId !== null && before?.session !== sessionId) before = null;
    wanted.current = shownLast === sessionId || before !== null ? null : sessionId;
    shownLast = sessionId;
    let timer = 0;
    const show = (): void => {
      window.clearTimeout(timer);
      if (element.childElementCount > 0) firstAt ??= performance.now();
      const age = firstAt === null ? 0 : performance.now() - firstAt;
      if (age > placeMs) before = null;
      const place = before?.session === sessionId ? before : null;
      const waits = place !== null && age < rowsMs && frame.scrollHeight < place.height * nearlyAll;
      element.style.visibility = waits ? 'hidden' : '';
      if (waits) timer = window.setTimeout(show, rowsMs - age);
      if (place !== null) frame.scrollTop = place.top;
      if (wanted.current === null || frame.matches(':hover')) return;
      const row = element.querySelector<HTMLElement>(`[data-session="${CSS.escape(wanted.current)}"]`);
      if (row === null) return;
      const at = row.getBoundingClientRect();
      const room = frame.getBoundingClientRect();
      const head = row.closest('section')?.querySelector('[data-head]')?.getBoundingClientRect().height ?? 0;
      if (at.top >= room.top + head && at.bottom <= room.bottom - footRoom) return;
      const partly = at.bottom > room.top && at.top < room.bottom;
      row.style.scrollMarginBlock = partly ? `${head}px ${footRoom}px` : `${Math.max(0, Math.min(roomAround, (room.height - at.height) / 3))}px`;
      row.scrollIntoView({ block: 'nearest' });
      row.style.scrollMarginBlock = '';
    };
    const leave = (): void => {
      wanted.current = null;
      before = null;
      element.style.visibility = '';
    };
    const save = (): void => {
      if (!mayKeep.current) return;
      try {
        sessionStorage.setItem(placeKey, JSON.stringify({ session: shownLast, top: frame.scrollTop, height: frame.scrollHeight } satisfies Place));
      } catch {
        return;
      }
    };
    show();
    window.addEventListener('pagehide', save);
    const sizes = new ResizeObserver(show);
    sizes.observe(element);
    sizes.observe(frame);
    frame.addEventListener('mouseleave', show);
    for (const kind of ['wheel', 'pointerdown', 'keydown'] as const) frame.addEventListener(kind, leave, { passive: true });
    return () => {
      window.clearTimeout(timer);
      element.style.visibility = '';
      sizes.disconnect();
      window.removeEventListener('pagehide', save);
      frame.removeEventListener('mouseleave', show);
      for (const kind of ['wheel', 'pointerdown', 'keydown'] as const) frame.removeEventListener(kind, leave);
    };
  }, [list, sessionId, on]);
}
