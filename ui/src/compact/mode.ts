import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { remote, tellResized } from '../bridge.ts';
import { hostBar } from './frameBar.ts';

export type LayoutMode = 'one' | 'pair' | 'two' | 'wide';

export const onePaneBelow = 600;

export const onePaneLow = 480;

export const pairBelow = 1100;

export const widePaneFrom = 1024;

export const touchFirst = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

export function layoutMode(width: number, height = Infinity, touch = false): LayoutMode {
  if (width < onePaneBelow || (touch && height < onePaneLow)) return 'one';
  if (touch && width < pairBelow) return 'pair';
  return width < widePaneFrom ? 'two' : 'wide';
}

export const framedMode = (mode: LayoutMode, touch: boolean, phoneHost: boolean): LayoutMode => (mode === 'one' && !touch && !phoneHost ? 'two' : mode);

type WindowSize = { width: number; height: number; screen: number; touch: boolean };

export type Room = WindowSize & { tall: number };

const keyboardLeast = 120;

export const keyboardOpen = ({ height, tall, touch }: Room): boolean => touch && tall - height > keyboardLeast;

export function nextRoom(before: Room | null, now: WindowSize, typing: boolean): Room {
  if (before === null || !now.touch || !typing) return { ...now, tall: now.height };
  if (before.width === now.width) return { ...now, tall: Math.max(before.tall, now.height) };
  const bars = before.screen - before.tall;
  return { ...now, tall: keyboardOpen(before) ? Math.max(now.height, now.screen - bars) : now.height };
}

export const takesKeys = (element: Element | null): boolean => element?.matches('input, textarea, iframe, [contenteditable="true"], [contenteditable="plaintext-only"]') === true;

let room: Room | null = null;

let mode: LayoutMode = 'wide';

let size: WindowSize | null = null;

const sizeChanged = (): void => {
  size = null;
};

const goneMs = 1000;

let leaving = 0;

const noKeyboard = (): void => {
  if (room === null || !keyboardOpen(room) || takesKeys(document.activeElement)) return;
  room = null;
  window.dispatchEvent(new Event('resize'));
};

if (typeof window !== 'undefined') {
  window.addEventListener('resize', sizeChanged);
  document.addEventListener('focusout', () => {
    window.clearTimeout(leaving);
    leaving = window.setTimeout(noKeyboard, goneMs);
  });
  if (typeof window.matchMedia === 'function') window.matchMedia('(pointer: coarse)').addEventListener?.('change', sizeChanged);
}

export function windowSize(): WindowSize {
  if (size !== null) return size;
  const now = { width: window.innerWidth, height: window.innerHeight, screen: window.screen.height, touch: touchFirst() };
  if (now.touch) size = now;
  return now;
}

const framed = remote !== null && window.parent !== window;

const isPhoneMode = (value: LayoutMode): boolean => value === 'one' || value === 'pair';

function current(): LayoutMode {
  const now = windowSize();
  const { width, height, touch } = now;
  const root = document.documentElement;
  if (room === null || room.width !== width || room.height !== height || room.touch !== touch) {
    room = nextRoom(room, now, takesKeys(document.activeElement));
    mode = layoutMode(width, room.tall, touch);
    root.toggleAttribute('data-keyboard', keyboardOpen(room));
  }
  const shown = framed ? framedMode(mode, touch, hostBar.get() !== null) : mode;
  if (root.dataset['layout'] !== shown) {
    if (root.dataset['layout'] !== undefined) tellResized();
    root.dataset['layout'] = shown;
    root.toggleAttribute('data-phone', isPhoneMode(shown));
  }
  return shown;
}

function subscribe(changed: () => void): () => void {
  const pointer = typeof window.matchMedia === 'function' ? window.matchMedia('(pointer: coarse)') : undefined;
  window.addEventListener('resize', changed);
  pointer?.addEventListener?.('change', changed);
  const free = hostBar.subscribe(changed);
  return () => {
    free();
    window.removeEventListener('resize', changed);
    pointer?.removeEventListener?.('change', changed);
  };
}

export const useLayoutMode = (): LayoutMode => useSyncExternalStore(subscribe, current);

export const isPhone = (): boolean => isPhoneMode(current());

export const usePhone = (): boolean => isPhoneMode(useLayoutMode());

export const useHandheld = (): boolean => usePhone() && touchFirst();

const settleMs = 700;

export function useTooSoon(shown: unknown = null): () => boolean {
  const came = useRef(0);
  useLayoutEffect(() => {
    came.current = performance.now();
  }, [shown]);
  return () => touchFirst() && performance.now() - came.current < settleMs;
}
