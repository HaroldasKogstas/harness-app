import { useEffect, useSyncExternalStore, type RefObject } from 'react';

export type HostBar = { tabs: number; lead: 'back' | 'list' | 'none'; list?: boolean | undefined };

export type FrameBar = 'over' | 'own' | null;

export type BarPart = 'lead' | 'tabs';

type Kept<T> = { get(): T; set(next: T): void; use(): T; subscribe(listener: () => void): () => void };

function kept<T>(first: T): Kept<T> {
  let now = first;
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  return {
    get: () => now,
    set(next) {
      if (JSON.stringify(next) === JSON.stringify(now)) return;
      now = next;
      for (const listener of [...listeners]) listener();
    },
    use: () => useSyncExternalStore(subscribe, () => now),
    subscribe,
  };
}

export const hostBar = kept<HostBar | null>(null);

export const outerBar = kept<HostBar | null>(null);

export const listInFront = (): boolean => hostBar.get()?.list === true || outerBar.get()?.list === true;

export function onListInFront(listener: () => void): () => void {
  const stops = [hostBar.subscribe(listener), outerBar.subscribe(listener)];
  return () => stops.forEach((stop) => stop());
}

export const frameBar = kept<FrameBar>(null);

export const lineWords = kept<string | null>(null);

export const hostTakesBack = kept<boolean | null>(null);

export const hostOpensFiles = kept(false);

export type SoundState = { muted: number | null; volume: number };

export const ownSound = kept<SoundState>({ muted: null, volume: 1 });

export const hostSound = kept<SoundState | null>(null);

export function soundVolume(): number {
  const { muted, volume } = hostSound.get() ?? ownSound.get();
  return muted !== null && muted > Date.now() ? 0 : volume;
}

export const frameDepth = kept(0);

const popEvent = 'harness-frame-pop';

export const popFrame = (): void => void window.dispatchEvent(new Event(popEvent));

export function onPopFrame(listener: () => void): () => void {
  window.addEventListener(popEvent, listener);
  return () => window.removeEventListener(popEvent, listener);
}

const pressEvent = 'harness-phone-bar';

export const pressBar = (part: BarPart): void => void window.dispatchEvent(new CustomEvent(pressEvent, { detail: part }));

export function useBarPresses(bar: RefObject<HTMLElement | null>, on: boolean): void {
  useEffect(() => {
    if (!on) return;
    const press = (event: Event): void => bar.current?.querySelector<HTMLElement>(`[data-bar-part="${(event as CustomEvent<BarPart>).detail}"]`)?.click();
    window.addEventListener(pressEvent, press);
    return () => window.removeEventListener(pressEvent, press);
  }, [bar, on]);
}
