import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { defineUi, sortRows, type PageProps, type SortValue } from '@harness/extension-api';
import { fullLabel, needsYear, slotsOf, tickLabel, ticksOf } from './axis.ts';
import { Heatmap, tipShift } from './heatmap.tsx';
import { WordsBlock } from './words.tsx';
import { Choices, defaultChoices, modelColorCount, pers, ranges, shared, stacks, type Limit, type Stats, type Summary, type Sums } from './shared.ts';

const chartColorCount = 8;
const tokenTypes = ['input', 'output', 'cache-reads', 'cache-writes', 'web-searches'];
const fixedOrders: Partial<Record<Choices['stackBy'], readonly string[]>> = { 'token-type': tokenTypes, origin: ['app', 'cli', 'rider', 'harness', 'unknown'], subagent: ['main', 'subagents'] };

const modelVariable = (rank: number): string => (rank < modelColorCount - 1 ? `--model-${rank + 1}` : '--model-other');
const modelColor = (rank: number, custom: readonly (string | null)[]): string => custom[Math.min(rank, modelColorCount - 1)] ?? `var(${modelVariable(rank)})`;

const rangeNames: Record<(typeof ranges)[number], string> = { today: 'Today', '7d': '7 days', '30d': '30 days', month: 'This month', year: 'This year', all: 'All time', custom: 'Custom' };
const perNames: Record<(typeof pers)[number], string> = { day: 'Day', week: 'Week', month: 'Month', year: 'Year' };
const stackNames: Record<(typeof stacks)[number], string> = { model: 'Model', 'model-effort': 'Model and effort', project: 'Project', origin: 'Origin', 'token-type': 'Token type', subagent: 'Main Session and Subagents' };

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const cost = (value: number): string => `$${value.toFixed(2)}`;
const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const amount = (value: number, measure: Choices['measure']): string => (measure === 'cost' ? cost(value) : compact.format(value));

function startOfDay(time: number): number {
  const date = new Date(time);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function rangeOf(choices: Choices, now: number): { from: number; to: number } {
  const today = startOfDay(now);
  const tomorrow = new Date(new Date(today).setDate(new Date(today).getDate() + 1)).getTime();
  const date = new Date(today);
  if (choices.range === 'today') return { from: today, to: tomorrow };
  if (choices.range === '7d') return { from: new Date(date.setDate(date.getDate() - 6)).getTime(), to: tomorrow };
  if (choices.range === '30d') return { from: new Date(date.setDate(date.getDate() - 29)).getTime(), to: tomorrow };
  if (choices.range === 'month') return { from: new Date(date.getFullYear(), date.getMonth(), 1).getTime(), to: tomorrow };
  if (choices.range === 'year') return { from: new Date(date.getFullYear(), 0, 1).getTime(), to: tomorrow };
  if (choices.range === 'all') return { from: 0, to: tomorrow };
  const last = new Date(choices.to ?? today);
  return { from: choices.from ?? today, to: new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1).getTime() };
}

const rangeName = (choices: Choices): string => (choices.range === 'custom' ? `${new Date(choices.from ?? Date.now()).toLocaleDateString()} to ${new Date(choices.to ?? Date.now()).toLocaleDateString()}` : rangeNames[choices.range]);

const dateValue = (time: number | null): string => {
  if (time === null) return '';
  const date = new Date(time);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

const originNames: Record<string, string> = { app: 'App', cli: 'CLI', harness: 'Harness', unknown: 'Unknown' };
const percent = (share: number): string => `${Math.round(share * 100)}%`;
const counted = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

function duration(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  const hours = Math.floor(minutes / 60);
  return hours === 0 ? `${minutes}m` : `${hours}h ${minutes % 60}m`;
}

const bar = (value: number): string => {
  const full = Math.min(10, Math.max(0, Math.round(value / 10)));
  return '█'.repeat(full) + '░'.repeat(10 - full);
};

function LimitCard({ limit, asOfHover = false }: { limit: Limit; asOfHover?: boolean }) {
  return (
    <div role="group" aria-label={limit.name} title={asOfHover ? `As of ${new Date(limit.asOf).toLocaleString()}` : undefined} className="flex min-w-56 flex-col gap-1 rounded border border-line2 p-3">
      <p className="text-muted">{limit.name}</p>
      <p className="text-2xl">{limit.applies === false ? 'None' : `${Math.round(limit.percent)}%`}</p>
      {limit.applies === false ? <p className="text-muted">No limit applies now</p> : null}
      {limit.resetsAt === null ? null : <p className="text-muted">Resets {new Date(limit.resetsAt).toLocaleString()}</p>}
      {asOfHover ? null : <p className="text-faint">As of {new Date(limit.asOf).toLocaleString()}</p>}
      {limit.applies !== false && limit.percent >= 100 ? (
        <p className="text-acc">Limit reached</p>
      ) : limit.forecast === null ? null : limit.forecast.reachesAt === null ? (
        <p className="text-muted">Forecast: {Math.round(limit.forecast.percentAtReset)}% at the reset</p>
      ) : limit.forecast.reachesAt > Date.now() ? (
        <p className="text-acc">Reaches the limit at {new Date(limit.forecast.reachesAt).toLocaleString()}</p>
      ) : null}
    </div>
  );
}

const timeOfDate = (value: string): number | null => (value === '' ? null : new Date(`${value}T00:00:00`).getTime());

function useLoaded<T>(value: T | undefined, round: number): T | undefined {
  const [held, setHeld] = useState<{ round: number; value: T } | null>(null);
  if (value !== undefined && held?.round !== round) {
    setHeld({ round, value });
    return value;
  }
  return held?.value;
}

const effortOrder = ['max', 'xhigh', 'high', 'medium', 'low'];
const effortShades = [
  [1, 255],
  [0.55, 255],
  [0.65, 0],
  [0.3, 255],
  [0.4, 0],
] as const;

function shadeOf(color: string, share: number, toward: number): string {
  const hex = color.startsWith('var(') ? getComputedStyle(document.documentElement).getPropertyValue(color.slice(4, -1)).trim() : color;
  if (share === 1 || !/^#[0-9a-f]{6}$/i.test(hex)) return color;
  const parts = [1, 3, 5].map((at) => Math.round(parseInt(hex.slice(at, at + 2), 16) * share + toward * (1 - share)));
  return `#${parts.map((part) => part.toString(16).padStart(2, '0')).join('')}`;
}

function seriesOfEffort(name: string): { model: string; effort: string | null } {
  const at = name.indexOf(' · ');
  return at < 0 ? { model: name, effort: null } : { model: name.slice(0, at), effort: name.slice(at + 3) };
}

function effortRank(name: string): number {
  const { effort } = seriesOfEffort(name);
  if (effort === null) return effortOrder.length + 1;
  return effortOrder.includes(effort) ? effortOrder.indexOf(effort) : effortOrder.length;
}

export default defineUi(shared, (api) => {
  function Limits({ read }: { read: Limit[] | undefined }) {
    const limits = read ?? [];
    return (
      <section aria-label="Limits" className="pane flex flex-col gap-3 p-4">
        <h2 className="type-module-title">Limits</h2>
        {read === undefined ? <api.Wait text="Reading the Limit readings…" /> : limits.length === 0 ? <p className="text-muted">No Limit reading yet.</p> : null}
        <div className="flex flex-wrap gap-3">
          {limits.map((limit) => (
            <LimitCard key={limit.limit} limit={limit} />
          ))}
        </div>
      </section>
    );
  }

  function Graph({ choices, range, sums, ranks, loading, partialBefore, choose }: { choices: Choices; range: { from: number; to: number }; sums: Sums | null; ranks: { models: string[]; projects: string[] } | undefined; loading: boolean; partialBefore: number | null; choose(change: Partial<Choices>): void }) {
    const custom = api.useSetting('modelColors') ?? [];
    const buckets = sums?.buckets ?? [];
    const byEffort = choices.stackBy === 'model-effort';
    const byModel = choices.stackBy === 'model' || byEffort;
    const keyOf = (name: string): string => (byEffort ? seriesOfEffort(name).model : name);
    const order = byModel ? (ranks?.models ?? []) : choices.stackBy === 'project' ? (ranks?.projects ?? []) : (fixedOrders[choices.stackBy] ?? []);
    const extra = [...new Set(buckets.map((bucket) => keyOf(bucket.stack)))].filter((name) => !order.includes(name)).sort((a, b) => a.localeCompare(b));
    const rankOf = (name: string): number => (order.includes(keyOf(name)) ? order.indexOf(keyOf(name)) : order.length + extra.indexOf(keyOf(name)));
    const named = (byModel ? modelColorCount : chartColorCount) - 1;
    const names = [...new Set(buckets.map((bucket) => bucket.stack))].sort((a, b) => rankOf(a) - rankOf(b) || (byEffort ? effortRank(a) - effortRank(b) || a.localeCompare(b) : 0));
    const shown = names.some((name) => rankOf(name) >= named) ? [...names.filter((name) => rankOf(name) < named), 'Other'] : names;
    const seriesOf = (stack: string): string => (shown.includes(stack) ? stack : 'Other');
    const colorOf = (name: string): string => {
      const rank = name === 'Other' ? named : rankOf(name);
      if (!byModel) return `var(--chart-${rank + 1})`;
      const step = name === 'Other' ? 0 : shown.filter((other) => other !== 'Other' && rankOf(other) === rank).indexOf(name);
      const [share, toward] = effortShades[Math.min(Math.max(0, step), effortShades.length - 1)] ?? [1, 255];
      return shadeOf(modelColor(rank, custom), share, toward);
    };
    const valueOf = (item: { tokens: number; cost: number }): number => (choices.measure === 'cost' ? item.cost : item.tokens);
    const slots = slotsOf([...new Set(buckets.map((bucket) => bucket.start))], range, choices.per);
    const columns = slots.map((start) => {
      const parts = new Map<string, number>();
      for (const bucket of buckets) if (bucket.start === start) parts.set(seriesOf(bucket.stack), (parts.get(seriesOf(bucket.stack)) ?? 0) + valueOf(bucket));
      return { start, parts, total: [...parts.values()].reduce((sum, value) => sum + value, 0) };
    });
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
    const partial = partialBefore !== null && columns.some((column) => column.total > 0 && column.start < partialBefore);
    const [hover, setHover] = useState<number | null>(null);
    const hovered = hover === null ? undefined : columns[hover];
    return (
      <section aria-label="Usage and Cost" className="pane flex flex-col gap-3 p-4">
        <h2 className="type-module-title">Usage and Cost{choices.measure === 'cost' ? ' (at API prices)' : ''}</h2>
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
          <label className="flex items-center gap-1">
            Stack by
            <api.Select label="Stack by" value={choices.stackBy} options={stacks.map((stack) => ({ value: stack, label: stackNames[stack] }))} onChange={(stackBy) => choose({ stackBy })} />
          </label>
          <fieldset className="flex items-center gap-2">
            <legend className="sr-only">Tokens or Cost</legend>
            {(['tokens', 'cost'] as const).map((measure) => (
              <api.Radio key={measure} name="stats-measure" checked={choices.measure === measure} onChange={() => choose({ measure })} className="gap-1.5">
                {measure === 'tokens' ? 'Tokens' : 'Cost'}
              </api.Radio>
            ))}
          </fieldset>
        </div>
        {partialBefore === null ? null : <p className="text-faint">CLI data before {new Date(partialBefore).toLocaleDateString()} is partial: Claude Code deleted those transcripts.</p>}
        {sums !== null && sums.noPrice.length > 0 && choices.measure === 'cost' ? <p className="text-faint">No price: {sums.noPrice.join(', ')}</p> : null}
        <div className="relative flex flex-col gap-1" onMouseLeave={() => setHover(null)}>
          <div data-testid="chart" className={`grid h-48 items-end border-b border-line2 ${loading ? 'opacity-40' : ''}`} style={{ gridTemplateColumns: `repeat(${Math.max(1, columns.length)}, minmax(0, 1fr))` }}>
            {columns.map((column, index) => (
              <div key={column.start} data-testid="slot" className={`flex h-full items-end justify-center ${hover === index ? 'bg-hover' : ''}`} onMouseEnter={() => setHover(index)}>
                {column.total > 0 ? (
                  <div
                    data-testid="bar"
                    data-partial={String(partialBefore !== null && column.start < partialBefore)}
                    aria-label={`${fullLabel(column.start, choices.per)}: ${amount(column.total, choices.measure)}`}
                    className={`flex w-4/5 max-w-16 flex-col-reverse gap-px ${partialBefore !== null && column.start < partialBefore ? 'opacity-50' : ''}`}
                    style={{ height: `${(column.total / highest) * 100}%` }}
                  >
                    {shown
                      .filter((name) => (column.parts.get(name) ?? 0) > 0)
                      .map((name) => (
                        <div key={name} className="last:rounded-t-sm" style={{ flexGrow: column.parts.get(name) ?? 0, backgroundColor: colorOf(name) }} />
                      ))}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
          {loading ? (
            <div className="pointer-events-none absolute inset-x-0 top-0 grid h-48 place-items-center">
              <api.Wait text="Reading the usage…" />
            </div>
          ) : null}
          <div ref={axisRef} data-testid="axis" className="relative h-4 text-xs text-faint" aria-hidden="true">
            <span ref={measureRef} className="invisible absolute whitespace-nowrap">
              {longest}
            </span>
            {ticks.map((tick) => (
              <span key={tick.index} data-testid="tick" className="absolute top-0 whitespace-nowrap" style={{ left: `${(tick.left / axis.width) * 100}%` }}>
                {labels[tick.index]}
              </span>
            ))}
          </div>
          {hovered === undefined || hover === null ? null : (
            <div
              role="tooltip"
              data-testid="bar-tip"
              className="pointer-events-none absolute top-0 z-20 flex flex-col gap-0.5 rounded-[3px] border border-line2 bg-raised px-2 py-1 text-xs whitespace-nowrap shadow-(--shadow-float)"
              style={{ left: `${((hover + 0.5) / columns.length) * 100}%`, transform: `translateX(${tipShift((hover + 0.5) / columns.length)})` }}
            >
              <span>{fullLabel(hovered.start, choices.per)}</span>
              {shown
                .filter((name) => (hovered.parts.get(name) ?? 0) > 0)
                .map((name) => (
                  <span key={name} className="flex items-center gap-1 text-muted">
                    <span className="inline-block size-2 rounded-full" style={{ backgroundColor: colorOf(name) }} />
                    {name}: {amount(hovered.parts.get(name) ?? 0, choices.measure)}
                  </span>
                ))}
              <span>Total: {amount(hovered.total, choices.measure)}</span>
            </div>
          )}
        </div>
        <div className="flex items-start gap-3">
          <ul aria-label="Legend" className="flex flex-1 flex-wrap gap-3">
            {shown.map((name) => (
              <li key={name} className="flex items-center gap-1 text-muted">
                <span data-testid="swatch" className="inline-block size-2 rounded-full" style={{ backgroundColor: colorOf(name) }} />
                {name}
              </li>
            ))}
          </ul>
          {partial && shown[0] !== undefined ? (
            <p data-testid="partial-key" className="flex shrink-0 items-center gap-1 text-faint">
              <span className="inline-block h-2.5 w-2 rounded-t-sm opacity-50" style={{ backgroundColor: colorOf(shown[0]) }} />
              Dim bar: partial CLI data
            </p>
          ) : null}
        </div>
      </section>
    );
  }

  type Column<T> = { id: string; name: string; value(row: T): SortValue; cell?(row: T): ReactNode; first?: 'asc' | 'desc'; className?: string };

  function SortedTable<T>({ list, label, rows, columns, keyOf }: { list: string; label: string; rows: readonly T[]; columns: readonly Column<T>[]; keyOf(row: T): string }) {
    const sort = api.useListSort(list);
    if (rows.length === 0) return <p className="text-faint">No data</p>;
    const sorted = sortRows(rows, sort, Object.fromEntries(columns.map((column) => [column.id, column.value])));
    return (
      <table aria-label={label} className="w-full text-left">
        <thead className="text-muted">
          <tr>
            {columns.map((column) => (
              <api.SortHeader key={column.id} list={list} column={column.id} first={column.first ?? 'desc'} className="pr-3 font-normal">
                {column.name}
              </api.SortHeader>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((row) => (
            <tr key={keyOf(row)}>
              {columns.map((column) => (
                <td key={column.id} className={`pr-3 align-top ${column.first === 'asc' ? '[overflow-wrap:anywhere]' : 'whitespace-nowrap'} ${column.className ?? ''}`}>
                  {column.cell?.(row) ?? column.value(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    );
  }

  const amountColumns = <T extends { tokens: number; cost: number; last: number }>(): Column<T>[] => [
    { id: 'tokens', name: 'Tokens', value: (row) => row.tokens, cell: (row) => compact.format(row.tokens) },
    { id: 'cost', name: 'Cost', value: (row) => row.cost, cell: (row) => cost(row.cost) },
    { id: 'last', name: 'Last used', value: (row) => row.last, cell: (row) => <span title={new Date(row.last).toLocaleString()}>{new Date(row.last).toLocaleDateString()}</span> },
  ];

  function Totals({ sums, loading, measure }: { sums: Sums | null; loading: boolean; measure: Choices['measure'] }) {
    type Project = Sums['projects'][number];
    type Session = Sums['sessions'][number];
    const sessionName = (row: Session): ReactNode =>
      row.deleted ? (
        <>
          <span>{row.name ?? row.sessionId}</span> <span className="text-faint">deleted</span>
        </>
      ) : (
        <button type="button" className="text-left hover:text-acc" onClick={() => api.openSession(row.sessionId)}>
          {row.name ?? row.sessionId}
        </button>
      );
    return (
      <section aria-label="Totals" className="pane flex flex-col gap-3 p-4">
        <h2 className="type-module-title">Totals{measure === 'cost' ? ' (at API prices)' : ''}</h2>
        {loading ? <api.Wait text="Reading the totals…" /> : null}
        {sums === null ? null : (
          <>
        <SortedTable
          list="stats.projects"
          label="Projects"
          rows={sums?.projects ?? []}
          keyOf={(row) => row.project ?? ''}
          columns={[{ id: 'name', name: 'Project', first: 'asc', value: (row) => row.project ?? 'No Project' }, ...amountColumns<Project>()]}
        />
        <SortedTable
          list="stats.sessions"
          label="Sessions"
          rows={sums?.sessions ?? []}
          keyOf={(row) => row.sessionId}
          columns={[
            { id: 'name', name: 'Session', first: 'asc', value: (row) => row.name ?? row.sessionId, cell: sessionName },
            { id: 'project', name: 'Project', first: 'asc', value: (row) => row.project, cell: (row) => row.project ?? '', className: 'text-muted' },
            ...amountColumns<Session>(),
          ]}
        />
          </>
        )}
      </section>
    );
  }

  function Group({ name, children }: { name: string; children: ReactNode }) {
    return (
      <div role="group" aria-label={name} className="flex flex-col gap-1 rounded border border-line2 p-3">
        <h3 className="text-muted">{name}</h3>
        {children}
      </div>
    );
  }

  function Rows({ rows }: { rows: [string, string][] }) {
    if (rows.length === 0) return <p className="text-faint">No data</p>;
    return (
      <ul>
        {rows.map(([name, value]) => (
          <li key={name} className="flex justify-between gap-3">
            <span className="truncate">{name}</span> <span className="text-muted">{value}</span>
          </li>
        ))}
      </ul>
    );
  }

  function OtherStats({ stats, loading }: { stats: Stats | null; loading: boolean }) {
    if (stats === null)
      return (
        <section aria-label="Other stats" className="pane flex flex-col gap-3 p-4">
          <h2 className="type-module-title">Other stats</h2>
          {loading ? <api.Wait text="Reading the stats…" /> : null}
        </section>
      );
    const origins = [...new Set([...Object.keys(stats.sessionsByOrigin), ...Object.keys(stats.promptsByOrigin)])];
    const { biggestDay, longestSession, costliestSession } = stats.records;
    return (
      <section aria-label="Other stats" className="pane flex flex-col gap-3 p-4">
        <h2 className="type-module-title">Other stats</h2>
        {loading ? <api.Wait text="Reading the stats…" /> : null}
        <div className="grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-3">
          <Group name="Sessions and Prompts">
            <SortedTable
              list="stats.origins"
              label="Sessions and Prompts per Origin"
              rows={origins}
              keyOf={(origin) => origin}
              columns={[
                { id: 'name', name: 'Origin', first: 'asc', value: (origin) => originNames[origin] ?? origin },
                { id: 'sessions', name: 'Sessions', value: (origin) => stats.sessionsByOrigin[origin] ?? 0 },
                { id: 'prompts', name: 'Prompts', value: (origin) => stats.promptsByOrigin[origin] ?? 0 },
              ]}
            />
          </Group>
          <Group name="Hours Claude worked">
            <p className="text-2xl">{duration(stats.workMs)}</p>
            {stats.peakHour === null ? null : <p className="text-muted">Peak hour {String(stats.peakHour).padStart(2, '0')}:00</p>}
          </Group>
          <Group name="Lines per Project">
            <SortedTable
              list="stats.lines"
              label="Lines per Project"
              rows={stats.linesByProject}
              keyOf={(row) => row.project ?? ''}
              columns={[
                { id: 'name', name: 'Project', first: 'asc', value: (row) => row.project ?? 'No Project' },
                { id: 'added', name: 'Added', value: (row) => row.added, cell: (row) => `+${row.added}` },
                { id: 'removed', name: 'Removed', value: (row) => row.removed, cell: (row) => `−${row.removed}` },
              ]}
            />
          </Group>
          <Group name="Models and effort">
            {stats.favoriteModel === null ? null : <p>Favorite model {stats.favoriteModel}</p>}
            <SortedTable
              list="stats.models"
              label="Share per model"
              rows={stats.models}
              keyOf={(row) => row.model}
              columns={[
                { id: 'name', name: 'Model', first: 'asc', value: (row) => row.model },
                { id: 'share', name: 'Share', value: (row) => row.share, cell: (row) => percent(row.share) },
              ]}
            />
            {stats.efforts.length === 0 ? null : (
              <SortedTable
                list="stats.efforts"
                label="Share per effort"
                rows={stats.efforts}
                keyOf={(row) => row.effort}
                columns={[
                  { id: 'name', name: 'Effort', first: 'asc', value: (row) => row.effort },
                  { id: 'share', name: 'Share', value: (row) => row.share, cell: (row) => percent(row.share) },
                ]}
              />
            )}
            {stats.models.length === 0 ? null : <p className="text-muted">Fast mode {percent(stats.fastShare)}</p>}
          </Group>
          <Group name="Cache and context">
            <p>{percent(stats.cacheShare)} of input tokens from the cache</p>
            <p>{compact.format(stats.averageContext)} average context</p>
          </Group>
          <Group name="Tools">
            <SortedTable
              list="stats.tools"
              label="Tool calls per tool"
              rows={stats.tools.slice(0, 10)}
              keyOf={(row) => row.name}
              columns={[
                { id: 'name', name: 'Tool', first: 'asc', value: (row) => row.name },
                { id: 'calls', name: 'Calls', value: (row) => row.calls },
              ]}
            />
            <p className="text-muted">{counted(stats.subagents, 'Subagent', 'Subagents')} started</p>
            <p className="text-muted">
              {counted(stats.webSearches, 'web search', 'web searches')}, {counted(stats.webFetches, 'web fetch', 'web fetches')}
            </p>
          </Group>
          <Group name="Compactions">
            <p>
              {stats.compactions.manual} manual, {stats.compactions.auto} auto
            </p>
          </Group>
          <Group name="API errors and Limit hits">
            <SortedTable
              list="stats.api-errors"
              label="API errors"
              rows={stats.apiErrors}
              keyOf={(row) => row.error}
              columns={[
                { id: 'name', name: 'Error', first: 'asc', value: (row) => row.error },
                { id: 'count', name: 'Count', value: (row) => row.count },
              ]}
            />
            <p className="text-muted">{counted(stats.limitHits, 'Limit hit', 'Limit hits')}</p>
          </Group>
          <Group name="Records">
            <Rows
              rows={[
                ['Biggest day', biggestDay === null ? 'No data' : `${new Date(biggestDay.day).toLocaleDateString()}, ${compact.format(biggestDay.tokens)} tokens`],
                ['Longest Session', longestSession === null ? 'No data' : `${longestSession.name ?? longestSession.sessionId}, ${duration(longestSession.workMs)}`],
                ['Costliest Session', costliestSession === null ? 'No data' : `${costliestSession.name ?? costliestSession.sessionId}, ${cost(costliestSession.cost)}`],
              ]}
            />
          </Group>
          <Group name="Limit history">
            <SortedTable
              list="stats.limit-history"
              label="Limit history"
              rows={stats.limitHistory}
              keyOf={(row) => `${row.limit} ${row.end}`}
              columns={[
                { id: 'name', name: 'Limit', first: 'asc', value: (row) => row.name },
                { id: 'end', name: 'End', value: (row) => row.end, cell: (row) => new Date(row.end).toLocaleString() },
                { id: 'percent', name: 'Highest', value: (row) => row.percent, cell: (row) => `${Math.round(row.percent)}%` },
              ]}
            />
          </Group>
          <Group name="Plan value">
            <PlanValue refresh={stats} />
          </Group>
        </div>
      </section>
    );
  }

  function StatsPage({ state, setState }: PageProps) {
    const [load, setLoad] = useState(() => ({ round: 0, at: Date.now() }));
    const refresh = (): void => setLoad((before) => ({ round: before.round + 1, at: Date.now() }));
    const fill = api.useData('fill');
    const loadedFill = useLoaded(fill, load.round);
    const limits = useLoaded(api.useData('limits'), load.round);
    const ranks = useLoaded(api.useData('ranks'), load.round);
    const summary = useLoaded(api.useData('summary'), load.round);
    const filling = fill?.filling === true;
    const wasFilling = useRef(filling);
    useEffect(() => {
      if (wasFilling.current && !filling) refresh();
      wasFilling.current = filling;
    }, [filling]);
    const last = api.useData('lastChoices');
    const fromState = Choices.safeParse(state);
    const choices = fromState.success ? fromState.data : (last ?? defaultChoices);
    const [sums, setSums] = useState<Sums | null>(null);
    const [stats, setStats] = useState<Stats | null>(null);
    const { from, to } = rangeOf(choices, Date.now());
    const sumsKey = JSON.stringify([from, to, choices.per, choices.stackBy, load.round]);
    const statsKey = JSON.stringify([from, to, load.round]);
    const [sumsAt, setSumsAt] = useState<string | null>(null);
    const [statsAt, setStatsAt] = useState<string | null>(null);
    const [problem, setProblem] = useState<string | null>(null);

    useEffect(() => {
      let current = true;
      setProblem(null);
      api.call('sums', { from, to, per: choices.per, stackBy: choices.stackBy }).then(
        (result) => {
          if (!current) return;
          setSums(result);
          setSumsAt(sumsKey);
        },
        (error: unknown) => {
          if (!current) return;
          setProblem(`The usage could not be read: ${messageOf(error)}`);
          setSumsAt(sumsKey);
        },
      );
      return () => {
        current = false;
      };
    }, [from, to, choices.per, choices.stackBy, load.round]);

    useEffect(() => {
      let current = true;
      setProblem(null);
      api.call('stats', { from, to }).then(
        (result) => {
          if (!current) return;
          setStats(result);
          setStatsAt(statsKey);
        },
        (error: unknown) => {
          if (!current) return;
          setProblem(`The stats could not be read: ${messageOf(error)}`);
          setStatsAt(statsKey);
        },
      );
      return () => {
        current = false;
      };
    }, [from, to, load.round]);

    function choose(change: Partial<Choices>): void {
      const next = { ...choices, ...change };
      setState(next);
      void api.call('remember', next);
    }

    return (
      <div className="flex flex-col gap-4 overflow-y-auto p-6 *:shrink-0">
        <div className="flex items-center gap-3">
          <h1 className="text-xl">Stats</h1>
          <span className="ml-auto text-faint">Loaded {new Date(load.at).toLocaleTimeString()}</span>
          <button type="button" className="btn btn-secondary" onClick={refresh}>
            Refresh
          </button>
        </div>
        <p className="text-muted">Usage and Cost come from the transcripts on this PC. The Limits count all Claude use: claude.ai, the phone app, and other PCs.</p>
        {problem !== null && (
          <p role="alert" className="text-red">
            {problem}
          </p>
        )}
        {fill?.filling === true ? <api.Wait text={`The usage record fills: ${fill.done} of ${fill.total} Sessions`} delay={0} /> : null}
        <Limits read={limits} />
        <section aria-label="Activity" className="pane flex flex-col gap-3 p-4">
          <h2 className="type-module-title">Activity</h2>
          <Activity summary={summary} />
          {stats === null ? null : (
            <p className="text-muted">
              Current streak {counted(stats.streaks.current, 'day', 'days')} · Longest streak {counted(stats.streaks.longest, 'day', 'days')} · {counted(stats.streaks.activeDays, 'active day', 'active days')}
            </p>
          )}
        </section>
        <Graph choices={choices} range={{ from, to }} sums={sums} ranks={ranks} loading={sumsAt !== sumsKey} partialBefore={loadedFill?.partialBefore ?? null} choose={choose} />
        <Totals sums={sums} loading={sumsAt !== sumsKey} measure={choices.measure} />
        <WordsBlock words={stats?.words ?? null} loading={statsAt !== statsKey} range={rangeName(choices)} fill={fill} Wait={api.Wait} />
        <OtherStats stats={stats} loading={statsAt !== statsKey} />
        <button type="button" className="btn btn-secondary self-start" onClick={() => void api.runCommand('storage.open')}>
          Storage page
        </button>
      </div>
    );
  }

  function PlanValue({ refresh }: { refresh: unknown }) {
    const fee = api.useSetting('monthlyPlanFee');
    const [monthCost, setMonthCost] = useState<number | null>(null);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
      const now = new Date();
      let current = true;
      api.call('sums', { from: new Date(now.getFullYear(), now.getMonth(), 1).getTime(), to: new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime(), per: 'month', stackBy: 'model' }).then(
        (result) => {
          if (current) setMonthCost(result.buckets.reduce((sum, bucket) => sum + bucket.cost, 0));
        },
        () => {
          if (current) setFailed(true);
        },
      );
      return () => {
        current = false;
      };
    }, [refresh]);
    if (fee === undefined) {
      return (
        <>
          <p className="text-muted">Set the monthly plan fee to see the plan value.</p>
          <button type="button" className="btn btn-secondary self-start" onClick={() => api.openSettings(api.name)}>
            Set the monthly plan fee
          </button>
        </>
      );
    }
    return (
      <>
        {failed && monthCost === null ? <p role="alert" className="text-red">The cost of this month could not be read.</p> : monthCost === null ? <api.Wait text="Reading the cost of this month…" /> : <p className="text-2xl">{cost(monthCost)} this month at API prices</p>}
        <p className="text-muted">Plan fee {cost(fee)}</p>
      </>
    );
  }

  function StatsSettings() {
    const fee = api.useSetting('monthlyPlanFee');
    const [text, setText] = useState(fee === undefined ? '' : String(fee));
    function change(value: string): void {
      setText(value);
      const amount = Number(value);
      if (value === '') api.setSetting('monthlyPlanFee', undefined);
      else if (Number.isFinite(amount) && amount > 0) api.setSetting('monthlyPlanFee', amount);
    }
    return (
      <>
        <div className="flex items-center gap-3 py-1.5">
          <label htmlFor="stats-monthly-plan-fee" className="min-w-48">
            Monthly plan fee (USD)
          </label>
          <input id="stats-monthly-plan-fee" type="text" inputMode="decimal" className="field h-7 w-32" value={text} onChange={(event) => change(event.target.value)} />
          {fee !== undefined && (
            <button type="button" aria-label="Reset Monthly plan fee" className="btn btn-plain text-muted" onClick={() => change('')}>
              Reset
            </button>
          )}
        </div>
        <ModelColors />
      </>
    );
  }

  function ModelColors() {
    const colors = api.useSetting('modelColors') ?? [];
    const models = api.useData('ranks')?.models ?? [];
    function setColor(rank: number, color: string | null): void {
      const next = Array.from({ length: modelColorCount }, (_, index) => (index === rank ? color : (colors[index] ?? null)));
      while (next.length > 0 && next.at(-1) === null) next.pop();
      api.setSetting('modelColors', next.length === 0 ? undefined : next);
    }
    return (
      <fieldset className="flex flex-col gap-1 py-1.5">
        <legend className="pb-1">Model colors, by all-time use</legend>
        {Array.from({ length: modelColorCount }, (_, rank) => {
          const name = rank === modelColorCount - 1 ? 'Other models' : `Model ${rank + 1}`;
          return (
            <div key={rank} className="flex items-center gap-3">
              <label htmlFor={`stats-model-color-${rank}`} className="min-w-48">
                {name}
                {rank < modelColorCount - 1 && models[rank] !== undefined ? <span className="text-faint"> · {models[rank]}</span> : null}
              </label>
              <input
                id={`stats-model-color-${rank}`}
                type="color"
                aria-label={`Color of ${name}`}
                className="h-6 w-10 cursor-pointer bg-transparent"
                value={colors[rank] ?? getComputedStyle(document.documentElement).getPropertyValue(modelVariable(rank)).trim()}
                onChange={(event) => setColor(rank, event.target.value)}
              />
              {colors[rank] != null && (
                <button type="button" aria-label={`Reset color of ${name}`} className="btn btn-plain text-muted" onClick={() => setColor(rank, null)}>
                  Reset
                </button>
              )}
            </div>
          );
        })}
      </fieldset>
    );
  }

  function Activity({ summary }: { summary: Summary | undefined }) {
    const amount = (value: { tokens: number; cost: number }): string => `${compact.format(value.tokens)} tokens · ${cost(value.cost)}`;
    return (
      <>
        <div className="flex gap-6">
          <div role="group" aria-label="Today">
            <p className="text-muted">Today</p>
            {summary === undefined ? <api.Wait text="Reading the activity…" /> : <p>{amount(summary.today)}</p>}
          </div>
          <div role="group" aria-label="This week">
            <p className="text-muted">This week</p>
            {summary === undefined ? <api.Wait text="Reading the activity…" /> : <p>{amount(summary.week)}</p>}
          </div>
        </div>
        <Heatmap days={summary?.heatmap ?? []} now={Date.now()} />
      </>
    );
  }

  function Summary() {
    const read = api.useData('limits');
    const limits = read ?? [];
    const open = (): void => api.openPage(`${api.name}.main`);
    return (
      <div className="flex cursor-pointer flex-col gap-3" onClick={open}>
        {read === undefined ? <api.Wait text="Reading the Limit readings…" /> : null}
        <div className="flex flex-wrap gap-3">
          {limits.map((limit) => (
            <LimitCard key={limit.limit} limit={limit} asOfHover />
          ))}
        </div>
        <Activity summary={api.useData('summary')} />
        <button type="button" className="btn btn-plain self-start text-muted" onClick={(event) => (event.stopPropagation(), open())}>
          Open the Stats page
        </button>
      </div>
    );
  }

  async function sessionNotice({ sessionId }: { sessionId?: string }): Promise<void> {
    if (sessionId === undefined) return api.notice('This Tab has no Session yet, so it has no usage.');
    const slow = setTimeout(() => api.notice('Reading the usage of this Session…'), 300);
    const totals = await api.call('session', { sessionId }).finally(() => clearTimeout(slow));
    api.notice(
      [
        `Usage of this Session: ${compact.format(totals.total)} tokens (input ${compact.format(totals.input)}, output ${compact.format(totals.output)}, cache ${compact.format(totals.cached)})`,
        `Cost at API prices: ${cost(totals.cost)}`,
        `Work time: ${duration(totals.workMs)}`,
        `Lines: +${totals.linesAdded} −${totals.linesRemoved}`,
        ...totals.limits.map((limit) => `${limit.name}: ${limit.applies === false ? 'no limit applies now' : `${bar(limit.percent)} ${Math.round(limit.percent)}%`} (as of ${new Date(limit.asOf).toLocaleTimeString()})`),
      ].join('\n'),
    );
  }

  return {
    modules: [{ id: 'summary', place: 'new-session', title: 'Stats', component: Summary }],
    settings: { title: 'Stats', names: ['Monthly plan fee', 'Model colors'], component: StatsSettings },
    pages: [{ id: 'main', title: 'Stats', component: StatsPage, button: {} }],
    commands: [
      { name: 'open', title: 'Open the Stats page', run: () => api.openPage(`${api.name}.main`) },
      { name: 'page', title: 'Open the Stats page', slash: 'stats', run: () => api.openPage(`${api.name}.main`) },
      { name: 'usage', title: 'Show the usage of this Session', slash: 'usage', run: sessionNotice },
      { name: 'cost', title: 'Show the cost of this Session', slash: 'cost', run: sessionNotice },
    ],
  };
});
