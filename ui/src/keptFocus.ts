import { useEffect } from 'react';
import { touchFirst } from './compact/mode.ts';
import { popupCount } from './popups.ts';

const takesFocus = 'a[href], button, input, label, textarea, select, summary, iframe, [contenteditable="true"], [contenteditable="plaintext-only"], [tabindex]:not([role="tablist"])';
const keepsFocus = '[aria-label="Prompt"], [aria-label="Command line"], [aria-label="Terminal input"], [data-testid="chat-scroll"], [data-testid="page"], [data-testid="sidebar-list"], [data-testid="remote-frame"]';
const givesFocusBack = 'body, [role="tablist"]';
const otherGroup = '[data-group-focus="false"]';
const ownsFocus = '[data-testid="chat-scroll"], [data-testid="page"], [role="dialog"], [role="menu"], [role="listbox"]';

function onText({ clientX: x, clientY: y }: MouseEvent): boolean {
  const node = document.caretPositionFromPoint(x, y)?.offsetNode;
  if (!(node instanceof Text) || (node.parentElement !== null && getComputedStyle(node.parentElement).userSelect === 'none')) return false;
  const range = document.createRange();
  range.selectNodeContents(node);
  return [...range.getClientRects()].some((rect) => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom);
}

export function useKeptFocus(home: () => HTMLElement | null): void {
  useEffect(() => {
    let before: Element | null = null;
    let pressedIn: Element | null = null;
    let tabbing = false;
    const press = (event: MouseEvent): void => {
      before = null;
      if (touchFirst() || event.defaultPrevented || !(event.target instanceof Element)) return;
      const taker = event.target.closest(takesFocus);
      const betweenRows = taker?.matches('[data-testid="sidebar-list"]') === true && event.target.closest('[role="option"]') === null;
      if (taker !== null && !betweenRows && (!(taker instanceof HTMLButtonElement) || taker.closest(ownsFocus) !== null)) return;
      const keeps = document.activeElement?.matches(keepsFocus) === true;
      if (keeps && event.target.closest('[draggable="true"]') === null && (taker !== null || !onText(event))) return event.preventDefault();
      if (betweenRows) event.preventDefault();
      if (taker === null || betweenRows) before = document.activeElement;
    };
    const release = (): void => {
      if (before === null || document.activeElement?.matches(givesFocusBack) !== true || popupCount() > 0 || document.getSelection()?.isCollapsed === false) return;
      (before.isConnected && before.matches(keepsFocus) ? (before as HTMLElement) : home())?.focus({ preventScroll: true });
    };
    const dropped = (): void => void setTimeout(release);
    const pressed = (event: PointerEvent | KeyboardEvent): void => {
      pressedIn = event.target instanceof Element ? event.target.closest(otherGroup) : null;
      if (!(event instanceof KeyboardEvent) || event.key !== 'Tab') return;
      tabbing = true;
      setTimeout(() => void (tabbing = false));
    };
    const came = ({ target, relatedTarget: from }: FocusEvent): void => {
      const group = target instanceof HTMLElement && !(target instanceof HTMLIFrameElement) && target.closest('[aria-modal="true"]') === null ? target.closest(otherGroup) : null;
      if (group === null || group === pressedIn || tabbing) return;
      (target as HTMLElement).blur();
      (from instanceof HTMLElement && from.isConnected && !group.contains(from) ? from : home())?.focus({ preventScroll: true });
    };
    const tapped = ({ target, detail }: MouseEvent): void => {
      const button = detail > 0 && target instanceof Element && touchFirst() ? target.closest('button') : null;
      if (button !== null && button === document.activeElement) button.blur();
    };
    window.addEventListener('click', tapped, true);
    window.addEventListener('pointerdown', pressed, true);
    window.addEventListener('keydown', pressed, true);
    window.addEventListener('focusin', came);
    window.addEventListener('mousedown', press);
    window.addEventListener('mouseup', release);
    window.addEventListener('dragend', dropped);
    return () => {
      window.removeEventListener('click', tapped, true);
      window.removeEventListener('pointerdown', pressed, true);
      window.removeEventListener('keydown', pressed, true);
      window.removeEventListener('focusin', came);
      window.removeEventListener('mousedown', press);
      window.removeEventListener('mouseup', release);
      window.removeEventListener('dragend', dropped);
    };
  }, [home]);
}
