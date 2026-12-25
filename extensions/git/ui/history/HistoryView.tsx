import { useEffect, useMemo, useState, type KeyboardEvent, type MouseEvent } from 'react';
import type { MenuEntry, z } from '@harness/extension-api';
import type { HistoryRow } from '../../shared.ts';
import type { RegionProps } from '../Page.tsx';
import { commitDate, showCommit } from '../CommitList.tsx';
import { closeLargeView } from '../Details.tsx';
import { DiffToolbar, errorText, FileDiffView, FileList, fullPath, repoPathOf, useDiffOptions, VirtualList, type Changed, type DiffOptions, type Spec } from '../FileList.tsx';
import { commitMenu } from '../commit-menu.ts';
import { openInDiffTool } from '../commands/actions.tsx';
import { resetFiles } from '../patch/actions.tsx';
import { Split, type Pane } from '../Split.tsx';
import { AgeMark, ReadState, TimeLine, useViewFocus, ViewHeader } from './parts.tsx';
import { baseOf, closeFileView, closeFileViews, openFileView, timeRange, useJob } from './views.ts';

type Row = z.infer<typeof HistoryRow>;

function FolderChanges({ region, spec, folder, options }: { region: RegionProps; spec: Spec; folder: string; options: DiffOptions }) {
  const { api, page } = region;
  const repo = page.repo ?? '';
  const key = JSON.stringify([repo, spec]);
  const [state, setState] = useState<{ key: string; files: Changed[] | null; error: string | null }>({ key: '', files: null, error: null });
  const [selected, setSelected] = useState<string | null>(null);
  const top = repoPathOf(api, page.repo);
  useEffect(() => {
    let live = true;
    api.call('changedFiles', { repo, spec, from: 0, count: 1_000_000 }).then(
      ({ files }) => live && setState({ key, files, error: null }),
      (error: unknown) => live && setState({ key, files: null, error: errorText(error) }),
    );
    return () => {
      live = false;
    };
  }, [key]);
  const prefix = folder === '' ? '' : `${folder}/`;
  const files = state.key === key && state.files !== null ? state.files.filter((file) => file.path.startsWith(prefix) || (file.oldPath?.startsWith(prefix) ?? false)) : null;
  if (state.key === key && state.error !== null) return <p role="alert" className="px-3 py-2 text-base text-red">{state.error}</p>;
  if (files === null) return <api.Wait text="Loading the files…" className="px-3 py-2" />;
  return <FileList api={api} label="Changed files in the folder" files={files} mode="combined" selected={selected} onSelect={(file) => setSelected(file.path)} onOpen={(file) => api.openPath(fullPath(top, file.path))} diff={{ repo, spec, options }} className="min-h-0 flex-1" testId="history-files" />;
}

const commitsPane: Pane = { key: 'history.commits', label: 'Width of the commits of the history', sized: 'first', unit: 'px', initial: 380, least: 240, restLeast: 280 };

export function HistoryView({ region, path, from, lines, folder }: { region: RegionProps; path: string; from: string | null; lines: readonly [number, number] | null; folder: boolean }) {
  const { api, page } = region;
  const repo = page.repo ?? '';
  const { job, error: startError, again } = useJob(api, () => api.call('history', { repo, path, from, lines: lines === null ? null : [lines[0], lines[1]] }), JSON.stringify([repo, path, from, lines]));
  const data = api.useData('historyRows', job);
  const options = useDiffOptions(api, 'history');
  const rows = data?.rows ?? [];
  const [picked, setPicked] = useState<string[]>([]);
  const [cursor, setCursor] = useState<number | null>(null);
  const range = useMemo(() => timeRange(rows.map((row) => row.time)), [data]);
  const indexOf = useMemo(() => new Map(rows.map((row, index) => [row.sha, index])), [data]);
  const chosen = picked.filter((sha) => indexOf.has(sha));
  const shown = chosen.length === 0 && rows[0] !== undefined ? [rows[0].sha] : chosen;
  const top = repoPathOf(api, page.repo);

  const olderOf = (row: Row): Row | undefined => rows[(indexOf.get(row.sha) ?? -1) + 1];
  const pick = (index: number, add: boolean): void => {
    const row = rows[index];
    if (row === undefined) return;
    setCursor(index);
    setPicked((current) => {
      if (!add) return [row.sha];
      if (current.includes(row.sha)) return current.filter((sha) => sha !== row.sha);
      return [...current, row.sha].slice(-2);
    });
  };
  const keys = (event: KeyboardEvent<HTMLDivElement>): void => {
    const at = cursor ?? indexOf.get(shown[0] ?? '') ?? -1;
    const to = event.key === 'ArrowDown' ? at + 1 : event.key === 'ArrowUp' ? at - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1 : null;
    if (to === null) return;
    event.preventDefault();
    pick(Math.max(0, Math.min(rows.length - 1, to)), false);
  };
  useViewFocus(rows.length > 0);
  const showInList = (sha: string): void => {
    closeFileViews();
    closeLargeView();
    showCommit(region, sha);
  };
  const rowMenu = (row: Row, event: MouseEvent): void => {
    event.preventDefault();
    if (!picked.includes(row.sha)) setPicked([row.sha]);
    const older = olderOf(row);
    const oldPath = older !== undefined && older.path !== row.path ? older.path : null;
    const fileItems: MenuEntry[] = folder
      ? []
      : [
          { id: 'blame', label: 'Blame This Version', run: () => openFileView({ repo, kind: 'blame', path: row.path, rev: row.sha }) },
          { id: 'reset-file', label: 'Reset the File to This Commit…', run: () => resetFiles(region, [row.path], row.sha) },
          {
            id: 'save-as',
            label: 'Save as…',
            run: async () => {
              const to = await api.saveDialog({ defaultPath: baseOf(row.path), filters: [] });
              if (to === null) return;
              const saved = await api.call('saveFile', { repo, rev: row.sha, path: row.path, to });
              if (saved.error !== null) throw new Error(saved.error);
            },
          },
          { id: 'diff-tool', label: 'Open in the Diff Tool', run: () => openInDiffTool(region, { kind: 'commit', sha: row.sha }, row.path, oldPath) },
        ];
    api.openMenu({
      label: 'Commit menu',
      at: { x: event.clientX, y: event.clientY },
      groups: [
        [
          { id: 'show', label: 'Show in the Commit List', run: () => showInList(row.sha) },
        ],
        fileItems,
        ...commitMenu(region, [row.sha]),
      ],
    });
  };

  const render = (index: number) => {
    const row = rows[index] as Row;
    const on = shown.includes(row.sha);
    const renamed = row.path !== path && !folder;
    return (
      <div
        role="listitem"
        aria-label={row.subject}
        aria-selected={on}
        data-sha={row.sha}
        onClick={(event) => pick(index, event.ctrlKey || event.metaKey)}
        onDoubleClick={() => showInList(row.sha)}
        onContextMenu={(event) => rowMenu(row, event)}
        className={`flex h-[46px] cursor-default items-stretch gap-2 border border-transparent pr-3 ${on ? 'edge' : cursor === index ? 'bg-hover' : 'hover:bg-hover'}`}
      >
        <span className="relative flex w-5 flex-none justify-center">
          <span className={`absolute w-px bg-line2 ${index === 0 ? 'top-1/2' : '-top-px'} ${index === rows.length - 1 ? 'bottom-1/2' : '-bottom-px'}`} />
          <AgeMark time={row.time} range={range} className="relative mt-[17px] size-2.5 rounded-full" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col justify-center">
          <span className="truncate text-base text-text">{row.subject}</span>
          <span className="flex min-w-0 items-baseline gap-2 text-xs text-faint">
            <span className="flex-none font-mono text-acc2">{row.sha.slice(0, 7)}</span>
            <span className="min-w-0 truncate">{row.author}</span>
            <span className="flex-none">{commitDate(row.time)}</span>
            {renamed && (
              <span className="min-w-0 truncate font-mono" title={row.path}>
                {row.path}
              </span>
            )}
          </span>
        </span>
      </div>
    );
  };

  const newer = shown.length === 2 ? [...shown].sort((one, two) => (indexOf.get(one) ?? 0) - (indexOf.get(two) ?? 0)) : shown;
  const top0 = rows[indexOf.get(newer[0] ?? '') ?? -1];
  const low = newer.length === 2 ? rows[indexOf.get(newer[1] ?? '') ?? -1] : undefined;
  const spec: Spec | null = top0 === undefined ? null : low !== undefined ? { kind: 'range', from: low.sha, to: top0.sha } : { kind: 'commit', sha: top0.sha };
  const before = top0 === undefined ? undefined : (low ?? olderOf(top0));
  const file: Changed | null = top0 === undefined ? null : { path: top0.path, oldPath: before !== undefined && before.path !== top0.path ? before.path : null, status: 'M', submodule: false, mode: null };
  const title = folder ? 'Folder history' : lines !== null ? (lines[0] === lines[1] ? `History of line ${lines[0]}` : `History of lines ${lines[0]}–${lines[1]}`) : 'File history';
  const done = data?.done ?? startError !== null;
  const error = startError ?? data?.error ?? null;

  return (
    <div data-testid="history-view" className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ViewHeader title={title} path={path === '' ? top : path} onClose={closeFileView}>
        {from !== null && <span className="flex-none font-mono text-sm text-faint">{`from ${from.length === 40 ? from.slice(0, 7) : from}`}</span>}
        <ReadState api={api} file={baseOf(path)} done={done} error={error} {...(rows.length === 0 ? {} : { count: `${rows.length.toLocaleString('en-US')} commits` })} onCancel={() => job !== null && void api.call('cancelJob', { job })} onAgain={again} />
        {done && error === null && <span className="flex-none text-sm text-faint">{`${rows.length.toLocaleString('en-US')} ${rows.length === 1 ? 'commit' : 'commits'}`}</span>}
        <TimeLine range={range} />
      </ViewHeader>
      <Split
        api={api}
        pane={commitsPane}
        row
        className="flex-1"
        first={rows.length === 0 ? (
            done ? (
              <p className={`px-3 py-2 text-base ${error === null ? 'text-faint' : 'text-red'}`}>{error ?? 'No commit changed this path.'}</p>
            ) : (
              <api.Wait text={`Reading the history of ${baseOf(path)}…`} className="px-3 py-2" />
            )
          ) : (
            <VirtualList label="Commits of the history" count={rows.length} keyOf={(index) => rows[index]?.sha ?? String(index)} estimate={() => 46} render={render} onKeyDown={keys} scrollTo={cursor} className="flex-1" testId="history-rows" />
          )}
        second={
          <>
          <DiffToolbar api={api} options={options}>
            {top0 !== undefined && (
              <span className="min-w-0 truncate font-mono text-sm text-text">{low === undefined ? `${top0.sha.slice(0, 7)} · ${top0.subject}` : `${low.sha.slice(0, 7)} → ${top0.sha.slice(0, 7)}`}</span>
            )}
          </DiffToolbar>
          <div key={shown.join(' ')} className="flex min-h-0 flex-1 flex-col overflow-auto">
            {spec === null || file === null ? null : folder ? (
              <FolderChanges key={JSON.stringify(spec)} region={region} spec={spec} folder={path} options={options} />
            ) : (
              <FileDiffView api={api} repo={repo} spec={spec} file={file} options={options} lineMenu={(line, at, extra = []) => line !== null && api.openMenu({ label: 'Diff line', at, groups: [...extra, [{ id: 'history-line', label: 'History of This Line', run: () => openFileView({ repo, kind: 'history', path: file.path, from: top0?.sha ?? from, lines: [line, line], folder: false }) }]] })} />
            )}
          </div>
          </>
        }
      />
    </div>
  );
}
