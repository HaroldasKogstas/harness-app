import { Fragment, useState } from 'react';
import { sortRows, type UiApi } from '@harness/extension-api';
import type { DiskView, HarnessSizes } from './shared.ts';
import { size } from './size.ts';

const makers = { harness: 'Harness', app: 'App', you: 'You' } as const;

const partNames = {
  'side-store': 'Side store',
  'search-index': 'Search index',
  builds: 'Builds',
  copies: 'Engine and Node copies',
  'terminal-output': 'Terminal output',
  attachments: 'Attachments',
  logs: 'Logs',
} as const;

const when = (time: number | null): string => (time === null ? 'never' : new Date(time).toLocaleString());

type Parts = Pick<UiApi, 'Wait' | 'Spinner' | 'BusyButton' | 'SortHeader' | 'useListSort'>;

function Measuring({ parts }: { parts: Parts }) {
  return (
    <span title="Measuring" className="inline-flex">
      <parts.Spinner className="size-3" />
    </span>
  );
}

export function DiskUse({ view, onRefresh, parts }: { view: DiskView | undefined; onRefresh(): unknown; parts: Parts }) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const sort = parts.useListSort('storage.disk');
  if (view === undefined) return <parts.Wait text="Reading the Project folders…" />;
  const own = [...view.projects].sort((a, b) => (b.folderSize ?? 0) + b.sessionSize - ((a.folderSize ?? 0) + a.sessionSize));
  const rows = sortRows(own, sort, { project: (project) => project.name, folder: (project) => project.folderSize, sessions: (project) => project.sessionSize });
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex items-center gap-2">
        <parts.BusyButton busy={view.walking} busyText="Measuring…" onClick={onRefresh} className="btn btn-secondary">
          Refresh
        </parts.BusyButton>
        <span data-testid="last-walk" className="font-mono text-[11px] text-faint">
          {view.walking ? <parts.Wait text="Measuring the Project folders…" delay={0} /> : `Last walk: ${when(view.lastWalk)}`}
        </span>
        {!view.sessionsRead && <parts.Wait text="Reading the Session files…" delay={0} className="font-mono text-[11px]" />}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <table className="w-full table-fixed text-[13px]">
          <thead className="text-left font-mono text-[11px] text-faint">
            <tr>
              <parts.SortHeader list="storage.disk" column="project" className="px-2">
                Project
              </parts.SortHeader>
              <parts.SortHeader list="storage.disk" column="folder" first="desc" className="w-[120px] px-2 text-right">
                Project folder
              </parts.SortHeader>
              <parts.SortHeader list="storage.disk" column="sessions" first="desc" className="w-[120px] px-2 text-right">
                Session files
              </parts.SortHeader>
            </tr>
          </thead>
          <tbody>
            {rows.map((project) => {
              const opened = open.has(project.path);
              return (
                <Fragment key={project.path}>
                  <tr data-testid="disk-row" data-project={project.path} className="border-b border-line">
                    <td className="truncate px-2" title={project.path}>
                      <button type="button" aria-expanded={opened} onClick={() => setOpen((set) => (set.has(project.path) ? new Set([...set].filter((item) => item !== project.path)) : new Set([...set, project.path])))} className="text-left">
                        {opened ? '▾' : '▸'} {project.name}
                      </button>
                      {project.insideOf !== null && <span className="ml-2 text-[11px] text-faint">inside another Project</span>}
                    </td>
                    <td className="px-2 text-right font-mono text-[11px]">{project.folderSize !== null ? size(project.folderSize) : view.walking ? <Measuring parts={parts} /> : 'Not measured'}</td>
                    <td className="px-2 text-right font-mono text-[11px]">{view.sessionsRead ? size(project.sessionSize) : <Measuring parts={parts} />}</td>
                  </tr>
                  {opened && project.folders.length === 0 && (
                    <tr data-testid="folder-row">
                      <td colSpan={3} className="py-0.5 pl-8 pr-2">
                        {view.walking ? <parts.Wait text="Measuring the folders of the Project…" /> : <span className="text-[12px] text-faint">Not measured yet. Refresh measures it.</span>}
                      </td>
                    </tr>
                  )}
                  {opened &&
                    sortRows(project.folders, sort, { project: (folder) => folder.path, folder: (folder) => folder.size }).map((folder) => (
                      <tr key={folder.path} data-testid="folder-row" className="text-[12px] text-muted">
                        <td className="truncate py-0.5 pl-8 pr-2" title={folder.path}>
                          {folder.path}
                          <span className="ml-2 font-mono text-[11px] text-faint">{[folder.branch, folder.maker === null ? 'main folder' : `made by ${makers[folder.maker]}`].filter(Boolean).join(' · ')}</span>
                        </td>
                        <td className="px-2 text-right font-mono text-[11px]">{size(folder.size)}</td>
                        <td />
                      </tr>
                    ))}
                </Fragment>
              );
            })}
          </tbody>
          <tfoot>
            <tr data-testid="disk-total" className="font-semibold">
              <td className="px-2">Total</td>
              <td className="px-2 text-right font-mono text-[11px]">{size(view.totals.folders)}</td>
              <td className="px-2 text-right font-mono text-[11px]">{view.sessionsRead ? size(view.totals.sessions) : <Measuring parts={parts} />}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

export function HarnessData({ sizes, parts }: { sizes: HarnessSizes | null; parts: Parts }) {
  const sort = parts.useListSort('storage.harness');
  if (sizes === null) return <parts.Wait text="Reading the sizes of the Harness data…" />;
  return (
    <table className="w-[480px] text-[13px]">
      <thead className="text-left font-mono text-[11px] text-faint">
        <tr>
          <parts.SortHeader list="storage.harness" column="part" className="px-2">
            Part
          </parts.SortHeader>
          <parts.SortHeader list="storage.harness" column="size" first="desc" className="px-2 text-right">
            Size
          </parts.SortHeader>
        </tr>
      </thead>
      <tbody>
        {sortRows(sizes, sort, { part: (item) => partNames[item.part], size: (item) => item.size }).map((item) => (
          <tr key={item.part} data-testid="harness-part" className="border-b border-line">
            <td className="px-2">{partNames[item.part]}</td>
            <td className="px-2 text-right font-mono text-[11px]">{size(item.size)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="font-semibold">
          <td className="px-2">Total</td>
          <td className="px-2 text-right font-mono text-[11px]">{size(sizes.reduce((sum, item) => sum + item.size, 0))}</td>
        </tr>
      </tfoot>
    </table>
  );
}
