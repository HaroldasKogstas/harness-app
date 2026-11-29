import { useEffect, useRef, type MouseEvent } from 'react';
import type { DiffLine, DiffViewProps } from '@harness/extension-api';

type Selection = NonNullable<DiffViewProps['selection']>;

export type ClickKeys = { shift: boolean; toggle: boolean };

const changed = (line: DiffLine | undefined): boolean => line !== undefined && line.kind !== ' ';

export function rangeOf(lines: readonly DiffLine[], from: number, to: number): Set<number> {
  const found = new Set<number>();
  for (let at = Math.min(from, to); at <= Math.max(from, to); at++) if (changed(lines[at])) found.add(at);
  return found;
}

export function clickLine(lines: readonly DiffLine[], current: ReadonlySet<number>, anchor: number | null, index: number, keys: ClickKeys): { lines: Set<number>; anchor: number } {
  if (keys.shift && anchor !== null) {
    const range = rangeOf(lines, anchor, index);
    return { lines: keys.toggle ? new Set([...current, ...range]) : range, anchor };
  }
  if (keys.toggle) {
    const next = new Set(current);
    if (next.has(index)) next.delete(index);
    else if (changed(lines[index])) next.add(index);
    return { lines: next, anchor: index };
  }
  if (current.size === 1 && current.has(index)) return { lines: new Set(), anchor: index };
  return { lines: rangeOf(lines, index, index), anchor: index };
}

export type LinePicker = { down(index: number, event: MouseEvent): void; enter(index: number, event: MouseEvent): void };

export function useLineSelect(lines: readonly DiffLine[], selection: Selection | undefined): LinePicker | null {
  const state = useRef<{ anchor: number | null; drag: { from: number; base: ReadonlySet<number> } | null }>({ anchor: null, drag: null });
  const live = useRef(selection);
  live.current = selection;
  useEffect(() => {
    const up = (): void => {
      state.current.drag = null;
    };
    window.addEventListener('mouseup', up);
    return () => window.removeEventListener('mouseup', up);
  }, []);
  if (selection === undefined) return null;
  return {
    down(index, event) {
      if (event.button !== 0) return;
      event.preventDefault();
      event.currentTarget.closest<HTMLElement>('[data-testid="diff-view"]')?.focus({ preventScroll: true });
      const keys = { shift: event.shiftKey, toggle: event.ctrlKey || event.metaKey };
      const next = clickLine(lines, selection.lines, state.current.anchor, index, keys);
      state.current.anchor = next.anchor;
      state.current.drag = keys.shift ? null : { from: index, base: keys.toggle ? next.lines : new Set() };
      selection.onChange(next.lines);
    },
    enter(index, event) {
      const drag = state.current.drag;
      if (drag === null) return;
      if ((event.buttons & 1) === 0) {
        state.current.drag = null;
        return;
      }
      live.current?.onChange(new Set([...drag.base, ...rangeOf(lines, drag.from, index)]));
    },
  };
}
