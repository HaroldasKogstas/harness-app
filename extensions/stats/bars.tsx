import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import type { Per } from '@harness/extension-api';
import { fullLabel, needsYear, scaleOf, tickLabel, ticksOf } from './axis.ts';
import { tipShift } from './heatmap.tsx';
import { waitingLook } from './reads.ts';

export type Column = { start: number; parts: ReadonlyMap<string, number>; total: number };

type BarsProps = {
  label: string;
  prefix?: string;
  columns: readonly Column[];
  series: readonly string[];
  per: Per;
  known: boolean;
  loading: boolean;
  wait: ReactNode;
  wholeSteps?: boolean;
  colorOf(name: string): string;
  titleOf(name: string): string;
  axisText(value: number): string;
  valueText(value: number): string;
  dimBefore?: number | null;
  empty?: string;
};

export const Swatch = ({ color }: { color: string }) => <span data-testid="swatch" className="inline-block size-2 flex-none rounded-full" style={{ backgroundColor: color }} />;

export function Bars({ label, prefix = '', columns, series, per, known, loading, wait, wholeSteps = false, colorOf, titleOf, axisText, valueText, dimBefore = null, empty = 'No use in this range' }: BarsProps) {
  const starts = columns.map((column) => column.start);
  const withYear = needsYear(starts, Date.now());
  const labels = starts.map((start) => tickLabel(start, per, withYear));
  const longest = labels.reduce((best, text) => (text.length > best.length ? text : best), '');
  const highest = Math.max(0, ...columns.map((column) => column.total));
  const scale = scaleOf(highest, wholeSteps);
  const top = scale.at(-1) ?? 1;
  const [axis, setAxis] = useState<{ width: number; label: number }>({ width: 0, label: 0 });
  const axisRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const element = axisRef.current;
    if (element === null) return;
    const measure = (): void => setAxis({ width: element.offsetWidth, label: measureRef.current?.offsetWidth ?? 0 });
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [longest]);
  const ticks = ticksOf(columns.length, axis.width, axis.label, per);
  const [picked, setPicked] = useState<number | null>(null);
  const hover = picked === null || columns.length === 0 ? null : Math.min(picked, columns.length - 1);
  const hovered = hover === null ? undefined : columns[hover];
  const last = columns.length - 1;
  const key = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape' && hover !== null) {
      event.preventDefault();
      event.stopPropagation();
      setPicked(null);
      return;
    }
    const moves: Record<string, number> = { ArrowLeft: hover === null ? last : Math.max(0, hover - 1), ArrowRight: hover === null ? 0 : Math.min(last, hover + 1), Home: 0, End: last };
    const next = moves[event.key];
    if (next === undefined || event.ctrlKey || event.altKey || event.shiftKey || last < 0) return;
    event.preventDefault();
    setPicked(next);
  };
  const slide = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.pointerType !== 'touch' || last < 0) return;
    const box = event.currentTarget.getBoundingClientRect();
    setPicked(Math.min(last, Math.max(0, Math.floor(((event.clientX - box.left) / box.width) * columns.length))));
  };
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-1" onMouseLeave={() => setPicked(null)}>
      <div aria-hidden="true" data-testid="scale" className={`relative min-w-6 text-right text-sm leading-4 text-faint tabular-nums ${loading ? waitingLook : ''}`}>
        {scale.map((value) => (
          <span key={value} className="block h-0 overflow-hidden">
            {axisText(value)}
          </span>
        ))}
        {scale.map((value) => (
          <span key={value} className="absolute right-0 translate-y-1/2 whitespace-nowrap" style={{ bottom: `${(value / top) * 100}%` }}>
            {axisText(value)}
          </span>
        ))}
      </div>
      <div role="group" aria-label={label} tabIndex={0} data-own-keys onKeyDown={key} onBlur={() => setPicked(null)} onPointerDown={slide} onPointerMove={slide} className="relative touch-pan-y">
        {scale.map((value) => (
          <span key={value} aria-hidden="true" className="absolute inset-x-0 border-t border-line" style={{ bottom: `${(value / top) * 100}%` }} />
        ))}
        <div data-testid={`${prefix}chart`} className={`relative grid h-48 items-end border-b border-line2 ${loading ? waitingLook : ''}`} style={{ gridTemplateColumns: `repeat(${Math.max(1, columns.length)}, minmax(0, 1fr))` }}>
          {columns.map((column, index) => {
            const dim = dimBefore !== null && column.start < dimBefore;
            return (
              <div key={column.start} data-testid={`${prefix}slot`} className={`flex h-full items-end justify-center ${hover === index ? 'bg-hover' : ''}`} onMouseEnter={() => setPicked(index)}>
                {column.total > 0 ? (
                  <div data-testid={`${prefix}bar`} data-partial={String(dim)} aria-label={`${fullLabel(column.start, per)}: ${valueText(column.total)}`} className={`flex w-4/5 max-w-16 flex-col-reverse gap-px ${dim ? 'opacity-50' : ''}`} style={{ height: `${(column.total / top) * 100}%` }}>
                    {series
                      .filter((name) => (column.parts.get(name) ?? 0) > 0)
                      .map((name) => (
                        <div key={name} className="last:rounded-t-sm" style={{ flexGrow: column.parts.get(name) ?? 0, backgroundColor: colorOf(name) }} />
                      ))}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
        {loading ? <div className="pointer-events-none absolute inset-0 grid place-items-center">{wait}</div> : null}
        {!loading && known && highest === 0 ? <p className="pointer-events-none absolute inset-0 grid place-items-center text-muted">{empty}</p> : null}
        {hovered === undefined || hover === null ? null : (
          <div role="tooltip" data-testid="bar-tip" className="pointer-events-none absolute top-0 z-20 flex max-w-64 min-w-36 flex-col gap-0.5 rounded-[3px] border border-line2 bg-raised px-2.5 py-1.5 text-sm leading-4 shadow-(--shadow-float)" style={{ left: `${((hover + 0.5) / columns.length) * 100}%`, transform: `translateX(${tipShift((hover + 0.5) / columns.length)})` }}>
            <span className="whitespace-nowrap text-muted">{fullLabel(hovered.start, per)}</span>
            {hovered.total > 0 ? (
              <>
                {series
                  .filter((name) => (hovered.parts.get(name) ?? 0) > 0)
                  .map((name) => (
                    <TipLine key={name} name={titleOf(name)} value={valueText(hovered.parts.get(name) ?? 0)} color={colorOf(name)} />
                  ))}
                {series.length > 1 ? <TipLine name="Total" value={valueText(hovered.total)} /> : null}
              </>
            ) : (
              <span>No use</span>
            )}
          </div>
        )}
      </div>
      <div ref={axisRef} data-testid="axis" className={`relative col-start-2 h-4 text-sm leading-4 text-faint ${known ? '' : 'invisible'}`} aria-hidden="true">
        <span ref={measureRef} className="invisible absolute whitespace-nowrap">
          {longest}
        </span>
        {ticks.map((tick) => (
          <span key={tick.index} data-testid="tick" className="absolute top-0 whitespace-nowrap" style={{ left: `${(tick.left / axis.width) * 100}%` }}>
            {labels[tick.index]}
          </span>
        ))}
      </div>
    </div>
  );
}

function TipLine({ name, value, color }: { name: string; value: string; color?: string }) {
  return (
    <span className="flex items-center gap-1.5">
      {color === undefined ? null : <Swatch color={color} />}
      <span className="min-w-0 flex-1 truncate">{name}</span>
      <span className="pl-3 whitespace-nowrap tabular-nums">{value}</span>
    </span>
  );
}
