import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { allTime, day, defineUi, deviceChoice, fullTime, okAnswers, z, type PageProps } from '@harness/extension-api';
import { shared, type Filters, type Row } from './shared.ts';
import { forkTree, type Node } from './tree.ts';

export const defaultFilters: Filters = { all: false, offProjects: [], noProjects: false, date: allTime };

const PageState = z.object({ focus: z.string().nullable() });

const missingText = { deleted: 'from a deleted Session', 'not-here': 'from a Session that is not here' } as const;

export default defineUi(shared, (api) => {
  let pendingFocus: string | null = null;
  let lastRows: Row[] | undefined;

  function TreeRow({ node, focus, kind, device }: { node: Node; focus: string | null; kind: 'fork' | 'child' | null; device: string | null }) {
    const { row } = node;
    const ref = useRef<HTMLButtonElement>(null);
    useEffect(() => {
      if (row.sessionId === focus) ref.current?.scrollIntoView?.({ block: 'center' });
    }, [focus, row.sessionId]);
    const link = row.link;
    const note = link === null ? null : link.missing !== null ? missingText[link.missing] : link.kind === 'fork' && link.point !== null ? `at “${link.point}”` : null;
    const open = (event: MouseEvent, newTab: boolean): void => {
      event.preventDefault();
      api.openSession(row.sessionId, { newTab, ...(device === null ? {} : { device }) });
    };
    return (
      <li className={kind === null ? '' : `ml-2 border-l pl-3 ${kind === 'child' ? 'border-dashed border-line2' : 'border-line2'}`}>
        <button
          ref={ref}
          type="button"
          data-testid="fork-tree-row"
          data-session={row.sessionId}
          data-link={kind ?? 'none'}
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
          className={`flex w-full min-w-0 items-baseline gap-2 rounded-[3px] px-2 py-1 text-left hover:bg-glass ${row.sessionId === focus ? 'edge' : ''}`}
        >
          {device !== null && <api.DeviceIcon device={device} className="self-center" />}
          {link !== null && <span className="font-mono text-[11px] text-faint">{link.kind === 'fork' ? 'Fork' : 'Child'}</span>}
          <span className="max-w-[70%] flex-none truncate" title={row.name ?? undefined}>{row.name ?? row.sessionId.slice(0, 8)}</span>
          {note !== null && <span className="min-w-0 truncate text-[12px] text-muted" title={note}>{note}</span>}
          <span className="ml-auto flex-none text-[12px] text-faint tabular-nums" title={row.lastActivity === null ? undefined : fullTime(row.lastActivity)}>
            {row.lastActivity === null ? '' : day(row.lastActivity)}
          </span>
        </button>
        {node.children.length > 0 && (
          <ul>
            {node.children.map((child) => (
              <TreeRow key={child.row.sessionId} node={child} focus={focus} kind={child.row.link?.kind ?? null} device={device} />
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
    const focus = PageState.safeParse(state).data?.focus ?? null;
    const saved = filters ?? last ?? defaultFilters;
    const current = focus !== null && filters === null ? { ...saved, device: 'this' } : saved;
    const pcs = api.usePeerDevices();
    const choice = useMemo(() => deviceChoice(pcs, current.device, 'this'), [pcs, current.device]);
    const answers = api.usePeerData('rows', choice.peers);
    const device = choice.peers[0]?.deviceId ?? null;
    const rows = device === null ? lastRows : okAnswers(answers)[0]?.value;
    const missing = answers.some((answer) => answer.state === 'missing');

    useEffect(() => {
      if (pendingFocus === null) return;
      setState({ focus: pendingFocus });
      pendingFocus = null;
    }, []);

    const choose = (change: Partial<Filters>): void => {
      const next = { ...current, ...change };
      setFilters(next);
      void api.call('remember', next);
    };
    const sort = api.useListSort('fork-tree.families');
    const groups = rows === undefined ? [] : forkTree(rows, current, now, focus, sort);
    const projects = [...Map.groupBy((rows ?? []).filter((row) => row.project !== null), (row: Row) => row.project?.path ?? '').values()].map((list) => ({ path: list[0]?.project?.path ?? '', name: list[0]?.project?.name ?? '', sessions: list.length }));

    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3 p-6">
        <div className="flex items-center gap-3">
          <h1 className="text-xl">Fork tree</h1>
          <api.DeviceFilter value={choice.value} onChange={(next) => choose({ device: next })} />
        </div>
        <div role="group" aria-label="Filters" className="flex flex-wrap items-center gap-1.5">
          <button type="button" aria-pressed={current.all} onClick={() => choose({ all: !current.all })} className={`chip ${current.all ? 'text-text' : 'text-faint'}`}>
            All Sessions
          </button>
          <span ref={(element) => searchBox(element === null ? null : { focus: () => element.querySelector('button')?.focus() })}>
            <api.ProjectFilter projects={projects} off={current.offProjects} none={current.noProjects} onChange={(off, none) => choose({ offProjects: off, noProjects: none })} />
          </span>
          <api.DateFilter value={current.date} onChange={(date) => choose({ date })} />
          <api.SortMenu
            list="fork-tree.families"
            own={{ by: 'activity', direction: 'desc' }}
            columns={[
              { id: 'activity', name: 'Last activity', first: 'desc' },
              { id: 'name', name: 'Name' },
              { id: 'size', name: 'Sessions', first: 'desc' },
            ]}
            className="ml-auto"
          />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <api.DeviceLines answers={answers} missing="Sessions" />
          {rows === undefined && !missing && <api.Wait text="Reading the Fork links…" />}
          {rows !== undefined && groups.length === 0 && <p className="text-faint">No Forks or child Sessions match the filters.</p>}
          {groups.map((group) => (
            <section key={group.project?.path ?? ''} aria-label={group.project?.name ?? 'No Project'} className="mb-4">
              <h2 className="type-module-title mb-1" title={group.project?.path}>
                {group.project?.name ?? 'No Project'}
              </h2>
              {group.families.map((family) => (
                <ul key={family.root.row.sessionId} data-testid="fork-tree-family" className="pane mb-2 p-1">
                  <TreeRow node={family.root} focus={focus} kind={null} device={device} />
                </ul>
              ))}
            </section>
          ))}
        </div>
      </div>
    );
  }

  return {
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
