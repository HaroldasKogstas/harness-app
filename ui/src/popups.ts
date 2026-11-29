import { useLayoutEffect, useRef } from 'react';

const open: Array<{ close(): void }> = [];

export function usePopup(close: (() => void) | null, inside?: () => ReadonlyArray<Node | null | undefined>): void {
  const current = useRef(close);
  const parts = useRef(inside);
  useLayoutEffect(() => {
    current.current = close;
    parts.current = inside;
  });
  const shown = close !== null;
  useLayoutEffect(() => {
    if (!shown) return;
    const entry = { close: () => current.current?.() };
    open.push(entry);
    const away = (event: Event): void => {
      const target = event.target instanceof Node ? event.target : null;
      const list = parts.current?.();
      if (list !== undefined && !list.some((part) => part?.contains(target) === true)) entry.close();
    };
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('focusin', away, true);
    return () => {
      open.splice(open.indexOf(entry), 1);
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('focusin', away, true);
    };
  }, [shown]);
}

export function closeTopPopup(): boolean {
  const top = open.at(-1);
  if (top === undefined) return false;
  top.close();
  return true;
}

export function closeAllPopups(): void {
  for (const entry of open.toReversed()) entry.close();
}
