import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { ago, allTime, defineUi, deviceChoice, fullTime, okAnswers, z, type PageProps } from '@harness/extension-api';
import { shared, type Filters, type Row } from './shared.ts';
import { forkTree, type Node } from './tree.ts';

export const defaultFilters: Filters = { all: false, offProjects: [], noProjects: false, date: allTime };

const PageState = z.object({ focus: z.string().nullable(), row: z.string().optional() });

const missingText = { deleted: 'a deleted Session', 'not-here': 'a Session that is not on this PC' } as const;

const familySort = {
  list: 'fork-tree.families',
  own: { by: 'activity', direction: 'desc' as const },
  columns: [
    { id: 'activity', name: 'Last activity', first: 'desc' as const },
    { id: 'name', name: 'Name' },
    { id: 'size', name: 'Sessions', first: 'desc' as const },
  ],
};

const shows = [
  { value: 'forks', label: 'Forks', title: 'The Sessions that have a Fork or a child Session' },
  { value: 'all', label: 'All Sessions' },
];

function linkText(link: NonNullable<Row['link']>): string {
  const kind = link.kind === 'fork' ? 'Fork' : 'Child Session';
  if (link.missing !== null) return `${kind} of ${missingText[link.missing]}`;
  return link.kind === 'fork' && link.point !== null ? `Fork at “${link.point}”` : kind;
}

const rowsIn = (element: HTMLElement): HTMLElement[] => [...element.querySelectorAll<HTMLElement>('[data-testid="fork-tree-row"]')];

function moveFocus(event: KeyboardEvent<HTMLElement>): void {
  if (event.ctrlKey || event.altKey || event.shiftKey || event.metaKey || (event.target instanceof HTMLElement && event.target.closest('input, [role="menu"], [role="listbox"]') !== null)) return;
  const rows = rowsIn(event.currentTarget);
  const at = rows.findIndex((row) => row === document.activeElement);
  const to = event.key === 'ArrowDown' ? Math.min(at + 1, rows.length - 1) : event.key === 'ArrowUp' ? Math.max(at - 1, 0) : event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1 : -1;
  if (to < 0) return;
  event.preventDefault();
  rows[to]?.focus();
}

export default defineUi(shared, (api) => {
  let pendingFocus: string | null = null;
  let lastRows: Row[] | undefined;

  function TreeRow({ node, focus, device, now, onOpen }: { node: Node; focus: string | null; device: string | null; now: number; onOpen(sessionId: string, newTab: boolean): void }) {
    const { row } = node;
    const ref = useRef<HTMLButtonElement>(null);
    useEffect(() => {
      if (row.sessionId === focus) ref.current?.scrollIntoView?.({ block: 'center' });
    }, [focus, row.sessionId]);
    const note = row.link === null ? null : linkText(row.link);
    const open = (event: MouseEvent, newTab: boolean): void => {
      event.preventDefault();
      onOpen(row.sessionId, newTab);
    };
    return (
      <li data-link={row.link?.kind ?? 'none'} className="tree-item">
        <button
          ref={ref}
          type="button"
          data-testid="fork-tree-row"
          data-session={row.sessionId}
          data-link={row.link?.kind ?? 'none'}
          aria-current={row.sessionId === focus ? 'true' : undefined}
          onClick={(event) => open(event, event.ctrlKey)}
          onMouseDown={(event) => event.button === 1 && event.preventDefault()}
          onAuxClick={(event) => {
            if (event.button === 1) open(event, true);
          }}
          onContextMenu={(event) => {
            event.preventDefault();
            api.openSessionMenu(row.sessionId, { x: event.clientX, y: event.clientY }, { device });
          }}
          className="tree-row"
        >
          {device !== null && <api.DeviceIcon device={device} className="self-center" />}
          <span className="flex-none self-center empty:hidden">
            <api.StartedMark sessionId={row.sessionId} device={device} />
          </span>
          <span className="tree-name truncate" title={row.name ?? undefined}>
            {row.name ?? row.sessionId.slice(0, 8)}
          </span>
          {note !== null && (
            <span className="tree-note truncate" title={note}>
              {note}
            </span>
          )}
          <span className="tree-time" title={row.lastActivity === null ? undefined : fullTime(row.lastActivity)}>
            {row.lastActivity === null ? '' : ago(row.lastActivity, now)}
          </span>
        </button>
        {node.children.length > 0 && (
          <ul className="tree-children">
            {node.children.map((child) => (
              <TreeRow key={child.row.sessionId} node={child} focus={focus} device={device} now={now} onOpen={onOpen} />
            ))}
          </ul>
        )}
      </li>
    );
  }

  function ForkTreePage({ state, setState }: PageProps) {
    lastRows = api.useData('rows') ?? lastRows;
    const last = api.useData('last');
    const [filters, setFilters] = useState<Filters | null>(null);
    const [now] = useState(Date.now);
    const searchBox = api.useSearchBox();
    const phone = api.usePhone();
    const place = PageState.safeParse(state).data;
    const focus = place?.focus ?? null;
    const saved = filters ?? last ?? defaultFilters;
    const current = focus !== null && filters === null ? { ...saved, device: 'this' } : saved;
    const pcs = api.usePeerDevices();
    const choice = useMemo(() => deviceChoice(pcs, current.device, 'this'), [pcs, current.device]);
    const answers = api.usePeerData('rows', choice.peers);
    const device = choice.peers[0]?.deviceId ?? null;
    const rows = device === null ? lastRows : okAnswers(answers)[0]?.value;
    const missing = answers.some((answer) => answer.state === 'missing');
    const list = useRef<HTMLDivElement>(null);
    const opened = useRef(place?.row ?? null);

    useEffect(() => {
      if (pendingFocus === null) return;
      setState({ focus: pendingFocus });
      pendingFocus = null;
    }, []);

    useEffect(() => {
      const element = list.current;
      const active = document.activeElement;
      if (phone || element === null || (active !== element && element.parentElement?.contains(active) === true) || active?.closest('input, textarea, [contenteditable="true"]') != null) return;
      (rowsIn(element).find((row) => row.dataset['session'] === opened.current) ?? element).focus({ preventScroll: true });
    }, [rows === undefined]);

    const choose = (change: Partial<Filters>): void => {
      const next = { ...current, ...change };
      setFilters(next);
      void api.call('remember', next);
    };
    const openSession = (sessionId: string, newTab: boolean): void => {
      if (!newTab) setState({ focus, row: sessionId });
      api.openSession(sessionId, { newTab, ...(device === null ? {} : { device }) });
    };
    const sort = api.useListSort(familySort.list);
    const sortEntries = api.useSortEntries(familySort);
    const groups = rows === undefined ? [] : forkTree(rows, current, now, focus, sort);
    const projects = [...Map.groupBy((rows ?? []).filter((row) => row.project !== null), (row: Row) => row.project?.path ?? '').values()].map((list) => ({ path: list[0]?.project?.path ?? '', name: list[0]?.project?.name ?? '', sessions: list.length }));
    const placesOff = current.noProjects || current.offProjects.length > 0;
    const dated = current.date.range !== allTime.range;
    const reset = { offProjects: [], noProjects: false, date: allTime };
    const projectFilter = <api.ProjectFilter projects={projects} off={current.offProjects} none={current.noProjects} onChange={(off, none) => choose({ offProjects: off, noProjects: none })} />;
    const dateFilter = <api.DateFilter value={current.date} onChange={(date) => choose({ date })} />;
    const deviceFilter = <api.DeviceFilter value={choice.value} onChange={(next) => choose({ device: next })} />;

    return (
      <div className="page-frame" onKeyDown={moveFocus}>
        {phone ? (
          <>
            <api.PhoneTitle title="Fork tree" />
            <api.PhoneMenu items={[[{ id: 'sort', label: 'Sort', groups: sortEntries }]]} />
            <div className="page-tools">
              <div role="group" aria-label="Show" className="flex flex-none gap-2">
                {shows.map(({ value, label }) => (
                  <button key={value} type="button" aria-pressed={current.all === (value === 'all')} onClick={() => choose({ all: value === 'all' })} className="chip">
                    {label}
                  </button>
                ))}
              </div>
              {deviceFilter}
              <api.FilterMenu groups={[]} count={(placesOff ? 1 : 0) + (dated ? 1 : 0)} onReset={() => choose(reset)} className="filter-icon ml-auto">
                <div className="sheet-setting">Projects {projectFilter}</div>
                <div className="sheet-setting">Last activity {dateFilter}</div>
              </api.FilterMenu>
            </div>
          </>
        ) : (
          <>
            <header className="page-head">
              <h1 className="text-xl">Fork tree</h1>
              {deviceFilter}
            </header>
            <div className="@container flex-none">
              <div role="group" aria-label="Filters" className="flex h-7 items-center gap-2">
                <api.Segments label="Show" value={current.all ? 'all' : 'forks'} options={shows} onChange={(show) => choose({ all: show === 'all' })} />
                <span ref={(element) => searchBox(element === null ? null : { focus: () => element.querySelector('button')?.focus() })} className="inline-flex min-w-0">
                  {projectFilter}
                </span>
                {dateFilter}
                <span className="ml-auto" />
                <api.SortMenu {...familySort} className="@max-[600px]:hidden" />
                <api.SortMenu {...familySort} icon className="@min-[600px]:hidden" />
              </div>
            </div>
          </>
        )}
        <api.DeviceLines answers={answers} missing="Sessions" className="px-3" />
        <div ref={list} tabIndex={-1} className="page-list @container">
          {rows === undefined && !missing && <api.Wait text="Reading the Fork links…" className="px-3" />}
          {rows !== undefined && groups.length === 0 && (
            <p className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-2 px-3 text-muted">
              {placesOff || dated ? 'No Session matches the filters.' : current.all ? 'No Sessions yet.' : 'No Forks yet. Fork a Session from its menu to try another way.'}
              {(placesOff || dated || (!current.all && rows.length > 0)) && (
                <button type="button" className="btn btn-secondary h-7 flex-none" onClick={() => choose(placesOff || dated ? reset : { all: true })}>
                  {placesOff || dated ? 'Turn all filters off' : 'Show all Sessions'}
                </button>
              )}
            </p>
          )}
          {groups.map((group) => (
            <section key={group.project?.path ?? ''} aria-label={group.project?.name ?? 'No Project'} className="tree-project">
              <h2 className="page-group" title={group.project?.path}>
                {group.project?.name ?? 'No Project'}
              </h2>
              {group.families.map((family) => (
                <ul key={family.root.row.sessionId} data-testid="fork-tree-family" data-alone={family.size === 1 || undefined} className="tree-family">
                  <TreeRow node={family.root} focus={focus} device={device} now={now} onOpen={openSession} />
                </ul>
              ))}
            </section>
          ))}
        </div>
      </div>
    );
  }

  function LastFilters() {
    api.useData('last');
    return null;
  }

  return {
    windowBackground: LastFilters,
    pages: [{ id: 'main', title: 'Fork tree', component: ForkTreePage, button: {} }],
    commands: [
      {
        name: 'show-in-fork-tree',
        title: 'Show in Fork tree',
        sessionMenu: true,
        run: ({ sessionId }) => {
          if (sessionId === undefined) return;
          pendingFocus = sessionId;
          api.openPage(`${api.name}.main`);
        },
      },
    ],
  };
});
