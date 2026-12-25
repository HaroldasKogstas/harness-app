import { useEffect, useLayoutEffect, type RefObject } from 'react';

const confirmSelector = '[data-git-confirm]';
const passive = 'textarea, button, a, [aria-expanded="true"], [contenteditable="true"]';

const boxOf = (marker: HTMLElement | null): HTMLElement | null => marker?.closest<HTMLElement>('[role="dialog"]') ?? null;

export function useEnterConfirm(marker: RefObject<HTMLElement | null>, idle: boolean): void {
  useLayoutEffect(() => {
    const box = boxOf(marker.current);
    if (box !== null && !box.contains(document.activeElement)) box.querySelector<HTMLElement>(confirmSelector)?.focus();
  }, [marker]);
  useEffect(() => {
    if (idle && (document.activeElement === null || document.activeElement === document.body)) boxOf(marker.current)?.querySelector<HTMLElement>(confirmSelector)?.focus();
  }, [marker, idle]);
  useEffect(() => {
    const box = boxOf(marker.current);
    if (box === null) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Enter' || event.isComposing) return;
      if (event.repeat) return void event.preventDefault();
      if (event.defaultPrevented || event.altKey || event.shiftKey || (!event.ctrlKey && event.target instanceof Element && event.target.closest(passive) !== null)) return;
      const button = box.querySelector<HTMLButtonElement>(confirmSelector);
      if (button === null || button.disabled) return;
      event.preventDefault();
      event.stopPropagation();
      button.click();
    };
    box.addEventListener('keydown', onKey);
    return () => box.removeEventListener('keydown', onKey);
  }, [marker]);
}
