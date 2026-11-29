import { useState } from 'react';

const shades = ['opacity-25', 'opacity-50', 'opacity-75', 'opacity-100'];
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const longDate = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });

const keyOf = (date: Date): string => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;

export const tipShift = (fraction: number): string => (fraction < 0.25 ? '0' : fraction > 0.75 ? '-100%' : '-50%');

export function Heatmap({ days, now }: { days: { day: number; tokens: number; cost: number }[]; now: number }) {
  const [hover, setHover] = useState<{ key: string; text: string; x: number; y: number; fraction: number } | null>(null);
  const shown = new Map(days.map((item) => [keyOf(new Date(item.day)), item]));
  const highest = Math.max(0, ...days.map((item) => item.tokens));
  const today = new Date(now);
  const first = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 364);
  first.setDate(first.getDate() - first.getDay());
  const cells: { date: Date; tokens: number; cost: number }[] = [];
  for (const date = new Date(first); date <= today; date.setDate(date.getDate() + 1)) cells.push({ date: new Date(date), tokens: shown.get(keyOf(date))?.tokens ?? 0, cost: shown.get(keyOf(date))?.cost ?? 0 });
  return (
    <div className="relative max-w-full self-start" onMouseLeave={() => setHover(null)}>
      <div className="grid auto-cols-[minmax(0,0.625rem)] grid-flow-col grid-rows-7 gap-0.5" aria-label="Tokens per day">
        {cells.map(({ date, tokens, cost }) => {
          const text = `${longDate.format(date)}: ${compact.format(tokens)} tokens · $${cost.toFixed(2)}`;
          return (
            <div
              key={keyOf(date)}
              data-testid="heat-cell"
              data-tokens={tokens}
              aria-label={text}
              onMouseEnter={(event) => {
                const cell = event.currentTarget;
                const width = cell.parentElement?.offsetWidth ?? 0;
                setHover({ key: keyOf(date), text, x: cell.offsetLeft + cell.offsetWidth / 2, y: cell.offsetTop, fraction: width === 0 ? 0.5 : cell.offsetLeft / width });
              }}
              className={`aspect-square w-full rounded-sm ${hover?.key === keyOf(date) ? 'outline outline-1 outline-text' : ''} ${tokens === 0 ? 'bg-meter' : `bg-acc ${shades[Math.min(3, Math.floor((tokens / highest) * 4))]}`}`}
            />
          );
        })}
      </div>
      {hover === null ? null : (
        <div
          role="tooltip"
          data-testid="heat-tip"
          className="pointer-events-none absolute z-20 rounded-[3px] border border-line2 bg-raised px-2 py-1 text-xs whitespace-nowrap shadow-(--shadow-float)"
          style={{ left: hover.x, top: hover.y - 6, transform: `translate(${tipShift(hover.fraction)}, -100%)` }}
        >
          {hover.text}
        </div>
      )}
    </div>
  );
}
