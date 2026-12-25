import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { barAt, barColumns, setBar, type RailNode } from '@harness/protocol/rail-tree';
import { scrollBarNames, scrollBarOf, scrollBars, scrollSections, standardBar, withScrollBar, type ScrollBar, type ScrollBars, type ScrollSection } from '@harness/protocol/scroll-bars';
import { usePhone } from './compact/mode.ts';
import { Select } from './controls.tsx';
import { entryItem, SessionMenu } from './SessionMenu.tsx';

const keyMs = 400;

const stayMs = 900;

const scrollKeys = new Set(['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ']);

export type BarChoices = { bars: ScrollBars; rail: RailNode | null; setBars(bars: ScrollBars): void; setRail(tree: RailNode): void };

export const BarChoicesContext = createContext<BarChoices>({ bars: {}, rail: null, setBars: () => {}, setRail: () => {} });

export function useScrollBar(section: ScrollSection | undefined): ScrollBar {
  const { bars } = useContext(BarChoicesContext);
  return section === undefined ? standardBar : scrollBarOf(bars, section);
}

export const pageSection = (id: string): ScrollSection | undefined => {
  const name = id.split('.')[0] ?? '';
  return name in scrollSections ? (name as ScrollSection) : undefined;
};

const barOptions = scrollBars.map((bar) => ({ value: bar, label: scrollBarNames[bar] }));

export const barMenu = (now: ScrollBar, pick: (bar: ScrollBar) => void, label = 'Scroll bar') => ({
  id: 'scroll-bar',
  label,
  items: scrollBars.map((bar) => ({
    id: `scroll-bar-${bar}`,
    label: scrollBarNames[bar],
    checked: bar === now,
    run: () => {
      pick(bar);
      return null;
    },
  })),
  run: () => null,
});

export function useBarMenu(section: ScrollSection) {
  const { bars, setBars } = useContext(BarChoicesContext);
  return barMenu(scrollBarOf(bars, section), (bar) => setBars(withScrollBar(bars, section, bar)));
}

export function SectionBar({ section }: { section: ScrollSection }) {
  const { bars, setBars } = useContext(BarChoicesContext);
  return <Select label={`Scroll bar of ${scrollSections[section]}`} value={scrollBarOf(bars, section)} options={barOptions} onChange={(bar) => setBars(withScrollBar(bars, section, bar))} />;
}

function useBarRows(): { rows: Array<{ name: string; value: ScrollBar; set(bar: ScrollBar): void }>; all(bar: ScrollBar): void } {
  const { bars, rail, setBars, setRail } = useContext(BarChoicesContext);
  const columns = barColumns(rail);
  const sections = Object.keys(scrollSections) as ScrollSection[];
  const railRows = columns.map((path, index) => ({
    name: columns.length === 1 ? 'Right panel' : `Right panel, column ${index + 1}`,
    value: barAt(rail, path),
    set: (bar: ScrollBar) => {
      const next = rail === null ? null : setBar(rail, path, bar);
      if (next !== null) setRail(next);
    },
  }));
  return {
    rows: sections.flatMap((section) => [
      { name: scrollSections[section], value: scrollBarOf(bars, section), set: (bar: ScrollBar) => setBars(withScrollBar(bars, section, bar)) },
      ...(section === 'sidebar' ? railRows : []),
    ]),
    all: (bar) => {
      setBars(sections.reduce<ScrollBars>((next, section) => withScrollBar(next, section, bar), {}));
      const next = columns.reduce<RailNode | null>((tree, path) => (tree === null ? null : setBar(tree, path, bar)), rail);
      if (next !== null) setRail(next);
    },
  };
}

export function AllScrollBars() {
  const { rows, all } = useBarRows();
  const every = rows.every((row) => row.value === rows[0]?.value) ? rows[0]?.value : undefined;
  return <Select<ScrollBar | null> label="Scroll bar of all sections" value={every ?? null} shown={every === undefined ? 'Mixed' : undefined} options={barOptions} onChange={(bar) => bar !== null && all(bar)} />;
}

export function ScrollBarRows() {
  const { rows } = useBarRows();
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-x-8 gap-y-1">
      {rows.map((row) => (
        <span key={row.name} className="flex items-center justify-between gap-3">
          <span>{row.name}</span>
          <Select label={`Scroll bar of ${row.name}`} value={row.value} options={barOptions} onChange={row.set} />
        </span>
      ))}
    </div>
  );
}

const scrolls = (value: string): boolean => value === 'auto' || value === 'scroll';

function onBar(event: MouseEvent, target: Element): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const style = getComputedStyle(target);
  return (scrolls(style.overflowY) && event.offsetX >= target.clientWidth) || (scrolls(style.overflowX) && event.offsetY >= target.clientHeight);
}

const popupParts = '[role="menu"], [role="dialog"], .drop, .xterm';

const nativeParts = 'a[href], img, video, input, textarea, [contenteditable]:not([contenteditable="false"])';

const workParts = 'button, label, summary, canvas, svg, [role="option"], [role="row"], [role="treeitem"], [role="tab"]';

const listParts = '[data-testid="sidebar-modules"]';

const holdsText = (target: Element): boolean => [...target.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim() !== '');

function barSectionAt(event: MouseEvent): ScrollSection | null {
  if (event.defaultPrevented || !(event.target instanceof Element) || event.target.closest(popupParts) !== null) return null;
  const target = event.target;
  const section = target.closest<HTMLElement>('[data-section]')?.dataset['section'] as ScrollSection | undefined;
  if (section === undefined) return null;
  if (onBar(event, target)) return section;
  if (target.closest(nativeParts) !== null || (window.getSelection()?.isCollapsed ?? true) === false) return null;
  return target.closest(listParts) !== null || (target.closest(workParts) === null && !holdsText(target)) ? section : null;
}

function SectionMenu({ section, at, onClose }: { section: ScrollSection; at: { x: number; y: number }; onClose(): void }) {
  const { items } = useBarMenu(section);
  return <SessionMenu label="Scroll bar" at={at} onClose={onClose} groups={[[entryItem({ id: 'scroll-bar-of', label: 'Scroll bar', heading: true }), ...items]]} />;
}

export function BarMenu() {
  const [menu, setMenu] = useState<{ section: ScrollSection; at: { x: number; y: number } } | null>(null);
  const close = useCallback(() => setMenu(null), []);
  const phone = usePhone();
  useEffect(() => {
    if (phone) return;
    const open = (event: MouseEvent): void => {
      const section = barSectionAt(event);
      if (section === null) return;
      event.preventDefault();
      setMenu({ section, at: { x: event.clientX, y: event.clientY } });
    };
    window.addEventListener('contextmenu', open);
    return () => window.removeEventListener('contextmenu', open);
  }, [phone]);
  return menu === null ? null : <SectionMenu {...menu} onClose={close} />;
}

export function useScrollBars(): void {
  useEffect(() => {
    let pressed = Number.NEGATIVE_INFINITY;
    const timers = new Map<Element, number>();
    const press = (event: KeyboardEvent): void => {
      if (scrollKeys.has(event.key)) pressed = performance.now();
    };
    const scrolled = (event: Event): void => {
      const box = event.target;
      if (!(box instanceof Element) || performance.now() - pressed > keyMs) return;
      window.clearTimeout(timers.get(box));
      box.setAttribute('data-scrolling', '');
      timers.set(
        box,
        window.setTimeout(() => {
          timers.delete(box);
          box.removeAttribute('data-scrolling');
        }, stayMs),
      );
    };
    window.addEventListener('keydown', press, true);
    window.addEventListener('scroll', scrolled, true);
    return () => {
      for (const timer of timers.values()) window.clearTimeout(timer);
      window.removeEventListener('keydown', press, true);
      window.removeEventListener('scroll', scrolled, true);
    };
  }, []);
}
