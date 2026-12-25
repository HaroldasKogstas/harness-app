import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react';
import { compareTextLoose, day, defineUi, deviceChoice, fullTime, okAnswers, sortRows, z, type PageProps, type PeerDevice, type SortMenuProps, type SortValue } from '@harness/extension-api';
import { DiskUse, HarnessData, head, lastPart } from './disk-ui.tsx';
import { defaultFilters, origins, shared, type Filters, type HarnessSizes, type Row } from './shared.ts';
import { size } from './size.ts';

const dayMs = 24 * 60 * 60 * 1000;

const noteMs = 8000;

const partSize = 5;

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

type Section = 'sessions' | 'disk' | 'harness';

const sections: ReadonlyArray<{ value: Section; label: string }> = [
  { value: 'sessions', label: 'Sessions' },
  { value: 'disk', label: 'Disk use' },
  { value: 'harness', label: 'Harness data' },
];

const PageState = z.object({ section: z.enum(['sessions', 'disk', 'harness']) });

const whole = (count: number): string => count.toLocaleString('en-US');
const countOf = (count: number): string => `${whole(count)} ${count === 1 ? 'Session' : 'Sessions'}`;
const nameOf = (row: Row): string => row.name ?? row.sessionId.slice(0, 8);

const originNames = { app: 'App', cli: 'CLI', rider: 'Rider', harness: 'Harness' } as const;

const marksOf = (row: Row): string => [row.archived ? 'Archived' : '', row.unimportant ? 'Unimportant' : ''].filter(Boolean).join(', ');

const sessionColumns: Array<{ id: string; name: string; first: 'asc' | 'desc'; value(row: Row): SortValue }> = [
  { id: 'name', name: 'Name', first: 'asc', value: nameOf },
  { id: 'project', name: 'Project', first: 'asc', value: (row) => row.project?.name ?? null },
  { id: 'origin', name: 'Origin', first: 'asc', value: (row) => originNames[row.origin] },
  { id: 'activity', name: 'Last activity', first: 'desc', value: (row) => row.lastActivity },
  { id: 'created', name: 'Created', first: 'desc', value: (row) => row.created },
  { id: 'size', name: 'Size', first: 'desc', value: (row) => row.size },
  { id: 'marks', name: 'Marks', first: 'asc', value: (row) => marksOf(row) || null },
];

const sessionSorts = Object.fromEntries(sessionColumns.map(({ id, value }) => [id, value]));

const allSessions: Pick<Filters, 'inactiveDays' | 'project' | 'mark' | 'folderGone' | 'origins'> = { inactiveDays: null, project: null, mark: 'any', folderGone: false, origins: [...origins] };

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
  const parts = [young === 0 ? '' : `${whole(young)} used in the last ${filters.inactiveDays} days`, other === 0 ? '' : `${whole(other)} by the filters`, kept === 0 ? '' : `${whole(kept)} in a Tab, pinned, or in use`].filter((part) => part !== '');
  return parts.length === 0 ? '' : `Not shown: ${parts.join(', ')}`;
}

type Held = { rows: Row[] | null; run: { done: number; of: number; stop: boolean } | null; result: { text: string; kept: boolean } | null; problem: string | null };

const nothingHeld: Held = { rows: null, run: null, result: null, problem: null };

export function resultText({ moved, bytes, kept, rest }: { moved: number; bytes: number; kept: ReadonlyArray<{ name: string; reason: string }>; rest: number }, on = ''): string {
  const reasons = new Map<string, string[]>();
  for (const { name, reason } of kept) reasons.set(reason, [...(reasons.get(reason) ?? []), name]);
  return [
    `Moved ${countOf(moved)} (${size(bytes)}) to the Recycle Bin${on}.${rest === 0 ? '' : ` You stopped the Delete, so ${countOf(rest)} stayed.`}`,
    ...[...reasons].map(([reason, names]) => `Kept ${names.length > 3 ? countOf(names.length) : names.join(', ')}: ${reason}`),
  ].join('\n');
}

export default defineUi(shared, (api) => {
  const held = new Map<string | null, Held>();
  const watchers = new Set<() => void>();
  const heldOf = (device: string | null): Held => held.get(device) ?? nothingHeld;
  const hold = (device: string | null, change: Partial<Held>): void => {
    held.set(device, { ...heldOf(device), ...change });
    for (const draw of watchers) draw();
  };
  const watch = (draw: () => void): (() => void) => {
    watchers.add(draw);
    return () => watchers.delete(draw);
  };
  const heldSizes = new Map<string | null, HarnessSizes>();

  function LastFilters() {
    api.useData('last');
    return null;
  }

  function StoragePage({ state, setState }: PageProps) {
    const phone = api.usePhone();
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
    const offline = peer !== null && !peer.online;
    const deviceFilter = <api.DeviceFilter value={choice.value} onChange={(next) => choose({ device: next, project: null })} />;
    return (
      <div className="storage-page">
        <div className={phone ? 'page-tools' : 'storage-head'}>
          {phone ? null : <h1 className="text-xl">Storage</h1>}
          {phone ? null : deviceFilter}
          <api.Segments label="Sections" value={section} options={sections} onChange={show} />
        </div>
        {phone && pcs.length > 0 && (offline || section !== 'sessions') ? <div className="page-tools">{deviceFilter}</div> : null}
        {offline ? (
          <p className="storage-line text-muted">{`${peer.name} is offline, so its files are missing.`}</p>
        ) : (
          <>
            {section === 'sessions' && <SessionList key={device} peer={peer} current={current} choose={choose} lead={phone ? deviceFilter : null} />}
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
    const [sizes, setSizes] = useState<HarnessSizes | null>(() => heldSizes.get(device) ?? null);
    const [problem, setProblem] = useState<string | null>(null);
    useEffect(() => {
      api.call('harnessData', {}, { device }).then(
        (read) => {
          heldSizes.set(device, read);
          setSizes(read);
        },
        (error: unknown) => setProblem(`The sizes could not be read: ${messageOf(error)}`),
      );
    }, []);
    if (problem !== null)
      return (
        <p role="alert" className="storage-line text-red">
          {problem}
        </p>
      );
    return <HarnessData sizes={sizes} parts={api} />;
  }

  function SessionList({ peer, current, choose: change, lead }: { peer: PeerDevice | null; current: Filters; choose(change: Partial<Filters>): void; lead: ReactNode }) {
    const phone = api.usePhone();
    const originOf = (origin: Row['origin']): string => (phone && origin === 'app' ? 'Claude app' : originNames[origin]);
    const device = peer?.deviceId ?? null;
    const { rows, run, result: done, problem } = useSyncExternalStore(watch, () => heldOf(device));
    const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
    const [confirm, setConfirm] = useState<{ ids: string[]; plan: Awaited<ReturnType<typeof api.call<'plan'>>> | null } | null>(null);
    const [now, setNow] = useState(Date.now);
    const range = useRef<{ from: string | null; shift: boolean }>({ from: null, shift: false });
    const setProblem = (text: string | null): void => hold(device, { problem: text });
    const load = (): void => {
      setNow(Date.now());
      const before = heldOf(device).rows;
      api.call('list', {}, { device }).then(
        (list) => {
          if (heldOf(device).rows === before) hold(device, { rows: list });
        },
        (error: unknown) => setProblem(`The Session list could not be read: ${messageOf(error)}`),
      );
    };
    useEffect(() => {
      load();
      return () => {
        if (heldOf(device).run === null) hold(device, { result: null, problem: null });
      };
    }, []);
    useEffect(() => {
      if (!phone || done === null || done.kept) return;
      const timer = setTimeout(() => hold(device, { result: null }), noteMs);
      return () => clearTimeout(timer);
    }, [phone, done]);

    const choose = (next: Partial<Filters>): void => {
      setSelected(new Set());
      change(next);
    };
    const shown = rows === null ? [] : shownRows(rows, current, now);
    const sort = api.useListSort('storage.sessions');
    const sorted = sortRows(shown, sort, sessionSorts);
    const projects = [...new Map((rows ?? []).flatMap((row) => (row.project === null ? [] : [[row.project.path, row.project.name] as const]))).entries()].sort((a, b) => compareTextLoose(a[1], b[1]));

    const picked = shown.filter((row) => selected.has(row.sessionId));
    const all = shown.length > 0 && picked.length === shown.length;
    const marked = shown.some((row) => marksOf(row) !== '');
    const columns = sessionColumns.filter(({ id }) => id !== 'marks' || marked);
    const ownSort: SortMenuProps = { list: 'storage.sessions', own: { by: 'size', direction: 'desc' }, columns };
    const sortEntries = api.useSortEntries(ownSort);
    const hidden = rows === null ? '' : hiddenText(rows, current, now);
    const hiddenLine = (
      <p data-testid="storage-hidden" className="storage-hidden">
        {hidden}
      </p>
    );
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

    const step = (event: KeyboardEvent<HTMLElement>): void => {
      const by = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
      const cell = event.target instanceof Element ? event.target.closest('td') : null;
      const row = cell?.closest('tr');
      if (by === 0 || cell === null || row == null) return;
      event.preventDefault();
      const next = by === 1 ? row.nextElementSibling : row.previousElementSibling;
      next?.querySelector<HTMLElement>(`[data-column='${cell.dataset['column']}'] :is(button, input)`)?.focus();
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
    const runDelete = async (ids: string[]): Promise<void> => {
      setConfirm(null);
      const names = new Map((rows ?? []).map((row) => [row.sessionId, nameOf(row)]));
      const kept: Array<{ name: string; reason: string }> = [];
      const [moved, bytes] = [new Set<string>(), { sum: 0 }];
      let failed: string | null = null;
      let at = 0;
      hold(device, { run: { done: 0, of: ids.length, stop: false }, result: null, problem: null });
      while (at < ids.length && heldOf(device).run?.stop !== true && failed === null) {
        try {
          const part = await api.call('run', { sessionIds: ids.slice(at, at + partSize) }, { device });
          at = Math.min(at + partSize, ids.length);
          for (const id of part.moved) moved.add(id);
          bytes.sum += part.size;
          kept.push(...part.kept.map(({ sessionId, reason }) => ({ name: names.get(sessionId) ?? sessionId.slice(0, 8), reason })));
          const { rows: list, run } = heldOf(device);
          hold(device, { rows: list?.filter((row) => !moved.has(row.sessionId)) ?? null, run: run === null ? null : { ...run, done: at } });
        } catch (error) {
          failed = messageOf(error);
        }
      }
      const text = resultText({ moved: moved.size, bytes: bytes.sum, kept, rest: failed === null ? ids.length - at : 0 }, peer === null ? '' : ` of ${peer.name}`);
      hold(device, { run: null, result: failed !== null && moved.size + kept.length === 0 ? null : { text, kept: kept.length > 0 }, problem: failed === null ? null : `The Delete ${moved.size === 0 ? 'failed' : 'stopped'}: ${failed}` });
      if (failed !== null) load();
    };

    const project = (
      <api.Select
        label="Project"
        value={current.project}
        shown={current.project === null || projects.some(([path]) => path === current.project) ? undefined : lastPart(current.project)}
        options={[{ value: null, label: 'All Projects' }, ...projects.map(([path, name]) => ({ value: path, label: name, title: path }))]}
        findHint="Find a Project"
        onChange={(next) => choose({ project: next })}
      />
    );
    const filterGroups = [
      { name: 'Origin', items: origins.map((origin) => ({ id: origin, label: originOf(origin), on: current.origins.includes(origin), set: (on: boolean) => choose({ origins: on ? [...current.origins, origin] : current.origins.filter((item) => item !== origin) }) })) },
      {
        name: 'Show only',
        items: [
          { id: 'archived', label: 'Archived Sessions', on: current.mark === 'archived', set: (on: boolean) => choose({ mark: on ? 'archived' : 'any' }) },
          { id: 'unimportant', label: 'Unimportant Sessions', on: current.mark === 'unimportant', set: (on: boolean) => choose({ mark: on ? 'unimportant' : 'any' }) },
          { id: 'gone', label: 'Sessions with no Project folder', on: current.folderGone, set: (on: boolean) => choose({ folderGone: on }) },
        ],
      },
    ];
    const filterCount = [current.origins.length < origins.length, current.mark !== 'any', current.folderGone, phone && current.project !== null].filter(Boolean).length;

    return (
      <div className="storage-part">
        {phone ? <api.PhoneTitle title="Storage" back={picked.length === 0 ? undefined : () => setSelected(new Set())} /> : null}
        {phone ? <api.PhoneMenu items={[[{ id: 'sort', label: 'Sort', groups: sortEntries }]]} /> : null}
        <div className={phone ? 'page-tools' : 'storage-tools'}>
          {lead}
          <api.Select
            label="Activity"
            value={current.inactiveDays}
            options={[
              { value: 30, label: 'Unused for 30 days' },
              { value: 60, label: 'Unused for 60 days' },
              { value: 90, label: 'Unused for 90 days' },
              { value: null, label: 'Any activity' },
            ]}
            onChange={(inactiveDays) => choose({ inactiveDays })}
          />
          {phone ? null : project}
          <api.FilterMenu groups={filterGroups} count={filterCount} onReset={() => choose({ ...allSessions, inactiveDays: current.inactiveDays, project: phone ? null : current.project })} className={phone ? 'filter-icon ml-auto' : ''}>
            <div className="sheet-setting">Project {project}</div>
          </api.FilterMenu>
          {phone ? null : <api.SortMenu {...ownSort} className="@min-[44.01rem]/storage:hidden" />}
          {phone ? null : hiddenLine}
        </div>
        {problem !== null && (
          <p role="alert" className="storage-line text-red">
            {problem}
          </p>
        )}
        {done !== null && !phone && (
          <p role="status" className="storage-line max-h-40 overflow-y-auto whitespace-pre-line text-acc2">
            {done.text}
          </p>
        )}
        <div className={`storage-picks ${rows === null ? 'invisible' : ''}`}>
          <api.Checkbox label="Select all shown" title="Select all shown" checked={all} disabled={shown.length === 0} onChange={() => setSelected(all ? new Set() : new Set(shown.map((row) => row.sessionId)))} />
          <span data-testid="storage-count" className="min-w-0 truncate tabular-nums">
            {rows === null ? '' : picked.length === 0 ? `${countOf(shown.length)}, ${sizeOf(shown)}` : `${whole(picked.length)}${phone ? '' : ` of ${whole(shown.length)}`} selected, ${sizeOf(picked)}`}
          </span>
          {phone && picked.length === 0 && run === null ? null : (
            <>
              {run !== null && run.of > partSize && (
                <button type="button" className="btn btn-secondary ml-auto h-7" disabled={run.stop} onClick={() => hold(device, { run: { ...run, stop: true } })}>
                  Stop
                </button>
              )}
              <api.BusyButton
                busy={run !== null}
                busyText={run !== null && run.of > partSize ? `Moving ${whole(run.done)} of ${whole(run.of)}…` : phone ? 'Moving…' : 'Moving to the Recycle Bin…'}
                disabled={picked.length === 0}
                title={picked.length === 0 ? 'Select the Sessions to delete first' : undefined}
                onClick={startDelete}
                className="btn btn-secondary ml-auto h-7 tabular-nums [button+&]:ml-0"
              >
                {phone || picked.length === 0 ? 'Delete' : `Delete ${countOf(picked.length)}`}
              </api.BusyButton>
            </>
          )}
        </div>
        <div className="storage-list">
          {shown.length === 0 ? null : (
            <table className="storage-table storage-sessions" data-sort={sort?.by}>
              <thead className={head}>
                <tr>
                  <td />
                  {columns.map(({ id, name, first }) => (
                    <api.SortHeader key={id} list="storage.sessions" column={id} first={first} className={id === 'size' ? 'storage-end' : ''}>
                      {name}
                    </api.SortHeader>
                  ))}
                </tr>
              </thead>
              <tbody onKeyDown={step}>
                {sorted.map((row) => (
                  <tr
                    key={row.sessionId}
                    data-testid="storage-row"
                    data-session={row.sessionId}
                    className={selected.has(row.sessionId) ? 'bg-active' : 'hover:bg-hover'}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      api.openSessionMenu(row.sessionId, { x: event.clientX, y: event.clientY }, { device });
                    }}
                  >
                    <td data-column="pick" onClickCapture={(event) => (range.current.shift = event.shiftKey)}>
                      <api.Checkbox label={`Select ${nameOf(row)}`} checked={selected.has(row.sessionId)} onChange={() => toggle(row.sessionId)} />
                    </td>
                    <td data-column="name" title={nameOf(row)}>
                      {device !== null && <api.DeviceIcon device={device} className="mr-1.5 align-[-1px]" />}
                      <button type="button" className={`${device === null ? 'max-w-full' : 'max-w-[calc(100%-20px)]'} truncate align-bottom hover:text-acc`} onClick={(event) => (phone && selected.size > 0 ? toggle(row.sessionId) : api.openSession(row.sessionId, { newTab: event.ctrlKey, ...(device === null ? {} : { device }) }))}>
                        {nameOf(row)}
                      </button>
                    </td>
                    <td data-column="project" title={row.project?.path}>
                      {row.project?.name ?? 'No Project'}
                    </td>
                    <td data-column="origin">{originOf(row.origin)}</td>
                    <td data-column="activity" title={row.lastActivity === null ? undefined : fullTime(row.lastActivity)}>
                      {row.lastActivity === null ? '' : day(row.lastActivity)}
                    </td>
                    <td data-column="created" title={row.created === null ? undefined : fullTime(row.created)}>
                      {row.created === null ? '' : day(row.created)}
                    </td>
                    <td data-column="size" className="storage-end">
                      {size(row.size)}
                    </td>
                    {marked ? (
                      <td data-column="marks" title={marksOf(row)}>
                        {marksOf(row)}
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {rows === null && problem === null && <api.Wait text="Reading the Session files…" className="storage-line px-2 py-1.5" />}
          {rows !== null && shown.length === 0 && (
            <div className="storage-line flex flex-col items-start gap-2 px-2 py-1.5 text-muted">
              <p>{rows.length > 0 ? 'No Session matches the filters.' : peer === null ? 'No Sessions yet. Here you see their size on the disk and delete old ones.' : `No Sessions on ${peer.name} yet.`}</p>
              {hidden.includes('used in') || hidden.includes('by the filters') ? (
                <button type="button" className="btn btn-secondary h-7" onClick={() => choose(allSessions)}>
                  Show all Sessions
                </button>
              ) : null}
            </div>
          )}
        </div>
        {phone ? hiddenLine : null}
        {done !== null && phone && (
          <div className="phone-note">
            <div role="status" className="phone-snack">
              <span className="my-2.5 max-h-[40dvh] min-w-0 flex-1 overflow-y-auto whitespace-pre-line [overflow-wrap:anywhere]">{done.text}</span>
              <button type="button" onClick={() => hold(device, { result: null })}>
                OK
              </button>
            </div>
          </div>
        )}
        {confirm !== null && <api.DeleteConfirm plan={confirm.plan} count={confirm.ids.length} device={peer?.name ?? null} onConfirm={() => void runDelete(confirm.ids)} onClose={() => setConfirm(null)} />}
      </div>
    );
  }

  return {
    pages: [{ id: 'main', title: 'Storage', component: StoragePage, button: {} }],
    windowBackground: LastFilters,
    commands: [{ name: 'page', title: 'Open the Storage page', slash: 'storage', run: () => api.openPage(`${api.name}.main`) }],
  };
});
