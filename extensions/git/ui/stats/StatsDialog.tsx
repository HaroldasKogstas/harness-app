import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { dayWithYear, sortRows, type z } from '@harness/extension-api';
import type { Stats } from '../../shared.ts';
import type { GitUi } from '../Page.tsx';
import { waitTexts } from '../dialog/texts.ts';
import { treemap } from './treemap.ts';

type Result = z.infer<typeof Stats>;
type Range = 'all' | 'year' | '90d' | '30d' | '7d' | 'custom';
type Per = 'day' | 'week' | 'month';
type Column = { key: string; label: string; tip: string; value: number };

const day = 24 * 60 * 60 * 1000;
const rangeNames: Record<Range, string> = { all: 'All time', year: '12 months', '90d': '90 days', '30d': '30 days', '7d': '7 days', custom: 'Custom' };
const rangeDays: Partial<Record<Range, number>> = { year: 365, '90d': 90, '30d': 30, '7d': 7 };
const weekdayNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const authorsList = 'git.stats.authors';
const mapBox = { x: 0, y: 0, width: 1000, height: 320 };

const startOfDay = (time: number): number => {
  const date = new Date(time);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
};

const dateValue = (time: number | null): string => {
  if (time === null) return '';
  const date = new Date(time);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

const timeOfDate = (value: string): number | null => (value === '' ? null : new Date(`${value}T00:00:00`).getTime());

const counted = (count: number, one: string, many = `${one}s`): string => `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`;

function bucketOf(time: number, per: Per): number {
  const date = new Date(time);
  if (per === 'month') return new Date(date.getFullYear(), date.getMonth(), 1).getTime();
  if (per === 'week') return new Date(date.getFullYear(), date.getMonth(), date.getDate() - ((date.getDay() + 6) % 7)).getTime();
  return startOfDay(time);
}

function nextBucket(time: number, per: Per): number {
  const date = new Date(time);
  if (per === 'month') return new Date(date.getFullYear(), date.getMonth() + 1, 1).getTime();
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + (per === 'week' ? 7 : 1)).getTime();
}

function bucketName(time: number, per: Per, long: boolean): string {
  const full = dayWithYear(time);
  if (per === 'month') return full.slice(full.indexOf(' ') + 1);
  const text = long ? full : full.slice(0, full.lastIndexOf(' '));
  return per === 'week' && long ? `Week of ${text}` : text;
}

export function timeline(days: Result['days'], from: number | null, to: number | null): { per: Per; columns: Column[] } {
  const first = from ?? days[0]?.day ?? null;
  const last = to === null ? (days.at(-1)?.day ?? first) : to - 1;
  if (first === null || last === null) return { per: 'day', columns: [] };
  const span = (last - first) / day;
  const per: Per = span <= 62 ? 'day' : span <= 730 ? 'week' : 'month';
  const counts = new Map<number, number>();
  for (const row of days) counts.set(bucketOf(row.day, per), (counts.get(bucketOf(row.day, per)) ?? 0) + row.commits);
  const columns: Column[] = [];
  for (let start = bucketOf(first, per); start <= last; start = nextBucket(start, per)) {
    const value = counts.get(start) ?? 0;
    columns.push({ key: String(start), label: bucketName(start, per, false), tip: `${bucketName(start, per, true)}: ${counted(value, 'commit')}`, value });
  }
  return { per, columns };
}

function Bars({ label, columns, color, labelEvery = 1 }: { label: string; columns: readonly Column[]; color: string; labelEvery?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const highest = Math.max(1, ...columns.map((column) => column.value));
  const hovered = hover === null ? undefined : columns[hover];
  return (
    <div className="relative flex flex-col gap-1" onMouseLeave={() => setHover(null)}>
      <div role="img" aria-label={label} className="grid h-28 items-end border-b border-line2" style={{ gridTemplateColumns: `repeat(${Math.max(1, columns.length)}, minmax(0, 1fr))` }}>
        {columns.map((column, index) => (
          <div key={column.key} data-testid="stats-slot" className={`flex h-full items-end justify-center ${hover === index ? 'bg-hover' : ''}`} onMouseEnter={() => setHover(index)}>
            {column.value > 0 ? <div className="w-4/5 max-w-10 rounded-t-sm" style={{ height: `${(column.value / highest) * 100}%`, backgroundColor: color }} /> : null}
          </div>
        ))}
      </div>
      <div className="grid text-xs text-faint" aria-hidden="true" style={{ gridTemplateColumns: `repeat(${Math.max(1, columns.length)}, minmax(0, 1fr))` }}>
        {columns.map((column, index) => (
          <span key={column.key} className="overflow-visible text-center whitespace-nowrap">
            {index % labelEvery === 0 ? column.label : ''}
          </span>
        ))}
      </div>
      {hovered === undefined || hover === null ? null : (
        <div
          role="tooltip"
          className="pointer-events-none absolute top-0 z-20 rounded-[3px] border border-line2 bg-raised px-2 py-1 text-sm leading-4 whitespace-nowrap shadow-(--shadow-float)"
          style={{ left: `${((hover + 0.5) / columns.length) * 100}%`, transform: `translateX(${(hover + 0.5) / columns.length > 0.7 ? '-100%' : (hover + 0.5) / columns.length < 0.3 ? '0' : '-50%'})` }}
        >
          {hovered.tip}
        </div>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-2 rounded-[3px] border border-line2 p-3">
      <h3 className="type-module-title">{title}</h3>
      {children}
    </section>
  );
}

function Authors({ api, result }: { api: GitUi; result: Result }) {
  const phone = api.usePhone();
  const sort = api.useListSort(authorsList);
  const rows = sortRows(result.authors, sort, { name: (row) => row.name.toLowerCase(), commits: (row) => row.commits });
  const most = Math.max(1, ...result.authors.map((row) => row.commits));
  if (rows.length === 0) return <p className="text-faint">No commits</p>;
  return (
    <div className="max-h-64 overflow-y-auto">
      <table aria-label="Commits by author" className="w-full table-fixed text-left">
        <thead className="text-muted">
          <tr className="align-baseline">
            <api.SortHeader list={authorsList} column="name" first="asc" className="pr-3 font-normal">
              Author
            </api.SortHeader>
            <api.SortHeader list={authorsList} column="commits" className={`pr-4 text-right font-normal ${phone ? 'w-28' : 'w-24'}`}>
              Commits
            </api.SortHeader>
            <th className={`font-normal ${phone ? 'w-1/4' : 'w-2/5'}`}>Share</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={`${row.email}\n${row.name}`}>
              <td className={`pr-3 ${phone ? '[overflow-wrap:anywhere]' : 'truncate'}`} title={row.email}>
                {row.name}
                {!phone && <span className="text-faint"> {row.email}</span>}
              </td>
              <td className="pr-4 text-right tabular-nums">{row.commits.toLocaleString('en-US')}</td>
              <td>
                <div className="flex items-center gap-2">
                  <div className="h-2 rounded-sm" style={{ width: `${(row.commits / most) * (phone ? 50 : 80)}%`, backgroundColor: 'var(--chart-1)' }} />
                  <span className="text-faint tabular-nums">{Math.round((row.commits / Math.max(1, result.total)) * 100)}%</span>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FileMap({ files }: { files: Result['files'] }) {
  const tops = useMemo(() => {
    const totals = new Map<string, number>();
    for (const file of files) {
      const top = file.path.includes('/') ? (file.path.split('/')[0] ?? '') : '';
      totals.set(top, (totals.get(top) ?? 0) + file.changes);
    }
    return [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name);
  }, [files]);
  const cells = useMemo(() => treemap(files, (file) => file.changes, mapBox), [files]);
  if (files.length === 0) return <p className="text-faint">No changed files</p>;
  const colorOf = (path: string): string => {
    const top = path.includes('/') ? (path.split('/')[0] ?? '') : '';
    return `var(--chart-${(Math.max(0, tops.indexOf(top)) % 8) + 1})`;
  };
  return (
    <>
      <ul aria-label="Top folders" className="flex flex-wrap gap-3">
        {tops.slice(0, 8).map((top, index) => (
          <li key={top} className="flex items-center gap-1 text-muted">
            <span className="inline-block size-2 rounded-full" style={{ backgroundColor: `var(--chart-${index + 1})` }} />
            {top === '' ? 'Top folder' : top}
          </li>
        ))}
      </ul>
      <div role="img" aria-label="Files by their count of changes" className="relative h-80 w-full overflow-hidden rounded-[3px] bg-well">
      {cells.map((cell) => {
        const name = cell.item.path.split('/').at(-1) ?? cell.item.path;
        const big = cell.width > 70 && cell.height > 22;
        return (
          <div
            key={cell.item.path}
            title={`${cell.item.path}: ${counted(cell.item.changes, 'change')}`}
            className="absolute overflow-hidden border border-well px-1 text-xs leading-tight text-text"
            style={{ left: `${(cell.x / mapBox.width) * 100}%`, top: `${(cell.y / mapBox.height) * 100}%`, width: `${(cell.width / mapBox.width) * 100}%`, height: `${(cell.height / mapBox.height) * 100}%`, backgroundColor: colorOf(cell.item.path), opacity: 0.85 }}
          >
            {big ? (
              <span className="block truncate">
                {name} <span className="opacity-75">{cell.item.changes}</span>
              </span>
            ) : null}
          </div>
        );
      })}
      </div>
    </>
  );
}

export function StatsDialog({ api, repo, name, onClose }: { api: GitUi; repo: string; name: string; onClose(): void }) {
  const phone = api.usePhone();
  const [range, setRange] = useState<Range>('all');
  const [custom, setCustom] = useState<{ from: number | null; to: number | null }>({ from: null, to: null });
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [now] = useState(() => Date.now());
  const days = rangeDays[range];
  const from = range === 'custom' ? custom.from : days === undefined ? null : startOfDay(now) - (days - 1) * day;
  const to = range === 'custom' && custom.to !== null ? custom.to + day : null;

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError(null);
    api.call('stats', { repo, from, to }).then(
      (answer) => {
        if (!current) return;
        setResult(answer);
        setLoading(false);
      },
      (failure: unknown) => {
        if (!current) return;
        setError(`The statistics could not be read: ${failure instanceof Error ? failure.message : String(failure)}`);
        setLoading(false);
      },
    );
    return () => {
      current = false;
    };
  }, [repo, from, to]);

  const time = useMemo(() => (result === null ? null : timeline(result.days, from, to)), [result, from, to]);
  const weekdays = result?.weekdays.map((value, index) => ({ key: String(index), label: (weekdayNames[index] ?? '').slice(0, 3), tip: `${weekdayNames[index] ?? ''}: ${counted(value, 'commit')}`, value })) ?? [];
  const hours = result?.hours.map((value, index) => ({ key: String(index), label: String(index), tip: `${String(index).padStart(2, '0')}:00 to ${String(index).padStart(2, '0')}:59: ${counted(value, 'commit')}`, value })) ?? [];

  return (
    <api.Dialog
      title={`Repository statistics: ${name}`}
      wide
      onClose={onClose}
      footer={
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          Close
        </button>
      }
    >
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-1">
          Range
          <api.Select<Range> label="Range" value={range} options={(Object.keys(rangeNames) as Range[]).map((value) => ({ value, label: rangeNames[value] }))} onChange={setRange} />
        </label>
        {range === 'custom' ? (
          <>
            <api.DateField label="From" value={dateValue(custom.from)} onChange={(value) => setCustom((old) => ({ ...old, from: timeOfDate(value) }))} />
            <api.DateField label="To" value={dateValue(custom.to)} onChange={(value) => setCustom((old) => ({ ...old, to: timeOfDate(value) }))} />
          </>
        ) : null}
        {result === null ? null : (
          <span className="text-muted">
            {counted(result.total, 'commit')} by {counted(result.authors.length, 'author')} on the current branch
          </span>
        )}
        {loading ? <api.Wait text={waitTexts.stats} /> : null}
      </div>
      {error === null ? null : (
        <p role="alert" className="text-red">
          {error}
        </p>
      )}
      {result === null ? null : (
        <div className={`flex flex-col gap-3 ${loading ? 'opacity-40' : ''}`}>
          <Section title="Commits over time">
            {time === null || time.columns.length === 0 ? <p className="text-faint">No commits</p> : <Bars label="Commits over time" columns={time.columns} color="var(--chart-1)" labelEvery={Math.max(1, Math.ceil(time.columns.length / (phone ? 5 : 8)))} />}
          </Section>
          <Section title="Commits by author">
            <Authors api={api} result={result} />
          </Section>
          <div className={phone ? 'flex flex-col gap-3' : 'grid grid-cols-[2fr_5fr] gap-3'}>
            <Section title="By weekday">
              <Bars label="Commits by weekday" columns={weekdays} color="var(--chart-3)" />
            </Section>
            <Section title="By hour">
              <Bars label="Commits by hour" columns={hours} color="var(--chart-7)" labelEvery={3} />
            </Section>
          </div>
          <Section title="Files by their count of changes">
            <FileMap files={result.files} />
            {result.files.length >= 400 ? <p className="text-faint">The 400 files with the most changes</p> : null}
          </Section>
        </div>
      )}
    </api.Dialog>
  );
}
