import { useEffect, useMemo, useRef, useState } from 'react';
import { compareTextLoose, day, defineUi, deviceChoice, fullTime, okAnswers, sortRows, z, type PageProps, type PeerDevice, type SortValue } from '@harness/extension-api';
import { DiskUse, HarnessData, head } from './disk-ui.tsx';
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

const PageState = z.object({ section: z.enum(['sessions', 'disk', 'harness']) });

const whole = (count: number): string => count.toLocaleString('en-US');
const countOf = (count: number): string => `${whole(count)} ${count === 1 ? 'Session' : 'Sessions'}`;
const nameOf = (row: Row): string => row.name ?? row.sessionId.slice(0, 8);

const originNames = { app: 'App', cli: 'CLI', rider: 'Rider', harness: 'Harness' } as const;

const marksOf = (row: Row): string => [row.archived ? 'Archived' : '', row.unimportant ? 'Unimportant' : ''].filter(Boolean).join(', ');

const sessionColumns: Array<[string, string, string, 'asc' | 'desc', (row: Row) => SortValue]> = [
  ['name', 'Name', '', 'asc', nameOf],
  ['project', 'Project', 'w-[132px]', 'asc', (row) => row.project?.name ?? null],
  ['origin', 'Origin', 'w-[70px]', 'asc', (row) => originNames[row.origin]],
  ['activity', 'Last activity', 'w-[100px]', 'desc', (row) => row.lastActivity],
  ['created', 'Created', 'w-[84px]', 'desc', (row) => row.created],
  ['size', 'Size', 'w-[78px] text-right', 'desc', (row) => row.size],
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

export function hiddenText(rows: readonly Row[], filters: Filters, now: number): string {
  const shown = shownRows(rows, filters, now).length;
  const free = rows.filter((row) => row.leftOut === null);
  const young = filters.inactiveDays === null ? 0 : shownRows(rows, { ...filters, inactiveDays: null }, now).length - shown;
  const other = free.length - shown - young;
  const kept = rows.length - free.length;
  const parts = [
    young === 0 ? '' : `${whole(young)} with activity in the last ${filters.inactiveDays} days`,
    other === 0 ? '' : `${whole(other)} by the other filters`,
    kept === 0 ? '' : `${whole(kept)} that ${kept === 1 ? 'is' : 'are'} in a Tab, pinned, or in use`,
  ].filter((part) => part !== '');
  return parts.length === 0 ? '' : `Not in the list: ${parts.join(', ')}.`;
}

export default defineUi(shared, (api) => {
  function StoragePage({ state, setState }: PageProps) {
    const kept = PageState.safeParse(state).data?.section;
    const [section, setSection] = useState<Section>(kept ?? 'sessions');
    useEffect(() => {
      if (kept !== undefined) setSection(kept);
    }, [kept]);
    const pcs = api.usePeerDevices();
    const last = api.useData('last');
    const [filters, setFilters] = useState<Filters | null>(null);
    const current = filters ?? last ?? defaultFilters;
    const choice = deviceChoice(pcs, current.device, 'this');
    const peer = choice.peers[0] ?? null;
    const device = peer?.deviceId ?? null;
    const choose = (change: Partial<Filters>): void => {
      const next = { ...current, ...change };
      setFilters(next);
      void api.call('remember', next);
    };
    const show = (next: Section): void => {
      setSection(next);
      setState({ section: next });
    };
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3 p-6">
        <div className="flex items-center gap-3">
          <h1 className="text-xl">Storage</h1>
          <api.DeviceFilter value={choice.value} onChange={(next) => choose({ device: next, project: null })} />
        </div>
        <div role="group" aria-label="Sections" className="flex gap-1.5">
          {sections.map(([id, title]) => (
            <button key={id} type="button" aria-pressed={section === id} onClick={() => show(id)} className={`chip ${section === id ? 'text-text' : 'text-faint'}`}>
              {title}
            </button>
          ))}
        </div>
        {peer !== null && !peer.online ? (
          <p className="text-faint">{`${peer.name} is offline, so its files are missing.`}</p>
        ) : (
          <>
            {section === 'sessions' && <SessionList key={device} peer={peer} current={current} choose={choose} />}
            {section === 'disk' && (peer === null ? <DiskSection /> : <PeerDiskSection peer={peer} />)}
            {section === 'harness' && <HarnessSection key={device} device={device} />}
          </>
        )}
      </div>
    );
  }

  function DiskSection() {
    return <DiskUse view={api.useData('disk')} onRefresh={() => api.call('refresh', {})} parts={api} />;
  }

  function PeerDiskSection({ peer }: { peer: PeerDevice }) {
    const answers = api.usePeerData(
      'disk',
      useMemo(() => [peer], [peer]),
    );
    if (answers.some((answer) => answer.state === 'missing')) return <api.DeviceLines answers={answers} missing="files" />;
    return <DiskUse view={okAnswers(answers)[0]?.value} onRefresh={() => api.call('refresh', {}, { device: peer.deviceId })} parts={api} />;
  }

  function HarnessSection({ device }: { device: string | null }) {
    const [sizes, setSizes] = useState<HarnessSizes | null>(null);
    const [problem, setProblem] = useState<string | null>(null);
    useEffect(() => {
      api.call('harnessData', {}, { device }).then(setSizes, (error: unknown) => setProblem(`The sizes could not be read: ${messageOf(error)}`));
    }, []);
    if (problem !== null)
      return (
        <p role="alert" className="text-red">
          {problem}
        </p>
      );
    return <HarnessData sizes={sizes} parts={api} />;
  }

  function SessionList({ peer, current, choose: change }: { peer: PeerDevice | null; current: Filters; choose(change: Partial<Filters>): void }) {
    const device = peer?.deviceId ?? null;
    const [rows, setRows] = useState<Row[] | null>(null);
    const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
    const [confirm, setConfirm] = useState<{ ids: string[]; plan: Awaited<ReturnType<typeof api.call<'plan'>>> | null } | null>(null);
    const [done, setDone] = useState<string | null>(null);
    const [moving, setMoving] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const [now, setNow] = useState(Date.now);
    const range = useRef<{ from: string | null; shift: boolean }>({ from: null, shift: false });
    const load = (): void => {
      setNow(Date.now());
      api.call('list', {}, { device }).then(
        (list) => {
          setRows(list);
          setProblem(null);
        },
        (error: unknown) => setProblem(`The Session list could not be read: ${messageOf(error)}`),
      );
    };
    useEffect(load, []);

    const choose = (next: Partial<Filters>): void => {
      setSelected(new Set());
      change(next);
    };
    const shown = rows === null ? [] : shownRows(rows, current, now);
    const sorted = sortRows(shown, api.useListSort('storage.sessions'), sessionSorts);
    const projects = [...new Map((rows ?? []).flatMap((row) => (row.project === null ? [] : [[row.project.path, row.project.name] as const]))).entries()].sort((a, b) => compareTextLoose(a[1], b[1]));

    const picked = shown.filter((row) => selected.has(row.sessionId));
    const all = shown.length > 0 && picked.length === shown.length;
    const marked = shown.some((row) => marksOf(row) !== '');
    const hidden = rows === null ? '' : hiddenText(rows, current, now);
    const sizeOf = (list: readonly Row[]): string => size(list.reduce((sum, row) => sum + row.size, 0));

    const toggle = (sessionId: string): void => {
      const { from, shift } = range.current;
      range.current = { from: sessionId, shift: false };
      const next = new Set(selected);
      const on = !next.has(sessionId);
      const places = [from, sessionId].map((id) => sorted.findIndex((row) => row.sessionId === id)).sort((a, b) => a - b);
      const [first = -1, last = -1] = places;
      const touched = shift && first >= 0 ? sorted.slice(first, last + 1).map((row) => row.sessionId) : [sessionId];
      for (const id of touched) {
        if (on) next.add(id);
        else next.delete(id);
      }
      setSelected(next);
    };

    const startDelete = (): void => {
      const ids = picked.map((row) => row.sessionId);
      setConfirm({ ids, plan: null });
      api.call('plan', { sessionIds: ids }, { device }).then(
        (plan) => setConfirm((state) => (state?.ids === ids ? { ...state, plan } : state)),
        (error: unknown) => {
          setConfirm((state) => (state?.ids === ids ? null : state));
          setProblem(`The Delete could not read the Session files: ${messageOf(error)}`);
        },
      );
    };
    const runDelete = (ids: string[]): void => {
      setConfirm(null);
      setDone(null);
      setProblem(null);
      setMoving(true);
      api
        .call('run', { sessionIds: ids }, { device })
        .finally(() => setMoving(false))
        .then(
          (result) => {
            const names = new Map((rows ?? []).map((row) => [row.sessionId, nameOf(row)]));
            setDone([`Moved ${countOf(result.moved.length)} (${size(result.size)}) to the Recycle Bin${peer === null ? '' : ` of ${peer.name}`}.`, ...result.kept.map((item) => `Kept ${names.get(item.sessionId) ?? item.sessionId.slice(0, 8)}: ${item.reason}`)].join('\n'));
            setSelected(new Set());
            setRows((list) => (list === null ? null : list.filter((row) => !result.moved.includes(row.sessionId))));
          },
          (error: unknown) => {
            load();
            setProblem(`The Delete failed: ${messageOf(error)}`);
          },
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
          <button type="button" disabled={shown.length === 0} onClick={() => setSelected(all ? new Set() : new Set(shown.map((row) => row.sessionId)))} className="btn btn-secondary">
            {all ? 'Select none' : 'Select all shown'}
          </button>
          <api.BusyButton busy={moving} busyText="Moving to the Recycle Bin…" disabled={picked.length === 0} onClick={startDelete} className="btn btn-secondary">
            Delete
          </api.BusyButton>
          <span data-testid="storage-count" className="text-muted tabular-nums">
            {rows === null ? '' : picked.length === 0 ? `${countOf(shown.length)}, ${sizeOf(shown)}` : `${whole(picked.length)} of ${countOf(shown.length)} selected, ${sizeOf(picked)}`}
          </span>
        </div>
        <p data-testid="storage-hidden" className="min-h-5 text-faint">
          {hidden}
        </p>
        {problem !== null && (
          <p role="alert" className="text-red">
            {problem}
          </p>
        )}
        {done !== null && (
          <p role="status" className="whitespace-pre-line text-acc2">
            {done}
          </p>
        )}
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full min-w-[42rem] table-fixed text-[13px]">
            <thead className={head}>
              <tr>
                <th className="w-[34px]" />
                {sessionColumns.filter(([id]) => id !== 'marks' || marked).map(([id, name, width, first]) => (
                  <api.SortHeader key={id} list="storage.sessions" column={id} first={first} className={`px-2 py-1.5 font-normal ${width}`}>
                    {name}
                  </api.SortHeader>
                ))}
              </tr>
            </thead>
            <tbody>
              {sorted.map((row) => (
                <tr
                  key={row.sessionId}
                  data-testid="storage-row"
                  data-session={row.sessionId}
                  className={`border-b border-line ${selected.has(row.sessionId) ? 'bg-active' : 'hover:bg-hover'}`}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    api.openSessionMenu(row.sessionId, { x: event.clientX, y: event.clientY }, { device });
                  }}
                >
                  <td className="px-2 leading-none" onClickCapture={(event) => (range.current.shift = event.shiftKey)}>
                    <api.Checkbox label={`Select ${nameOf(row)}`} checked={selected.has(row.sessionId)} onChange={() => toggle(row.sessionId)} />
                  </td>
                  <td className="truncate px-2 py-1.5" title={nameOf(row)}>
                    {device !== null && <api.DeviceIcon device={device} className="mr-1.5 align-[-1px]" />}
                    <button type="button" className="max-w-full truncate align-bottom hover:text-acc" onClick={(event) => api.openSession(row.sessionId, { newTab: event.ctrlKey, ...(device === null ? {} : { device }) })}>
                      {nameOf(row)}
                    </button>
                  </td>
                  <td className="truncate px-2" title={row.project?.path}>
                    {row.project?.name ?? 'No Project'}
                  </td>
                  <td className="px-2">{originNames[row.origin]}</td>
                  <td className="px-2 tabular-nums" title={row.lastActivity === null ? undefined : fullTime(row.lastActivity)}>
                    {row.lastActivity === null ? '' : day(row.lastActivity)}
                  </td>
                  <td className="px-2 tabular-nums" title={row.created === null ? undefined : fullTime(row.created)}>
                    {row.created === null ? '' : day(row.created)}
                  </td>
                  <td className="px-2 text-right tabular-nums">{size(row.size)}</td>
                  {marked ? (
                    <td className="truncate px-2 text-muted" title={marksOf(row)}>
                      {marksOf(row)}
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
          {rows === null && problem === null && <api.Wait text="Reading the Session files…" className="px-2 py-1.5" />}
          {rows !== null && shown.length === 0 && <p className="px-2 py-1.5 text-muted">No Session matches the filters.</p>}
        </div>
        {confirm !== null && <api.DeleteConfirm plan={confirm.plan} device={peer?.name ?? null} onConfirm={() => runDelete(confirm.ids)} onClose={() => setConfirm(null)} />}
      </div>
    );
  }

  return {
    pages: [{ id: 'main', title: 'Storage', component: StoragePage, button: {} }],
    commands: [{ name: 'page', title: 'Open the Storage page', slash: 'storage', run: () => api.openPage(`${api.name}.main`) }],
  };
});
