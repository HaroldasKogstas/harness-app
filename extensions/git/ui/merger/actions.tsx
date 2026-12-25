import { useEffect, useState, type MouseEvent } from 'react';
import { day, type z } from '@harness/extension-api';
import type { ConflictSides } from '../../shared.ts';
import type { RegionProps } from '../Page.tsx';
import { confirm } from '../confirm.tsx';
import { plans4 } from '../dialog/plans.ts';
import { openDialog } from '../dialog/host.tsx';
import { baseName, ConflictMark, errorText, folderName, StatusMark } from '../FileList.tsx';
import { Avatar, showCommit } from '../CommitList.tsx';
import { FileIcon } from '../changes/icons.tsx';
import { SidebarIcon } from '../sidebar/icons.tsx';
import { conflictNames, useConflictSides } from '../merge/Conflicts.tsx';
import { ExternalMerge } from './External.tsx';
import { Merger, reportOperation } from './Merger.tsx';

type Sides = z.output<typeof ConflictSides>;
type Side = 'ours' | 'theirs';

export function openMerger(region: RegionProps, path: string): void {
  openDialog((close) => <Merger region={region} path={path} onClose={close} />);
}

export async function openExternalMerge(region: RegionProps, path: string, tool?: string): Promise<void> {
  openDialog((close) => <ExternalMerge region={region} path={path} {...(tool === undefined ? {} : { tool })} onClose={close} />);
}

export async function resetConflict(region: RegionProps, path: string): Promise<void> {
  const { api, page } = region;
  if (page.repo === null || !(await confirm(plans4.resetConflict(path)))) return;
  try {
    reportOperation(await api.call('conflictReset', { repo: page.repo, path }));
  } catch (error) {
    api.notice(errorText(error));
  }
}

export async function resolveUsing(region: RegionProps, paths: readonly string[], side: Side, saysDelete = false): Promise<void> {
  const { api, page } = region;
  const repo = page.repo;
  if (repo === null) return;
  try {
    const { edited, gone } = await api.call('conflictEdits', { repo, paths: [...paths] });
    const deleted = saysDelete ? [] : gone[side];
    if (edited.length + deleted.length > 0 && !(await confirm(plans4.takeSide(conflictNames(repo)[side], edited, deleted)))) return;
    reportOperation(await (paths.length === 1 ? api.call('conflictPick', { repo, path: paths[0] ?? '', side }) : api.call('resolveWith', { repo, paths: [...paths], side })));
  } catch (error) {
    api.notice(errorText(error));
  }
}

export async function markResolved(region: RegionProps, paths: readonly string[]): Promise<void> {
  const { api, page } = region;
  if (page.repo === null) return;
  try {
    const { marked } = await api.call('conflictEdits', { repo: page.repo, paths: [...paths] });
    if (marked.length > 0 && !(await confirm(plans4.stillMarked(marked)))) return;
    await api.call('markResolved', { repo: page.repo, paths: [...paths] });
  } catch (error) {
    api.notice(errorText(error));
  }
}

const statusMarks = { modified: 'M', added: 'A', deleted: 'D' } as const;

function BranchCard({ region, name, branch, taken, onTake }: { region: RegionProps; name: string; branch: Sides[Side]; taken: boolean; onTake(on: boolean): void }) {
  const { Checkbox } = region.api;
  return (
    <section aria-label={`Changes of ${name}`} className="min-w-0 flex-1 rounded-[4px] border border-line bg-raised">
      <header className={`mx-3 flex h-9 items-center gap-2 ${branch.commits.length === 0 ? '' : 'border-b border-line'}`}>
        <Checkbox label={`Take the changes of ${name}`} checked={taken} onChange={onTake} className="hidden! @max-[560px]/conflict:flex!" />
        <SidebarIcon name="branch" className="size-3.5 flex-none text-muted" />
        <span className="min-w-0 flex-1 truncate font-semibold text-text">{name}</span>
        <StatusMark status={statusMarks[branch.status]} />
        <span className="flex-none text-muted">{branch.status}</span>
      </header>
      {branch.commits.length > 0 && (
        <ul className="flex flex-col py-1.5">
          {branch.commits.map((commit) => (
            <li key={commit.sha}>
              <button type="button" title="Show the commit" onClick={() => showCommit(region, commit.sha)} className="flex h-5 w-full items-center gap-2 px-3 text-left hover:bg-hover">
                <Avatar name={commit.author} />
                <span className="flex-none font-mono text-sm text-muted">{commit.sha.slice(0, 6)}</span>
                <span className="min-w-0 flex-1 truncate text-text">{commit.subject}</span>
                <span className="flex-none text-muted">{day(commit.time)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function ConflictPanel({ region, path, version }: { region: RegionProps; path: string; version: number }) {
  const { api, page } = region;
  const tools = api.useSetting('externalMergeTools');
  const names = useConflictSides(region, 1) ?? conflictNames(page.repo);
  const [data, setData] = useState<Sides | { error: string } | null>(null);
  const [take, setTake] = useState<Record<Side, boolean>>({ ours: true, theirs: true });
  useEffect(() => setTake({ ours: true, theirs: true }), [path]);
  useEffect(() => {
    let live = true;
    if (page.repo !== null)
      api.call('conflictSides', { repo: page.repo, path }).then(
        (loaded) => live && setData(loaded),
        (error: unknown) => live && setData({ error: errorText(error) }),
      );
    return () => {
      live = false;
    };
  }, [api, page.repo, path, version]);
  if (data === null) return <api.Wait text={`Reading the conflict of ${path}…`} className="px-3 py-2" />;
  if ('error' in data) return <p className="px-3 py-2 text-red">{data.error}</p>;
  const single: Side | null = take.ours === take.theirs ? null : take.ours ? 'ours' : 'theirs';
  const folder = folderName(path);
  const toolsMenu = (event: MouseEvent<HTMLButtonElement>): void => {
    const rect = event.currentTarget.getBoundingClientRect();
    api.openMenu({
      label: 'Merge tools',
      at: { x: rect.left, y: rect.bottom },
      groups: [...(tools.length === 0 ? [] : [tools.map((tool) => ({ id: `tool-${tool.name}`, label: `Merge in ${tool.name}`, run: () => void openExternalMerge(region, path, tool.name) }))]), [{ id: 'tool-settings', label: 'External Merge Tools…', run: () => api.openSettings(api.name) }]],
    });
  };
  return (
    <div data-testid="conflict-panel" className="@container/conflict">
      <div className="flex flex-col items-center gap-3 px-4 py-4 text-base">
        <div className="flex flex-col items-center gap-0.5">
          <h3 className="flex items-center gap-2 text-md font-semibold text-text">
            <ConflictMark className="size-[18px]" />
            Merge conflict
          </h3>
          <p className="text-muted">{data.whole ? 'The file is not a text file: git cannot merge it. Take one side.' : 'Select the changes or merge them manually'}</p>
        </div>
        <p className="flex max-w-full min-w-0 items-center gap-1.5 text-base">
          <FileIcon path={path} className="size-4 flex-none" />
          <span className="truncate">
            {folder !== '' && <span className="text-muted">{folder}/</span>}
            <span className="text-text">{baseName(path)}</span>
          </span>
        </p>
        <div className="flex w-full items-stretch @max-[560px]/conflict:flex-col @max-[560px]/conflict:gap-2">
          <BranchCard region={region} name={names.theirs} branch={data.theirs} taken={take.theirs} onTake={(on) => setTake({ ...take, theirs: on })} />
          <div className="relative w-24 flex-none @max-[560px]/conflict:hidden">
            <span className="absolute top-[18px] right-7 left-7 h-px bg-line2" />
            <span className="absolute top-[18px] bottom-0 left-1/2 w-px bg-line2" />
            <api.Checkbox label={`Take the changes of ${names.theirs}`} checked={take.theirs} onChange={(on) => setTake({ ...take, theirs: on })} className="absolute top-[9px] left-1.5" />
            <api.Checkbox label={`Take the changes of ${names.ours}`} checked={take.ours} onChange={(on) => setTake({ ...take, ours: on })} className="absolute top-[9px] right-1.5" />
          </div>
          <BranchCard region={region} name={names.ours} branch={data.ours} taken={take.ours} onTake={(on) => setTake({ ...take, ours: on })} />
        </div>
        <div className="-mt-3 flex w-full flex-col items-center gap-1.5">
          <span className="h-4 w-px bg-line2 @max-[560px]/conflict:invisible" />
          {single === null ? (
            <button type="button" disabled={!take.ours} title={take.ours ? 'Merge both sides in the conflict resolver' : 'Select the changes to take'} onClick={() => openMerger(region, path)} className="btn btn-primary h-7 px-4">
              Merge
            </button>
          ) : (
            <api.BusyButton className="btn btn-primary h-7 max-w-[min(100%,24rem)] px-4" busyText="Resolving…" onClick={() => resolveUsing(region, [path], single, true)}>
              <span className="truncate">{`Resolve Using '${names[single]}'${data[single].status === 'deleted' ? ': delete the file' : ''}`}</span>
            </api.BusyButton>
          )}
          <div className="flex max-w-full items-stretch">
            <button type="button" onClick={() => void openExternalMerge(region, path, tools[0]?.name)} className="btn btn-secondary h-7 max-w-80 min-w-0 rounded-r-none px-3">
              <span className="truncate">{tools[0] === undefined ? 'Merge in External Tool' : `Merge in ${tools[0].name}`}</span>
            </button>
            <button type="button" aria-label="Merge tools" title="Merge tools" onClick={toolsMenu} className="btn btn-secondary h-7 flex-none rounded-l-none border-l border-l-line px-1.5">
              <SidebarIcon name="down" className="size-3" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
