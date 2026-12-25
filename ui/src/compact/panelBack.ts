import { useEffect, useRef, useState, type RefObject } from 'react';

export type PanelLeft = { view: string; how: 'jump' | 'away' } | null;

export type PanelPlace = { top: number; keep: boolean };

export function panelAfter(left: PanelLeft, { from, to, open, back }: { from: string | null; to: string | null; open: boolean; back: boolean }): { left: PanelLeft; opens: boolean } {
  if (open && from !== null) return { left: { view: from, how: 'away' }, opens: false };
  if (left === null || left.view !== to) return { left, opens: false };
  return left.how === 'away' ? { left: null, opens: back } : { left: back ? left : null, opens: false };
}

export type PanelBack = { above: (() => void) | undefined; place: RefObject<PanelPlace>; jump(here: boolean): void; back(): void; forget(): void };

export function usePanelBack({ open, view, onOpen }: { open: boolean; view: string | null; onOpen(): void }): PanelBack {
  const [left, setLeft] = useState<PanelLeft>(null);
  const place = useRef<PanelPlace>({ top: 0, keep: false });
  const cameBack = useRef(false);
  const before = useRef({ open, view });
  const show = (): void => {
    place.current.keep = true;
    onOpen();
  };
  useEffect(() => {
    const was = before.current;
    before.current = { open, view };
    if (was.view === view) {
      if (!open || was.open) return;
      place.current = { top: place.current.keep ? place.current.top : 0, keep: false };
      return setLeft(null);
    }
    const next = panelAfter(left, { from: was.view, to: view, open: was.open, back: cameBack.current });
    cameBack.current = false;
    setLeft(next.left);
    if (next.opens) show();
  }, [open, view]);
  return {
    above: !open && left?.how === 'jump' && left.view === view ? show : undefined,
    place,
    jump: (here) => open && view !== null && setLeft({ view, how: here ? 'jump' : 'away' }),
    back: () => (cameBack.current = true),
    forget: () => setLeft(null),
  };
}
