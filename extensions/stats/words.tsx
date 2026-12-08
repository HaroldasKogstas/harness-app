import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { UiApi } from '@harness/extension-api';
import { fullLabel, needsYear, slotsOf, tickLabel, ticksOf, type ChartFirst } from './axis.ts';
import { tipShift } from './heatmap.tsx';
import { dateValue, perNames, rangeNames, rangeOf, timeOfDate } from './range.ts';
import { pers, ranges, wordCounts, wordSources, type shared, type WordChoices, type WordSums } from './shared.ts';

const whole = (count: number): string => count.toLocaleString('en-US');
const countNames: Record<WordChoices['count'], string> = { words: 'Words', chars: 'Characters', messages: 'Messages' };
const sourceNames: Record<WordChoices['source'], string> = { you: 'You', claude: 'Claude', all: 'All' };
const colors = { you: 'var(--chart-1)', claude: 'var(--chart-2)' } as const;

type Fill = { filling: boolean; done: number; total: number } | undefined;

export function WordsBlock({ api, choices, choose, fill, round, also, onFirst }: { api: UiApi<typeof shared>; choices: WordChoices; choose(change: Partial<WordChoices>): void; fill: Fill; round: number; also: number[]; onFirst(first: ChartFirst): void }) {
  const { from, to } = rangeOf(choices, Date.now());
  const key = JSON.stringify([from, to, choices.per, round]);
  const [sums, setSums] = useState<{ key: string; value: WordSums | null; problem: string | null } | null>(null);
  useEffect(() => {
    let current = true;
    api.call('wordSums', { from, to, per: choices.per }).then(
      (value) => {
        if (current) setSums({ key, value, problem: null });
      },
      (error: unknown) => {
        if (current) setSums({ key, value: null, problem: `The words could not be read: ${error instanceof Error ? error.message : String(error)}` });
      },
    );
    return () => {
      current = false;
    };
  }, [key]);
  const loading = sums?.key !== key;
  const buckets = sums?.value?.buckets ?? [];
  const first = buckets[0]?.start ?? null;
  useEffect(() => {
    if (!loading) onFirst({ range: choices.range, per: choices.per, first });
  }, [loading, choices.range, choices.per, first]);
  const shown = choices.source === 'all' ? (['you', 'claude'] as const) : ([choices.source] as const);
  const slots = slotsOf(
    [...buckets.map((bucket) => bucket.start), ...also],
    { from, to },
    choices.per,
  );
  const byStart = new Map(buckets.map((bucket) => [bucket.start, bucket]));
  const columns = slots.map((start) => {
    const bucket = byStart.get(start);
    const parts = { you: bucket?.you[choices.count] ?? 0, claude: bucket?.claude[choices.count] ?? 0 };
    return { start, parts, total: shown.reduce((sum, who) => sum + parts[who], 0) };
  });
  const totals = { you: buckets.reduce((sum, bucket) => sum + bucket.you[choices.count], 0), claude: buckets.reduce((sum, bucket) => sum + bucket.claude[choices.count], 0) };
  const highest = Math.max(1e-9, ...columns.map((column) => column.total));
  const withYear = needsYear(slots, Date.now());
  const labels = columns.map((column) => tickLabel(column.start, choices.per, withYear));
  const longest = labels.reduce((best, label) => (label.length > best.length ? label : best), '');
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
  const ticks = ticksOf(columns.length, axis.width, axis.label, choices.per);
  const [hover, setHover] = useState<number | null>(null);
  const hovered = hover === null ? undefined : columns[hover];
  const unit = countNames[choices.count].toLowerCase();
  return (
    <section aria-label="Words" className="pane flex flex-col gap-3 p-4">
      <h2 className="type-module-title">Words</h2>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-1">
          Range
          <api.Select label="Range" value={choices.range} options={ranges.map((range) => ({ value: range, label: rangeNames[range] }))} onChange={(range) => choose({ range })} />
        </label>
        {choices.range === 'custom' ? (
          <>
            <api.DateField label="From" value={dateValue(choices.from)} onChange={(day) => choose({ from: timeOfDate(day) })} />
            <api.DateField label="To" value={dateValue(choices.to)} onChange={(day) => choose({ to: timeOfDate(day) })} />
          </>
        ) : null}
        <label className="flex items-center gap-1">
          Per
          <api.Select label="Per" value={choices.per} options={pers.map((per) => ({ value: per, label: perNames[per] }))} onChange={(per) => choose({ per })} />
        </label>
        <fieldset className="flex items-center gap-2">
          <legend className="float-left mr-1">Count</legend>
          {wordCounts.map((count) => (
            <api.Radio key={count} name="words-count" checked={choices.count === count} onChange={() => choose({ count })} className="gap-1.5">
              {countNames[count]}
            </api.Radio>
          ))}
        </fieldset>
        <fieldset className="flex items-center gap-2">
          <legend className="float-left mr-1">From</legend>
          {wordSources.map((source) => (
            <api.Radio key={source} name="words-source" checked={choices.source === source} onChange={() => choose({ source })} className="gap-1.5">
              {sourceNames[source]}
            </api.Radio>
          ))}
        </fieldset>
      </div>
      {fill?.filling === true ? <api.Wait text={`Counting: ${whole(fill.done)} of ${whole(fill.total)} Sessions`} delay={0} /> : null}
      {sums === null || sums.problem === null ? null : (
        <p role="alert" className="text-red">
          {sums.problem}
        </p>
      )}
      <dl aria-label={`${countNames[choices.count]} of the range`} className="flex flex-wrap gap-6">
        {(['you', 'claude', 'all'] as const).map((who) => (
          <div key={who} className="flex flex-col">
            <dt className="text-muted">{sourceNames[who]}</dt>
            <dd className="text-2xl tabular-nums">{sums === null ? '…' : whole(who === 'all' ? totals.you + totals.claude : totals[who])}</dd>
          </div>
        ))}
      </dl>
      <div className="relative flex flex-col gap-1" onMouseLeave={() => setHover(null)}>
        <div data-testid="words-chart" className={`grid h-48 items-end border-b border-line2 ${loading ? 'opacity-40' : ''}`} style={{ gridTemplateColumns: `repeat(${Math.max(1, columns.length)}, minmax(0, 1fr))` }}>
          {columns.map((column, index) => (
            <div key={column.start} className={`flex h-full items-end justify-center ${hover === index ? 'bg-hover' : ''}`} onMouseEnter={() => setHover(index)}>
              {column.total > 0 ? (
                <div data-testid="words-bar" aria-label={`${fullLabel(column.start, choices.per)}: ${whole(column.total)} ${unit}`} className="flex w-4/5 max-w-16 flex-col-reverse gap-px" style={{ height: `${(column.total / highest) * 100}%` }}>
                  {shown
                    .filter((who) => column.parts[who] > 0)
                    .map((who) => (
                      <div key={who} className="last:rounded-t-sm" style={{ flexGrow: column.parts[who], backgroundColor: colors[who] }} />
                    ))}
                </div>
              ) : null}
            </div>
          ))}
        </div>
        {loading && fill?.filling !== true ? (
          <div className="pointer-events-none absolute inset-x-0 top-0 grid h-48 place-items-center">
            <api.Wait text="Counting the words…" />
          </div>
        ) : null}
        <div ref={axisRef} className="relative h-4 text-xs text-faint" aria-hidden="true">
          <span ref={measureRef} className="invisible absolute whitespace-nowrap">
            {longest}
          </span>
          {ticks.map((tick) => (
            <span key={tick.index} className="absolute top-0 whitespace-nowrap" style={{ left: `${(tick.left / axis.width) * 100}%` }}>
              {labels[tick.index]}
            </span>
          ))}
        </div>
        {hovered === undefined || hover === null ? null : (
          <div
            role="tooltip"
            className="pointer-events-none absolute top-0 z-20 flex flex-col gap-0.5 rounded-[3px] border border-line2 bg-raised px-2 py-1 text-xs whitespace-nowrap shadow-(--shadow-float)"
            style={{ left: `${((hover + 0.5) / columns.length) * 100}%`, transform: `translateX(${tipShift((hover + 0.5) / columns.length)})` }}
          >
            <span>{fullLabel(hovered.start, choices.per)}</span>
            {shown.map((who) => (
              <span key={who} className="flex items-center gap-1 text-muted">
                <span className="inline-block size-2 rounded-full" style={{ backgroundColor: colors[who] }} />
                {sourceNames[who]}: {whole(hovered.parts[who])} {unit}
              </span>
            ))}
            {shown.length > 1 ? (
              <span>
                All: {whole(hovered.total)} {unit}
              </span>
            ) : null}
          </div>
        )}
      </div>
      <ul aria-label="Legend" className="flex flex-wrap gap-3">
        {shown.map((who) => (
          <li key={who} className="flex items-center gap-1 text-muted">
            <span className="inline-block size-2 rounded-full" style={{ backgroundColor: colors[who] }} />
            {sourceNames[who]}
          </li>
        ))}
      </ul>
    </section>
  );
}
