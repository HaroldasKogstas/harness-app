import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { z } from '@harness/extension-api';
import type { FileText, TreeEntry } from '../shared.ts';
import type { RegionProps } from './Page.tsx';
import { registerCommand } from './commands.ts';
import { DiffBody, errorText, fullPath, imageFile, repoPathOf, sizeText, useDiffOptions, VirtualList, type Changed, type DiffOptions } from './FileList.tsx';
import { ImageDiff } from './ImageDiff.tsx';
import { Split, useTall, type Pane } from './Split.tsx';
import { folderMenu, treeFileMenu } from './changes/file-menu.ts';
import { FileIcon, FolderIcon } from './changes/icons.tsx';

type Entry = z.infer<typeof TreeEntry>;
type Text = z.infer<typeof FileText>;

const selections = new Map<string, string>();

export function treeSelection(repo: string): string | null {
  return selections.get(repo) ?? null;
}

export function selectInTree(repo: string, file: string): void {
  selections.set(repo, file);
}

type Row = { entry: Entry; depth: number } | { loading: string; depth: number };

function TreeIcon({ entry, open }: { entry: Entry; open: boolean }) {
  if (entry.type === 'blob') return <FileIcon path={entry.path} />;
  if (entry.type === 'tree') return <FolderIcon open={open} />;
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" className="size-4 flex-none text-muted">
      <path d="M3 3h10v10H3ZM6 6h4v4H6Z" />
    </svg>
  );
}

export function FileView({ region, rev, path, look }: { region: RegionProps; rev: string; path: string; look?: Partial<DiffOptions> }) {
  const { api, page } = region;
  const repo = page.repo ?? '';
  const options = useDiffOptions(api, 'details');
  const [force, setForce] = useState(false);
  const [state, setState] = useState<{ key: string; text: Text | null; error: string | null }>({ key: '', text: null, error: null });
  const key = JSON.stringify([repo, rev, path, force]);
  useEffect(() => setForce(false), [rev, path]);
  useEffect(() => {
    let live = true;
    api.call('fileText', { repo, rev, path, force }).then(
      (text) => live && setState({ key, text, error: null }),
      (error: unknown) => live && setState({ key, text: null, error: errorText(error) }),
    );
    return () => {
      live = false;
    };
  }, [key]);
  if (state.key !== key) return <api.Wait text="Loading the file…" className="px-3 py-2" />;
  if (state.error !== null) return <p role="alert" className="px-3 py-2 text-base text-red">{/not exist|does not exist|exists on disk/i.test(state.error) ? 'This file is not in this commit.' : state.error}</p>;
  const text = state.text as Text;
  const lfs = text.blob.lfs;
  const facts = [lfs === null ? null : 'Git LFS', sizeText(text.size), lfs === null ? null : lfs.oid.slice(0, 8), lfs !== null && !lfs.here ? 'Not downloaded' : null].filter((part) => part !== null).join(' · ');
  let body: ReactNode;
  if (imageFile(path) && (lfs === null || lfs.here)) body = <ImageDiff api={api} path={path} old={null} now={text.blob} names={{ old: '', now: '' }} />;
  else if (text.large) {
    body = (
      <div className="flex items-center gap-3 px-3 py-3 text-base text-muted">
        <span>{`This file is ${sizeText(text.size)}.`}</span>
        <button type="button" onClick={() => setForce(true)} className="btn btn-secondary h-7">
          Show anyway
        </button>
      </div>
    );
  } else if (lfs !== null && !lfs.here) body = <p className="px-3 py-3 text-base text-muted">The Git LFS object of this file is not on this PC.</p>;
  else if (text.binary || text.text === null) body = <p className="px-3 py-3 text-base text-muted">{`Binary file · ${sizeText(text.size)}`}</p>;
  else {
    const lines = text.text.split('\n');
    if (lines.at(-1) === '') lines.pop();
    const file: Changed = { path, oldPath: null, status: 'M', submodule: false, mode: null };
    body = <DiffBody api={api} file={file} diff={{ kind: 'text', hunks: [{ oldStart: 1, oldLines: lines.length, newStart: 1, newLines: lines.length, lines: lines.map((line) => ` ${line.replace(/\r$/, '')}`) }], added: 0, removed: 0, cut: false, old: null, new: text.blob, mode: null, language: text.language, stamp: '' }} options={{ ...options, ...look, layout: 'unified', changeMarks: false }} />;
  }
  return (
    <div data-testid="file-view" className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex flex-none items-center gap-2 border-b border-line px-3 py-1">
        <span className="min-w-0 flex-1 truncate font-mono text-sm text-text" title={path}>
          {path}
        </span>
        <span className="flex-none font-mono text-xs text-faint">{facts}</span>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">{body}</div>
    </div>
  );
}

const treePane: Pane = { key: 'tree.files', label: 'Width of the file tree', sized: 'first', unit: 'px', initial: 300, least: 200, restLeast: 360 };
const stackedTreePane: Pane = { key: 'tree.filesTop', label: 'Height of the file tree', sized: 'first', unit: 'share', initial: 0.4, least: 96, restLeast: 160 };
const stackBelow = 560;

export function FileTree(region: RegionProps & { rev: string }) {
  const { api, page, rev } = region;
  const repo = page.repo ?? '';
  const top = repoPathOf(api, page.repo);
  const [selected, setSelected] = useState<string | null>(() => treeSelection(repo));
  const [folders, setFolders] = useState<ReadonlyMap<string, Entry[] | string>>(new Map());
  const [open, setOpen] = useState<ReadonlySet<string>>(() => {
    const chosen = treeSelection(repo);
    if (chosen === null) return new Set();
    const parts = chosen.split('/').slice(0, -1);
    return new Set(parts.map((_, index) => parts.slice(0, index + 1).join('/')));
  });
  const [cursor, setCursor] = useState<number | null>(null);
  const outer = useRef<HTMLDivElement>(null);
  const stacked = useTall(outer, stackBelow);
  const box = useRef<HTMLDivElement>(null);
  const asked = useRef(new Set<string>());
  const idOf = (folder: string): string => `${repo}\0${rev}\0${folder}`;
  const load = (folder: string): void => {
    const id = idOf(folder);
    if (asked.current.has(id)) return;
    asked.current.add(id);
    api.call('tree', { repo, rev, path: folder }).then(
      ({ entries }) => setFolders((current) => new Map(current).set(id, entries)),
      (error: unknown) => setFolders((current) => new Map(current).set(id, errorText(error))),
    );
  };
  useEffect(() => {
    load('');
    for (const folder of open) load(folder);
  });
  const rows: Row[] = [];
  const walk = (folder: string, depth: number): void => {
    const entries = folders.get(idOf(folder));
    if (entries === undefined || typeof entries === 'string') {
      rows.push({ loading: typeof entries === 'string' ? entries : '', depth });
      return;
    }
    for (const entry of entries) {
      rows.push({ entry, depth });
      if (entry.type === 'tree' && open.has(entry.path)) walk(entry.path, depth + 1);
    }
  };
  walk('', 0);
  const pick = (file: string): void => {
    setSelected(file);
    selectInTree(repo, file);
  };
  const toggle = (folder: string, next?: boolean): void =>
    setOpen((current) => {
      const copy = new Set(current);
      if (next ?? !copy.has(folder)) copy.add(folder);
      else copy.delete(folder);
      return copy;
    });
  const at = rows.findIndex((row) => 'entry' in row && row.entry.path === selected);
  const focused = cursor ?? (at === -1 ? null : at);
  const choose = (index: number): void => {
    const row = rows[index];
    if (row === undefined || !('entry' in row)) return;
    setCursor(index);
    if (row.entry.type === 'blob') pick(row.entry.path);
  };
  useEffect(() => {
    const inTree = (): boolean => box.current?.contains(document.activeElement) === true;
    const offs = [
      registerCommand('copy', { when: () => inTree() && selected !== null, run: () => selected !== null && api.copy(fullPath(top, selected)) }),
      registerCommand('open-item', { when: () => inTree() && selected !== null, run: () => selected !== null && api.openPath(fullPath(top, selected)) }),
    ];
    return () => {
      for (const off of offs) off();
    };
  }, [selected, top]);
  const keys = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.target !== event.currentTarget) return;
    const row = focused === null ? undefined : rows[focused];
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      choose(Math.min(rows.length - 1, Math.max(0, (focused ?? -1) + (event.key === 'ArrowDown' ? 1 : -1))));
    } else if (event.key === 'Enter' && row !== undefined && 'entry' in row && row.entry.type === 'tree') {
      event.preventDefault();
      toggle(row.entry.path);
    } else if ((event.key === 'ArrowRight' || event.key === 'ArrowLeft') && row !== undefined && 'entry' in row) {
      event.preventDefault();
      const right = event.key === 'ArrowRight';
      const here = focused ?? 0;
      const folder = row.entry.type === 'tree';
      if (folder && open.has(row.entry.path) !== right) toggle(row.entry.path, right);
      else if (folder && right) choose(here + 1);
      else if (!right && row.depth > 0) choose(rows.findLastIndex((item, index) => index < here && 'entry' in item && item.entry.type === 'tree' && item.depth < row.depth));
    }
  };
  const render = (index: number): ReactNode => {
    const row = rows[index] as Row;
    if (!('entry' in row)) {
      return row.loading === '' ? (
        <div style={{ paddingLeft: 8 + row.depth * 14 }} className="h-6">
          <api.Wait text="Loading the files…" className="text-sm" />
        </div>
      ) : (
        <p role="alert" style={{ paddingLeft: 8 + row.depth * 14 }} className="truncate py-1 text-sm text-red">
          {row.loading}
        </p>
      );
    }
    const { entry } = row;
    const isOpen = open.has(entry.path);
    const chosen = entry.path === selected;
    return (
      <div
        role="listitem"
        aria-label={entry.path}
        {...(entry.type === 'tree' ? { 'aria-expanded': isOpen } : { 'aria-selected': chosen })}
        onClick={() => (entry.type === 'tree' ? (setCursor(index), toggle(entry.path)) : choose(index))}
        onContextMenu={(event) => {
          if (entry.type === 'tree') {
            event.preventDefault();
            api.openMenu({ label: 'Folder menu', at: { x: event.clientX, y: event.clientY }, groups: folderMenu({ region, top }, entry.path, rev) });
          }
          if (entry.type !== 'blob') return;
          event.preventDefault();
          choose(index);
          api.openMenu({ label: 'File menu', at: { x: event.clientX, y: event.clientY }, groups: treeFileMenu({ region, top }, rev, entry.path) });
        }}
        style={{ paddingLeft: 8 + row.depth * 14 + (entry.type === 'tree' ? 0 : 18) }}
        className={`flex h-6 cursor-default items-center gap-1.5 border border-transparent pr-2 text-base ${chosen ? 'edge' : focused === index ? 'bg-hover' : 'hover:bg-hover'}`}
      >
        {entry.type === 'tree' && (
          <svg aria-hidden="true" viewBox="0 0 16 16" className={`size-3 flex-none text-faint motion-safe:transition-transform ${isOpen ? 'rotate-90' : ''}`} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="m6 4 4 4-4 4" />
          </svg>
        )}
        <TreeIcon entry={entry} open={isOpen} />
        <span className={`truncate ${entry.type === 'blob' ? 'text-text' : 'text-muted'}`}>{entry.name}</span>
        {entry.lfs && <span className="flex-none rounded-[2px] border border-line2 px-1 font-mono text-2xs text-faint">LFS</span>}
        {entry.size !== null && !entry.lfs && <span className="ml-auto flex-none font-mono text-xs text-faint">{sizeText(entry.size)}</span>}
      </div>
    );
  };
  return (
    <div ref={outer} data-testid="file-tree" className="flex min-h-0 flex-1">
      <Split
        api={api}
        pane={stacked ? stackedTreePane : treePane}
        row={!stacked}
        className="flex-1"
        first={
          <div ref={box} className="flex min-h-0 flex-1 flex-col">
            <VirtualList label="Files of the commit" count={rows.length} keyOf={(index) => {
              const row = rows[index] as Row;
              return 'entry' in row ? row.entry.path : `loading:${index}`;
            }} estimate={() => 24} render={render} onKeyDown={keys} scrollTo={focused} className="flex-1 py-0.5" />
          </div>
        }
        second={selected === null ? <p className="m-auto text-base text-faint">Select a file</p> : <FileView region={region} rev={rev} path={selected} />}
      />
    </div>
  );
}
