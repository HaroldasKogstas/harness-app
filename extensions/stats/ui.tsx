import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { clock, colorsVersion, compareText, day as dayText, dayWithYear, defineUi, fullTime, knownAnswers, okAnswers, onColors, sortRows, stamp, type Pc, type PcPick, type PageProps, type PeerAnswer, type SortValue } from '@harness/extension-api';
import { bucketStart, slotsOf } from './axis.ts';
import { Bars, Swatch } from './bars.tsx';
import { RangeFields } from './fields.tsx';
import { amount, axisAmount, compact, cost, counted, duration, errorName, modelTitle, originName, percent, projectNames, stackTitles, whenText, whole } from './format.ts';
import { Heatmap } from './heatmap.tsx';
import { lastCall, partsOf, useFrozen, useJoined, usePatience } from './joined.ts';
import { gapOf, mergeLimits, mergeRanks, mergeStats, mergeSummary, mergeSums, mergeWords, sinceSlot, type HomeOf, type JoinedStats, type JoinedSums } from './merge.ts';
import { keepShown, waitingLook, useLast, useLoaded, useRead, type Held } from './reads.ts';
import { WordsBlock } from './words.tsx';
import { rangeAt, rangeName, rangeOver, type RangePick } from './range.ts';
import { Choices, defaultChoices, defaultWordChoices, modelColorCount, shared, stackChoices, type Limit, type Summary } from './shared.ts';

const chartColorCount = 8;
const tokenTypes = ['input', 'output', 'cache-reads', 'cache-writes', 'web-searches'];
const fixedOrders: Partial<Record<Choices['stackBy'], readonly string[]>> = { 'token-type': tokenTypes, origin: ['app', 'cli', 'rider', 'harness', 'unknown'], subagent: ['main', 'subagents'] };

const modelVariable = (rank: number): string => (rank < modelColorCount - 1 ? `--model-${rank + 1}` : '--model-other');
const modelColor = (rank: number, custom: readonly (string | null)[]): string => custom[Math.min(rank, modelColorCount - 1)] ?? `var(${modelVariable(rank)})`;

const measures = [
  { value: 'tokens', label: 'Tokens' },
  { value: 'cost', label: 'Cost' },
] as const;

const stackNames: Record<(typeof stackChoices)[number], string> = { model: 'By model', device: 'By Device', 'model-effort': 'By model and effort', project: 'By Project', origin: 'By Origin', 'token-type': 'By token type', subagent: 'By main Session and Subagents' };

const bar = (value: number): string => {
  const full = Math.min(10, Math.max(0, Math.round(value / 10)));
  return '█'.repeat(full) + '░'.repeat(10 - full);
};

const applies = (limit: Limit): boolean => limit.applies !== false;
const isWeekly = (limit: Limit): boolean => limit.limit.startsWith('seven_day');
const spans = [['Today', 'today'], ['This week', 'week'], ['This month', 'month'], ['This year', 'year'], ['Total', 'total']] as const;
const cardGrid = 'grid grid-cols-[repeat(auto-fill,minmax(min(12.5rem,100%),1fr))] gap-3';
const card = 'stats-card flex min-w-0 flex-col gap-1.5 rounded-[3px] border border-line2 px-3 py-2.5';
const oldReadingMs = 3_600_000;
const thisMonth: RangePick = { range: 'month', from: null, to: null };

type RangeFor = (device: string | null, choices: RangePick) => { from: number; to: number };

const pageLast = lastCall('page');
const monthLast = lastCall('month');

const listed = new Intl.ListFormat('en');

const isGone = (answer: PeerAnswer<unknown>): boolean => answer.state === 'missing' && answer.last == null;

function resetText(limit: Limit, now: number): string {
  if (limit.resetsAt !== null) return `Resets ${whenText(limit.resetsAt, now)}`;
  return limit.percent === 0 ? 'No use in this window yet' : 'No reset time';
}

function Forecast({ limit, now }: { limit: Limit; now: number }) {
  if (limit.percent >= 100) return <p className="text-red">Limit reached</p>;
  if (limit.forecast === null) return <p className="text-faint">No forecast yet</p>;
  const { percentAtReset, reachesAt } = limit.forecast;
  if (reachesAt === null) return <p>Forecast: {Math.round(percentAtReset)}% at the reset</p>;
  return reachesAt > now ? <p className="text-acc">Reaches the limit {whenText(reachesAt, now)}</p> : <p className="text-faint">No forecast yet</p>;
}

function LimitCard({ limit, now }: { limit: Limit; now: number }) {
  const percentUsed = Math.min(100, Math.max(0, limit.percent));
  return (
    <div role="group" aria-label={limit.name} title={`As of ${fullTime(limit.asOf)}`} className={card}>
      <p className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 truncate">{limit.name}</span>
        <span className="text-xl leading-6 tabular-nums">{Math.round(limit.percent)}%</span>
      </p>
      <span role="meter" aria-label={limit.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percentUsed} className="meter w-full">
        <span className="meter-fill" style={{ width: `${percentUsed}%` }} />
      </span>
      <div className="flex flex-col text-sm text-muted">
        <p>{resetText(limit, now)}</p>
        {now - limit.asOf < oldReadingMs || limit.percent >= 100 ? <Forecast limit={limit} now={now} /> : <p className="text-faint">As of {stamp(limit.asOf, now)}</p>}
      </div>
    </div>
  );
}

function EmptyCard({ children }: { children?: ReactNode }) {
  return (
    <div aria-hidden={children === undefined ? true : undefined} className={`relative ${card}`}>
      <p className="text-xl leading-6">&nbsp;</p>
      <span className="meter w-full opacity-50" />
      <div className="flex flex-col text-sm">
        <p>&nbsp;</p>
        <p>&nbsp;</p>
      </div>
      {children === undefined ? null : <div className="absolute top-2.5 left-3">{children}</div>}
    </div>
  );
}

function LimitCards({ limits, wait }: { limits: Limit[] | undefined; wait: ReactNode }) {
  if (limits === undefined)
    return (
      <div className="flex flex-col gap-3">
        <div className={cardGrid}>
          <EmptyCard>{wait}</EmptyCard>
          <EmptyCard />
        </div>
        <div className={cardGrid}>
          <EmptyCard />
        </div>
      </div>
    );
  if (limits.length === 0) return <p className="text-muted">No Limit reading yet. The first one comes with your next Prompt.</p>;
  const now = Date.now();
  const shown = limits.filter(applies);
  const rows = [shown.filter(isWeekly), shown.filter((limit) => !isWeekly(limit))].filter((row) => row.length > 0);
  return (
    <div className="flex flex-col gap-3">
      {rows.map((row) => (
        <div key={row[0]?.limit} className={cardGrid}>
          {row.map((limit) => (
            <LimitCard key={limit.limit} limit={limit} now={now} />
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
      <section aria-label="Limits" className="stats-part">
        <h2 className="type-module-title">Limits</h2>
        <LimitCards limits={read} wait={<api.Wait text="Reading the Limit readings…" />} />
        <p className="text-sm text-faint">The Limits count all Claude use: claude.ai, the phone app, and other PCs.</p>
      </section>
    );
  }

  function Graph({ known, source, picked, choices, range, drawn, also, sums, ranks, loading, partialBefore, partialPeers, choose }: { known: boolean; source: string; picked: readonly Pc[]; choices: Choices; range: { from: number; to: number }; drawn: Drawn; also: number[]; sums: JoinedSums | null; ranks: { models: string[]; projects: string[] } | undefined; loading: boolean; partialBefore: number | null; partialPeers: ReadonlyArray<{ name: string; before: number }>; choose(change: Partial<Choices>): void }) {
    const phone = api.usePhone();
    const custom = api.useSetting('modelColors') ?? [];
    useSyncExternalStore(onColors, colorsVersion);
    const pcs = api.usePcs();
    const buckets = sums?.buckets ?? [];
    const { per, stackBy } = drawn;
    const byDevice = stackBy === 'device';
    const byEffort = stackBy === 'model-effort';
    const byModel = stackBy === 'model' || byEffort;
    const keyOf = (name: string): string => (byEffort ? seriesOfEffort(name).model : name);
    const order = byModel ? (ranks?.models ?? []) : byDevice ? pcs.map((pc) => pc.deviceId) : stackBy === 'project' ? (ranks?.projects ?? []) : (fixedOrders[stackBy] ?? []);
    const extra = [...new Set(buckets.map((bucket) => keyOf(bucket.stack)))].filter((name) => !order.includes(name)).sort(compareText);
    const rankOf = (name: string): number => (order.includes(keyOf(name)) ? order.indexOf(keyOf(name)) : order.length + extra.indexOf(keyOf(name)));
    const named = byDevice ? Infinity : (byModel ? modelColorCount : chartColorCount) - 1;
    const names = [...new Set([...(byDevice ? picked.map((pc) => pc.deviceId) : []), ...buckets.map((bucket) => bucket.stack)])].sort((a, b) => rankOf(a) - rankOf(b) || (byEffort ? effortRank(a) - effortRank(b) || compareText(a, b) : 0));
    const shown = names.some((name) => rankOf(name) >= named) ? [...names.filter((name) => rankOf(name) < named), 'Other'] : names;
    const seriesOf = (stack: string): string => (shown.includes(stack) ? stack : 'Other');
    const colorOf = (name: string): string => {
      if (byDevice) return pcs.find((pc) => pc.deviceId === name)?.color ?? 'var(--model-other)';
      const rank = name === 'Other' ? named : rankOf(name);
      if (!byModel) return `var(--chart-${rank + 1})`;
      const step = name === 'Other' ? 0 : shown.filter((other) => other !== 'Other' && rankOf(other) === rank).indexOf(name);
      const [share, toward] = effortShades[Math.min(Math.max(0, step), effortShades.length - 1)] ?? [1, 255];
      return shadeOf(modelColor(rank, custom), share, toward);
    };
    const titles = stackTitles(stackBy, [...order, ...buckets.map((bucket) => bucket.stack)]);
    const titleOf = (name: string): string => (byDevice ? (pcs.find((pc) => pc.deviceId === name)?.name ?? 'Another Device') : titles(name));
    const valueOf = (item: { tokens: number; cost: number }): number => (choices.measure === 'cost' ? item.cost : item.tokens);
    const columns = slotsOf([...new Set(buckets.map((bucket) => bucket.start)), ...also], drawn, per).map((start) => {
      const parts = new Map<string, number>();
      for (const bucket of buckets) if (bucket.start === start) parts.set(seriesOf(bucket.stack), (parts.get(seriesOf(bucket.stack)) ?? 0) + valueOf(bucket));
      return { start, parts, total: [...parts.values()].reduce((sum, value) => sum + value, 0) };
    });
    const partial = partialBefore !== null && columns.some((column) => column.total > 0 && column.start < partialBefore);
    const sum = (of: 'tokens' | 'cost'): number => buckets.reduce((all, bucket) => all + bucket[of], 0);
    return (
      <section aria-label="Usage and Cost" className="stats-part">
        <div className="stats-head">
          <h2 className="type-module-title">Usage and Cost</h2>
          <div className={`${phone ? 'page-tools' : 'stats-fields'} ${known ? '' : 'invisible'}`}>
            <RangeFields api={api} choices={choices} range={range} first={buckets[0]?.start ?? null} choose={choose} />
            <api.Select label="Stack by" value={choices.stackBy} options={stackChoices.filter((stack) => stack !== 'device' || pcs.length > 1).map((stack) => ({ value: stack, label: stackNames[stack] }))} onChange={(stackBy) => choose({ stackBy })} />
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
          <dl aria-label="Totals of the range" className="flex flex-wrap gap-x-4 gap-y-2 @xl/stats:gap-x-8">
            <div className="flex flex-col">
              <dt className="text-sm text-muted">Tokens</dt>
              <dd className="text-xl tabular-nums">{sums === null ? (loading ? '…' : '–') : compact.format(sum('tokens'))}</dd>
            </div>
            <div className="flex flex-col">
              <dt className="text-sm text-muted">Cost at API prices</dt>
              <dd className="text-xl tabular-nums">{sums === null ? (loading ? '…' : '–') : cost(sum('cost'))}</dd>
            </div>
          </dl>
          <api.Segments label="The chart shows" value={choices.measure} options={measures} onChange={(measure) => choose({ measure })} className={`ml-auto ${known ? '' : 'invisible'}`} />
        </div>
        {sums !== null && sums.noPrice.length > 0 && choices.measure === 'cost' ? <p className="text-faint">No price: {sums.noPrice.map(modelTitle).join(', ')}</p> : null}
        <Bars
          label={choices.measure === 'cost' ? 'Cost over time' : 'Tokens over time'}
          columns={columns}
          series={shown}
          per={per}
          known={known}
          loading={loading}
          wait={<api.Wait text="Reading the usage…" />}
          colorOf={colorOf}
          titleOf={titleOf}
          axisText={(value) => axisAmount(value, choices.measure)}
          valueText={(value) => amount(value, choices.measure)}
          dimBefore={partialBefore}
          {...(sums === null ? { empty: 'No numbers' } : {})}
        />
        <ul aria-label="Legend" className="flex min-h-5 flex-wrap gap-x-4 gap-y-1">
          {shown.map((name) => (
            <li key={name} title={stackBy === 'project' && name !== 'Other' ? name : undefined} className="flex items-center gap-1.5 text-muted">
              {byDevice ? <api.DeviceIcon device={name} color={colorOf(name)} /> : <Swatch color={colorOf(name)} />}
              {titleOf(name)}
            </li>
          ))}
        </ul>
        <div className="flex flex-col gap-1 text-sm text-faint">
          <p>Usage and Cost come from the transcripts on {source}.</p>
          {partialBefore === null || !partial ? null : <p>Dim bars: CLI data before {dayText(partialBefore)} is partial, because Claude Code deleted those transcripts.</p>}
          {partialPeers
            .filter(({ before }) => columns.some((column) => column.start < before))
            .map(({ name, before }) => (
              <p key={name}>
                CLI data of {name} before {dayText(before)} is partial, because Claude Code deleted those transcripts there.
              </p>
            ))}
        </div>
      </section>
    );
  }

  type Column<T> = { id: string; name: string; value(row: T): SortValue; cell?(row: T): ReactNode; hover?(row: T): string; total?: ReactNode; first?: 'asc' | 'desc'; wide?: boolean; className?: string };

  function SortedTable<T>({ list, label, rows, columns, keyOf, most = 8, two = false }: { list: string; label: string; rows: readonly T[]; columns: readonly Column<T>[]; keyOf(row: T): string; most?: number; two?: boolean }) {
    const sort = api.useListSort(list);
    const phone = api.usePhone();
    const [all, setAll] = useState(false);
    if (rows.length === 0) return <p className="text-faint">No data</p>;
    const sorted = sortRows(rows, sort, Object.fromEntries(columns.map((column) => [column.id, column.value])));
    const long = sorted.length > most + 1;
    const shown = all || !long ? sorted : sorted.slice(0, most);
    const place = (column: Column<T>): string => (column.first === 'asc' ? 'text-left' : 'text-right');
    return (
      <div className="flex min-w-0 flex-col items-start gap-1">
        {two && phone && (
          <div className="list-sort">
            <h3>{label}</h3>
            <api.SortMenu list={list} own={{ by: 'tokens', direction: 'desc' }} columns={columns.map(({ id, name, first = 'desc' }) => ({ id, name, first }))} />
          </div>
        )}
        <table aria-label={label} className={`stats-table ${two ? 'stats-two' : ''}`}>
          <thead hidden={two && phone} className="text-muted">
            <tr>
              {columns.map((column) => (
                <api.SortHeader key={column.id} list={list} column={column.id} first={column.first ?? 'desc'} className={place(column)}>
                  {column.name}
                </api.SortHeader>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => (
              <tr key={keyOf(row)} className="hover:bg-hover">
                {columns.map((column) => (
                  <td key={column.id} data-column={column.id} title={column.hover?.(row)} className={`${place(column)} ${column.wide ? 'stats-name' : ''} ${column.className ?? ''}`}>
                    {column.cell?.(row) ?? column.value(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          {columns.some((column) => column.total !== undefined) ? (
            <tfoot>
              <tr className="border-t border-line2">
                {columns.map((column) => (
                  <td key={column.id} data-column={column.id} className={place(column)}>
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

  function Totals({ sums, loading, range }: { sums: JoinedSums | null; loading: boolean; range: string }) {
    const phone = api.usePhone();
    type Project = JoinedSums['projects'][number];
    type Session = JoinedSums['sessions'][number];
    const projects = sums?.projects ?? [];
    const nameOf = projectNames(projects.flatMap((row) => (row.project === null ? [] : [row.project])));
    const projectOf = (project: string | null): string => (project === null ? 'No Project' : nameOf(project));
    const sessionTitle = (row: Session): string => row.name ?? row.sessionId.slice(0, 8);
    const sessionName = (row: Session): ReactNode => (
      <span className="flex min-w-0 items-center gap-1.5">
        {row.device !== null && <api.DeviceIcon device={row.device} className="flex-none" />}
        {row.deleted ? (
          <>
            <span className="min-w-0 truncate">{sessionTitle(row)}</span> <span className="flex-none text-sm text-faint">deleted</span>
          </>
        ) : (
          <button type="button" className="min-w-0 truncate text-left hover:text-acc" onClick={(event) => api.openSession(row.sessionId, { newTab: event.ctrlKey, device: row.device })}>
            {sessionTitle(row)}
          </button>
        )}
      </span>
    );
    const totals = { tokens: compact.format(projects.reduce((sum, row) => sum + row.tokens, 0)), cost: cost(projects.reduce((sum, row) => sum + row.cost, 0)) };
    return (
      <section aria-label="Totals" className={`stats-part ${sums === null && loading ? 'min-h-96' : ''}`}>
        <PartHead title="Projects and Sessions" range={range} />
        {sums === null ? (
          loading ? <api.Wait text="Reading the totals…" /> : <p className="text-faint">No numbers</p>
        ) : (
          <div className={`grid grid-cols-1 items-start gap-x-10 gap-y-6 @5xl/stats:grid-cols-2 ${loading ? waitingLook : ''}`}>
            <SortedTable
              list="stats.projects"
              label="Projects"
              rows={mostTokens(projects)}
              keyOf={(row) => row.project ?? ''}
              most={10}
              two={phone}
              columns={[{ id: 'name', name: 'Project', first: 'asc', wide: true, value: (row) => projectOf(row.project), hover: (row) => row.project ?? 'No Project', total: 'Total' }, ...amountColumns<Project>(totals)]}
            />
            <SortedTable
              list="stats.sessions"
              label="Sessions"
              rows={mostTokens(sums.sessions)}
              keyOf={(row) => `${row.device ?? ''} ${row.sessionId}`}
              most={11}
              two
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

  function PartHead({ title, range }: { title: string; range: string }) {
    return (
      <h2 className="flex items-baseline gap-2">
        <span className="type-module-title">{title}</span>
        <span className="text-sm text-faint">{range}</span>
      </h2>
    );
  }

  function Tile({ name, value, note }: { name: string; value: ReactNode; note?: ReactNode }) {
    return (
      <div role="group" aria-label={name} className="flex min-w-0 flex-col border-l border-line2 pl-3">
        <p className="text-sm text-muted">{name}</p>
        <div className="truncate text-xl leading-7 tabular-nums">{value}</div>
        <div className="text-sm text-faint">{note}</div>
      </div>
    );
  }

  function Lists({ name, children }: { name: string; children: ReactNode }) {
    return (
      <div role="group" aria-label={name} className="mb-6 flex break-inside-avoid flex-col gap-1">
        <h3 className="font-semibold">{name}</h3>
        {children}
      </div>
    );
  }

  function OtherStats({ stats, loading, round, pick, rangeFor, firstPc, range }: { stats: JoinedStats | null; loading: boolean; round: number; pick: PcPick; rangeFor: RangeFor; firstPc: string; range: string }) {
    const phone = api.usePhone();
    if (stats === null)
      return (
        <section aria-label="Other stats" className="stats-part">
          <PartHead title="Other stats" range={range} />
          {loading ? <api.Wait text="Reading the stats…" /> : <p className="text-faint">No numbers</p>}
        </section>
      );
    const projectOf = projectNames(stats.linesByProject.flatMap((row) => (row.project === null ? [] : [row.project])));
    const origins = [...new Set([...Object.keys(stats.sessionsByOrigin), ...Object.keys(stats.promptsByOrigin)])];
    const { biggestDay, longestSession, costliestSession } = stats.records;
    const ofSession = (item: { sessionId: string; name: string | null; device: string | null }): ReactNode => (
      <>
        {item.device !== null && <api.DeviceIcon device={item.device} className="mr-1.5 align-[-1px]" />}
        {item.name ?? item.sessionId.slice(0, 8)}
      </>
    );
    const onePc = stats.onePc ? `, on ${firstPc} only` : '';
    return (
      <>
        <section aria-label="Other stats" className="stats-part">
          <PartHead title="Other stats" range={range} />
          <div className={`grid grid-cols-2 gap-x-4 gap-y-5 @2xl/stats:grid-cols-4 ${loading ? waitingLook : ''}`}>
            <Tile name="Favorite model" value={stats.favoriteModel === null ? '–' : modelTitle(stats.favoriteModel)} note={stats.favoriteModel === null ? 'No data' : `${percent(stats.models.find((row) => row.model === stats.favoriteModel)?.share ?? 0)} of the tokens`} />
            <Tile name="Hours Claude worked" value={duration(stats.workMs)} note={stats.peakHour === null ? undefined : `Peak hour ${String(stats.peakHour).padStart(2, '0')}:00${onePc}`} />
            <Tile name="From the cache" value={percent(stats.cacheShare)} note={`of the input tokens${onePc}`} />
            <Tile name="Average context" value={compact.format(stats.averageContext)} note={`tokens for each reply${onePc}`} />
            <Tile name="Compactions" value={whole(stats.compactions.manual + stats.compactions.auto)} note={`${whole(stats.compactions.manual)} by hand, ${whole(stats.compactions.auto)} automatic`} />
            <Tile name="Subagents started" value={whole(stats.subagents)} />
            <Tile name="Web searches" value={whole(stats.webSearches)} note={`and ${counted(stats.webFetches, 'page', 'pages')} read`} />
            <Tile name="Limit hits" value={whole(stats.limitHits)} />
          </div>
          <div className={`gap-x-10 pt-3 [columns:17rem] ${loading ? waitingLook : ''}`}>
            <Lists name="Sessions and Prompts">
              <SortedTable
                list="stats.origins"
                label="Sessions and Prompts per Origin"
                rows={origins}
                keyOf={(origin) => origin}
                columns={[
                  { id: 'name', name: 'Origin', first: 'asc', wide: true, value: (origin) => (phone && origin === 'app' ? 'Claude app' : originName(origin)) },
                  { id: 'sessions', name: 'Sessions', value: (origin) => stats.sessionsByOrigin[origin] ?? 0, cell: (origin) => whole(stats.sessionsByOrigin[origin] ?? 0) },
                  { id: 'prompts', name: 'Prompts', value: (origin) => stats.promptsByOrigin[origin] ?? 0, cell: (origin) => whole(stats.promptsByOrigin[origin] ?? 0) },
                ]}
              />
            </Lists>
            <Lists name="Models">
              <SortedTable
                list="stats.models"
                label="Share per model"
                rows={stats.models}
                keyOf={(row) => row.model}
                columns={[
                  { id: 'name', name: 'Model', first: 'asc', wide: true, value: (row) => modelTitle(row.model), hover: (row) => row.model },
                  { id: 'share', name: 'Share of the tokens', value: (row) => row.share, cell: (row) => percent(row.share) },
                ]}
              />
              <p className="flex justify-between gap-4 text-muted">
                <span>In fast mode</span>
                <span className="tabular-nums">{percent(stats.fastShare)}</span>
              </p>
            </Lists>
            {stats.efforts.length === 0 ? null : (
              <Lists name="Effort">
                <SortedTable
                  list="stats.efforts"
                  label="Share per effort"
                  rows={stats.efforts}
                  keyOf={(row) => row.effort}
                  columns={[
                    { id: 'name', name: 'Effort', first: 'asc', wide: true, value: (row) => (row.effort === 'unknown' ? 'Unknown' : row.effort) },
                    { id: 'share', name: 'Share of the tokens', value: (row) => row.share, cell: (row) => percent(row.share) },
                  ]}
                />
              </Lists>
            )}
            <Lists name="Lines per Project">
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
            </Lists>
            <Lists name="Tools">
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
            </Lists>
            {stats.apiErrors.length === 0 ? null : (
              <Lists name="API errors">
                <SortedTable
                  list="stats.api-errors"
                  label="API errors"
                  rows={stats.apiErrors}
                  keyOf={(row) => row.error}
                  columns={[
                    { id: 'name', name: 'Error', first: 'asc', wide: true, value: (row) => errorName(row.error), hover: (row) => row.error },
                    { id: 'count', name: 'Count', value: (row) => row.count, cell: (row) => whole(row.count) },
                  ]}
                />
              </Lists>
            )}
            <Lists name="Limit history">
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
            </Lists>
          </div>
        </section>
        <section aria-label="Records" className="stats-part">
          <PartHead title="Records" range="All time" />
          <div className={`grid grid-cols-[repeat(auto-fill,minmax(min(17rem,100%),1fr))] gap-x-4 gap-y-5 ${loading ? waitingLook : ''}`}>
            <Tile name="Biggest day" value={biggestDay === null ? '–' : `${compact.format(biggestDay.tokens)} tokens`} note={biggestDay === null ? 'No data' : dayWithYear(biggestDay.day)} />
            <Tile name="Longest Session" value={longestSession === null ? '–' : duration(longestSession.workMs)} note={longestSession === null ? 'No data' : ofSession(longestSession)} />
            <Tile name="Costliest Session" value={costliestSession === null ? '–' : cost(costliestSession.cost)} note={costliestSession === null ? 'No data' : ofSession(costliestSession)} />
            <PlanValue round={round} pick={pick} rangeFor={rangeFor} />
          </div>
        </section>
      </>
    );
  }

  function StatsPage({ state, setState }: PageProps) {
    const phone = api.usePhone();
    const [round, setRound] = useState(0);
    const refresh = (): void => setRound((before) => before + 1);
    const fill = api.useData('fill');
    const loadedFill = useLoaded(held, 'fill', fill, round);
    const last = useLast(held, 'choices', api.useData('lastChoices'));
    const fromState = Choices.safeParse(state);
    const known = fromState.success || last !== undefined;
    const choices = fromState.success ? fromState.data : (last ?? defaultChoices);
    const pcs = api.usePcs();
    const thisPc = api.useThisPc();
    const saved = api.useSetting('pcs');
    const pick = api.usePcPick(saved);
    const { here, peers } = pick;
    const others = useMemo(() => pcs.filter((pc) => !pc.here), [pcs]);
    const home = pcs.find((pc) => pc.here)?.deviceId;
    const nameOf = (pc: Pc): string => (pc.here ? thisPc : pc.name);
    const projects = api.usePeerProjects();
    const homeOf = useMemo<HomeOf>(() => (device, path) => (device === null ? path : projects.home(device, { path, name: '' }).path), [projects]);
    const only = <T,>(own: T | undefined): T | undefined => (here ? own : undefined);
    const ownLimits = useLoaded(held, 'limits', api.useData('limits'), round);
    const peerLimits = useFrozen(held, 'limits', api.usePeerData('limits', others), round);
    const limits = ownLimits === undefined ? undefined : mergeLimits(partsOf(ownLimits, peerLimits));
    const ownRanks = useLoaded(held, 'ranks', api.useData('ranks'), round);
    const peerRanks = useFrozen(held, 'ranks', api.usePeerData('ranks', others, undefined, true), round);
    const ranks = ownRanks === undefined ? undefined : mergeRanks(partsOf(ownRanks, peerRanks), homeOf);
    const ownSummary = useLoaded(held, 'summary', api.useData('summary'), round);
    const summaries = api.usePeerData('summary', peers, undefined, true);
    const asksSummary = summaries.some((answer) => answer.state === 'asking');
    const asksLong = usePatience(asksSummary);
    const summaryWaits = (here && ownSummary === undefined) || (asksSummary && !asksLong);
    const summaryParts = partsOf(only(ownSummary), useFrozen(held, 'summary', summaries, round));
    const summary = keepShown(held, 'joined summary', summaryWaits, summaryParts.length === 0 ? undefined : mergeSummary(summaryParts, Date.now()));
    const fillAnswers = api.usePeerData('fill', peers, undefined, true);
    const knownFills = knownAnswers(fillAnswers);
    const fills = okAnswers(fillAnswers);
    const filling = (here && fill?.filling === true) || fills.some(({ value }) => value.filling);
    const partialBefore = (here ? loadedFill?.partialBefore : peers.length === 1 ? knownFills[0]?.value.partialBefore : null) ?? null;
    const partialPeers = here || peers.length > 1 ? knownFills.flatMap(({ name, value }) => (value.partialBefore === null ? [] : [{ name, before: value.partialBefore }])) : [];
    const wasFilling = useRef(filling);
    useEffect(() => {
      if (wasFilling.current && !filling) refresh();
      wasFilling.current = filling;
    }, [filling]);
    const ofPcs = peers.map((peer) => peer.deviceId).join(' ');
    const refusing = summaries.flatMap((answer) => (answer.state === 'missing' && !answer.off && answer.last === null ? [answer.device] : [])).join(' ');
    const before = useRef({ ofPcs, refusing });
    useEffect(() => {
      if (before.current.ofPcs === ofPcs && before.current.refusing !== refusing) refresh();
      before.current = { ofPcs, refusing };
    }, [ofPcs, refusing]);
    const now = Date.now();
    const gaps = new Map(summaryParts.map(({ device, value }) => [device, gapOf(value)]));
    const rangeFor: RangeFor = (device, of) => rangeAt(of, now, gaps.get(device) ?? 0);
    const { from, to } = rangeOver(choices, now, [...gaps.values()]);
    const ownRange = rangeFor(null, choices);
    const { per } = choices;
    const stackBy = choices.stackBy === 'device' && pcs.length < 2 ? 'model' : choices.stackBy;
    const asked = stackBy === 'device' ? 'model' : stackBy;
    const firstSlot = bucketStart(from, per);
    const wordChoices = choices.words ?? defaultWordChoices;
    const wordRange = rangeOver(wordChoices, now, [...gaps.values()]);
    const ownWordRange = rangeFor(null, wordChoices);
    const keyOf = (...parts: ReadonlyArray<number | string>): string | null => (known ? JSON.stringify(parts) : null);
    const place = pick.pcs.map((pc) => pc.deviceId);
    const roundOf = (): number => round;
    const ownWords = useRead(held, 'words', here ? keyOf(ownWordRange.from, ownWordRange.to, wordChoices.per) : null, round, () => api.call('wordSums', { ...ownWordRange, per: wordChoices.per }));
    const ownSums = useRead(held, 'sums', here ? keyOf(ownRange.from, ownRange.to, per, asked) : null, round, () => api.call('sums', { ...ownRange, per, stackBy: asked }));
    const ownStats = useRead(held, 'stats', here ? keyOf(ownRange.from, ownRange.to) : null, round, () => api.call('stats', ownRange));
    const peerWords = api.usePeerCall('wordSums', peers, (device) => (known ? { ...rangeFor(device, wordChoices), per: wordChoices.per } : null), roundOf, pageLast);
    const peerSums = api.usePeerCall('sums', peers, (device) => (known ? { ...rangeFor(device, choices), per, stackBy: asked } : null), roundOf, pageLast);
    const peerStats = api.usePeerCall('stats', peers, (device) => (known ? rangeFor(device, choices) : null), roundOf, pageLast);
    const words = useJoined(held, 'joined words', keyOf(wordRange.from, wordRange.to, wordChoices.per, '', ...place), here ? ownWords : null, peerWords, (parts) => mergeWords(sinceSlot(parts, bucketStart(wordRange.from, wordChoices.per))));
    const sums = useJoined(held, 'joined sums', keyOf(from, to, per, stackBy, ...place), here ? ownSums : null, peerSums, (parts) => mergeSums(sinceSlot(parts, firstSlot), stackBy, homeOf, home), [homeOf, stackBy, home]);
    const stats = useJoined(held, 'joined stats', keyOf(from, to, ...place), here ? ownStats : null, peerStats, (parts) => mergeStats(parts, homeOf, Date.now()), [homeOf]);
    const drawnOf = (key: string | null, now: Drawn): Drawn => {
      if (key === null) return now;
      const [start, end, slot, stack] = JSON.parse(key) as [number, number, Choices['per'], Choices['stackBy'] | ''];
      return { from: start, to: end, per: slot, stackBy: stack || now.stackBy };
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

    const readAt = here ? ownSums.at : Math.max(0, ...peerSums.map((answer) => (answer.state === 'ok' ? (answer.at ?? 0) : 0))) || null;
    const slow = sums.loading ? [] : peerSums.flatMap((answer) => (answer.state === 'asking' ? [answer.name] : []));
    const loaded = slow.length > 0 ? `Reading the numbers of ${listed.format(slow)}…` : readAt === null ? null : `Loaded ${clock(readAt)}`;
    const rangeGone = [...peerSums, ...peerStats].filter((answer) => isGone(answer) && summaries.some((other) => other.device === answer.device && !isGone(other)));
    const lines = [...peerSums, ...peerStats, ...summaries].filter((answer) => !rangeGone.some((other) => other.device === answer.device));
    const wordsGone = peerWords.filter((answer) => isGone(answer) && peerSums.some((other) => other.device === answer.device && !isGone(other)));
    const picker = <api.PcFilter value={saved} onChange={(next) => api.setSetting('pcs', next)} />;
    const busy = round > 0 && (sums.busy || stats.busy || words.busy);
    const rangeText = rangeName(choices);
    if (pcs.length < 2 && fill?.filling === false && ownRanks?.models.length === 0 && ownLimits?.length === 0)
      return (
        <div className="flex min-h-0 flex-1 flex-col">
          {phone ? <api.PhoneTitle title="Stats" /> : <h1 className="px-6 pt-5 pb-3 text-xl">Stats</h1>}
          <p className={`text-muted ${phone ? 'px-3 py-1.5' : 'px-6'}`}>No use yet. Tokens, cost, and Limits show here after your first Prompt.</p>
        </div>
      );
    return (
      <div className="@container/stats flex min-h-0 flex-1 flex-col">
        {phone ? (
          <>
            <api.PhoneTitle title="Stats" sub={loaded ?? '\u00a0'} />
            <api.PhoneActions>
              <button type="button" aria-label="Refresh" disabled={busy} onClick={refresh}>
                <api.Icon name="sync" />
              </button>
            </api.PhoneActions>
          </>
        ) : (
          <header className="flex flex-none items-center gap-3 px-6 pt-5 pb-3">
            <h1 className="text-xl">Stats</h1>
            {picker}
            <span className="ml-auto text-sm text-faint" title={readAt === null ? undefined : fullTime(readAt)}>
              {loaded}
            </span>
            <api.BusyButton busy={busy} busyText="Loading…" onClick={refresh} className="btn btn-secondary h-7 min-w-[112px]">
              Refresh
            </api.BusyButton>
          </header>
        )}
        <div className="stats-scroll">
          {phone && pcs.length > 1 ? <div className="page-tools">{picker}</div> : null}
          <api.DeviceLines answers={rangeGone} missing="numbers of this range" />
          <api.DeviceLines answers={lines} missing="numbers" />
          {problems.map((problem) => (
            <p key={problem} role="alert" className="text-red">
              {problem}
            </p>
          ))}
          {here && fill?.filling === true ? <api.Wait text={`Reading the usage: ${whole(fill.done)} of ${whole(fill.total)} Sessions`} delay={0} /> : null}
          {fills.map(({ device, name, value }) => (value.filling ? <api.Wait key={device} text={`Reading the usage of ${name}: ${whole(value.done)} of ${whole(value.total)} Sessions`} delay={0} /> : null))}
          <div className="stats-top">
            <Limits read={limits} />
            <section aria-label="Activity" className="stats-part">
              <h2 className="type-module-title">Activity</h2>
              <Activity summary={summary} waits={summaryWaits} />
              <p className="min-h-5 text-muted">
                {stats.value === null
                  ? null
                  : [`Current streak ${counted(stats.value.streaks.current, 'day', 'days')} · `, `Longest streak ${counted(stats.value.streaks.longest, 'day', 'days')} · `, counted(stats.value.streaks.activeDays, 'active day', 'active days')].map((part) => (
                      <span key={part} className="inline-block whitespace-pre">
                        {part}
                      </span>
                    ))}
              </p>
            </section>
          </div>
          <Graph known={known} source={pick.all && pcs.length > 1 ? 'all your PCs' : listed.format(pick.pcs.map(nameOf))} picked={pick.pcs} choices={{ ...choices, stackBy }} range={{ from, to }} drawn={drawnOf(sums.valueKey, { from, to, per, stackBy })} also={firsts} sums={sums.value} ranks={ranks} loading={sums.loading || (together && words.loading)} partialBefore={partialBefore} partialPeers={partialPeers} choose={choose} />
          <WordsBlock known={known} api={api} choices={wordChoices} range={wordRange} drawn={drawnOf(words.valueKey, { ...wordRange, per: wordChoices.per, stackBy })} choose={(change) => choose({ words: { ...wordChoices, ...change } })} fill={here ? fill : undefined} also={firsts} sums={words.value} loading={words.loading || (together && sums.loading)} missing={wordsGone} />
          <Totals sums={sums.value} loading={sums.loading} range={rangeText} />
          <OtherStats stats={stats.value} loading={stats.loading} round={round} pick={pick} rangeFor={rangeFor} firstPc={pick.pcs[0] === undefined ? thisPc : nameOf(pick.pcs[0])} range={rangeText} />
          <button type="button" className="btn btn-secondary h-7 self-start" onClick={() => void api.runCommand('storage.page')}>
            Open the Storage page
          </button>
        </div>
      </div>
    );
  }

  function PlanValue({ round, pick, rangeFor }: { round: number; pick: PcPick; rangeFor: RangeFor }) {
    const fee = api.useSetting('monthlyPlanFee');
    const { from, to } = rangeFor(null, thisMonth);
    const key = fee === undefined ? null : JSON.stringify([from, to]);
    const own = useRead(held, 'month', pick.here ? key : null, round, () => api.call('sums', { from, to, per: 'month', stackBy: 'model' }));
    const others = api.usePeerCall('sums', pick.peers, (device) => (fee === undefined ? null : { ...rangeFor(device, thisMonth), per: 'month', stackBy: 'model' }), () => round, monthLast);
    const month = useJoined(held, 'joined month', key === null ? null : JSON.stringify([key, ...pick.pcs.map((pc) => pc.deviceId)]), pick.here ? own : null, others, (parts) => parts.flatMap(({ value }) => value.buckets).reduce((sum, bucket) => sum + bucket.cost, 0));
    const monthCost = month.value;
    const without = month.loading ? [] : others.flatMap((answer) => (answer.state !== 'ok' && answer.last == null ? [answer.name] : []));
    return (
      <Tile
        name="Plan value"
        value={fee === undefined ? '–' : monthCost !== null ? cost(monthCost) : pick.here && own.problem !== null ? <span role="alert" className="text-base text-red">The cost of this month could not be read.</span> : month.loading ? <api.Wait text="Reading the cost of this month…" /> : '–'}
        note={
          fee === undefined ? (
            <button type="button" className="text-acc2 hover:underline" onClick={() => api.openSettings(api.name)}>
              Set the monthly plan fee
            </button>
          ) : (
            `this month at API prices${without.length === 0 ? '' : `, without ${listed.format(without)}`}. Plan fee ${cost(fee)}`
          )
        }
      />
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
          {bad && (
            <span role="alert" className="text-sm text-red">
              An amount above 0, such as 100
            </span>
          )}
          <span className="text-muted">$</span>
          <input type="text" inputMode="decimal" aria-label="Monthly plan fee (USD)" aria-invalid={bad} placeholder="100" className="field h-7 w-24 text-right" value={text} onChange={(event) => change(event.target.value)} onBlur={() => setText(null)} />
        </api.SettingRow>
        <ModelColors />
      </>
    );
  }

  const colorName = (rank: number): string => (rank === modelColorCount - 1 ? 'Other models' : `Model ${rank + 1}`);

  const colorNames = Array.from({ length: modelColorCount }, (_, rank) => `Color of ${colorName(rank)}`);

  function ModelColors() {
    const colors = api.useSetting('modelColors') ?? [];
    const models = api.useData('ranks')?.models ?? [];
    function setColor(rank: number, color: string | null): void {
      const next = Array.from({ length: modelColorCount }, (_, index) => (index === rank ? color : (colors[index] ?? null)));
      while (next.length > 0 && next.at(-1) === null) next.pop();
      api.setSetting('modelColors', next.length === 0 ? undefined : next);
    }
    return (
      <div role="group" aria-label="Color of each model" data-part="" className="flex flex-col pt-5">
        <h3>Color of each model</h3>
        <p className="setting-line">The most used model has the first color.</p>
        {Array.from({ length: modelColorCount }, (_, rank) => {
          const name = colorName(rank);
          const model = models[rank];
          return (
            <api.SettingRow key={rank} name={`Color of ${name}`} label={model === undefined || rank === modelColorCount - 1 ? name : modelTitle(model)} setting="modelColors" changed={colors[rank] != null} onReset={() => setColor(rank, null)} {...(model === undefined && rank < modelColorCount - 1 ? { note: 'No model yet' } : {})}>
              <input
                type="color"
                aria-label={`Color of ${name}`}
                className="h-6 w-10 cursor-pointer bg-transparent"
                value={colors[rank] ?? getComputedStyle(document.documentElement).getPropertyValue(modelVariable(rank)).trim()}
                onChange={(event) => setColor(rank, event.target.value)}
              />
            </api.SettingRow>
          );
        })}
      </div>
    );
  }

  function Activity({ summary, waits }: { summary: Summary | undefined; waits: boolean }) {
    return (
      <>
        <div className="stats-spans">
          {spans.map(([label, span]) => (
            <div key={span} role="group" aria-label={label}>
              <p className="text-muted">{label}</p>
              {summary !== undefined ? (
                <>
                  <p className="stats-span-main">
                    {compact.format(summary[span].tokens)} <span className="text-sm text-muted">tokens</span>
                  </p>
                  <p className="text-muted">{cost(summary[span].cost)}</p>
                </>
              ) : span === 'today' && waits ? (
                <api.Wait text="Reading…" />
              ) : (
                <>
                  <p className="stats-span-main text-faint">–</p>
                  <p>&nbsp;</p>
                </>
              )}
            </div>
          ))}
        </div>
        <p className="text-sm text-faint">Cost at API prices</p>
        <Heatmap days={summary?.heatmap ?? []} now={Math.max(Date.now(), summary?.heatmap.at(-1)?.day ?? 0)} />
      </>
    );
  }

  function Summary() {
    const limits = useLast(held, 'limits', api.useData('limits'));
    const { here, peers } = api.usePcPick(api.useSetting('pcs'));
    const own = useLast(held, 'summary', api.useData('summary'));
    const answers = api.usePeerData('summary', peers, undefined, true);
    const asks = answers.filter((answer) => answer.state === 'asking' && answer.last == null);
    const slow = usePatience(asks.length > 0);
    const waits = (here && own === undefined) || (asks.length > 0 && !slow);
    const parts = partsOf(here ? own : undefined, knownAnswers(answers));
    const summary = keepShown(held, 'last summary', waits, parts.length === 0 ? undefined : mergeSummary(parts, Date.now()));
    const open = (): void => api.openPage(`${api.name}.main`);
    return (
      <div className="@container/stats flex cursor-pointer flex-col gap-3" onClick={open}>
        <LimitCards limits={limits} wait={<api.Wait text="Reading the Limit readings…" />} />
        <Activity summary={summary} waits={waits || asks.length > 0} />
        {slow && <p className="text-sm text-faint">Reading the numbers of {listed.format(asks.map((answer) => answer.name))}…</p>}
        <api.DeviceLines answers={answers} missing="numbers" />
        <button type="button" className="btn btn-plain -ml-2 h-7 self-start px-2 text-muted" onClick={(event) => (event.stopPropagation(), open())}>
          Open the Stats page
        </button>
      </div>
    );
  }

  const SummaryPick = () => <api.PcFilter value={api.useSetting('pcs')} onChange={(pcs) => api.setSetting('pcs', pcs)} />;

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
    modules: [{ id: 'summary', place: 'new-session', title: 'Stats', component: Summary, header: SummaryPick }],
    settings: { title: 'Stats', line: 'The plan fee and the color of each model', names: ['Monthly plan fee', ...colorNames], words: { 'Monthly plan fee': 'cost price subscription', ...Object.fromEntries(colorNames.map((name) => [name, 'colors'])) }, component: StatsSettings },
    pages: [{ id: 'main', title: 'Stats', component: StatsPage, button: {} }],
    commands: [
      { name: 'open', title: 'Open the Stats page', run: () => api.openPage(`${api.name}.main`) },
      { name: 'page', title: 'Open the Stats page', slash: 'stats', run: () => api.openPage(`${api.name}.main`) },
      { name: 'usage', title: 'Show the usage of this Session', slash: 'usage', run: sessionNotice },
      { name: 'cost', title: 'Show the cost of this Session', slash: 'cost', run: sessionNotice },
    ],
  };
});
