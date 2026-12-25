import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { dayWithYear, weekday } from '@harness/extension-api';
import { compact, cost } from './format.ts';

const shades = ['opacity-25', 'opacity-50', 'opacity-75', 'opacity-100'];
const shadeClass = (shade: number): string => (shade < 0 ? 'bg-meter' : `bg-acc ${shades[shade]}`);
const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayRows = [
  ['Mon', 2],
  ['Wed', 4],
  ['Fri', 6],
] as const;

const keyOf = (date: Date): string => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;

export const tipShift = (fraction: number): string => (fraction < 0.25 ? '0' : fraction > 0.75 ? '-100%' : '-50%');

export function shadeLimits(tokens: readonly number[]): number[] {
  const used = tokens.filter((value) => value > 0).sort((a, b) => a - b);
  return [0.25, 0.5, 0.75].map((share) => used[Math.floor(share * used.length)] ?? 0);
}

export const shadeOf = (tokens: number, limits: readonly number[]): number => (tokens <= 0 ? -1 : limits.filter((limit) => tokens >= limit).length);

type Day = { day: number; tokens: number; cost: number };
type Cell = { key: string; date: Date; tokens: number; text: string; column: number; row: number };

function cellsOf(days: readonly Day[], today: Date): Cell[] {
  const shown = new Map(days.map((item) => [keyOf(new Date(item.day)), item]));
  const first = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 364);
  first.setDate(first.getDate() - ((first.getDay() + 6) % 7));
  const cells: Cell[] = [];
  for (const date = new Date(first); date <= today; date.setDate(date.getDate() + 1)) {
    const key = keyOf(date);
    const used = shown.get(key);
    const use = used === undefined || used.tokens === 0 ? 'no use' : `${compact.format(used.tokens)} tokens · ${cost(used.cost)}`;
    cells.push({ key, date: new Date(date), tokens: used?.tokens ?? 0, text: `${weekday(date)} ${dayWithYear(date)}: ${use}`, column: Math.floor(cells.length / 7), row: cells.length % 7 });
  }
  return cells;
}

function monthsOf(cells: readonly Cell[], from: number): Array<{ name: string; column: number }> {
  const starts = cells.filter((cell) => cell.date.getDate() === 1).map((cell) => ({ name: monthNames[cell.date.getMonth()] ?? '', column: cell.column }));
  const last = cells.at(-1)?.column ?? 0;
  return starts.filter((start) => start.column >= from && start.column <= last - 1);
}

const smallestWeek = 10;
const dayNamesWidth = 32;

export function Heatmap({ days, now }: { days: Day[]; now: number }) {
  const [hover, setHover] = useState<{ key: string; text: string; x: number; y: number; fraction: number } | null>(null);
  const today = keyOf(new Date(now));
  const cells = useMemo(() => cellsOf(days, new Date(now)), [days, today]);
  const limits = useMemo(() => shadeLimits(cells.map((cell) => cell.tokens)), [cells]);
  const all = (cells.at(-1)?.column ?? 0) + 1;
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = box.current;
    if (element === null) return;
    const measure = (): void => setWidth(element.offsetWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const weeks = width === 0 ? all : Math.min(all, Math.max(8, Math.floor((width - dayNamesWidth) / smallestWeek)));
  const from = all - weeks;
  return (
    <div ref={box} className="flex w-full flex-col items-start gap-1.5">
      <div className="relative max-w-full" onMouseLeave={() => setHover(null)}>
        <div className="grid gap-0.5" style={{ gridTemplateColumns: `auto repeat(${weeks}, minmax(0, 0.75rem))` }} aria-label="Tokens per day">
          {monthsOf(cells, from).map((month) => (
            <span key={month.column} aria-hidden="true" className="w-0 text-sm leading-4 whitespace-nowrap text-faint" style={{ gridRow: 1, gridColumn: month.column - from + 2 }}>
              {month.name}
            </span>
          ))}
          {dayRows.map(([name, row]) => (
            <span key={name} aria-hidden="true" className="flex h-0 items-center self-center pr-1.5 text-sm leading-4 text-faint" style={{ gridRow: row, gridColumn: 1 }}>
              {name}
            </span>
          ))}
          {cells.slice(from * 7).map((cell) => (
            <div
              key={cell.key}
              data-testid="heat-cell"
              data-tokens={cell.tokens}
              aria-label={cell.text}
              style={{ gridRow: cell.row + 2, gridColumn: cell.column - from + 2 }}
              onMouseEnter={(event) => {
                const box = event.currentTarget;
                const width = box.parentElement?.offsetWidth ?? 0;
                setHover({ key: cell.key, text: cell.text, x: box.offsetLeft + box.offsetWidth / 2, y: box.offsetTop, fraction: width === 0 ? 0.5 : box.offsetLeft / width });
              }}
              className={`aspect-square w-full rounded-sm ${hover?.key === cell.key ? 'outline outline-1 outline-text' : ''} ${shadeClass(shadeOf(cell.tokens, limits))}`}
            />
          ))}
        </div>
        {hover === null ? null : (
          <div
            role="tooltip"
            data-testid="heat-tip"
            className="pointer-events-none absolute z-20 rounded-[3px] border border-line2 bg-raised px-2 py-1 text-sm leading-4 whitespace-nowrap shadow-(--shadow-float)"
            style={{ left: hover.x, top: hover.y - 6, transform: `translate(${tipShift(hover.fraction)}, -100%)` }}
          >
            {hover.text}
          </div>
        )}
      </div>
      <div data-testid="heat-key" aria-hidden="true" className="flex items-center gap-0.5 text-sm leading-4 text-faint">
        <span className="pr-1">Less</span>
        {[-1, 0, 1, 2, 3].map((shade) => (
          <span key={shade} className={`size-2.5 rounded-sm ${shadeClass(shade)}`} />
        ))}
        <span className="pl-1">More tokens</span>
      </div>
    </div>
  );
}
