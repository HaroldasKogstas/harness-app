import { createContext, use, useCallback, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { MenuEntry, PhoneMenuProps, PhoneTitleProps } from '@harness/extension-api';
import { usePopup } from '../popups.ts';
import { entryItem } from '../SessionMenu.tsx';
import { MenuRows } from './MenuRows.tsx';
import { usePhone } from './mode.ts';
import { SheetContext, type SheetLink } from './Sheet.tsx';

type Title = { layer: number; title: string; sub: string | null; back: { current: (() => void) | undefined } | null; press: { current: (() => void) | undefined } | null };

type MenuPlace = { element: HTMLElement; sheet: SheetLink };

type Parts = { slot: HTMLElement | null; menu: MenuPlace | null; layer: number; title: Title | null; menus: number; waits: number };

export type PhoneScreen = {
  get(): Parts;
  subscribe(listener: () => void): () => void;
  setSlot(element: HTMLElement | null): void;
  setMenu(place: MenuPlace | null): void;
  addLayer(layer: number): () => void;
  addTitle(title: Title): () => void;
  addMenu(layer: number): () => void;
  addWait(): () => void;
};

const ground = 0;

export function createPhoneScreen(): PhoneScreen {
  let parts: Parts = { slot: null, menu: null, layer: ground, title: null, menus: 0, waits: 0 };
  let layers: readonly number[] = [];
  let titles: readonly Title[] = [];
  let menus: readonly number[] = [];
  const listeners = new Set<() => void>();
  const set = (next: Partial<Parts>): void => {
    parts = { ...parts, ...next };
    for (const listener of [...listeners]) listener();
  };
  const setTop = (): void => {
    const layer = layers.at(-1) ?? ground;
    set({ layer, title: titles.findLast((title) => title.layer === layer) ?? null, menus: menus.filter((menu) => menu === layer).length });
  };
  return {
    get: () => parts,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setSlot: (slot) => set({ slot }),
    setMenu: (menu) => set({ menu }),
    addLayer(layer) {
      layers = [...layers, layer];
      setTop();
      return () => {
        layers = layers.filter((item) => item !== layer);
        setTop();
      };
    },
    addTitle(title) {
      titles = [...titles, title];
      setTop();
      return () => {
        titles = titles.filter((item) => item !== title);
        setTop();
      };
    },
    addMenu(layer) {
      menus = [...menus, layer];
      setTop();
      return () => {
        menus = menus.toSpliced(menus.indexOf(layer), 1);
        setTop();
      };
    },
    addWait() {
      let held = true;
      set({ waits: parts.waits + 1 });
      return () => {
        if (held) set({ waits: parts.waits - 1 });
        held = false;
      };
    },
  };
}

const nowhere = createPhoneScreen();

const PhoneScreenContext = createContext<PhoneScreen | null>(null);

const ScreenShown = createContext(true);

const ScreenDeep = createContext(false);

export function PhoneScreenPart({ screen, shown = true, deep = false, children }: { screen: PhoneScreen; shown?: boolean; deep?: boolean; children: ReactNode }) {
  return (
    <PhoneScreenContext value={screen}>
      <ScreenDeep value={deep}>
        <ScreenShown value={shown}>{children}</ScreenShown>
      </ScreenDeep>
    </PhoneScreenContext>
  );
}

const useScreen = (): PhoneScreen => use(PhoneScreenContext) ?? nowhere;

const Layer = createContext(ground);

let lastLayer = ground;

export function PhoneLayer({ children }: { children: ReactNode }) {
  const screen = useScreen();
  const phone = usePhone();
  const [layer] = useState(() => ++lastLayer);
  useLayoutEffect(() => (phone ? screen.addLayer(layer) : undefined), [screen, phone, layer]);
  return <Layer value={layer}>{children}</Layer>;
}

function useOnTop(screen: PhoneScreen): boolean {
  const layer = use(Layer);
  return useSyncExternalStore(screen.subscribe, () => screen.get().layer) === layer;
}

export const useScreenParts = (screen: PhoneScreen): Parts => useSyncExternalStore(screen.subscribe, screen.get);

export function ScreenWait({ most }: { most?: number }): null {
  const screen = useScreen();
  useLayoutEffect(() => {
    const done = screen.addWait();
    const timer = most === undefined ? undefined : setTimeout(done, most);
    return () => {
      clearTimeout(timer);
      done();
    };
  }, [screen, most]);
  return null;
}

export function PhoneActions({ children }: { children: ReactNode }) {
  const screen = useScreen();
  const slot = useSyncExternalStore(screen.subscribe, () => screen.get().slot);
  const phone = usePhone();
  const top = useOnTop(screen);
  return !phone || !top || slot === null ? null : createPortal(children, slot);
}

const groupsOf = (items: PhoneMenuProps['items']): MenuEntry[][] => {
  const groups: MenuEntry[][] = [];
  let loose: MenuEntry[] | null = null;
  for (const item of items) {
    if ('id' in item) {
      if (loose === null) groups.push((loose = []));
      loose.push(item);
    } else {
      loose = null;
      groups.push([...item]);
    }
  }
  return groups.filter((group) => group.length > 0);
};

export function PhoneMenu({ items }: PhoneMenuProps) {
  const screen = useScreen();
  const phone = usePhone();
  const place = useSyncExternalStore(screen.subscribe, () => screen.get().menu);
  const layer = use(Layer);
  const top = useOnTop(screen);
  const groups = groupsOf(items);
  const shows = phone && groups.length > 0;
  useLayoutEffect(() => (shows ? screen.addMenu(layer) : undefined), [screen, shows, layer]);
  if (!shows || !top || place === null) return null;
  return createPortal(
    <SheetContext value={place.sheet}>
      <MenuRows groups={groups.map((group) => group.map(entryItem))} onDone={place.sheet.close} />
    </SheetContext>,
    place.element,
  );
}

export function PhoneMenuPlace({ screen }: { screen: PhoneScreen }) {
  const sheet = use(SheetContext);
  const place = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (sheet === null || place.current === null) return;
    screen.setMenu({ element: place.current, sheet });
    return () => screen.setMenu(null);
  }, [screen, sheet]);
  return <div ref={place} className="sheet-part" />;
}

export function PhoneTitle({ title, sub = null, back, first = false, onPress }: PhoneTitleProps) {
  const screen = useScreen();
  const phone = usePhone();
  const shown = use(ScreenShown);
  const run = useRef(back);
  run.current = back;
  const press = useRef(onPress);
  press.current = onPress;
  const deep = use(ScreenDeep);
  const goes = back !== undefined && !(first && deep);
  const presses = onPress !== undefined;
  const goBack = useCallback(() => run.current?.(), []);
  usePopup(phone && shown && goes ? goBack : null, undefined, goBack, () => document.activeElement?.closest('[data-terminal]') ?? null, 'page');
  const layer = use(Layer);
  const entry = useMemo<Title>(() => ({ layer, title, sub, back: goes ? run : null, press: presses ? press : null }), [layer, title, sub, goes, presses]);
  useLayoutEffect(() => (phone ? screen.addTitle(entry) : undefined), [screen, phone, entry]);
  return null;
}
