import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { clock, colorsVersion, compareText, day as dayText, dayWithYear, defineUi, deviceChoice, fullTime, okAnswers, onColors, sortRows, stamp, type DeviceChoice, type PageProps, type SortValue } from '@harness/extension-api';
import { fullLabel, needsYear, slotsOf, tickLabel, ticksOf } from './axis.ts';
import { amount, compact, cost, counted, duration, modelTitle, originName, percent, projectNames, stackTitles, whenText, whole } from './format.ts';
import { Heatmap, tipShift } from './heatmap.tsx';
import { partsOf, useFrozen, useJoined } from './joined.ts';
import { mergeLimits, mergeRanks, mergeStats, mergeSummary, mergeSums, mergeWords, type HomeOf, type JoinedStats, type JoinedSums } from './merge.ts';
import { waitingLook, useLast, useLoaded, useRead, type Held } from './reads.ts';
import { WordsBlock } from './words.tsx';
import { customOf, dateValue, perNames, rangeNames, rangeOf, timeOfDate } from './range.ts';
import { Choices, defaultChoices, defaultWordChoices, modelColorCount, pers, ranges, shared, stacks, type Limit, type Summary } from './shared.ts';

const chartColorCount = 8;
const tokenTypes = ['input', 'output', 'cache-reads', 'cache-writes', 'web-searches'];
const fixedOrders: Partial<Record<Choices['stackBy'], readonly string[]>> = { 'token-type': tokenTypes, origin: ['app', 'cli', 'rider', 'harness', 'unknown'], subagent: ['main', 'subagents'] };

const modelVariable = (rank: number): string => (rank < modelColorCount - 1 ? `--model-${rank + 1}` : '--model-other');
const modelColor = (rank: number, custom: readonly (string | null)[]): string => custom[Math.min(rank, modelColorCount - 1)] ?? `var(${modelVariable(rank)})`;

const stackNames: Record<(typeof stacks)[number], string> = { model: 'Model', 'model-effort': 'Model and effort', project: 'Project', origin: 'Origin', 'token-type': 'Token type', subagent: 'Main Session and Subagents' };

const bar = (value: number): string => {
  const full = Math.min(10, Math.max(0, Math.round(value / 10)));
  return '█'.repeat(full) + '░'.repeat(10 - full);
};

const applies = (limit: Limit): boolean => limit.applies !== false;
const isWeekly = (limit: Limit): boolean => limit.limit.startsWith('seven_day');
const spans = [['Today', 'today'], ['This week', 'week'], ['This month', 'month'], ['This year', 'year'], ['Total', 'total']] as const;
const cardGrid = 'grid max-w-4xl grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-3';

function Forecast({ limit, now }: { limit: Limit; now: number }) {
  if (limit.percent >= 100) return <p className="text-red">Limit reached</p>;
  if (limit.forecast === null) return <p className="text-faint">No forecast yet</p>;
  const { percentAtReset, reachesAt } = limit.forecast;
  if (reachesAt === null) return <p className="text-muted">Forecast: {Math.round(percentAtReset)}% at the reset</p>;
  return reachesAt > now ? <p className="text-acc">Reaches the limit {whenText(reachesAt, now)}</p> : <p className="text-faint">No forecast yet</p>;
}

function LimitCard({ limit, asOfHover, now }: { limit: Limit; asOfHover: boolean; now: number }) {
  return (
    <div role="group" aria-label={limit.name} title={`As of ${fullTime(limit.asOf)}`} className="flex min-w-0 flex-col gap-1 rounded border border-line2 p-3">
      <p className="text-muted">{limit.name}</p>
      <p className="text-2xl">{Math.round(limit.percent)}%</p>
      <p className={limit.resetsAt === null ? 'text-faint' : 'text-muted'}>{limit.resetsAt === null ? 'No reset time' : `Resets ${whenText(limit.resetsAt, now)}`}</p>
      <Forecast limit={limit} now={now} />
      {asOfHover ? null : <p className="text-faint">As of {stamp(limit.asOf, now)}</p>}
    </div>
  );
}

function EmptyCard({ lines }: { lines: number }) {
  return (
    <div aria-hidden="true" className="flex min-w-0 flex-col gap-1 rounded border border-line2 p-3">
      <p>&nbsp;</p>
      <p className="text-2xl">&nbsp;</p>
      {Array.from({ length: lines }, (_, line) => (
        <p key={line}>&nbsp;</p>
      ))}
    </div>
  );
}

function LimitCards({ limits, wait, asOfHover = false }: { limits: Limit[] | undefined; wait: ReactNode; asOfHover?: boolean }) {
  if (limits === undefined)
    return (
      <div className="relative flex flex-col gap-3">
        <div className={cardGrid}>
          <EmptyCard lines={asOfHover ? 2 : 3} />
          <EmptyCard lines={asOfHover ? 2 : 3} />
        </div>
        <p aria-hidden="true">&nbsp;</p>
        <div className="absolute top-3 left-3">{wait}</div>
      </div>
    );
  if (limits.length === 0) return <p className="text-muted">No Limit reading yet.</p>;
  const now = Date.now();
  const shown = limits.filter(applies);
  const rows = [shown.filter(isWeekly), shown.filter((limit) => !isWeekly(limit))].filter((row) => row.length > 0);
  return (
    <div className="flex flex-col gap-3">
      {rows.map((row) => (
        <div key={row[0]?.limit} className={cardGrid}>
          {row.map((limit) => (
            <LimitCard key={limit.limit} limit={limit} asOfHover={asOfHover} now={now} />
          ))}
        </div>
      ))}
      {limits
        .filter((limit) => !applies(limit))
        .map((limit) => (
          <p key={limit.limit} title={`As of ${fullTime(limit.asOf)}`} className="text-faint">
            {limit.name}: no limit applies now
          </p>
        ))}
    </div>
  );
}

type Drawn = { from: number; to: number; per: Choices['per']; stackBy: Choices['stackBy'] };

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
  const held: Held = new Map();

  function Limits({ read }: { read: Limit[] | undefined }) {
    return (
      <section aria-label="Limits" className="pane flex flex-col gap-3 p-4">
        <h2 className="type-module-title">Limits</h2>
        <LimitCards limits={read} wait={<api.Wait text="Reading the Limit readings…" />} />
      </section>
    );
  }

  function Graph({ known, choices, range, drawn, also, sums, ranks, loading, partialBefore, partialPeers, choose }: { known: boolean; choices: Choices; range: { from: number; to: number }; drawn: Drawn; also: number[]; sums: JoinedSums | null; ranks: { models: string[]; projects: string[] } | undefined; loading: boolean; partialBefore: number | null; partialPeers: ReadonlyArray<{ name: string; before: number }>; choose(change: Partial<Choices>): void }) {
    const custom = api.useSetting('modelColors') ?? [];
    useSyncExternalStore(onColors, colorsVersion);
    const buckets = sums?.buckets ?? [];
    const { per, stackBy } = drawn;
    const byEffort = stackBy === 'model-effort';
    const byModel = stackBy === 'model' || byEffort;
    const keyOf = (name: string): string => (byEffort ? seriesOfEffort(name).model : name);
    const order = byModel ? (ranks?.models ?? []) : stackBy === 'project' ? (ranks?.projects ?? []) : (fixedOrders[stackBy] ?? []);
    const extra = [...new Set(buckets.map((bucket) => keyOf(bucket.stack)))].filter((name) => !order.includes(name)).sort(compareText);
    const rankOf = (name: string): number => (order.includes(keyOf(name)) ? order.indexOf(keyOf(name)) : order.length + extra.indexOf(keyOf(name)));
    const named = (byModel ? modelColorCount : chartColorCount) - 1;
    const names = [...new Set(buckets.map((bucket) => bucket.stack))].sort((a, b) => rankOf(a) - rankOf(b) || (byEffort ? effortRank(a) - effortRank(b) || compareText(a, b) : 0));
    const shown = names.some((name) => rankOf(name) >= named) ? [...names.filter((name) => rankOf(name) < named), 'Other'] : names;
    const seriesOf = (stack: string): string => (shown.includes(stack) ? stack : 'Other');
    const colorOf = (name: string): string => {
      const rank = name === 'Other' ? named : rankOf(name);
      if (!byModel) return `var(--chart-${rank + 1})`;
      const step = name === 'Other' ? 0 : shown.filter((other) => other !== 'Other' && rankOf(other) === rank).indexOf(name);
      const [share, toward] = effortShades[Math.min(Math.max(0, step), effortShades.length - 1)] ?? [1, 255];
      return shadeOf(modelColor(rank, custom), share, toward);
    };
    const titleOf = stackTitles(stackBy, [...order, ...buckets.map((bucket) => bucket.stack)]);
    const valueOf = (item: { tokens: number; cost: number }): number => (choices.measure === 'cost' ? item.cost : item.tokens);
    const slots = slotsOf([...new Set(buckets.map((bucket) => bucket.start)), ...also], drawn, per);
    const columns = slots.map((start) => {
      const parts = new Map<string, number>();
      for (const bucket of buckets) if (bucket.start === start) parts.set(seriesOf(bucket.stack), (parts.get(seriesOf(bucket.stack)) ?? 0) + valueOf(bucket));
      return { start, parts, total: [...parts.values()].reduce((sum, value) => sum + value, 0) };
    });
    const highest = Math.max(1e-9, ...columns.map((column) => column.total));
    const withYear = needsYear(slots, Date.now());
    const labels = columns.map((column) => tickLabel(column.start, per, withYear));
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
    const ticks = ticksOf(columns.length, axis.width, axis.label, per);
    const partial = partialBefore !== null && columns.some((column) => column.total > 0 && column.start < partialBefore);
    const [hover, setHover] = useState<number | null>(null);
    const hovered = hover === null ? undefined : columns[hover];
    return (
      <section aria-label="Usage and Cost" className="pane flex flex-col gap-3 p-4">
        <h2 className="type-module-title">Usage and Cost{choices.measure === 'cost' ? ' (at API prices)' : ''}</h2>
        <div className={`flex flex-wrap items-center gap-3 ${known ? '' : 'invisible'}`}>
          <label className="flex items-center gap-1">
            Range
            <api.Select label="Range" value={choices.range} options={ranges.map((range) => ({ value: range, label: rangeNames[range] }))} onChange={(next) => choose(next === 'custom' ? customOf(range, buckets[0]?.start ?? null) : { range: next })} />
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
        {partialBefore === null || !partial ? null : <p className="text-faint">CLI data before {dayText(partialBefore)} is partial: Claude Code deleted those transcripts.</p>}
        {partialPeers
          .filter(({ before }) => columns.some((column) => column.start < before))
          .map(({ name, before }) => (
            <p key={name} className="text-faint">
              CLI data of {name} before {dayText(before)} is partial: Claude Code deleted those transcripts there.
            </p>
          ))}
        {sums !== null && sums.noPrice.length > 0 && choices.measure === 'cost' ? <p className="text-faint">No price: {sums.noPrice.map(modelTitle).join(', ')}</p> : null}
        <div className="relative flex flex-col gap-1" onMouseLeave={() => setHover(null)}>
          <div data-testid="chart" className={`grid h-48 items-end border-b border-line2 ${loading ? waitingLook : ''}`} style={{ gridTemplateColumns: `repeat(${Math.max(1, columns.length)}, minmax(0, 1fr))` }}>
            {columns.map((column, index) => (
              <div key={column.start} data-testid="slot" className={`flex h-full items-end justify-center ${hover === index ? 'bg-hover' : ''}`} onMouseEnter={() => setHover(index)}>
                {column.total > 0 ? (
                  <div
                    data-testid="bar"
                    data-partial={String(partialBefore !== null && column.start < partialBefore)}
                    aria-label={`${fullLabel(column.start, per)}: ${amount(column.total, choices.measure)}`}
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
          <div ref={axisRef} data-testid="axis" className={`relative h-4 text-xs text-faint ${known ? '' : 'invisible'}`} aria-hidden="true">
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
              <span>{fullLabel(hovered.start, per)}</span>
              {shown
                .filter((name) => (hovered.parts.get(name) ?? 0) > 0)
                .map((name) => (
                  <span key={name} className="flex items-center gap-1 text-muted">
                    <span className="inline-block size-2 rounded-full" style={{ backgroundColor: colorOf(name) }} />
                    {titleOf(name)}: {amount(hovered.parts.get(name) ?? 0, choices.measure)}
                  </span>
                ))}
              <span>{hovered.total > 0 ? `Total: ${amount(hovered.total, choices.measure)}` : 'No use'}</span>
            </div>
          )}
        </div>
        <div className="flex items-start gap-3">
          <ul aria-label="Legend" className="flex min-h-5 flex-1 flex-wrap gap-x-3 gap-y-1">
            {shown.map((name) => (
              <li key={name} title={stackBy === 'project' && name !== 'Other' ? name : undefined} className="flex items-center gap-1 text-muted">
                <span data-testid="swatch" className="inline-block size-2 rounded-full" style={{ backgroundColor: colorOf(name) }} />
                {titleOf(name)}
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

  type Column<T> = { id: string; name: string; value(row: T): SortValue; cell?(row: T): ReactNode; hover?(row: T): string; total?: ReactNode; first?: 'asc' | 'desc'; wide?: boolean; className?: string };

  function SortedTable<T>({ list, label, rows, columns, keyOf, most = 8 }: { list: string; label: string; rows: readonly T[]; columns: readonly Column<T>[]; keyOf(row: T): string; most?: number }) {
    const sort = api.useListSort(list);
    const [all, setAll] = useState(false);
    if (rows.length === 0) return <p className="text-faint">No data</p>;
    const sorted = sortRows(rows, sort, Object.fromEntries(columns.map((column) => [column.id, column.value])));
    const long = sorted.length > most + 1;
    const shown = all || !long ? sorted : sorted.slice(0, most);
    const place = (column: Column<T>, index: number): string => `py-0.5 ${index === 0 ? '' : 'pl-4'} ${column.first === 'asc' ? 'text-left' : 'text-right'}`;
    return (
      <div className="flex min-w-0 flex-col items-start gap-1">
        <table aria-label={label} className="w-full">
          <thead className="text-muted">
            <tr>
              {columns.map((column, index) => (
                <api.SortHeader key={column.id} list={list} column={column.id} first={column.first ?? 'desc'} className={`${place(column, index)} font-normal whitespace-nowrap`}>
                  {column.name}
                </api.SortHeader>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => (
              <tr key={keyOf(row)} className="hover:bg-hover">
                {columns.map((column, index) => (
                  <td key={column.id} title={column.hover?.(row)} className={`${place(column, index)} ${column.wide ? 'w-full max-w-0 truncate' : 'whitespace-nowrap'} ${column.first === 'asc' ? '' : 'tabular-nums'} ${column.className ?? ''}`}>
                    {column.cell?.(row) ?? column.value(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          {columns.some((column) => column.total !== undefined) ? (
            <tfoot>
              <tr className="border-t border-line2">
                {columns.map((column, index) => (
                  <td key={column.id} className={`${place(column, index)} whitespace-nowrap tabular-nums`}>
                    {column.total}
                  </td>
                ))}
              </tr>
            </tfoot>
          ) : null}
        </table>
        {long ? (
          <button type="button" className="btn btn-plain -ml-2 h-7 px-2 text-muted" onClick={() => setAll(!all)}>
            {all ? 'Show fewer' : `Show all ${whole(sorted.length)}`}
          </button>
        ) : null}
      </div>
    );
  }

  const amountColumns = <T extends { tokens: number; cost: number; last: number }>(totals: { tokens: ReactNode; cost: ReactNode } | null): Column<T>[] => [
    { id: 'tokens', name: 'Tokens', value: (row) => row.tokens, cell: (row) => compact.format(row.tokens), total: totals?.tokens },
    { id: 'cost', name: 'Cost', value: (row) => row.cost, cell: (row) => cost(row.cost), total: totals?.cost },
    { id: 'last', name: 'Last used', value: (row) => row.last, cell: (row) => dayText(row.last), hover: (row) => fullTime(row.last) },
  ];

  const mostTokens = <T extends { tokens: number }>(rows: readonly T[]): T[] => [...rows].sort((a, b) => b.tokens - a.tokens);

  function Totals({ sums, loading }: { sums: JoinedSums | null; loading: boolean }) {
    type Project = JoinedSums['projects'][number];
    type Session = JoinedSums['sessions'][number];
    const projects = sums?.projects ?? [];
    const nameOf = projectNames(projects.flatMap((row) => (row.project === null ? [] : [row.project])));
    const projectOf = (project: string | null): string => (project === null ? 'No Project' : nameOf(project));
    const sessionTitle = (row: Session): string => row.name ?? row.sessionId.slice(0, 8);
    const sessionName = (row: Session): ReactNode => (
      <>
        {row.device !== null && <api.DeviceIcon device={row.device} className="mr-1.5 align-[-1px]" />}
        {row.deleted ? (
          <>
            <span>{sessionTitle(row)}</span> <span className="text-faint">deleted</span>
          </>
        ) : (
          <button type="button" className="max-w-full truncate text-left align-bottom hover:text-acc" onClick={(event) => api.openSession(row.sessionId, { newTab: event.ctrlKey, device: row.device })}>
            {sessionTitle(row)}
          </button>
        )}
      </>
    );
    const totals = { tokens: compact.format(projects.reduce((sum, row) => sum + row.tokens, 0)), cost: cost(projects.reduce((sum, row) => sum + row.cost, 0)) };
    return (
      <section aria-label="Totals" className={`pane @container flex flex-col gap-3 p-4 ${sums === null && loading ? 'min-h-96' : ''}`}>
        <h2 className="type-module-title">Totals (Cost at API prices)</h2>
        {sums === null ? (
          loading ? <api.Wait text="Reading the totals…" /> : null
        ) : (
          <div className={`grid grid-cols-1 items-start gap-x-10 gap-y-5 @5xl:grid-cols-2 ${loading ? waitingLook : ''}`}>
            <SortedTable
              list="stats.projects"
              label="Projects"
              rows={mostTokens(projects)}
              keyOf={(row) => row.project ?? ''}
              most={10}
              columns={[{ id: 'name', name: 'Project', first: 'asc', wide: true, value: (row) => projectOf(row.project), hover: (row) => row.project ?? 'No Project', total: 'Total' }, ...amountColumns<Project>(totals)]}
            />
            <SortedTable
              list="stats.sessions"
              label="Sessions"
              rows={mostTokens(sums.sessions)}
              keyOf={(row) => `${row.device ?? ''} ${row.sessionId}`}
              most={11}
              columns={[
                { id: 'name', name: 'Session', first: 'asc', wide: true, value: sessionTitle, cell: sessionName, hover: sessionTitle },
                { id: 'project', name: 'Project', first: 'asc', value: (row) => (row.project === null ? null : projectOf(row.project)), cell: (row) => projectOf(row.project), hover: (row) => row.project ?? 'No Project', className: 'max-w-40 truncate text-muted' },
                ...amountColumns<Session>(null),
              ]}
            />
          </div>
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

  function Rows({ rows }: { rows: [string, ReactNode][] }) {
    return (
      <dl className="flex flex-col gap-1.5">
        {rows.map(([name, value]) => (
          <div key={name}>
            <dt className="text-xs text-faint">{name}</dt>
            <dd className="[overflow-wrap:anywhere]">{value}</dd>
          </div>
        ))}
      </dl>
    );
  }

  function OtherStats({ stats, loading, round, choice }: { stats: JoinedStats | null; loading: boolean; round: number; choice: DeviceChoice }) {
    const thisPc = api.useThisPc();
    if (stats === null)
      return (
        <section aria-label="Other stats" className="pane flex flex-col gap-3 p-4">
          <h2 className="type-module-title">Other stats</h2>
          {loading ? <api.Wait text="Reading the stats…" /> : null}
        </section>
      );
    const projectOf = projectNames(stats.linesByProject.flatMap((row) => (row.project === null ? [] : [row.project])));
    const origins = [...new Set([...Object.keys(stats.sessionsByOrigin), ...Object.keys(stats.promptsByOrigin)])];
    const { biggestDay, longestSession, costliestSession } = stats.records;
    const ofDevice = (item: { device: string | null }, text: string): ReactNode => (
      <>
        {item.device !== null && <api.DeviceIcon device={item.device} className="mr-1.5 align-[-1px]" />}
        {text}
      </>
    );
    const onePc = stats.onePc ? <p className="text-faint">On {thisPc} only</p> : null;
    return (
      <section aria-label="Other stats" className="pane flex flex-col gap-3 p-4">
        <h2 className="type-module-title">Other stats</h2>
        <div className={`grid grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-3 ${loading ? waitingLook : ''}`}>
          <Group name="Sessions and Prompts">
            <SortedTable
              list="stats.origins"
              label="Sessions and Prompts per Origin"
              rows={origins}
              keyOf={(origin) => origin}
              columns={[
                { id: 'name', name: 'Origin', first: 'asc', wide: true, value: originName },
                { id: 'sessions', name: 'Sessions', value: (origin) => stats.sessionsByOrigin[origin] ?? 0, cell: (origin) => whole(stats.sessionsByOrigin[origin] ?? 0) },
                { id: 'prompts', name: 'Prompts', value: (origin) => stats.promptsByOrigin[origin] ?? 0, cell: (origin) => whole(stats.promptsByOrigin[origin] ?? 0) },
              ]}
            />
          </Group>
          <Group name="Hours Claude worked">
            <p className="text-2xl">{duration(stats.workMs)}</p>
            {stats.peakHour === null ? null : <p className="text-muted">Peak hour {String(stats.peakHour).padStart(2, '0')}:00{stats.onePc ? `, on ${thisPc} only` : ''}</p>}
          </Group>
          <Group name="Cache and context">
            <p>{percent(stats.cacheShare)} of input tokens from the cache</p>
            <p>{compact.format(stats.averageContext)} average context</p>
            {onePc}
          </Group>
          <Group name="Compactions">
            <p>
              {whole(stats.compactions.manual)} manual, {whole(stats.compactions.auto)} auto
            </p>
          </Group>
          <Group name="Records of all time">
            <Rows
              rows={[
                ['Biggest day', biggestDay === null ? 'No data' : `${dayWithYear(biggestDay.day)}, ${compact.format(biggestDay.tokens)} tokens`],
                ['Longest Session', longestSession === null ? 'No data' : ofDevice(longestSession, `${longestSession.name ?? longestSession.sessionId.slice(0, 8)}, ${duration(longestSession.workMs)}`)],
                ['Costliest Session', costliestSession === null ? 'No data' : ofDevice(costliestSession, `${costliestSession.name ?? costliestSession.sessionId.slice(0, 8)}, ${cost(costliestSession.cost)} at API prices`)],
              ]}
            />
          </Group>
          <Group name="Plan value">
            <PlanValue round={round} choice={choice} />
          </Group>
        </div>
        <div className={`grid grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] items-start gap-3 ${loading ? waitingLook : ''}`}>
          <Group name="Lines per Project">
            <SortedTable
              list="stats.lines"
              label="Lines per Project"
              rows={stats.linesByProject}
              keyOf={(row) => row.project ?? ''}
              columns={[
                { id: 'name', name: 'Project', first: 'asc', wide: true, value: (row) => (row.project === null ? 'No Project' : projectOf(row.project)), hover: (row) => row.project ?? 'No Project' },
                { id: 'added', name: 'Added', value: (row) => row.added, cell: (row) => `+${whole(row.added)}` },
                { id: 'removed', name: 'Removed', value: (row) => row.removed, cell: (row) => `−${whole(row.removed)}` },
              ]}
            />
          </Group>
          <Group name="Models and effort">
            {stats.favoriteModel === null ? null : <p>Favorite model {modelTitle(stats.favoriteModel)}</p>}
            <SortedTable
              list="stats.models"
              label="Share per model"
              rows={stats.models}
              keyOf={(row) => row.model}
              columns={[
                { id: 'name', name: 'Model', first: 'asc', wide: true, value: (row) => modelTitle(row.model), hover: (row) => row.model },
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
                  { id: 'name', name: 'Effort', first: 'asc', wide: true, value: (row) => (row.effort === 'unknown' ? 'Unknown' : row.effort) },
                  { id: 'share', name: 'Share', value: (row) => row.share, cell: (row) => percent(row.share) },
                ]}
              />
            )}
            {stats.models.length === 0 ? null : <p className="text-muted">Fast mode {percent(stats.fastShare)}</p>}
          </Group>
          <Group name="Tools">
            <SortedTable
              list="stats.tools"
              label="Tool calls per tool"
              rows={stats.tools}
              keyOf={(row) => row.name}
              columns={[
                { id: 'name', name: 'Tool', first: 'asc', wide: true, value: (row) => row.name, hover: (row) => row.name },
                { id: 'calls', name: 'Calls', value: (row) => row.calls, cell: (row) => whole(row.calls) },
              ]}
            />
            <p className="text-muted">{counted(stats.subagents, 'Subagent', 'Subagents')} started</p>
            <p className="text-muted">
              {counted(stats.webSearches, 'web search', 'web searches')}, {counted(stats.webFetches, 'web fetch', 'web fetches')}
            </p>
          </Group>
          <Group name="API errors and Limit hits">
            <SortedTable
              list="stats.api-errors"
              label="API errors"
              rows={stats.apiErrors}
              keyOf={(row) => row.error}
              columns={[
                { id: 'name', name: 'Error', first: 'asc', wide: true, value: (row) => row.error, hover: (row) => row.error },
                { id: 'count', name: 'Count', value: (row) => row.count, cell: (row) => whole(row.count) },
              ]}
            />
            <p className="text-muted">{counted(stats.limitHits, 'Limit hit', 'Limit hits')}</p>
          </Group>
          <Group name="Limit history">
            <SortedTable
              list="stats.limit-history"
              label="Limit history"
              rows={stats.limitHistory}
              keyOf={(row) => `${row.limit} ${row.end}`}
              columns={[
                { id: 'name', name: 'Limit', first: 'asc', wide: true, value: (row) => row.name, hover: (row) => row.name },
                { id: 'end', name: 'End', value: (row) => row.end, cell: (row) => stamp(row.end), hover: (row) => fullTime(row.end) },
                { id: 'percent', name: 'Highest', value: (row) => row.percent, cell: (row) => `${Math.round(row.percent)}%` },
              ]}
            />
          </Group>
        </div>
      </section>
    );
  }

  function StatsPage({ state, setState }: PageProps) {
    const [round, setRound] = useState(0);
    const refresh = (): void => setRound((before) => before + 1);
    const fill = api.useData('fill');
    const loadedFill = useLoaded(held, 'fill', fill, round);
    const last = useLast(held, 'choices', api.useData('lastChoices'));
    const fromState = Choices.safeParse(state);
    const known = fromState.success || last !== undefined;
    const choices = fromState.success ? fromState.data : (last ?? defaultChoices);
    const pcs = api.usePeerDevices();
    const thisPc = api.useThisPc();
    const choice = useMemo(() => deviceChoice(pcs, choices.device, 'all'), [pcs, choices.device]);
    const { here, peers } = choice;
    const projects = api.usePeerProjects();
    const homeOf = useMemo<HomeOf>(() => (device, path) => (device === null ? path : projects.home(device, { path, name: '' }).path), [projects]);
    const only = <T,>(own: T | undefined): T | undefined => (here ? own : undefined);
    const ownLimits = useLoaded(held, 'limits', api.useData('limits'), round);
    const peerLimits = useFrozen(held, 'limits', api.usePeerData('limits', peers), round);
    const limits = ownLimits === undefined ? undefined : mergeLimits(partsOf(ownLimits, peerLimits));
    const ownRanks = useLoaded(held, 'ranks', api.useData('ranks'), round);
    const peerRanks = useFrozen(held, 'ranks', api.usePeerData('ranks', peers), round);
    const ranks = ownRanks === undefined ? undefined : mergeRanks(partsOf(ownRanks, peerRanks), homeOf);
    const summaries = api.usePeerData('summary', peers);
    const summaryParts = partsOf(only(useLoaded(held, 'summary', api.useData('summary'), round)), useFrozen(held, 'summary', summaries, round));
    const summary = summaryParts.length === 0 ? undefined : mergeSummary(summaryParts);
    const fills = okAnswers(api.usePeerData('fill', peers));
    const filling = (here && fill?.filling === true) || fills.some(({ value }) => value.filling);
    const partialBefore = (here ? loadedFill?.partialBefore : fills[0]?.value.partialBefore) ?? null;
    const partialPeers = here ? fills.flatMap(({ name, value }) => (value.partialBefore === null ? [] : [{ name, before: value.partialBefore }])) : [];
    const wasFilling = useRef(filling);
    useEffect(() => {
      if (wasFilling.current && !filling) refresh();
      wasFilling.current = filling;
    }, [filling]);
    const { from, to } = rangeOf(choices, Date.now());
    const { per, stackBy } = choices;
    const wordChoices = choices.words ?? defaultWordChoices;
    const wordRange = rangeOf(wordChoices, Date.now());
    const wordsKey = known ? JSON.stringify([wordRange.from, wordRange.to, wordChoices.per]) : null;
    const sumsKey = known ? JSON.stringify([from, to, per, stackBy]) : null;
    const statsKey = known ? JSON.stringify([from, to]) : null;
    const roundOf = (): number => round;
    const place = `of ${choice.value}`;
    const ownWords = useRead(held, 'words', here ? wordsKey : null, round, () => api.call('wordSums', { ...wordRange, per: wordChoices.per }));
    const ownSums = useRead(held, 'sums', here ? sumsKey : null, round, () => api.call('sums', { from, to, per, stackBy }));
    const ownStats = useRead(held, 'stats', here ? statsKey : null, round, () => api.call('stats', { from, to }));
    const peerWords = api.usePeerCall('wordSums', peers, () => (known ? { ...wordRange, per: wordChoices.per } : null), roundOf);
    const peerSums = api.usePeerCall('sums', peers, () => (known ? { from, to, per, stackBy } : null), roundOf);
    const peerStats = api.usePeerCall('stats', peers, () => (known ? { from, to } : null), roundOf);
    const words = useJoined(held, `joined words ${place}`, wordsKey, here ? ownWords : null, peerWords, mergeWords);
    const sums = useJoined(held, `joined sums ${place}`, sumsKey, here ? ownSums : null, peerSums, (parts) => mergeSums(parts, stackBy === 'project', homeOf), [homeOf]);
    const stats = useJoined(held, `joined stats ${place}`, statsKey, here ? ownStats : null, peerStats, (parts) => mergeStats(parts, homeOf, Date.now()), [homeOf]);
    const drawnOf = (key: string | null, now: Drawn): Drawn => {
      if (key === null) return now;
      const [start, end, slot, stack] = JSON.parse(key) as [number, number, Choices['per'], Choices['stackBy']?];
      return { from: start, to: end, per: slot, stackBy: stack ?? now.stackBy };
    };
    const together = choices.range === 'all' && wordChoices.range === 'all' && per === wordChoices.per;
    const firsts = together ? [sums.value?.buckets[0]?.start, words.value?.buckets[0]?.start].filter((start) => start !== undefined) : [];
    const problems = [
      ['The usage could not be read', here ? ownSums.problem : null],
      ['The stats could not be read', here ? ownStats.problem : null],
      ['The words could not be read', here ? ownWords.problem : null],
    ].flatMap(([what, problem]) => (problem === null ? [] : [`${what}: ${problem}`]));

    function choose(change: Partial<Choices>): void {
      const next = { ...choices, ...change };
      held.set('choices', { key: 'choices', value: next, at: Date.now() });
      setState(next);
      void api.call('remember', next);
    }

    return (
      <div className="flex flex-col gap-4 overflow-y-auto p-6 *:shrink-0">
        <div className="flex items-center gap-3">
          <h1 className="text-xl">Stats</h1>
          <api.DeviceFilter all value={choice.value} onChange={(device) => choose({ device })} />
          <span className="ml-auto text-faint" title={ownSums.at === null || !here ? undefined : fullTime(ownSums.at)}>
            {ownSums.at === null || !here ? null : `Loaded ${clock(ownSums.at)}`}
          </span>
          <api.BusyButton busy={round > 0 && (sums.busy || stats.busy || words.busy)} busyText="Loading…" onClick={refresh} className="btn btn-secondary">
            Refresh
          </api.BusyButton>
        </div>
        <p className="text-muted">{`Usage and Cost come from the transcripts on ${choice.value === 'all' && pcs.length > 0 ? 'all your PCs' : here ? thisPc : (peers[0]?.name ?? 'the other PC')}. The Limits count all Claude use: claude.ai, the phone app, and other PCs.`}</p>
        <api.DeviceLines answers={[...peerSums, ...summaries]} missing="numbers" />
        {problems.map((problem) => (
          <p key={problem} role="alert" className="text-red">
            {problem}
          </p>
        ))}
        {here && fill?.filling === true ? <api.Wait text={`The usage record fills: ${whole(fill.done)} of ${whole(fill.total)} Sessions`} delay={0} /> : null}
        {fills.map(({ device, name, value }) => (value.filling ? <api.Wait key={device} text={`The usage record of ${name} fills: ${whole(value.done)} of ${whole(value.total)} Sessions`} delay={0} /> : null))}
        <Limits read={limits} />
        <section aria-label="Activity" className="pane flex flex-col gap-3 p-4">
          <h2 className="type-module-title">Activity</h2>
          <Activity summary={summary} />
          <p className="min-h-5 text-muted">
            {stats.value === null
              ? null
              : `Current streak ${counted(stats.value.streaks.current, 'day', 'days')} · Longest streak ${counted(stats.value.streaks.longest, 'day', 'days')} · ${counted(stats.value.streaks.activeDays, 'active day', 'active days')}`}
          </p>
        </section>
        <Graph known={known} choices={choices} range={{ from, to }} drawn={drawnOf(sums.valueKey, { from, to, per, stackBy })} also={firsts} sums={sums.value} ranks={ranks} loading={sums.loading || (together && words.loading)} partialBefore={partialBefore} partialPeers={partialPeers} choose={choose} />
        <WordsBlock known={known} api={api} choices={wordChoices} range={wordRange} drawn={drawnOf(words.valueKey, { ...wordRange, per: wordChoices.per, stackBy })} choose={(change) => choose({ words: { ...wordChoices, ...change } })} fill={here ? fill : undefined} also={firsts} sums={words.value} loading={words.loading || (together && sums.loading)} />
        <Totals sums={sums.value} loading={sums.loading} />
        <OtherStats stats={stats.value} loading={stats.loading} round={round} choice={choice} />
        <button type="button" className="btn btn-secondary self-start" onClick={() => void api.runCommand('storage.page')}>
          Storage page
        </button>
      </div>
    );
  }

  function PlanValue({ round, choice }: { round: number; choice: DeviceChoice }) {
    const fee = api.useSetting('monthlyPlanFee');
    const now = new Date();
    const from = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const to = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
    const key = fee === undefined ? null : JSON.stringify([from, to]);
    const own = useRead(held, 'month', choice.here ? key : null, round, () => api.call('sums', { from, to, per: 'month', stackBy: 'model' }));
    const others = api.usePeerCall('sums', choice.peers, () => (fee === undefined ? null : { from, to, per: 'month', stackBy: 'model' }), () => round);
    const month = useJoined(held, `joined month of ${choice.value}`, key, choice.here ? own : null, others, (parts) => parts.flatMap(({ value }) => value.buckets).reduce((sum, bucket) => sum + bucket.cost, 0));
    const monthCost = month.value;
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
        {choice.here && own.problem !== null && monthCost === null ? <p role="alert" className="text-red">The cost of this month could not be read.</p> : monthCost === null ? <api.Wait text="Reading the cost of this month…" /> : <p className="text-2xl">{cost(monthCost)} this month at API prices</p>}
        <p className="text-muted">Plan fee {cost(fee)}</p>
      </>
    );
  }

  function StatsSettings() {
    const fee = api.useSetting('monthlyPlanFee');
    const [typed, setText] = useState<string | null>(null);
    const text = typed ?? (fee === undefined ? '' : String(fee));
    const bad = text.trim() !== '' && !(Number(text) > 0 && Number.isFinite(Number(text)));
    function change(value: string): void {
      setText(value);
      const amount = Number(value);
      if (value.trim() === '') api.setSetting('monthlyPlanFee', undefined);
      else if (Number.isFinite(amount) && amount > 0) api.setSetting('monthlyPlanFee', amount);
    }
    return (
      <>
        <api.SettingRow name="Monthly plan fee" setting="monthlyPlanFee" changed={fee !== undefined} onReset={() => api.setSetting('monthlyPlanFee', undefined)} note="The Stats page compares it with the cost at API prices.">
          <span className="text-muted">$</span>
          <input type="text" inputMode="decimal" aria-label="Monthly plan fee (USD)" aria-invalid={bad} placeholder="100" className="field h-7 w-32" value={text} onChange={(event) => change(event.target.value)} onBlur={() => setText(null)} />
          {bad && (
            <span role="alert" className="text-red">
              An amount above 0, such as 100
            </span>
          )}
        </api.SettingRow>
        <ModelColors />
      </>
    );
  }

  const colorName = (rank: number): string => (rank === modelColorCount - 1 ? 'Other models' : `Model ${rank + 1}`);

  function ModelColors() {
    const colors = api.useSetting('modelColors') ?? [];
    const models = api.useData('ranks')?.models ?? [];
    function setColor(rank: number, color: string | null): void {
      const next = Array.from({ length: modelColorCount }, (_, index) => (index === rank ? color : (colors[index] ?? null)));
      while (next.length > 0 && next.at(-1) === null) next.pop();
      api.setSetting('modelColors', next.length === 0 ? undefined : next);
    }
    return (
      <>
        {Array.from({ length: modelColorCount }, (_, rank) => {
          const name = colorName(rank);
          return (
            <api.SettingRow key={rank} name={`Color of ${name}`} setting="modelColors" changed={colors[rank] != null} onReset={() => setColor(rank, null)}>
              <input
                type="color"
                aria-label={`Color of ${name}`}
                className="h-6 w-10 cursor-pointer bg-transparent"
                value={colors[rank] ?? getComputedStyle(document.documentElement).getPropertyValue(modelVariable(rank)).trim()}
                onChange={(event) => setColor(rank, event.target.value)}
              />
              <span className="text-muted">{rank === modelColorCount - 1 ? 'All models after them' : models[rank] === undefined ? 'No model yet' : modelTitle(models[rank])}</span>
            </api.SettingRow>
          );
        })}
      </>
    );
  }

  function Activity({ summary }: { summary: Summary | undefined }) {
    const text = (value: { tokens: number; cost: number }): string => `${compact.format(value.tokens)} tokens · ${cost(value.cost)} at API prices`;
    return (
      <>
        <div className="flex flex-wrap gap-x-6 gap-y-1">
          {spans.map(([label, span]) => (
            <div key={span} role="group" aria-label={label}>
              <p className="text-muted">{label}</p>
              {summary !== undefined ? <p>{text(summary[span])}</p> : span === 'today' ? <api.Wait text="Reading the activity…" /> : <p className="text-faint">—</p>}
            </div>
          ))}
        </div>
        <Heatmap days={summary?.heatmap ?? []} now={Date.now()} />
      </>
    );
  }

  function Summary() {
    const limits = useLast(held, 'limits', api.useData('limits'));
    const others = api.usePeerData('summary', api.usePeerDevices());
    const parts = partsOf(useLast(held, 'summary', api.useData('summary')), others.flatMap((answer) => {
      const place = `last summary ${answer.device}`;
      if (answer.state === 'ok') held.set(place, { key: place, value: answer.value, at: Date.now() });
      const value = answer.state === 'missing' ? undefined : (held.get(place)?.value as Summary | undefined);
      return value === undefined ? [] : [{ device: answer.device, value }];
    }));
    const summary = parts[0]?.device === null ? mergeSummary(parts) : undefined;
    const open = (): void => api.openPage(`${api.name}.main`);
    return (
      <div className="flex cursor-pointer flex-col gap-3" onClick={open}>
        <LimitCards limits={limits} wait={<api.Wait text="Reading the Limit readings…" />} asOfHover />
        <Activity summary={summary} />
        <button type="button" className="btn btn-plain -ml-2 h-7 self-start px-2 text-muted" onClick={(event) => (event.stopPropagation(), open())}>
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
        `Lines: +${whole(totals.linesAdded)} −${whole(totals.linesRemoved)}`,
        ...totals.limits.map((limit) => `${limit.name}: ${limit.applies === false ? 'no limit applies now' : `${bar(limit.percent)} ${Math.round(limit.percent)}%`} (as of ${stamp(limit.asOf)})`),
      ].join('\n'),
    );
  }

  return {
    modules: [{ id: 'summary', place: 'new-session', title: 'Stats', component: Summary }],
    settings: { title: 'Stats', names: ['Monthly plan fee', 'Model colors', ...Array.from({ length: modelColorCount }, (_, rank) => `Color of ${colorName(rank)}`)], component: StatsSettings },
    pages: [{ id: 'main', title: 'Stats', component: StatsPage, button: {} }],
    commands: [
      { name: 'open', title: 'Open the Stats page', run: () => api.openPage(`${api.name}.main`) },
      { name: 'page', title: 'Open the Stats page', slash: 'stats', run: () => api.openPage(`${api.name}.main`) },
      { name: 'usage', title: 'Show the usage of this Session', slash: 'usage', run: sessionNotice },
      { name: 'cost', title: 'Show the cost of this Session', slash: 'cost', run: sessionNotice },
    ],
  };
});
