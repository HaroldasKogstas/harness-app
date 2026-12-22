import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

type Movable = { moveBefore?(node: Node, before: Node | null): void };

const homes = new Map<string, HTMLDivElement>();

let parking: HTMLDivElement | null = null;

export const frameFocusEvent = 'harness-frame-focus';

export const frameRailEvent = 'harness-frame-rail';

export const frameRailPartEvent = 'harness-frame-rail-part';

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

function frameHome(tab: string): HTMLDivElement {
  let home = homes.get(tab);
  if (home === undefined) {
    home = document.createElement('div');
    home.className = 'flex min-h-0 min-w-0 flex-1 flex-col';
    homes.set(tab, home);
    parkingPlace().append(home);
  }
  return home;
}

export function KeptFrame({ tab, onDrop, children }: { tab: string; onDrop(tab: string): void; children: ReactNode }) {
  useEffect(
    () => () => {
      homes.get(tab)?.remove();
      homes.delete(tab);
      onDrop(tab);
    },
    [tab, onDrop],
  );
  return createPortal(children, frameHome(tab));
}

export function FramePlace({ tab }: { tab: string }) {
  const place = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = place.current;
    if (element === null) return;
    const home = frameHome(tab);
    home.style.cssText = '';
    move(home, element);
    let size = { width: home.offsetWidth, height: home.offsetHeight };
    const sizes = new ResizeObserver(() => {
      if (home.parentElement === element) size = { width: home.offsetWidth, height: home.offsetHeight };
    });
    sizes.observe(home);
    return () => {
      sizes.disconnect();
      if (home.parentElement !== element) return;
      if (home.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
      const zoom = (home as { currentCSSZoom?: number }).currentCSSZoom ?? 1;
      home.style.cssText = `width:${size.width}px;height:${size.height}px;zoom:${zoom};--unzoom:${1 / zoom}`;
      move(home, parkingPlace());
    };
  }, [tab]);
  return <div ref={place} className="flex min-h-0 min-w-0 flex-1 flex-col" />;
}

export function keptFrames(before: readonly string[], shown: readonly string[], all: ReadonlySet<string>, limit: number): string[] {
  const live = shown.filter((id) => all.has(id));
  return [...live, ...before.filter((id) => all.has(id) && !live.includes(id)).slice(0, Math.max(0, limit - live.length))];
}
