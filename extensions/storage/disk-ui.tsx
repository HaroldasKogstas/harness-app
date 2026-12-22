import { Fragment, useState } from 'react';
import { fullTime, sortRows, stamp, type UiApi } from '@harness/extension-api';
import type { DiskView, HarnessSizes } from './shared.ts';
import { size } from './size.ts';

const makers = { harness: 'the Harness', app: 'the Claude app', you: 'you' } as const;

const partNames = {
  'side-store': 'Side store',
  'search-index': 'Search index',
  builds: 'Builds',
  copies: 'Engine and Node copies',
  'terminal-output': 'Terminal output',
  attachments: 'Attachments',
  logs: 'Logs',
} as const;

export const head = 'sticky -top-0.5 z-[1] bg-raised text-left text-muted';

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
        <span data-testid="last-walk" title={view.walking || view.lastWalk === null ? undefined : fullTime(view.lastWalk)} className="text-muted">
          {view.walking ? <parts.Wait text="Measuring the Project folders…" delay={0} /> : view.lastWalk === null ? 'Not measured yet' : `Last walk: ${stamp(view.lastWalk)}`}
        </span>
        {!view.sessionsRead && <parts.Wait text="Reading the Session files…" delay={0} />}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <table className="w-full table-fixed text-[13px]">
          <thead className={head}>
            <tr>
              <parts.SortHeader list="storage.disk" column="project" className="px-2 py-1.5 font-normal">
                Project
              </parts.SortHeader>
              <parts.SortHeader list="storage.disk" column="folder" first="desc" className="w-[130px] px-2 text-right font-normal">
                Project folder
              </parts.SortHeader>
              <parts.SortHeader list="storage.disk" column="sessions" first="desc" className="w-[130px] px-2 text-right font-normal">
                Session files
              </parts.SortHeader>
            </tr>
          </thead>
          <tbody>
            {rows.map((project) => {
              const opened = open.has(project.path);
              return (
                <Fragment key={project.path}>
                  <tr data-testid="disk-row" data-project={project.path} className="border-b border-line hover:bg-hover">
                    <td className="truncate px-2 py-1.5" title={project.path}>
                      <button type="button" aria-expanded={opened} onClick={() => setOpen((set) => (set.has(project.path) ? new Set([...set].filter((item) => item !== project.path)) : new Set([...set, project.path])))} className="max-w-full truncate text-left align-bottom">
                        {opened ? '▾' : '▸'} {project.name}
                      </button>
                      {project.insideOf !== null && <span className="ml-2 text-faint" title={project.insideOf}>inside another Project</span>}
                    </td>
                    <td className="px-2 text-right tabular-nums" title={project.walkedAt === null ? undefined : `Measured ${fullTime(project.walkedAt)}`}>{project.folderSize !== null ? size(project.folderSize) : view.walking ? <Measuring parts={parts} /> : 'Not measured'}</td>
                    <td className="px-2 text-right tabular-nums">{view.sessionsRead ? size(project.sessionSize) : <Measuring parts={parts} />}</td>
                  </tr>
                  {opened && project.folders.length === 0 && (
                    <tr data-testid="folder-row">
                      <td colSpan={3} className="py-1 pr-2 pl-8">
                        {view.walking ? <parts.Wait text="Measuring the folders of the Project…" /> : <span className="text-faint">Not measured yet. Refresh measures it.</span>}
                      </td>
                    </tr>
                  )}
                  {opened &&
                    sortRows(project.folders, sort, { project: (folder) => folder.path, folder: (folder) => folder.size }).map((folder) => (
                      <tr key={folder.path} data-testid="folder-row" className="text-muted">
                        <td className="truncate py-1 pr-2 pl-8" title={folder.path}>
                          {folder.path}
                          <span className="ml-2 text-faint">{[folder.branch, folder.maker === null ? 'main folder' : `made by ${makers[folder.maker]}`].filter(Boolean).join(' · ')}</span>
                        </td>
                        <td className="px-2 text-right tabular-nums">{size(folder.size)}</td>
                        <td />
                      </tr>
                    ))}
                </Fragment>
              );
            })}
          </tbody>
          <tfoot className="sticky bottom-0 bg-raised">
            <tr data-testid="disk-total" className="font-semibold">
              <td className="px-2 py-1.5">Total</td>
              <td className="px-2 text-right tabular-nums">{size(view.totals.folders)}</td>
              <td className="px-2 text-right tabular-nums">{view.sessionsRead ? size(view.totals.sessions) : <Measuring parts={parts} />}</td>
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
    <table className="w-[480px] max-w-full self-start text-[13px]">
      <thead className={head}>
        <tr>
          <parts.SortHeader list="storage.harness" column="part" className="px-2 py-1.5 font-normal">
            Part
          </parts.SortHeader>
          <parts.SortHeader list="storage.harness" column="size" first="desc" className="px-2 text-right font-normal">
            Size
          </parts.SortHeader>
        </tr>
      </thead>
      <tbody>
        {sortRows(sizes, sort, { part: (item) => partNames[item.part], size: (item) => item.size }).map((item) => (
          <tr key={item.part} data-testid="harness-part" className="border-b border-line">
            <td className="px-2 py-1.5">{partNames[item.part]}</td>
            <td className="px-2 text-right tabular-nums">{size(item.size)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="font-semibold">
          <td className="px-2 py-1.5">Total</td>
          <td className="px-2 text-right tabular-nums">{size(sizes.reduce((sum, item) => sum + item.size, 0))}</td>
        </tr>
      </tfoot>
    </table>
  );
}
