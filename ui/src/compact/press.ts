import { useEffect } from 'react';
import { watchPopups } from '../popups.ts';

export const holdMs = 500;

const slop = 10;

const quietMs = 800;

const glideMs = 4000;

const clickWaitMs = 80;

const againMs = 300;

const popupAgainMs = 500;

const againNear = 32;

const controls = 'button, a, label, summary, [role="button"], [role="option"], [role="menuitem"], [role="tab"], [data-session]';

const typed = 'input, textarea, [contenteditable="true"], [contenteditable="plaintext-only"]';

export function useLongPress(): void {
  useEffect(() => {
    let timer = 0;
    let press: { x: number; y: number; target: Element; pointer: number } | null = null;
    let fired = 0;
    let finger = false;
    let touchNative = false;
    let at = { x: 0, y: 0 };
    const stop = (): void => {
      window.clearTimeout(timer);
      press = null;
    };
    const down = (event: PointerEvent): void => {
      stop();
      fired = 0;
      finger = event.pointerType !== 'mouse';
      touchNative = false;
      if (!finger || !event.isPrimary || !(event.target instanceof Element) || event.target.closest(typed) !== null) return;
      const held = { x: event.clientX, y: event.clientY, target: event.target, pointer: event.pointerId };
      press = held;
      at = { x: held.x, y: held.y };
      timer = window.setTimeout(() => {
        if (press !== held) return;
        press = null;
        if (!held.target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, composed: true, clientX: held.x, clientY: held.y, button: 2 }))) fired = Date.now();
      }, holdMs);
    };
    const move = (event: PointerEvent): void => {
      if (press !== null && event.pointerId === press.pointer && Math.hypot(event.clientX - press.x, event.clientY - press.y) > slop) stop();
    };
    const end = (event: PointerEvent): void => {
      if (press !== null && event.pointerId === press.pointer) stop();
      if (fired > 0) fired = Date.now();
    };
    const native = (event: MouseEvent): void => {
      if (!event.isTrusted) return;
      if (press !== null) {
        stop();
        touchNative = true;
      } else if (Date.now() - fired < quietMs) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    const handled = (event: MouseEvent): void => {
      if (touchNative && event.isTrusted && event.defaultPrevented) fired = Date.now();
      touchNative = false;
    };
    const select = (event: Event): void => {
      if (Date.now() - fired < quietMs) event.preventDefault();
    };
    const drag = (event: Event): void => {
      if (!finger) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    const late = (event: MouseEvent): void => {
      if (Date.now() - fired >= quietMs || Math.hypot(event.clientX - at.x, event.clientY - at.y) > 2 * slop) return;
      if (event.type === 'click') fired = 0;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', end, true);
    window.addEventListener('pointercancel', end, true);
    window.addEventListener('contextmenu', native, true);
    window.addEventListener('contextmenu', handled);
    window.addEventListener('selectstart', select, true);
    window.addEventListener('dragstart', drag, true);
    for (const type of ['mousedown', 'mouseup', 'click'] as const) window.addEventListener(type, late, true);
    return () => {
      stop();
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', end, true);
      window.removeEventListener('pointercancel', end, true);
      window.removeEventListener('contextmenu', native, true);
      window.removeEventListener('contextmenu', handled);
      window.removeEventListener('selectstart', select, true);
      window.removeEventListener('dragstart', drag, true);
      for (const type of ['mousedown', 'mouseup', 'click'] as const) window.removeEventListener(type, late, true);
    };
  }, []);
}

export function useSecondTap(): void {
  useEffect(() => {
    let last: { at: number; seen: number; x: number; y: number; part: Element } | null = null;
    let turned = -Infinity;
    const clicked = (event: MouseEvent): void => {
      if (!(event.target instanceof Element)) return;
      const tap = { at: event.timeStamp, seen: Infinity, x: event.clientX, y: event.clientY, part: event.target.closest(controls) ?? event.target };
      last = tap;
      requestAnimationFrame(() => requestAnimationFrame(() => (tap.seen = performance.now())));
    };
    const ended = (event: TouchEvent): void => {
      const touch = event.changedTouches[0];
      if (last === null || touch === undefined || !event.cancelable || Math.hypot(touch.clientX - last.x, touch.clientY - last.y) > againNear) return;
      const until = turned > last.at ? Math.max(last.at + popupAgainMs, turned + againMs) : Math.max(last.at + againMs, last.seen + againMs / 2);
      if (event.timeStamp <= until && !last.part.contains(document.elementFromPoint(last.x, last.y))) event.preventDefault();
    };
    const free = watchPopups(() => (turned = performance.now()));
    window.addEventListener('click', clicked, true);
    window.addEventListener('touchend', ended, { capture: true, passive: false });
    return () => {
      free();
      window.removeEventListener('click', clicked, true);
      window.removeEventListener('touchend', ended, { capture: true });
    };
  }, []);
}

export function useGlideTap(): void {
  useEffect(() => {
    let scroller: Node | null = null;
    let scrolls = false;
    let from: { x: number; y: number; pointer: number } | null = null;
    let swiped = false;
    let own = false;
    let glide = -Infinity;
    let tap: { target: Element; x: number; y: number; pointer: number; at: number } | null = null;
    let timer = 0;
    let sent = -Infinity;
    const scrolled = (event: Event): void => {
      if (event.target instanceof Node) scroller = event.target;
    };
    const drop = (): void => {
      window.clearTimeout(timer);
      timer = 0;
      tap = null;
    };
    const down = (event: PointerEvent): void => {
      drop();
      sent = -Infinity;
      scrolls = false;
      if (event.isPrimary && event.pointerType !== 'mouse') {
        swiped = false;
        from = { x: event.clientX, y: event.clientY, pointer: event.pointerId };
      }
      const now = performance.now();
      if (event.pointerType === 'mouse' || !event.isPrimary || !(event.target instanceof Element) || now - glide > glideMs || (!own && scroller?.contains(event.target) !== false)) return;
      tap = { target: event.target, x: event.clientX, y: event.clientY, pointer: event.pointerId, at: now };
    };
    const move = (event: PointerEvent): void => {
      if (from === null || event.pointerId !== from.pointer || Math.hypot(event.clientX - from.x, event.clientY - from.y) <= slop) return;
      swiped = true;
      drop();
    };
    const up = (event: PointerEvent): void => {
      const held = tap;
      tap = null;
      if (swiped && event.pointerId === from?.pointer) {
        glide = performance.now();
        own = true;
      }
      if (held === null || event.pointerId !== held.pointer || performance.now() - held.at > holdMs) return;
      timer = window.setTimeout(() => {
        timer = 0;
        if (!held.target.isConnected) return;
        sent = performance.now();
        held.target.closest<HTMLElement>(typed)?.focus();
        held.target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, detail: 1, clientX: held.x, clientY: held.y }));
      }, clickWaitMs);
    };
    const cancelled = (): void => {
      drop();
      scrolls = true;
    };
    const touched = (event: TouchEvent): void => {
      if (event.defaultPrevented) drop();
      if (event.type === 'touchstart') return;
      if (scrolls || !swiped) glide = scrolls ? performance.now() : -Infinity;
      if (scrolls) own = false;
      scrolls = false;
    };
    const clicked = (event: MouseEvent): void => {
      if (!event.isTrusted) return;
      drop();
      if (performance.now() - sent > quietMs) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    window.addEventListener('scroll', scrolled, { capture: true, passive: true });
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', cancelled, true);
    window.addEventListener('touchstart', touched, { passive: true });
    window.addEventListener('touchend', touched);
    window.addEventListener('click', clicked, true);
    return () => {
      drop();
      window.removeEventListener('scroll', scrolled, { capture: true });
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', cancelled, true);
      window.removeEventListener('touchstart', touched);
      window.removeEventListener('touchend', touched);
      window.removeEventListener('click', clicked, true);
    };
  }, []);
}
