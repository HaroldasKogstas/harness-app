import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import type { MenuEntry } from '@harness/extension-api';
import type { GitUi } from '../Page.tsx';
import { errorText } from '../FileList.tsx';
import { useKeptScroll, useTop } from './stack.ts';

const glyphs = {
  plus: <path d="M8 3.5v9M3.5 8h9" />,
  minus: <path d="M3.5 8h9" />,
  right: <path d="m6 4 4 4-4 4" />,
  left: <path d="m10 4-4 4 4 4" />,
  up: <path d="m4 10 4-4 4 4" />,
  down: <path d="m4 6 4 4 4-4" />,
  x: <path d="m4 4 8 8m0-8-8 8" />,
  dots: <path d="M3.5 8h.01M8 8h.01M12.5 8h.01" strokeWidth="2.2" />,
  sync: <path d="M13 6.5A5.2 5.2 0 0 0 3.6 5M3 9.5A5.2 5.2 0 0 0 12.4 11M3.5 2.5V5h2.6M12.5 13.5V11H9.9" />,
  copy: <path d="M5.5 5.5v-3h8v8h-3M2.5 5.5h8v8h-8Z" />,
  pencil: <path d="m3 13 .7-3L11 2.7 13.3 5 6 12.3Z" />,
  undo: <path d="M3 6.5h6.5a3.5 3.5 0 0 1 0 7H6M3 6.5l3-3M3 6.5l3 3" />,
  star: <path d="m8 2 1.8 3.9 4.2.5-3.1 2.9.8 4.2L8 11.4l-3.7 2.1.8-4.2L2 6.4l4.2-.5Z" />,
} as const;

export type GlyphName = keyof typeof glyphs;

export function Glyph({ name, className = 'size-5' }: { name: GlyphName; className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" className={`flex-none ${className}`}>
      {glyphs[name]}
    </svg>
  );
}

function atOnce(api: GitUi, groups: readonly MenuEntry[][]): MenuEntry[][] {
  const entry = (item: MenuEntry): MenuEntry => ({
    ...item,
    ...(item.items === undefined ? {} : { items: item.items.map(entry) }),
    ...(item.groups === undefined ? {} : { groups: item.groups.map((group) => group.map(entry)) }),
    ...(item.run === undefined ? {} : { run: () => void Promise.resolve(item.run?.()).catch((error: unknown) => api.notice(errorText(error))) }),
  });
  return groups.filter((group) => group.length > 0).map((group) => group.map(entry));
}

export const openRows = (api: GitUi, label: string, groups: MenuEntry[][], at: { x: number; y: number }): void => api.openMenu({ label, at, groups: atOnce(api, groups) });

const nameMost = 90;

export function openItem(api: GitUi, name: string, groups: MenuEntry[][], at: { x: number; y: number }): void {
  const [first = [], ...rest] = groups.filter((group) => group.length > 0);
  openRows(api, name, [[{ id: 'item-name', label: name.length > nameMost ? `${name.slice(0, nameMost).trimEnd()}…` : name, heading: true }, ...first], ...rest], at);
}

export const menuAt = (event: MouseEvent): { x: number; y: number } => ({ x: event.clientX, y: event.clientY });

export function under(event: MouseEvent<HTMLElement>): { x: number; y: number } {
  const box = event.currentTarget.getBoundingClientRect();
  return { x: box.left, y: box.bottom };
}

export function Bar({ api, title, sub = null, back, first = false, onPress, actions, menu }: { api: GitUi; title: string; sub?: string | null; back?: () => void; first?: boolean; onPress?: () => void; actions?: ReactNode; menu?: MenuEntry[][] }) {
  if (!useTop()) return null;
  return (
    <>
      <api.PhoneTitle title={title} sub={sub} back={back} first={first} onPress={onPress} />
      {actions != null && <api.PhoneActions>{actions}</api.PhoneActions>}
      {menu !== undefined && <api.PhoneMenu items={atOnce(api, menu)} />}
    </>
  );
}

export function RowButton({ label, onClick, children, off = false, className = 'text-muted' }: { label: string; onClick(event: MouseEvent<HTMLButtonElement>): void; children: ReactNode; off?: boolean; className?: string }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={off} onClick={onClick} className={`grid size-11 flex-none place-items-center rounded-lg active:bg-hover disabled:opacity-40 ${className}`}>
      {children}
    </button>
  );
}

export function ListHead({ name, count, open, onToggle, children }: { name: ReactNode; count?: number; open?: boolean; onToggle?(): void; children?: ReactNode }) {
  const words = (
    <>
      <span className="min-w-0 truncate text-sm font-semibold text-muted">{name}</span>
      {count !== undefined && <span className="flex-none text-sm text-faint tabular-nums">{count.toLocaleString('en-US')}</span>}
      {open !== undefined && <Glyph name="down" className={`size-3.5 text-faint ${open ? '' : '-rotate-90'}`} />}
    </>
  );
  return (
    <div className="flex h-11 items-center pr-1 pl-3">
      {onToggle === undefined ? (
        <h2 className="flex min-w-0 flex-1 items-center gap-2">{words}</h2>
      ) : (
        <h2 className="flex min-w-0 flex-1">
          <button type="button" aria-expanded={open} onClick={onToggle} className="flex h-11 min-w-0 flex-1 items-center gap-2 text-left active:bg-hover">
            {words}
          </button>
        </h2>
      )}
      {children}
    </div>
  );
}

export function Dock({ testId, className = 'gap-2 px-3 py-2', children }: { testId?: string; className?: string; children: ReactNode }) {
  return (
    <div data-testid={testId} className={`git-dock flex flex-none items-center border-t border-line2 bg-raised ${useTop() ? 'phone-docked' : ''} ${className}`}>
      {children}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="flex flex-col items-center gap-3 px-6 py-10 text-center text-md text-faint">{children}</div>;
}

export function ErrorNote({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <div role="alert" className="flex flex-col gap-2 px-3 py-3">
      <p className="text-md [overflow-wrap:anywhere] whitespace-pre-wrap text-red">{text}</p>
      {children !== undefined && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}

const over = 500;

export type RowsProps = { count: number; heightOf: number | ((index: number) => number); keyOf(index: number): string; render(index: number): ReactNode; onRange?(first: number, last: number): void };

export function Rows({ count, heightOf, keyOf, render, onRange }: RowsProps) {
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ from: -over, to: 1200 });
  const at = (index: number): number => (typeof heightOf === 'number' ? heightOf : heightOf(index));
  const offsets: number[] | null = typeof heightOf === 'number' ? null : [0];
  if (offsets !== null) for (let index = 0; index < count; index++) offsets.push((offsets[index] as number) + at(index));
  const topOf = (index: number): number => (offsets === null ? index * (heightOf as number) : (offsets[index] as number));
  let first = offsets === null ? Math.max(0, Math.min(count, Math.floor(view.from / (heightOf as number)))) : 0;
  let last = offsets === null ? Math.max(first, Math.min(count, Math.ceil(view.to / (heightOf as number)))) : 0;
  if (offsets !== null) {
    while (first < count && topOf(first + 1) <= view.from) first++;
    last = first;
    while (last < count && topOf(last) < view.to) last++;
  }
  const drawn = useRef(view);
  drawn.current = view;
  useLayoutEffect(() => {
    const element = box.current?.closest<HTMLElement>('[data-rows-area]') ?? null;
    if (element === null) return;
    const read = (): { from: number; to: number } | null => {
      const list = box.current;
      const height = element.clientHeight;
      if (list === null || height === 0) return null;
      let start = element.scrollTop;
      for (let node: Element | null = list; node instanceof HTMLElement && node !== element; node = node.offsetParent) start -= node.offsetTop;
      const before = drawn.current;
      const fits = start >= before.from + over / 2 && start + height <= before.to - over / 2 && before.to - before.from <= height + 4 * over;
      return fits ? null : { from: start - over, to: start + height + over };
    };
    const look = (): void => {
      const next = read();
      if (next !== null) setView(next);
    };
    const scrolled = (): void => {
      const next = read();
      if (next === null) return;
      const before = drawn.current;
      if (next.from + over < before.from || next.to - over > before.to) flushSync(() => setView(next));
      else setView(next);
    };
    look();
    element.addEventListener('scroll', scrolled, { passive: true });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(look);
    observer?.observe(element);
    return () => {
      element.removeEventListener('scroll', scrolled);
      observer?.disconnect();
    };
  }, []);
  useEffect(() => onRange?.(first, last), [first, last, count, onRange]);
  const rows: ReactNode[] = [];
  for (let index = first; index < last; index++) {
    rows.push(
      <div key={keyOf(index)} style={{ height: at(index) }} className="overflow-hidden">
        {render(index)}
      </div>,
    );
  }
  return (
    <div ref={box} style={{ height: topOf(count) }}>
      <div style={{ height: topOf(first) }} />
      {rows}
    </div>
  );
}

export function Scroll({ keep, ready = true, area, label, testId, className = '', children }: { keep: string; ready?: boolean; area: RefObject<HTMLDivElement | null>; label?: string; testId?: string; className?: string; children: ReactNode }) {
  const top = useTop();
  useKeptScroll(area, keep, ready && top);
  return (
    <div ref={area} data-rows-area="" role={label === undefined ? undefined : 'region'} aria-label={label} data-testid={testId} className={`no-scrollbar relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain ${className}`}>
      {children}
    </div>
  );
}
