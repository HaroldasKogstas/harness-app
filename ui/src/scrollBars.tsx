import { createContext, useContext, useEffect } from 'react';
import { barAt, barColumns, setBar, type RailNode } from '@harness/protocol/rail-tree';
import { scrollBarNames, scrollBarOf, scrollBars, scrollSections, withScrollBar, type ScrollBar, type ScrollBars, type ScrollSection } from '@harness/protocol/scroll-bars';
import { Select } from './controls.tsx';

const keyMs = 400;

const stayMs = 900;

export type BarChoices = { bars: ScrollBars; rail: RailNode | null; setBars(bars: ScrollBars): void; setRail(tree: RailNode): void };

export const BarChoicesContext = createContext<BarChoices>({ bars: {}, rail: null, setBars: () => {}, setRail: () => {} });

export function useScrollBar(section: ScrollSection | undefined): ScrollBar {
  const { bars } = useContext(BarChoicesContext);
  return section === undefined ? 'shown' : scrollBarOf(bars, section);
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

export function SectionBar({ section }: { section: ScrollSection }) {
  const { bars, setBars } = useContext(BarChoicesContext);
  return <Select label={`Scroll bar of ${scrollSections[section]}`} value={scrollBarOf(bars, section)} options={barOptions} onChange={(bar) => setBars(withScrollBar(bars, section, bar))} />;
}

export function ScrollBarRows() {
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
  const rows = sections.flatMap((section) => [
    { name: scrollSections[section], value: scrollBarOf(bars, section), set: (bar: ScrollBar) => setBars(withScrollBar(bars, section, bar)) },
    ...(section === 'sidebar' ? railRows : []),
  ]);
  const every = rows.every((row) => row.value === rows[0]?.value) ? rows[0]?.value : undefined;
  const all = (bar: ScrollBar): void => {
    setBars(sections.reduce<ScrollBars>((next, section) => withScrollBar(next, section, bar), {}));
    const next = columns.reduce<RailNode | null>((tree, path) => (tree === null ? null : setBar(tree, path, bar)), rail);
    if (next !== null) setRail(next);
  };
  return (
    <div className="grid w-full max-w-[420px] grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1">
      <span className="text-muted">All sections</span>
      <Select<ScrollBar | null> label="Scroll bar of all sections" value={every ?? null} shown={every === undefined ? 'Mixed' : undefined} options={barOptions} onChange={(bar) => bar !== null && all(bar)} />
      {rows.map((row) => (
        <span key={row.name} className="contents">
          <span>{row.name}</span>
          <Select label={`Scroll bar of ${row.name}`} value={row.value} options={barOptions} onChange={row.set} />
        </span>
      ))}
      <span className="col-span-2 text-muted">With On hover, the bar shows while the pointer is over the section or while you scroll there with the keys. With Hidden, the wheel, the keys, and touch still scroll, and the bar takes no room.</span>
    </div>
  );
}

function measureBar(): void {
  const box = document.createElement('div');
  box.style.cssText = 'position:absolute;top:-200px;width:100px;height:50px;overflow-y:scroll;visibility:hidden';
  document.body.append(box);
  document.documentElement.style.setProperty('--bar-size', `${box.offsetWidth - box.clientWidth}px`);
  box.remove();
}

export function useScrollBars(): void {
  useEffect(() => {
    let key: { section: Element; at: number } | null = null;
    const timers = new Map<Element, number>();
    const sectionOf = (target: EventTarget | null): Element | null => (target instanceof Element ? target.closest('[data-bar]') : null);
    const pressed = (event: KeyboardEvent): void => {
      const section = sectionOf(event.target);
      key = section === null ? null : { section, at: performance.now() };
    };
    const scrolled = (event: Event): void => {
      const section = sectionOf(event.target);
      if (section === null || section.getAttribute('data-bar') !== 'hover' || key?.section !== section || performance.now() - key.at > keyMs) return;
      window.clearTimeout(timers.get(section));
      section.setAttribute('data-scrolling', '');
      timers.set(
        section,
        window.setTimeout(() => {
          timers.delete(section);
          section.removeAttribute('data-scrolling');
        }, stayMs),
      );
    };
    measureBar();
    window.addEventListener('resize', measureBar);
    window.addEventListener('keydown', pressed, true);
    window.addEventListener('scroll', scrolled, true);
    return () => {
      for (const timer of timers.values()) window.clearTimeout(timer);
      window.removeEventListener('resize', measureBar);
      window.removeEventListener('keydown', pressed, true);
      window.removeEventListener('scroll', scrolled, true);
    };
  }, []);
}
