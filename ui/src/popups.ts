import { useLayoutEffect, useRef } from 'react';

const open: Array<{ close(): void; escape(): void; takes(target: EventTarget | null): boolean; covers: boolean }> = [];

const watchers = new Set<() => void>();

const againMs = 500;

const againOnButtonMs = 300;

const settleMs = 250;

const againNear = 6;

const controls = 'button, a, label, summary, [role="button"], [role="option"], [role^="menuitem"], [role="tab"]';

const button = 'button, [role="button"]';

const tabRow = '[data-testid="tab-strip"], [role="tablist"]';

const beside = `[data-testid="sidebar"], ${tabRow}`;

let changedAt = -Infinity;

let workAt = -Infinity;

let viewAt = -Infinity;

const changed = (byWork = true): void => {
  changedAt = performance.now();
  if (byWork) workAt = changedAt;
  watchers.forEach((watcher) => watcher());
};

export const viewChanged = (): void => {
  viewAt = performance.now();
};

export function oneClickEach(): () => void {
  const none = { since: -Infinity, at: -Infinity, x: 0, y: 0, button: 0, part: null as Element | null, twice: false, series: false };
  let first = none;
  let held = false;
  const stop = (event: Event): void => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const down = (event: PointerEvent): void => {
    if (event.button > 2) {
      held = false;
      first = none;
      return;
    }
    const target = event.target instanceof Element ? event.target : null;
    const near = event.button === first.button && Math.hypot(event.clientX - first.x, event.clientY - first.y) <= againNear;
    const again = near && event.timeStamp - first.at < againMs;
    const same = target !== null && first.part?.contains(target) === true;
    const part = target?.closest(controls) ?? target;
    const next = !first.series && !same && event.timeStamp - first.since < againOnButtonMs && first.part?.matches(button) === true && part?.matches(controls) === true && part.closest(tabRow) === null;
    const turnedAt = Math.max(changedAt, target?.closest(beside) == null ? viewAt : -Infinity);
    const twice = same ? event.timeStamp - first.since < againOnButtonMs && workAt > first.since && first.part?.matches(button) === true : again || event.timeStamp - turnedAt < settleMs;
    held = event.pointerType !== 'touch' && near && (next || (turnedAt > first.since && twice));
    first = held || (again && same) ? { ...first, at: event.timeStamp, twice: first.twice || held } : { since: event.timeStamp, at: event.timeStamp, x: event.clientX, y: event.clientY, button: event.button, part, twice: false, series: again && (first.series || first.twice) };
    if (held) stop(event);
  };
  const rest = (event: MouseEvent): void => {
    if (held && (event.type !== 'click' || event.detail > 0)) stop(event);
  };
  const typed = (): void => {
    first = none;
  };
  const kinds = ['pointerup', 'mousedown', 'mouseup', 'click', 'dblclick'] as const;
  window.addEventListener('pointerdown', down, true);
  window.addEventListener('keydown', typed, true);
  for (const kind of kinds) window.addEventListener(kind, rest, true);
  return () => {
    window.removeEventListener('pointerdown', down, true);
    window.removeEventListener('keydown', typed, true);
    for (const kind of kinds) window.removeEventListener(kind, rest, true);
  };
}

export const popupCount = (): number => open.length;

export function watchPopups(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => watchers.delete(watcher);
}

export function onLayerAbove(target: Node | null, parts: ReadonlyArray<Node | null | undefined>): boolean {
  const layer = (target instanceof Element ? target : target?.parentElement)?.closest('[data-testid="sheet"]') ?? null;
  return layer !== null && !parts.some((part) => layer.contains(part ?? null) && part != null);
}

export function usePopup(close: (() => void) | null, inside?: () => ReadonlyArray<Node | null | undefined>, escape: (() => void) | null = close, ownKeys: (() => Element | null) | null = null, place: 'top' | 'cover' | 'page' = 'top'): void {
  const current = useRef(close);
  const parts = useRef(inside);
  const onEscape = useRef(escape);
  const keysOf = useRef(ownKeys);
  useLayoutEffect(() => {
    current.current = close;
    parts.current = inside;
    onEscape.current = escape;
    keysOf.current = ownKeys;
  });
  const shown = close !== null;
  useLayoutEffect(() => {
    if (!shown) return;
    const entry = { close: () => current.current?.(), escape: () => onEscape.current?.(), takes: (target: EventTarget | null) => target instanceof Node && keysOf.current?.()?.contains(target) === true, covers: place === 'cover' };
    const cover = place === 'page' ? open.findIndex((item) => item.covers) : -1;
    open.splice(cover < 0 ? open.length : cover, 0, entry);
    changed();
    let left = false;
    const away = (event: Event): void => {
      const target = event.target instanceof Node ? event.target : null;
      const list = parts.current?.();
      left = list !== undefined && !list.some((part) => part?.contains(target) === true) && !onLayerAbove(target, list);
      if (left) entry.close();
    };
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('focusin', away, true);
    return () => {
      open.splice(open.indexOf(entry), 1);
      changed(!left);
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('focusin', away, true);
    };
  }, [shown, place]);
}

export function closeTopPopup(from: EventTarget | null = null): boolean {
  const top = open.at(-1);
  if (top === undefined || top.takes(from)) return false;
  top.escape();
  return true;
}

export function closeAllPopups(): void {
  for (const entry of open.toReversed()) entry.close();
}
