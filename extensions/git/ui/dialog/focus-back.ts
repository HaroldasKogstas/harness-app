import { useEffect, useRef } from 'react';

let last: HTMLElement | null = null;

export function noteFocus(target: EventTarget | null): void {
  if (target instanceof HTMLElement && target.closest('[data-git-region]') !== null) last = target;
}

export function forgetFocus(): void {
  last = null;
}

export function useFocusBack(open: boolean): void {
  const was = useRef(false);
  useEffect(() => {
    if (open || !was.current) {
      was.current = open;
      return;
    }
    was.current = false;
    if (document.activeElement !== null && document.activeElement !== document.body) return;
    const target = last?.isConnected === true ? last : document.querySelector<HTMLElement>('[data-testid="git-page"] [data-git-region="Main view"]');
    target?.focus({ preventScroll: true });
  }, [open]);
}
