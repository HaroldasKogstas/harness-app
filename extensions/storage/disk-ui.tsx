import { Fragment, useState } from 'react';
import { fullTime, sortRows, stamp, type UiApi } from '@harness/extension-api';
import type { DiskView, HarnessSizes } from './shared.ts';
import { size } from './size.ts';

const makers = { harness: 'the Harness', app: 'the Claude app', you: 'you' } as const;

const dataParts = {
  'side-store': ['Session facts', 'What the Harness keeps for your Sessions, such as Tabs, Marks, and usage'],
  'search-index': ['Search index', 'The words of all Sessions, for the Search'],
  builds: ['Builds', 'This version of the Harness and the versions before it'],
  copies: ['Claude Code and Node', 'The programs that run your Sessions'],
  'terminal-output': ['Terminal output', 'The last output of your Terminals'],
  attachments: ['Attachments', 'The files and pictures that you added to Prompts'],
  logs: ['Logs', 'What the Harness did, to find a fault'],
} as const;

export const head = 'sticky -top-0.5 z-[1] bg-raised text-left text-muted';

const totalOf = (project: DiskView['projects'][number]): number => (project.folderSize ?? 0) + project.sessionSize;

export const lastPart = (path: string): string => path.split(/[\\/]+/).filter(Boolean).at(-1) ?? path;

type Parts = Pick<UiApi, 'Wait' | 'Spinner' | 'BusyButton' | 'SortHeader' | 'useListSort' | 'useSortEntries' | 'usePhone' | 'PhoneTitle' | 'PhoneActions' | 'PhoneMenu' | 'Icon'>;

function Measuring({ parts }: { parts: Parts }) {
  return (
    <span title="Measuring" className="inline-flex">
      <parts.Spinner className="size-3" />
    </span>
  );
}

export function DiskUse({ view, onRefresh, parts }: { view: DiskView | undefined; onRefresh(): unknown; parts: Parts }) {
  const phone = parts.usePhone();
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const sort = parts.useListSort('storage.disk');
  const sortEntries = parts.useSortEntries({
    list: 'storage.disk',
    own: { by: 'total', direction: 'desc' },
    columns: [
      { id: 'project', name: 'Project' },
      { id: 'total', name: 'Total size', first: 'desc' },
      { id: 'folder', name: 'Project folder', first: 'desc' },
      { id: 'sessions', name: 'Session files', first: 'desc' },
    ],
  });
  if (view === undefined) return <parts.Wait text="Reading the Project folders…" className="storage-line" />;
  const own = [...view.projects].sort((a, b) => totalOf(b) - totalOf(a));
  const rows = sortRows(own, sort, { project: (project) => project.name, total: totalOf, folder: (project) => project.folderSize, sessions: (project) => project.sessionSize });
  const measured = view.lastWalk === null ? 'Not measured yet' : `Measured ${stamp(view.lastWalk)}`;
  return (
    <div className="storage-part">
      {phone ? (
        <>
          <parts.PhoneTitle title="Storage" sub={view.walking ? 'Measuring the Project folders…' : view.sessionsRead ? measured : 'Reading the Session files…'} />
          <parts.PhoneActions>
            <button type="button" aria-label="Refresh" disabled={view.walking} onClick={onRefresh}>
              <parts.Icon name="sync" />
            </button>
          </parts.PhoneActions>
          <parts.PhoneMenu items={[[{ id: 'sort', label: 'Sort', groups: sortEntries }]]} />
        </>
      ) : (
        <div className="storage-tools">
          <parts.BusyButton busy={view.walking} busyText="Measuring…" onClick={onRefresh} className="btn btn-secondary h-7">
            Refresh
          </parts.BusyButton>
          <span data-testid="last-walk" title={view.walking || view.lastWalk === null ? undefined : fullTime(view.lastWalk)} className="text-muted">
            {view.walking ? <parts.Wait text="Measuring the Project folders…" delay={0} /> : measured}
          </span>
          {!view.sessionsRead && <parts.Wait text="Reading the Session files…" delay={0} />}
        </div>
      )}
      <div className="storage-list">
        {rows.length === 0 ? (
          view.sessionsRead && <p className="storage-line px-2 py-1.5 text-muted">No Projects yet.</p>
        ) : (
          <table className="storage-table storage-disk">
            <thead className={head}>
              <tr>
                <parts.SortHeader list="storage.disk" column="project">
                  Project
                </parts.SortHeader>
                <parts.SortHeader list="storage.disk" column="folder" first="desc" className="storage-end">
                  Project folder
                </parts.SortHeader>
                <parts.SortHeader list="storage.disk" column="sessions" first="desc" className="storage-end">
                  Session files
                </parts.SortHeader>
              </tr>
            </thead>
            <tbody>
              {rows.map((project) => {
                const opened = open.has(project.path);
                return (
                  <Fragment key={project.path}>
                    <tr data-testid="disk-row" data-project={project.path} className="hover:bg-hover">
                      <td data-column="name" title={project.path}>
                        <button type="button" aria-expanded={opened} onClick={() => setOpen((set) => (set.has(project.path) ? new Set([...set].filter((item) => item !== project.path)) : new Set([...set, project.path])))} className="max-w-full truncate text-left align-bottom">
                          {opened ? '▾' : '▸'} {project.name}
                        </button>
                        {project.insideOf !== null && <span className="ml-2 text-faint" title={project.insideOf}>inside another Project</span>}
                      </td>
                      <td data-column="folder" className="storage-end" title={project.walkedAt === null ? undefined : `Measured ${fullTime(project.walkedAt)}`}>{project.folderSize !== null ? size(project.folderSize) : view.walking ? <Measuring parts={parts} /> : 'Not measured'}</td>
                      <td data-column="sessions" className="storage-end">{view.sessionsRead ? size(project.sessionSize) : <Measuring parts={parts} />}</td>
                    </tr>
                    {opened && project.folders.length === 0 && (
                      <tr data-testid="folder-row" className="storage-folder">
                        <td colSpan={3}>
                          {view.walking ? <parts.Wait text="Measuring the folders of the Project…" /> : <span className="text-faint">Not measured yet. Refresh measures it.</span>}
                        </td>
                      </tr>
                    )}
                    {opened &&
                      sortRows(project.folders, sort, { project: (folder) => folder.path, folder: (folder) => folder.size }).map((folder) => (
                        <tr key={folder.path} data-testid="folder-row" className="storage-folder text-muted">
                          <td data-column="name" title={folder.path}>
                            {folder.maker === null ? 'Main folder' : lastPart(folder.path)}
                            <span className="ml-2 text-faint">{[folder.branch, folder.maker === null ? null : `made by ${makers[folder.maker]}`].filter(Boolean).join(' · ')}</span>
                          </td>
                          <td data-column="folder" className="storage-end">{size(folder.size)}</td>
                          <td />
                        </tr>
                      ))}
                  </Fragment>
                );
              })}
            </tbody>
            <tfoot className="sticky -bottom-px bg-raised">
              <tr data-testid="disk-total" className="font-semibold">
                <td data-column="name">Total</td>
                <td data-column="folder" className="storage-end">{size(view.totals.folders)}</td>
                <td data-column="sessions" className="storage-end">{view.sessionsRead ? size(view.totals.sessions) : <Measuring parts={parts} />}</td>
              </tr>
            </tfoot>
          </table>
        )}
      </div>
    </div>
  );
}

export function HarnessData({ sizes, parts }: { sizes: HarnessSizes | null; parts: Parts }) {
  const sort = parts.useListSort('storage.harness');
  if (sizes === null) return <parts.Wait text="Reading the sizes of the Harness data…" className="storage-line" />;
  return (
    <div className="storage-list">
      <table className="storage-table storage-data">
        <thead className={head}>
          <tr>
            <parts.SortHeader list="storage.harness" column="part">
              Part
            </parts.SortHeader>
            <parts.SortHeader list="storage.harness" column="size" first="desc" className="storage-end">
              Size
            </parts.SortHeader>
          </tr>
        </thead>
        <tbody>
          {sortRows(sizes, sort, { part: (item) => dataParts[item.part][0], size: (item) => item.size }).map((item) => (
            <tr key={item.part} data-testid="harness-part">
              <td>
                <span className="block">{dataParts[item.part][0]}</span>
                <span className="block text-sm whitespace-normal text-faint">{dataParts[item.part][1]}</span>
              </td>
              <td className="storage-end">{size(item.size)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="font-semibold">
            <td>Total</td>
            <td className="storage-end">{size(sizes.reduce((sum, item) => sum + item.size, 0))}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
