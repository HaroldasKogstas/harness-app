import { useEffect } from 'react';

export const holdMs = 500;

const slop = 10;

const quietMs = 800;

const noMenu = 'input, textarea, [contenteditable="true"], [contenteditable="plaintext-only"], .xterm';

export function useLongPress(): void {
  useEffect(() => {
    let timer = 0;
    let press: { x: number; y: number; target: Element; pointer: number } | null = null;
    let fired = 0;
    let touchNative = false;
    let at = { x: 0, y: 0 };
    const stop = (): void => {
      window.clearTimeout(timer);
      press = null;
    };
    const down = (event: PointerEvent): void => {
      stop();
      touchNative = false;
      if (event.pointerType === 'mouse' || !event.isPrimary || !(event.target instanceof Element) || event.target.closest(noMenu) !== null) return;
      const held = { x: event.clientX, y: event.clientY, target: event.target, pointer: event.pointerId };
      press = held;
      at = { x: held.x, y: held.y };
      timer = window.setTimeout(() => {
        if (press !== held) return;
        press = null;
        if (!held.target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, composed: true, clientX: held.x, clientY: held.y, button: 2, view: window }))) fired = Date.now();
      }, holdMs);
    };
    const move = (event: PointerEvent): void => {
      if (press !== null && event.pointerId === press.pointer && Math.hypot(event.clientX - press.x, event.clientY - press.y) > slop) stop();
    };
    const end = (event: PointerEvent): void => {
      if (press !== null && event.pointerId === press.pointer) stop();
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
    const click = (event: MouseEvent): void => {
      if (Date.now() - fired >= quietMs || Math.hypot(event.clientX - at.x, event.clientY - at.y) > 2 * slop) return;
      fired = 0;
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
    window.addEventListener('click', click, true);
    return () => {
      stop();
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', end, true);
      window.removeEventListener('pointercancel', end, true);
      window.removeEventListener('contextmenu', native, true);
      window.removeEventListener('contextmenu', handled);
      window.removeEventListener('selectstart', select, true);
      window.removeEventListener('click', click, true);
    };
  }, []);
}
