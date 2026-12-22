import { useLayoutEffect, useRef } from 'react';

const open: Array<{ close(): void; escape(): void }> = [];

const watchers = new Set<() => void>();

const changed = (): void => watchers.forEach((watcher) => watcher());

export const popupCount = (): number => open.length;

export function watchPopups(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => watchers.delete(watcher);
}

export function usePopup(close: (() => void) | null, inside?: () => ReadonlyArray<Node | null | undefined>, escape: (() => void) | null = close): void {
  const current = useRef(close);
  const parts = useRef(inside);
  const onEscape = useRef(escape);
  useLayoutEffect(() => {
    current.current = close;
    parts.current = inside;
    onEscape.current = escape;
  });
  const shown = close !== null;
  useLayoutEffect(() => {
    if (!shown) return;
    const entry = { close: () => current.current?.(), escape: () => onEscape.current?.() };
    open.push(entry);
    changed();
    const away = (event: Event): void => {
      const target = event.target instanceof Node ? event.target : null;
      const list = parts.current?.();
      if (list !== undefined && !list.some((part) => part?.contains(target) === true)) entry.close();
    };
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('focusin', away, true);
    return () => {
      open.splice(open.indexOf(entry), 1);
      changed();
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('focusin', away, true);
    };
  }, [shown]);
}

export function closeTopPopup(): boolean {
  const top = open.at(-1);
  if (top === undefined) return false;
  top.escape();
  return true;
}

export function closeAllPopups(): void {
  for (const entry of open.toReversed()) entry.close();
}
