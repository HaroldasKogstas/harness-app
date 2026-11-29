import { useEffect, useState } from 'react';
import { defineUi, sortRows, type PageProps, type SortValue } from '@harness/extension-api';
import { DiskUse, HarnessData } from './disk-ui.tsx';
import { defaultFilters, origins, shared, type Filters, type HarnessSizes, type Row } from './shared.ts';
import { size } from './size.ts';

const dayMs = 24 * 60 * 60 * 1000;

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const sections = [
  ['sessions', 'Sessions'],
  ['disk', 'Disk use'],
  ['harness', 'Harness data'],
] as const;

type Section = (typeof sections)[number][0];

const originNames = { app: 'App', cli: 'CLI', rider: 'Rider', harness: 'Harness' } as const;

const marksOf = (row: Row): string => [row.archived ? 'Archived' : '', row.unimportant ? 'Unimportant' : ''].filter(Boolean).join(', ');

const sessionColumns: Array<[string, string, string, 'asc' | 'desc', (row: Row) => SortValue]> = [
  ['name', 'Name', '', 'asc', (row) => row.name ?? row.sessionId.slice(0, 8)],
  ['project', 'Project', 'w-[140px]', 'asc', (row) => row.project?.name ?? null],
  ['origin', 'Origin', 'w-[72px]', 'asc', (row) => originNames[row.origin]],
  ['activity', 'Last activity', 'w-[110px]', 'desc', (row) => row.lastActivity],
  ['created', 'Created', 'w-[96px]', 'desc', (row) => row.created],
  ['size', 'Size', 'w-[80px] text-right', 'desc', (row) => row.size],
  ['marks', 'Marks', 'w-[120px]', 'asc', (row) => marksOf(row) || null],
];

const sessionSorts = Object.fromEntries(sessionColumns.map(([id, , , , value]) => [id, value]));

export function shownRows(rows: readonly Row[], filters: Filters, now: number): Row[] {
  return rows
    .filter((row) => row.leftOut === null)
    .filter((row) => filters.inactiveDays === null || (row.lastActivity ?? 0) <= now - filters.inactiveDays * dayMs)
    .filter((row) => filters.mark === 'any' || (filters.mark === 'archived' ? row.archived : row.unimportant))
    .filter((row) => filters.project === null || row.project?.path === filters.project)
    .filter((row) => !filters.folderGone || row.project?.folderGone === true)
    .filter((row) => filters.origins.includes(row.origin))
    .sort((a, b) => b.size - a.size);
}

export default defineUi(shared, (api) => {
  function StoragePage(_props: PageProps) {
    const [section, setSection] = useState<Section>('sessions');
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3 p-6">
        <h1 className="text-xl">Storage</h1>
        <div role="group" aria-label="Sections" className="flex gap-1.5">
          {sections.map(([id, title]) => (
            <button key={id} type="button" aria-pressed={section === id} onClick={() => setSection(id)} className={`chip ${section === id ? 'text-text' : 'text-faint'}`}>
              {title}
            </button>
          ))}
        </div>
        {section === 'sessions' && <SessionList />}
        {section === 'disk' && <DiskSection />}
        {section === 'harness' && <HarnessSection />}
      </div>
    );
  }

  function DiskSection() {
    return <DiskUse view={api.useData('disk')} onRefresh={() => api.call('refresh', {})} parts={api} />;
  }

  function HarnessSection() {
    const [sizes, setSizes] = useState<HarnessSizes | null>(null);
    const [problem, setProblem] = useState<string | null>(null);
    useEffect(() => {
      api.call('harnessData', {}).then(setSizes, (error: unknown) => setProblem(`The sizes could not be read: ${messageOf(error)}`));
    }, []);
    if (problem !== null)
      return (
        <p role="alert" className="text-red">
          {problem}
        </p>
      );
    return <HarnessData sizes={sizes} parts={api} />;
  }

  function SessionList() {
    const last = api.useData('last');
    const [filters, setFilters] = useState<Filters | null>(null);
    const [rows, setRows] = useState<Row[] | null>(null);
    const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
    const [confirm, setConfirm] = useState<{ ids: string[]; plan: Awaited<ReturnType<typeof api.call<'plan'>>> | null } | null>(null);
    const [done, setDone] = useState<string | null>(null);
    const [moving, setMoving] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const [now, setNow] = useState(Date.now);
    const current = filters ?? last ?? defaultFilters;

    const load = (): void => {
      setNow(Date.now());
      api.call('list', {}).then(setRows, (error: unknown) => setProblem(`The Session list could not be read: ${messageOf(error)}`));
    };
    useEffect(load, []);

    const choose = (change: Partial<Filters>): void => {
      const next = { ...current, ...change };
      setFilters(next);
      setSelected(new Set());
      void api.call('remember', next);
    };
    const shown = rows === null ? [] : shownRows(rows, current, now);
    const sorted = sortRows(shown, api.useListSort('storage.sessions'), sessionSorts);
    const projects = [...new Map((rows ?? []).flatMap((row) => (row.project === null ? [] : [[row.project.path, row.project.name] as const]))).entries()].sort((a, b) => a[1].localeCompare(b[1], undefined, { sensitivity: 'base' }));

    const startDelete = (): void => {
      const ids = shown.filter((row) => selected.has(row.sessionId)).map((row) => row.sessionId);
      setConfirm({ ids, plan: null });
      api.call('plan', { sessionIds: ids }).then(
        (plan) => setConfirm((state) => (state === null ? null : { ...state, plan })),
        (error: unknown) => {
          setConfirm(null);
          setProblem(`The Delete could not read the Session files: ${messageOf(error)}`);
        },
      );
    };
    const runDelete = (ids: string[]): void => {
      setConfirm(null);
      setMoving(true);
      api
        .call('run', { sessionIds: ids })
        .finally(() => setMoving(false))
        .then(
          (result) => {
            setDone([`Moved ${result.moved.length} ${result.moved.length === 1 ? 'Session' : 'Sessions'} (${size(result.size)}) to the Recycle Bin.`, ...result.kept.map((item) => `Kept ${item.sessionId.slice(0, 8)}: ${item.reason}`)].join(' '));
            setSelected(new Set());
            setRows((list) => (list === null ? null : list.filter((row) => !result.moved.includes(row.sessionId))));
          },
          (error: unknown) => setProblem(`The Delete failed: ${messageOf(error)}`),
        );
    };

    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        <div role="group" aria-label="Filters" className="flex flex-wrap items-center gap-1.5">
          <api.Select
            label="Activity"
            value={current.inactiveDays}
            options={[
              { value: 30, label: 'No activity for 30 days' },
              { value: 60, label: 'No activity for 60 days' },
              { value: 90, label: 'No activity for 90 days' },
              { value: null, label: 'Any activity' },
            ]}
            onChange={(inactiveDays) => choose({ inactiveDays })}
          />
          <api.Select
            label="Mark"
            value={current.mark}
            options={[
              { value: 'any', label: 'Any Mark' },
              { value: 'archived', label: 'Archived' },
              { value: 'unimportant', label: 'Unimportant' },
            ]}
            onChange={(mark) => choose({ mark })}
          />
          <api.Select label="Project" value={current.project} options={[{ value: null, label: 'All Projects' }, ...projects.map(([path, name]) => ({ value: path, label: name, title: path }))]} onChange={(project) => choose({ project })} />
          <button type="button" aria-pressed={current.folderGone} onClick={() => choose({ folderGone: !current.folderGone })} className={`chip ${current.folderGone ? 'text-text' : 'text-faint'}`}>
            Folder gone
          </button>
          {origins.map((origin) => {
            const on = current.origins.includes(origin);
            return (
              <button key={origin} type="button" aria-pressed={on} onClick={() => choose({ origins: on ? current.origins.filter((item) => item !== origin) : [...current.origins, origin] })} className={`chip ${on ? 'text-text' : 'text-faint'}`}>
                {originNames[origin]}
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setSelected(new Set(shown.map((row) => row.sessionId)))} className="btn btn-secondary">
            Select all shown
          </button>
          <api.BusyButton busy={moving} busyText="Moving to the Recycle Bin…" disabled={selected.size === 0} onClick={startDelete} className="btn btn-secondary">
            Delete
          </api.BusyButton>
          <span data-testid="storage-count" className="font-mono text-[11px] text-faint">
            {rows === null ? '' : `${shown.length} ${shown.length === 1 ? 'Session' : 'Sessions'}, ${size(shown.reduce((sum, row) => sum + row.size, 0))}`}
          </span>
        </div>
        {problem !== null && (
          <p role="alert" className="text-red">
            {problem}
          </p>
        )}
        {done !== null && (
          <p role="status" className="text-acc2">
            {done}
          </p>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto">
          <table className="w-full table-fixed text-[13px]">
            <thead className="text-left font-mono text-[11px] text-faint">
              <tr>
                <th className="w-[32px]" />
                {sessionColumns.map(([id, name, width, first]) => (
                  <api.SortHeader key={id} list="storage.sessions" column={id} first={first} className={`px-2 ${width}`}>
                    {name}
                  </api.SortHeader>
                ))}
              </tr>
            </thead>
            <tbody>
              {sorted.map((row) => (
                <tr key={row.sessionId} data-testid="storage-row" data-session={row.sessionId} className="border-b border-line">
                  <td className="px-2">
                    <api.Checkbox
                      label={`Select ${row.name ?? row.sessionId.slice(0, 8)}`}
                      checked={selected.has(row.sessionId)}
                      onChange={() => setSelected((set) => (set.has(row.sessionId) ? new Set([...set].filter((id) => id !== row.sessionId)) : new Set([...set, row.sessionId])))}
                    />
                  </td>
                  <td className="truncate px-2">{row.name ?? row.sessionId.slice(0, 8)}</td>
                  <td className="truncate px-2" title={row.project?.path}>
                    {row.project?.name ?? 'No Project'}
                  </td>
                  <td className="px-2">{originNames[row.origin]}</td>
                  <td className="px-2 font-mono text-[11px]">{row.lastActivity === null ? '' : new Date(row.lastActivity).toLocaleDateString()}</td>
                  <td className="px-2 font-mono text-[11px]">{row.created === null ? '' : new Date(row.created).toLocaleDateString()}</td>
                  <td className="px-2 text-right font-mono text-[11px]">{size(row.size)}</td>
                  <td className="px-2 text-[11px] text-muted">{marksOf(row)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows === null && problem === null && <api.Wait text="Reading the Session files…" className="px-2 py-1.5" />}
        </div>
        {confirm !== null && <api.DeleteConfirm plan={confirm.plan} onConfirm={() => runDelete(confirm.ids)} onClose={() => setConfirm(null)} />}
      </div>
    );
  }

  return {
    pages: [{ id: 'main', title: 'Storage', component: StoragePage, button: {} }],
    commands: [{ name: 'page', title: 'Open the Storage page', slash: 'storage', run: () => api.openPage(`${api.name}.main`) }],
  };
});
