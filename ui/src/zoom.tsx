import { createContext, useCallback, useContext, useEffect, useInsertionEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { ScrollBar, ScrollSection } from '@harness/protocol/scroll-bars';
import { defaultZoom, zoomFactor, type PanelName, type PanelZooms } from '@harness/protocol/settings';
import { touchFirst, usePhone } from './compact/mode.ts';

const writeMs = 400;
const badgeMs = 1200;
const fadeMs = 300;
const placeMs = 200;

export const PanelZoomsContext = createContext<PanelZooms>({});

const Factor = createContext(1);

export const usePanelFactor = (): number => useContext(Factor);

let placeTimer: number | undefined;

export function holdPlaces(): void {
  document.documentElement.setAttribute('data-zooming', '');
  window.clearTimeout(placeTimer);
  placeTimer = window.setTimeout(() => document.documentElement.removeAttribute('data-zooming'), placeMs);
}

export function Zoomed({ panel, bar, section, className, children }: { panel: PanelName; bar?: ScrollBar; section?: ScrollSection | undefined; className: string; children: ReactNode }) {
  const zoom = useContext(PanelZoomsContext)[panel] ?? defaultZoom;
  const factor = usePhone() && touchFirst() ? 1 : zoomFactor(zoom);
  const before = useRef(factor);
  useInsertionEffect(() => {
    if (before.current !== factor) holdPlaces();
    before.current = factor;
  }, [factor]);
  return (
    <div data-panel={panel} data-bar={bar} data-section={section} className={className} style={{ zoom: factor, '--unzoom': 1 / factor } as CSSProperties}>
      <Factor value={factor}>{children}</Factor>
    </div>
  );
}

export function NoPanelZoom({ children }: { children: ReactNode }) {
  return <Factor value={1}>{children}</Factor>;
}

export function panelAt(event: Event): { panel: PanelName; place: HTMLElement } | null {
  const place = event.type === 'wheel' && event.target instanceof Element ? event.target.closest<HTMLElement>('[data-panel]') : null;
  return place === null ? null : { panel: place.dataset.panel as PanelName, place };
}

export function usePanelZooms(saved: PanelZooms, save: (zooms: PanelZooms) => void): [PanelZooms, (zooms: PanelZooms) => void] {
  const [local, setLocal] = useState<PanelZooms | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const savedKey = JSON.stringify(saved);
  useEffect(() => {
    if (timer.current === undefined) setLocal(null);
  }, [savedKey]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const change = useCallback(
    (zooms: PanelZooms) => {
      setLocal(zooms);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        timer.current = undefined;
        save(zooms);
      }, writeMs);
    },
    [save],
  );
  return [local ?? saved, change];
}

type Shown = { percent: number; place: Element | null; fading: boolean };

function Badge({ shown }: { shown: Shown }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    const box = (shown.place ?? document.querySelector('[data-testid="tab-strip"]'))?.getBoundingClientRect();
    if (element === null || box === undefined) return;
    element.style.top = `${(shown.place === null ? box.bottom : box.top) + 8}px`;
    element.style.right = `${window.innerWidth - box.right + 8}px`;
  });
  return (
    <div ref={ref} role="status" aria-label="Zoom" data-testid="zoom-badge" className={`chip pointer-events-none fixed z-50 bg-raised font-mono text-text shadow-[var(--shadow-float)] transition-opacity duration-300 select-none ${shown.fading ? 'opacity-0' : ''}`}>
      {shown.percent}%
    </div>
  );
}

export function useZoomBadge(): [ReactNode, (percent: number, place: Element | null) => void] {
  const [shown, setShown] = useState<Shown | null>(null);
  const timers = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const show = useCallback((percent: number, place: Element | null) => {
    timers.current.forEach(clearTimeout);
    setShown({ percent, place, fading: false });
    timers.current = [setTimeout(() => setShown((current) => current && { ...current, fading: true }), badgeMs), setTimeout(() => setShown(null), badgeMs + fadeMs)];
  }, []);
  return [shown === null ? null : <Badge shown={shown} />, show];
}
