import { useMemo, useRef, useState, type ReactNode } from 'react';
import type { MenuEntry } from '@harness/extension-api';
import type { RegionProps } from '../Page.tsx';
import { discardAll, moveAll, moveFiles } from '../changes/actions.tsx';
import { localFileMenu } from '../changes/file-menu.ts';
import { useMoves, withMoves } from '../changes/moves.ts';
import { baseName, filtered, folderName, repoPathOf, StatusMark, type Changed } from '../FileList.tsx';
import { keepLast } from '../kept.ts';
import { useConflictSides } from '../merge/Conflicts.tsx';
import { SidebarIcon } from '../sidebar/icons.tsx';
import { openSaveStash } from '../stash/actions.tsx';
import { CommitDock } from './CommitDock.tsx';
import { fileFirst, phoneMenu } from './menus.ts';
import { Empty, Glyph, ListHead, menuAt, openItem, openRows, RowButton, Rows, Scroll, under } from './parts.tsx';
import { push, useTop, type LocalSide } from './stack.ts';
import { SyncHint } from './sync.tsx';

const headHeight = 44;
const rowHeight = 54;
const filterFrom = 12;

export function useLocalFiles({ api, page }: RegionProps) {
  const repo = page.repo ?? '';
  const status = keepLast('status', page.repo, api.useData('status', page.repo));
  const view = keepLast('changesView', page.repo, api.useData('changesView', page.repo));
  const moves = useMoves(repo);
  const hideUntracked = view?.hideUntracked === true;
  const showIgnored = view?.showIgnored === true;
  const lists = useMemo(() => {
    const moved = withMoves({ unstaged: status?.unstaged ?? [], staged: status?.staged ?? [] }, moves);
    const unstaged = [...moved.unstaged.filter((file) => !hideUntracked || file.status !== '?'), ...(showIgnored ? (view?.ignored ?? []) : [])];
    return { conflicted: status?.conflicted ?? [], unstaged, staged: [...moved.staged], hidden: hideUntracked ? moved.unstaged.filter((file) => file.status === '?').length : 0 };
  }, [status, moves, hideUntracked, showIgnored, view?.ignored]);
  return { status, view, lists, hideUntracked, showIgnored };
}

type Item = { kind: 'head'; side: LocalSide | 'conflicted'; count: number } | { kind: 'file'; side: LocalSide | 'conflicted'; file: Changed } | { kind: 'note'; id: string; text: string; run?(): void };

export function FileRow({ file, badge, end, onOpen, onMenu }: { file: Changed; badge?: ReactNode; end?: ReactNode; onOpen(): void; onMenu?(at: { x: number; y: number }): void }) {
  const folder = folderName(file.path);
  const from = file.oldPath === null ? null : folderName(file.oldPath) === folder ? baseName(file.oldPath) : file.oldPath;
  const second = from !== null ? `from ${from}` : folder;
  return (
    <div
      data-testid="phone-file"
      data-path={file.path}
      onContextMenu={(event) => {
        if (onMenu === undefined) return;
        event.preventDefault();
        onMenu(menuAt(event));
      }}
      className="flex h-full items-center border-b border-line pr-1"
    >
      <button type="button" onClick={onOpen} className="flex h-full min-w-0 flex-1 items-center gap-3 pl-3 text-left active:bg-hover">
        <StatusMark status={file.status} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className={`truncate text-md ${file.status === 'D' ? 'text-muted line-through' : 'text-text'}`}>{baseName(file.path)}</span>
          {second !== '' && (
            <span className="truncate text-sm text-faint" dir="rtl">
              <bdi>{second}</bdi>
            </span>
          )}
        </span>
        {badge}
      </button>
      {end}
    </div>
  );
}

const sideNames = { conflicted: 'Conflicts', unstaged: 'Unstaged', staged: 'Staged' } as const;

export function Changes(region: RegionProps) {
  const { api, page } = region;
  const repo = page.repo ?? '';
  const shown = useTop();
  const { status, view, lists, hideUntracked, showIgnored } = useLocalFiles(region);
  const path = repoPathOf(api, page.repo);
  const data = api.useData('repo', page.repo);
  const unborn = data?.head.unborn === true;
  const area = useRef<HTMLDivElement>(null);
  const [filter, setFilter] = useState('');
  const large = useMemo(() => new Set(view?.large ?? []), [view?.large]);
  useConflictSides(region, status?.conflicted.length ?? 0);
  const total = lists.conflicted.length + lists.unstaged.length + lists.staged.length;
  const filtering = filter.trim() !== '';
  const sides = { conflicted: filtered(lists.conflicted, filter), unstaged: filtered(lists.unstaged, filter), staged: filtered(lists.staged, filter) };
  const more = { conflicted: 0, unstaged: status?.more.unstaged ?? 0, staged: status?.more.staged ?? 0 };
  const items: Item[] = [];
  for (const side of ['conflicted', 'unstaged', 'staged'] as const) {
    const all = lists[side].length + more[side];
    if (all === 0 && !(side === 'unstaged' && lists.hidden > 0)) continue;
    items.push({ kind: 'head', side, count: all });
    for (const file of sides[side]) items.push({ kind: 'file', side, file });
    if (filtering && sides[side].length === 0 && all > 0) items.push({ kind: 'note', id: `none-${side}`, text: 'No file fits the filter.' });
    if (more[side] > 0) items.push({ kind: 'note', id: `more-${side}`, text: `${more[side].toLocaleString('en-US')} more files are not in this list.` });
    if (side === 'unstaged' && lists.hidden > 0) items.push({ kind: 'note', id: 'hidden', text: `${lists.hidden.toLocaleString('en-US')} untracked ${lists.hidden === 1 ? 'file is' : 'files are'} hidden. Tap to show.`, run: () => void api.call('setChangesView', { repo, hideUntracked: false }) });
  }

  const openFile = (side: LocalSide | 'conflicted', file: Changed): void => {
    if (side === 'conflicted') push({ kind: 'conflict', path: file.path });
    else if (file.status !== '!') push({ kind: 'local', side, path: file.path });
    else api.notice('git ignores this file. It has no diff.');
  };
  const fileMenu = (side: LocalSide | 'conflicted', file: Changed) => (at: { x: number; y: number }): void =>
    openItem(api, baseName(file.path), phoneMenu(api, localFileMenu({ region, top: path }, side, [file], large).map((group) => group.filter((entry) => entry.id !== 'merger' && !entry.id.endsWith('stage-all'))), fileFirst), at);
  const sideMenu = (at: { x: number; y: number }): void => {
    const files = lists.unstaged.some((file) => file.status !== '!');
    const entries: MenuEntry[][] = [
      [
        { id: 'stash-all', label: 'Stash All Changes…', ...(files || lists.staged.length > 0 ? {} : { off: 'There are no local changes to stash.' }), run: () => openSaveStash(region, null) },
        { id: 'discard-all', label: 'Discard All Changes…', danger: true, ...(files ? {} : { off: 'There is no unstaged change.' }), run: () => void discardAll(region) },
      ],
      [
        { id: 'hide-untracked', label: 'Hide Untracked Files', toggle: true, checked: hideUntracked, run: () => api.call('setChangesView', { repo, hideUntracked: !hideUntracked }) },
        { id: 'show-ignored', label: 'Show Ignored Files', toggle: true, checked: showIgnored, run: () => api.call('setChangesView', { repo, showIgnored: !showIgnored }) },
      ],
    ];
    openRows(api, 'Local changes', entries, at);
  };
  const everything = (side: LocalSide): void => {
    const files = sides[side].filter((file) => file.status !== '!');
    void (filtering ? moveFiles(region, side, files) : moveAll(region, side, files));
  };
  const itemOf = (item: Item): ReactNode => {
    if (item.kind === 'note')
      return item.run === undefined ? (
        <p className="truncate px-3 py-2.5 text-sm text-faint">{item.text}</p>
      ) : (
        <button type="button" onClick={item.run} className="h-full w-full truncate px-3 text-left text-sm text-faint active:bg-hover">
          {item.text}
        </button>
      );
    if (item.kind === 'head') {
      const { side } = item;
      const movable = side !== 'conflicted' && sides[side].some((file) => file.status !== '!');
      return (
        <ListHead name={sideNames[side]} count={item.count}>
          {side !== 'conflicted' && movable && (
            <button type="button" data-testid={`phone-${side}-all`} onClick={() => everything(side)} className="h-11 flex-none rounded-[3px] px-3 text-sm font-semibold text-acc2 active:bg-hover">
              {`${side === 'unstaged' ? 'Stage' : 'Unstage'} ${filtering ? 'these' : 'all'}`}
            </button>
          )}
          {side === 'unstaged' && (
            <RowButton label="More for the local changes" onClick={(event) => sideMenu(under(event))}>
              <Glyph name="dots" />
            </RowButton>
          )}
        </ListHead>
      );
    }
    const { side, file } = item;
    return (
      <FileRow
        file={file}
        badge={large.has(file.path) ? <span className="flex-none text-xs text-acc2">Large</span> : undefined}
        onOpen={() => openFile(side, file)}
        onMenu={fileMenu(side, file)}
        end={
          side === 'conflicted' || file.status === '!' ? (
            <Glyph name="right" className="mx-3 size-4 text-faint" />
          ) : (
            <RowButton label={`${side === 'unstaged' ? 'Stage' : 'Unstage'} ${file.path}`} onClick={() => void moveFiles(region, side, [file])}>
              <span className="grid size-7 place-items-center rounded-[3px] border border-line2">
                <Glyph name={side === 'unstaged' ? 'plus' : 'minus'} className="size-4" />
              </span>
            </RowButton>
          )
        }
      />
    );
  };
  return (
    <div role="region" aria-label="Local Changes" data-testid="phone-changes" className={shown ? 'flex min-h-0 min-w-0 flex-1 flex-col' : 'hidden'}>
      <Scroll area={area} keep={`changes:${repo}`} ready={status != null} label="Changed files">
        {total > filterFrom && (
          <div className="px-2 pt-2">
            <label className="sheet-find">
              <SidebarIcon name="search" className="text-faint" />
              <input aria-label="Filter the files" placeholder="Filter the files" autoCapitalize="none" autoCorrect="off" enterKeyHint="search" value={filter} onChange={(event) => setFilter(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()} />
              {filter !== '' && (
                <button type="button" aria-label="Clear" onClick={() => setFilter('')} className="-mr-2 grid size-9 flex-none place-items-center text-faint">
                  <Glyph name="x" className="size-4" />
                </button>
              )}
            </label>
          </div>
        )}
        {status == null ? (
          <api.Wait text="Reading the changes…" className="px-3 py-4 text-md" />
        ) : items.length === 0 ? (
          <Empty>
            <p>{unborn ? 'No files yet. Add a file to this folder, then make the first commit.' : data?.state != null ? 'No local changes.' : 'No local changes. Everything is committed.'}</p>
            <SyncHint region={region} />
          </Empty>
        ) : (
          <Rows count={items.length} heightOf={(index) => (items[index]?.kind === 'file' ? rowHeight : headHeight)} keyOf={(index) => { const item = items[index] as Item; return item.kind === 'file' ? `${item.side}:${item.file.path}` : item.kind === 'head' ? `head:${item.side}` : item.id; }} render={(index) => itemOf(items[index] as Item)} />
        )}
      </Scroll>
      <CommitDock key={repo} region={region} repo={repo} />
    </div>
  );
}
