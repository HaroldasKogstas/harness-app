import { useEffect, useLayoutEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { usePhone } from '../compact/mode.ts';
import { ScreenWait } from '../compact/screen.tsx';
import { useUncovered } from '../shown.tsx';

type Movable = { moveBefore?(node: Node, before: Node | null): void };

const homes = new Map<string, HTMLDivElement>();

const placed = new Set<string>();

const clear = new Set<string>();

export type FrameNote = { words: string | null; typed: string; failed?: ReactNode };

const notes = new Map<string, FrameNote>();

const watchers = new Set<() => void>();

let parkedSize = '';

let parking: HTMLDivElement | null = null;

export const frameFocusEvent = 'harness-frame-focus';

export const frameRailEvent = 'harness-frame-rail';

export const frameRailPartEvent = 'harness-frame-rail-part';

export const frameAheadEvent = 'harness-frame-ahead';

function parkingPlace(): HTMLDivElement {
  if (parking === null || !parking.isConnected) {
    parking = document.createElement('div');
    parking.dataset['testid'] = 'parked-frames';
    parking.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;overflow:hidden;visibility:hidden;pointer-events:none';
    parking.inert = true;
    document.body.append(parking);
  }
  return parking;
}

function move(home: HTMLElement, place: HTMLElement): void {
  if (home.parentElement === place) return;
  try {
    (place as Movable).moveBefore?.(home, null);
  } catch {}
  if (home.parentElement !== place) place.append(home);
}

function setIn(frames: Set<string>, frame: string, on: boolean): void {
  if (frames.has(frame) === on) return;
  if (on) frames.add(frame);
  else frames.delete(frame);
  watchers.forEach((watcher) => watcher());
}

export const setFrameClear = (frame: string, on: boolean): void => setIn(clear, frame, on);

export function setFrameNote(frame: string, note: FrameNote | null): void {
  const old = notes.get(frame);
  if (old?.words === note?.words && old?.typed === note?.typed && old?.failed === note?.failed) return;
  if (note === null) notes.delete(frame);
  else notes.set(frame, note);
  watchers.forEach((watcher) => watcher());
}

function watch(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => watchers.delete(watcher);
}

function sizeOf(home: HTMLElement): string {
  const zoom = (home as { currentCSSZoom?: number }).currentCSSZoom ?? 1;
  parkedSize = `width:${home.offsetWidth}px;height:${home.offsetHeight}px;zoom:${zoom};--unzoom:${1 / zoom}`;
  return parkedSize;
}

export const usePlaced = (frame: string): boolean => useSyncExternalStore(watch, () => placed.has(frame));

export const useFrameClear = (frame: string | null): boolean => useSyncExternalStore(watch, () => frame === null || clear.has(frame));

export const useFrameNote = (frame: string): FrameNote | undefined => useSyncExternalStore(watch, () => notes.get(frame));

function frameHome(frame: string): HTMLDivElement {
  let home = homes.get(frame);
  if (home === undefined) {
    home = document.createElement('div');
    home.className = 'flex min-h-0 min-w-0 flex-1 flex-col';
    home.style.cssText = parkedSize;
    homes.set(frame, home);
    parkingPlace().append(home);
  }
  return home;
}

export function KeptFrame({ frame, onDrop, children }: { frame: string; onDrop(frame: string): void; children: ReactNode }) {
  useEffect(
    () => () => {
      homes.get(frame)?.remove();
      homes.delete(frame);
      setFrameClear(frame, false);
      onDrop(frame);
    },
    [frame, onDrop],
  );
  return createPortal(children, frameHome(frame));
}

export function FramePlace({ frame, chat = false }: { frame: string; chat?: boolean }) {
  const place = useRef<HTMLDivElement>(null);
  const phone = usePhone();
  const uncovered = useUncovered();
  const opens = !useFrameClear(frame);
  useLayoutEffect(() => {
    const element = place.current;
    if (element === null) return;
    const home = frameHome(frame);
    home.style.cssText = '';
    move(home, element);
    let size = sizeOf(home);
    const sizes = new ResizeObserver(() => {
      if (home.parentElement === element) size = sizeOf(home);
    });
    sizes.observe(home);
    return () => {
      sizes.disconnect();
      if (home.parentElement !== element) return;
      if (home.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
      home.style.cssText = size;
      move(home, parkingPlace());
      setIn(placed, frame, false);
    };
  }, [frame]);
  useLayoutEffect(() => {
    if (frameHome(frame).parentElement === place.current) setIn(placed, frame, uncovered);
  }, [frame, uncovered]);
  return (
    <>
      <div ref={place} className="flex min-h-0 min-w-0 flex-1 flex-col" />
      {phone && chat && opens && uncovered && <ScreenWait />}
    </>
  );
}
