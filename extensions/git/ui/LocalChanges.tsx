import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type MouseEvent as ReactMouseEvent } from 'react';
import type { RegionProps } from './Page.tsx';
import { registerCommand } from './commands.ts';
import { keepIn } from './kept.ts';
import { CommitBox } from './CommitBox.tsx';
import { useConflictSides } from './merge/Conflicts.tsx';
import { ConflictPanel, openMerger } from './merger/actions.tsx';
import { useLineActions } from './changes/lines.tsx';
import { discardAll, discardFiles, moveAll, moveFiles, movePaths, pathsOf, type Side } from './changes/actions.tsx';
import { localFileMenu } from './changes/file-menu.ts';
import { useMoves, withMoves } from './changes/moves.ts';
import { Split, useLength, type Pane } from './Split.tsx';
import { DiffBody, DiffTitle, DiffToolbar, diffFileOf, HeldScroll, IconButton, FileList, FilterBox, filtered, fullPath, pathMenu, repoPathOf, treeRows, useDiffOptions, useFileDiff, useFindCommand, type Changed, type DiffOptions, type LineMenu, type ListMode, type LoadedDiff, type Spec } from './FileList.tsx';
import { openLargeFile } from './Details.tsx';
import { ToolIcon } from './changes/icons.tsx';
import { CleanPanel } from './changes/clean.tsx';

const specOf = (side: Side): Spec => (side === 'staged' ? { kind: 'index' } : { kind: 'worktree' });

const sideNames: Record<Side, string> = { unstaged: 'Unstaged', staged: 'Staged', conflicted: 'Conflicts' };

const dragType = (side: Side): string => `application/x-harness-git-${side}`;

type Selection = { side: Side; paths: readonly string[]; focus: string | null; index: number };

type Current = { side: Side; focus: Changed; chosen: Changed[] };

type Place = { selection: Selection | null; filter: string };

const startPlace: Place = { selection: null, filter: '' };
const places = new Map<string, Place>();

function usePlace(repo: string): [Place, (patch: Partial<Place>) => void] {
  const [, setRound] = useState(0);
  return [
    places.get(repo) ?? startPlace,
    (patch) => {
      keepIn(places, repo, { ...(places.get(repo) ?? startPlace), ...patch });
      setRound((round) => round + 1);
    },
  ];
}

const plain = (files: readonly Changed[]): Changed[] => files.filter((file) => file.status !== 'U');

const ignoredNote = <p className="px-3 py-2 text-base text-faint">git ignores this file. It has no diff.</p>;

function LineDiff({ region, side, file, diff, options, lineMenu, reload }: { region: RegionProps; side: Side; file: Changed; diff: LoadedDiff; options: DiffOptions; lineMenu?: LineMenu; reload?(): void }) {
  const target = useMemo(() => (side === 'conflicted' || diff.kind !== 'text' || diff.cut ? null : { path: file.path, oldPath: file.oldPath, side, untracked: file.status === '?', diff, file: diffFileOf(file, diff), ...(reload === undefined ? {} : { reload }) }), [side, file, diff, reload]);
  const actions = useLineActions(region, target);
  const menu: LineMenu = (line, at, extra = [], pressed) => {
    const [moves = [], patch = []] = actions.patchMenu?.(pressed) ?? [];
    lineMenu?.(line, at, [moves, [...extra.flat(), ...patch]]);
  };
  return <DiffBody api={region.api} file={file} diff={diff} options={options} actions={actions} {...(lineMenu === undefined ? {} : { lineMenu: menu })} source={{ repo: region.page.repo ?? '', spec: specOf(side) }} />;
}

function ChosenDiff({ region, side, file, options, version, lineMenu }: { region: RegionProps; side: Side; file: Changed; options: DiffOptions; version: number; lineMenu: LineMenu }) {
  const { api, page } = region;
  const [reloads, setReloads] = useState(0);
  const reload = useCallback(() => setReloads((count) => count + 1), []);
  const { diff, error } = useFileDiff(api, page.repo ?? '', specOf(side), file, options, `${version}.${reloads}`, file.status !== '!');
  return (
    <HeldScroll repo={page.repo ?? ''} name={`${side}:${file.path}`} waits={file.status !== '!' && error === null && diff === null}>
      {file.status === '!' ? (
        ignoredNote
      ) : error !== null ? (
        <p role="alert" className="px-3 py-2 text-base text-red">{error}</p>
      ) : diff === null ? (
        <api.Wait text="Loading the diff…" className="px-3 py-2" />
      ) : (
        <LineDiff region={region} side={side} file={file} diff={diff} options={options} lineMenu={lineMenu} reload={reload} />
      )}
    </HeldScroll>
  );
}

function LargeMark() {
  return (
    <span title="A new file over 10 MB. Git LFS does not track it." className="flex flex-none items-center gap-1 font-mono text-xs text-acc2">
      <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round">
        <path d="M8 2 14.5 13.5h-13Z" />
        <path d="M8 6.5v3.2M8 11.4v.1" strokeLinecap="round" />
      </svg>
      Large
    </span>
  );
}

const orderOf = (files: Changed[], tree: boolean): Changed[] => (tree ? treeRows(files, new Set()).flatMap((row) => (row.kind === 'file' ? [row.file] : [])) : files);

const stackBelow = 580;
const filesPane: Pane = { key: 'changes.files', label: 'Width of the file lists', sized: 'first', unit: 'px', initial: 340, least: 240, restLeast: 360 };
const stackedFilesPane: Pane = { key: 'changes.filesTop', label: 'Height of the file lists', sized: 'first', unit: 'share', initial: 0.45, least: 150, restLeast: 240 };
const commitBoxPane: Pane = { key: 'changes.commit', label: 'Height of the commit box', sized: 'second', unit: 'px', initial: null, least: 124, restLeast: 120 };
const listsPane: Pane = { key: 'changes.lists', label: 'Height of the Unstaged list', sized: 'first', unit: 'share', initial: 0.5, least: 56, restLeast: 56 };

const modeNames: ReadonlyArray<[ListMode, string]> = [
  ['tree', 'View as Tree'],
  ['list', 'View as List'],
  ['combined', 'View as Combined List'],
];

export function LocalChanges(region: RegionProps) {
  const { api, page } = region;
  const repo = page.repo ?? '';
  const status = api.useData('status', page.repo);
  const view = api.useData('changesView', page.repo);
  const mode = api.useSetting('localChangesListMode');
  const options = useDiffOptions(api, 'localChanges');
  const top = repoPathOf(api, page.repo);
  const [{ selection, filter }, setPlace] = usePlace(repo);
  const setFilter = (text: string): void => setPlace({ filter: text });
  const setSelection = (next: Selection): void => setPlace({ selection: next });
  const [dropOn, setDropOn] = useState<Side | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const width = useLength(box, true);
  const stacked = width !== null && width < stackBelow;
  const filterBox = useRef<HTMLInputElement>(null);
  useFindCommand(box, filterBox);
  const hideUntracked = view?.hideUntracked === true;
  const showIgnored = view?.showIgnored === true;
  const large = useMemo(() => new Set(view?.large ?? []), [view?.large]);
  const untrackedCount = useMemo(() => (status?.unstaged ?? []).filter((file) => file.status === '?').length, [status]);
  const moves = useMoves(repo);
  const now = useMemo(() => withMoves({ unstaged: status?.unstaged ?? [], staged: status?.staged ?? [] }, moves), [status, moves]);
  const unstagedAll = useMemo(() => [...now.unstaged.filter((file) => !hideUntracked || file.status !== '?'), ...(showIgnored ? (view?.ignored ?? []) : [])], [now, hideUntracked, showIgnored, view?.ignored]);
  const unstagedShown = useMemo(() => [...(status?.conflicted ?? []), ...unstagedAll], [status, unstagedAll]);
  useConflictSides(region, status?.conflicted.length ?? 0);
  const lists: Record<Side, Changed[]> = {
    unstaged: filtered(unstagedShown, filter),
    staged: filtered(now.staged, filter),
    conflicted: [],
  };
  const sides: Side[] = ['unstaged', 'staged'];
  const tree = mode === 'tree';
  const current = ((): Current | null => {
    if (selection !== null) {
      const list = orderOf(lists[selection.side], tree);
      const wanted = new Set(selection.paths);
      const chosen = list.filter((file) => wanted.has(file.path));
      const focus = list.find((file) => file.path === selection.focus) ?? chosen[0] ?? list[Math.min(selection.index, list.length - 1)];
      if (focus !== undefined) return { side: selection.side, focus, chosen: chosen.length > 0 ? chosen : [focus] };
    }
    const side = sides.find((item) => lists[item].length > 0);
    const first = side === undefined ? undefined : orderOf(lists[side], tree)[0];
    return side === undefined || first === undefined ? null : { side, focus: first, chosen: [first] };
  })();
  const moved = selection !== null && current !== null && current.side === selection.side && !selection.paths.includes(current.focus.path) ? current.focus.path : null;
  useEffect(() => {
    if (moved !== null && selection !== null) setSelection({ ...selection, paths: [moved], focus: moved });
  }, [moved]);
  const filtering = filter.trim() !== '';
  const moveShown = (side: 'unstaged' | 'staged'): Promise<void> => (filtering ? moveFiles(region, side, plain(lists[side])) : moveAll(region, side, plain(lists[side])));
  const version = status?.version ?? 0;
  const combined = mode === 'combined';
  const live = useRef({ current, region, moveShown });
  live.current = { current, region, moveShown };
  const lastList = useRef<Element | null>(null);
  useLayoutEffect(() => {
    if (lastList.current === null || lastList.current.isConnected || document.activeElement !== document.body || current === null) return;
    lastList.current = null;
    setSelection({ side: current.side, paths: [current.focus.path], focus: current.focus.path, index: 0 });
    box.current?.querySelector<HTMLElement>(`[data-changes-side="${current.side}"] [role="list"]`)?.focus();
  });

  useEffect(() => {
    const field = (): boolean => document.activeElement?.closest('input, textarea, [contenteditable="true"]') != null;
    const inDiff = (): boolean => document.activeElement?.closest('[data-diff-host]') != null;
    const inList = (): boolean => box.current !== null && document.activeElement?.closest('[data-changes-side]') != null && box.current.contains(document.activeElement) && !field() && !inDiff();
    const onFiles = (): boolean => inList() && live.current.current !== null && live.current.current.focus.status !== 'U';
    const enter = (): boolean => (window.event as KeyboardEvent | undefined)?.key === 'Enter';
    const move = (): Promise<void> | undefined => {
      const now = live.current.current;
      return now === null ? undefined : moveFiles(live.current.region, now.side, plain(now.chosen));
    };
    const offs = [
      registerCommand('next-hit', { when: () => enter() && onFiles(), run: move }),
      registerCommand('stage', { when: onFiles, run: move }),
      registerCommand('stage-all', {
        when: () => box.current?.contains(document.activeElement) === true && !field(),
        run: () => live.current.moveShown(document.activeElement?.closest('[data-changes-side]')?.getAttribute('data-changes-side') === 'staged' ? 'staged' : 'unstaged'),
      }),
      registerCommand('discard', {
        when: onFiles,
        run: () => {
          const now = live.current.current;
          return now === null ? undefined : discardFiles(live.current.region, now.side, plain(now.chosen));
        },
      }),
    ];
    return () => {
      for (const off of offs) off();
    };
  }, []);

  const firstIndex = (side: Side, paths: readonly string[]): number => {
    const wanted = new Set(paths);
    return Math.max(0, orderOf(lists[side], tree).findIndex((file) => wanted.has(file.path)));
  };
  const filesFor = (side: Side, file: Changed): Changed[] => (current !== null && current.side === side && current.chosen.some((item) => item.path === file.path) ? current.chosen : [file]);
  const menu = (side: Side) => (file: Changed, at: { x: number; y: number }): void => {
    const conflict = file.status === 'U';
    api.openMenu({ label: 'File menu', at, groups: localFileMenu({ region, top }, conflict ? 'conflicted' : side, filesFor(side, file).filter((item) => (item.status === 'U') === conflict), large) });
  };
  const folderMenu = (side: Side) => (folder: string, files: Changed[], at: { x: number; y: number }): void => {
    const conflict = files.length > 0 && files.every((file) => file.status === 'U');
    api.openMenu({ label: 'Folder menu', at, groups: localFileMenu({ region, top }, conflict ? 'conflicted' : side, conflict ? files : plain(files), large, folder) });
  };
  const lineMenu = (file: Changed): LineMenu => (line, at, extra) => pathMenu(region, top, file, at, extra ?? [], line);
  const listMenu = (event: ReactMouseEvent<HTMLButtonElement>): void => {
    const rect = event.currentTarget.getBoundingClientRect();
    api.openMenu({
      label: 'File list settings',
      at: { x: rect.left, y: rect.bottom },
      groups: [
        modeNames.map(([item, name]) => ({ id: `mode-${item}`, label: name, checked: mode === item, run: () => api.setSetting('localChangesListMode', item) })),
        [
          { id: 'hide-untracked', label: 'Hide Untracked Files', checked: hideUntracked, run: () => api.call('setChangesView', { repo, hideUntracked: !hideUntracked }) },
          { id: 'show-ignored', label: 'Show Ignored Files', checked: showIgnored, run: () => api.call('setChangesView', { repo, showIgnored: !showIgnored }) },
        ],
      ],
    });
  };
  const headerMenu = (event: ReactMouseEvent): void => {
    event.preventDefault();
    api.openMenu({
      label: 'Unstaged files',
      at: { x: event.clientX, y: event.clientY },
      groups: [[{ id: 'stage-all', label: 'Stage All', hint: 'git.stage-all', run: () => void moveShown('unstaged') }], [{ id: 'discard-all', label: 'Discard All Changes…', danger: true, run: () => void discardAll(region) }]],
    });
  };
  const largeOf = (side: Side) => (file: Changed): void => {
    if (file.status !== 'U') openLargeFile({ spec: specOf(side), file });
  };
  const dropProps = (side: Side) => {
    const from: Side = side === 'staged' ? 'unstaged' : 'staged';
    const accepts = (event: DragEvent): boolean => side !== 'conflicted' && event.dataTransfer.types.includes(dragType(from));
    return {
      onDragOver: (event: DragEvent) => {
        if (!accepts(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        setDropOn(side);
      },
      onDragLeave: (event: DragEvent) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropOn(null);
      },
      onDrop: (event: DragEvent) => {
        setDropOn(null);
        if (!accepts(event)) return;
        event.preventDefault();
        const paths = JSON.parse(event.dataTransfer.getData(dragType(from)) || '[]') as unknown;
        if (Array.isArray(paths)) void movePaths(region, from, paths.filter((item): item is string => typeof item === 'string'));
      },
    };
  };
  const list = (side: Side) => {
    const all = side === 'staged' ? now.staged : side === 'unstaged' ? unstagedShown : [];
    const more = side === 'staged' ? (status?.more.staged ?? 0) : side === 'unstaged' ? (status?.more.unstaged ?? 0) : 0;
    const mine = current !== null && current.side === side;
    const chosen = new Set(mine ? current.chosen.map((file) => file.path) : []);
    const movable = side !== 'conflicted' && lists[side].some((file) => file.status !== '!' && file.status !== 'U');
    const picked = mine && selection?.side === side ? pathsOf(plain(current.chosen)) : [];
    const word = side === 'unstaged' ? 'Stage' : 'Unstage';
    return (
      <section key={side} data-changes-side={side} aria-label={`${sideNames[side]} files`} {...dropProps(side)} className={`flex min-h-0 flex-1 flex-col ${dropOn === side ? 'outline outline-1 -outline-offset-1 outline-acc' : ''}`}>
        <header onContextMenu={side === 'unstaged' ? headerMenu : undefined} className="flex h-8 flex-none items-center gap-2 px-3">
          <span title={status == null ? undefined : `${(all.length + more).toLocaleString('en-US')} files`} className="flex-none text-base font-semibold text-text">
            {sideNames[side]}
          </span>
          {status == null && <api.Wait text="Reading the changes…" className="text-sm" />}
          {side === 'unstaged' && hideUntracked && untrackedCount > 0 && <span title={`${untrackedCount.toLocaleString('en-US')} untracked files are hidden`} className="min-w-0 truncate text-sm text-faint">{`Untracked files hidden (${untrackedCount.toLocaleString('en-US')})`}</span>}
          <span className="flex-1" />
          {side !== 'conflicted' && (
            <button
              type="button"
              data-testid={`${side}-move`}
              disabled={picked.length > 0 ? false : mine && selection?.side === side ? true : !movable}
              title={picked.length > 0 ? `${word} the selected files (Ctrl+Shift+S)` : `${word} all${filtering ? ' files that the filter shows' : ''} (Ctrl+Alt+Shift+S)`}
              onClick={() => void (picked.length > 0 && current !== null ? moveFiles(region, side, plain(current.chosen)) : moveShown(side))}
              className="btn btn-secondary h-6 flex-none px-3 text-sm"
            >
              {picked.length > 0 ? word : `${word} all`}
            </button>
          )}
        </header>
        {status != null && (
          <FileList
            key={repo}
            api={api}
            label={`${sideNames[side]} files`}
            files={lists[side]}
            repo={repo}
            mode={mode}
            selected={mine ? current.focus.path : null}
            chosen={chosen}
            onSelect={(file) => setSelection({ side, paths: [file.path], focus: file.path, index: firstIndex(side, [file.path]) })}
            onChoose={(paths, file) => setSelection({ side, paths, focus: file.path, index: firstIndex(side, paths) })}
            onMenu={menu(side)}
            onFolderMenu={folderMenu(side)}
            onOpen={(file) => (file.status === 'U' ? openMerger(region, file.path) : api.openPath(fullPath(top, file.path)))}
            onSpace={largeOf(side)}
            onActivate={(file: Changed) => (file.status === 'U' ? openMerger(region, file.path) : void moveFiles(region, side, plain(filesFor(side, file))))}
            drag={{ type: dragType(side), paths: (file: Changed) => pathsOf(plain(filesFor(side, file))) }}
            badge={(file) => (large.has(file.path) ? <LargeMark /> : null)}
            {...(combined
              ? {
                  diff: {
                    repo,
                    spec: specOf(side),
                    options,
                    version,
                    lineMenu,
                    body: (file: Changed, diff: LoadedDiff) => (file.status === 'U' ? <ConflictPanel region={region} path={file.path} version={version} /> : file.status === '!' ? ignoredNote : <LineDiff region={region} side={side} file={file} diff={diff} options={options} lineMenu={lineMenu(file)} />),
                  },
                }
              : {})}
            empty={filter !== '' && all.length > 0 ? 'No file fits the filter' : side === 'staged' ? 'No staged files' : 'No changes'}
            more={more}
            className="flex-1"
            testId={`${side}-files`}
          />
        )}
      </section>
    );
  };
  const twoLists = <Split api={api} pane={listsPane} row={false} first={list('unstaged')} second={list('staged')} className="flex-1" />;
  const commitBox = <CommitBox {...region} />;
  const filterBar = (
    <div className="flex h-8 flex-none items-center gap-0.5 border-b border-line pr-1.5 pl-2">
      <div className="relative mr-1 flex min-w-0 flex-1 items-center">
        <ToolIcon name="search" className="pointer-events-none absolute left-2 size-3.5 text-faint" />
        <FilterBox value={filter} onChange={setFilter} inputRef={filterBox} className="field h-6 min-w-0 flex-1 pr-2 pl-7 text-sm" />
      </div>
      <IconButton icon="stage-all" label="Stage all (Ctrl+Alt+Shift+S)" disabled={!plain(lists.unstaged).some((file) => file.status !== '!')} onClick={() => void moveShown('unstaged')} />
      <IconButton icon="eye" label="Show the diff in a large view (Space)" disabled={current === null || current.focus.status === 'U'} onClick={() => current !== null && current.focus.status !== 'U' && openLargeFile({ spec: specOf(current.side), file: current.focus })} />
      <IconButton icon="list-mode" label="File list settings" onClick={listMenu} />
    </div>
  );
  return (
    <div ref={box} role="region" aria-label="Local Changes" data-git-find="" data-testid="local-changes" onFocus={(event) => (lastList.current = event.target.closest('[data-changes-side] [role="list"]'))} className="flex min-h-0 min-w-0 flex-1 flex-col">
      {combined ? (
        <>
          {filterBar}
          <DiffToolbar api={api} options={options} />
          <Split api={api} pane={commitBoxPane} row={false} first={twoLists} second={commitBox} className="flex-1" />
        </>
      ) : (
        <Split
          api={api}
          pane={stacked ? stackedFilesPane : filesPane}
          row={!stacked}
          className="flex-1"
          first={
            <>
              {filterBar}
              {twoLists}
            </>
          }
          second={
            <Split
              api={api}
              pane={commitBoxPane}
              row={false}
              className="flex-1"
              first={
                <>
                  {current !== null && current.focus.status !== 'U' && (
                    <DiffToolbar api={api} options={options}>
                      <DiffTitle path={current.focus.path} note={current.chosen.length > 1 ? `${current.chosen.length} files selected` : undefined} />
                    </DiffToolbar>
                  )}
                  {current !== null && current.focus.status !== 'U' ? (
                    <ChosenDiff region={region} side={current.side} file={current.focus} options={options} version={version} lineMenu={lineMenu(current.focus)} />
                  ) : (
                    <div key={current?.focus.path} className={`${current === null ? 'flex' : ''} min-h-0 flex-1 overflow-auto`}>
                      {current === null ? status != null && !filtering && <CleanPanel {...region} /> : <ConflictPanel region={region} path={current.focus.path} version={version} />}
                    </div>
                  )}
                </>
              }
              second={commitBox}
            />
          }
        />
      )}
    </div>
  );
}
