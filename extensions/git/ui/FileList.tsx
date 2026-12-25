import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode, type MouseEvent as ReactMouseEvent } from 'react';
import type { DiffControls, DiffFile, DiffLine, DiffViewProps, MenuEntry, z } from '@harness/extension-api';
import { compareTextLoose, linesOfHunks } from '@harness/extension-api';
import type { BlobRef, ChangedFile, DiffSpec, FileDiff } from '../shared.ts';
import type { GitUi, RegionProps } from './Page.tsx';
import { registerCommand } from './commands.ts';
import { keepIn } from './kept.ts';
import { ImageDiff } from './ImageDiff.tsx';
import { runDiffTool } from './commands/actions.tsx';
import { LfsDownload, LfsMark } from './lfs/actions.tsx';
import { SubmoduleCommits } from './submodule/actions.tsx';
import { useSearchMark } from './SearchBar.tsx';
import { FileIcon, FolderIcon, ToolIcon, type ToolIconName } from './changes/icons.tsx';

export type Changed = z.infer<typeof ChangedFile>;
export type Spec = z.infer<typeof DiffSpec>;
export type LoadedDiff = z.infer<typeof FileDiff>;
export type Blob = z.infer<typeof BlobRef>;
export type DiffPlace = 'details' | 'localChanges' | 'large' | 'history';
export type ListMode = 'list' | 'tree' | 'combined';

const statusWords: Record<Changed['status'], string> = { A: 'Added', M: 'Changed', D: 'Deleted', R: 'Renamed', C: 'Copied', T: 'Type changed', U: 'Conflict', '?': 'Untracked', '!': 'Ignored' };
const statusLooks: Record<Changed['status'], string> = { A: 'bg-green', M: 'bg-lane-4', D: 'bg-red', R: 'bg-lane-3', C: 'bg-lane-3', T: 'bg-lane-5', U: 'bg-red', '?': 'bg-green', '!': 'bg-line2' };

export const baseName = (file: string): string => file.replace(/\/$/, '').split('/').at(-1) ?? file;
export const folderName = (file: string): string => file.replace(/\/$/, '').split('/').slice(0, -1).join('/');

export const imageFile = (file: string): boolean => /\.(png|jpe?g|gif|bmp|webp|tga|ico)$/i.test(file);

export function sizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function ConflictMark({ className = 'size-4' }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className={`flex-none ${className}`}>
      <path d="M8 1.5 15 14H1Z" className="fill-lane-4" />
      <path d="M8 5.8v4M8 11.9v.2" className="stroke-on-grad" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

export function StatusMark({ status }: { status: Changed['status'] }) {
  if (status === 'U')
    return (
      <span title={statusWords[status]} className="inline-flex size-4 flex-none">
        <ConflictMark />
      </span>
    );
  return (
    <span title={statusWords[status]} className={`inline-flex size-4 flex-none items-center justify-center rounded-[2px] font-mono text-2xs font-bold text-on-grad ${statusLooks[status]}`}>
      {status === '?' ? '+' : status}
    </span>
  );
}

export function repoPathOf(api: GitUi, repo: string | null): string {
  const data = api.useData('repo', repo);
  return data?.path ?? repo ?? '';
}

export const fullPath = (top: string, file: string): string => `${top.replace(/[\\/]+$/, '')}\\${file.replaceAll('/', '\\')}`;

export function useDiffOptions(api: GitUi, place: DiffPlace) {
  const layouts = api.useSetting('diffLayout');
  const options = {
    layout: layouts[place === 'large' ? 'large' : place],
    context: api.useSetting('diffContext'),
    entire: api.useSetting('diffEntireFile'),
    ignoreWhitespace: api.useSetting('diffIgnoreWhitespace'),
    showWhitespace: api.useSetting('diffShowWhitespace'),
    wrap: api.useSetting('diffWordWrap'),
    changeMarks: api.useSetting('diffChangeMarks'),
    fontSize: api.useSetting('diffFontSize'),
    tabWidth: api.useSetting('diffTabWidth'),
    syntax: api.useSetting('syntaxColors'),
  };
  const setLayout = (layout: 'unified' | 'side-by-side'): void => api.setSetting('diffLayout', { ...layouts, [place === 'large' ? 'large' : place]: layout });
  return { ...options, setLayout };
}

export type DiffOptions = ReturnType<typeof useDiffOptions>;

function Toggle({ on, label, onChange, children }: { on: boolean; label: string; onChange(on: boolean): void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} title={label} onClick={() => onChange(!on)} className={`h-6 rounded-[3px] border px-2 text-sm ${on ? 'border-line2 bg-active text-text' : 'border-transparent text-muted hover:bg-hover hover:text-text'}`}>
      {children}
    </button>
  );
}

export function IconButton({ icon, label, on, disabled, onClick, children }: { icon: ToolIconName; label: string; on?: boolean; disabled?: boolean; onClick(event: ReactMouseEvent<HTMLButtonElement>): void; children?: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...(on === undefined ? {} : { 'aria-pressed': on })}
      disabled={disabled}
      onClick={onClick}
      className={`flex h-6 min-w-6 flex-none items-center justify-center gap-0.5 rounded-[3px] px-1 ${on === true ? 'bg-active text-text' : 'text-muted enabled:hover:bg-hover enabled:hover:text-text'} disabled:opacity-40`}
    >
      <ToolIcon name={icon} />
      {children}
    </button>
  );
}

function stepFrom(button: HTMLElement, by: 1 | -1): void {
  for (let node = button.parentElement; node !== null; node = node.parentElement) {
    const host = [...node.querySelectorAll<HTMLElement>('[data-diff-host]')].find((item) => diffHosts.has(item));
    if (host !== undefined) {
      diffHosts.get(host)?.step(by);
      return;
    }
  }
}

const contexts = [1, 3, 6, 12, 25] as const;

export function DiffTitle({ path, note }: { path: string; note?: string | undefined }) {
  const folder = folderName(path);
  return (
    <span data-testid="diff-title" title={path} className="flex min-w-0 items-center gap-1.5 text-base">
      <FileIcon path={path} />
      <span className="min-w-0 truncate font-semibold text-text">{baseName(path)}</span>
      {folder !== '' && <span className="min-w-0 shrink-[10] truncate text-faint">{folder}</span>}
      {note !== undefined && <span className="flex-none text-faint">{note}</span>}
    </span>
  );
}

export function DiffToolbar({ api, options, children }: { api: GitUi; options: DiffOptions; children?: ReactNode }) {
  const openContext = (event: ReactMouseEvent<HTMLButtonElement>): void => {
    const rect = event.currentTarget.getBoundingClientRect();
    api.openMenu({ label: 'Context lines', at: { x: rect.left, y: rect.bottom }, groups: [contexts.map((value) => ({ id: `context-${value}`, label: value === 1 ? '1 line' : `${value} lines`, checked: options.context === value, run: () => api.setSetting('diffContext', value) }))] });
  };
  const sides = options.layout === 'side-by-side';
  return (
    <div role="toolbar" aria-label="Diff options" className="@container flex min-h-8 min-w-0 flex-none flex-wrap items-center gap-0.5 border-b border-line px-1.5">
      <IconButton icon="up" label="Previous change (Ctrl+Up)" onClick={(event) => stepFrom(event.currentTarget, -1)} />
      <IconButton icon="down" label="Next change (Ctrl+Down)" onClick={(event) => stepFrom(event.currentTarget, 1)} />
      <div className={`flex min-w-0 flex-1 basis-0 items-center justify-center px-2 ${children == null || children === false ? '' : '@max-[460px]:order-first @max-[460px]:h-7 @max-[460px]:basis-full @max-[460px]:justify-start @max-[460px]:px-1'}`}>{children}</div>
      {children != null && children !== false && <span className="hidden flex-1 @max-[460px]:block" />}
      <IconButton icon="ignore-space" label="Ignore white space" on={options.ignoreWhitespace} onClick={() => api.setSetting('diffIgnoreWhitespace', !options.ignoreWhitespace)} />
      <IconButton icon="show-space" label="Show white space" on={options.showWhitespace} onClick={() => api.setSetting('diffShowWhitespace', !options.showWhitespace)} />
      <IconButton icon="wrap" label={sides ? 'Wrap lines: always on with two sides' : 'Wrap lines'} on={options.wrap || sides} disabled={sides} onClick={() => api.setSetting('diffWordWrap', !options.wrap)} />
      <IconButton icon="context" label={`Context lines: ${options.context}`} disabled={options.entire} onClick={openContext}>
        <span className="font-mono text-xs">{options.context}</span>
      </IconButton>
      <IconButton icon="entire" label="Show the entire file" on={options.entire} onClick={() => api.setSetting('diffEntireFile', !options.entire)} />
      <IconButton icon="side-by-side" label="Side by side" on={sides} onClick={() => options.setLayout(sides ? 'unified' : 'side-by-side')} />
    </div>
  );
}

const diffCache = new Map<string, LoadedDiff>();

function remember(key: string, diff: LoadedDiff): void {
  diffCache.set(key, diff);
  if (diffCache.size > 300) diffCache.delete(diffCache.keys().next().value as string);
}

let diffRound = 0;
const diffRounds = new Set<() => void>();
const onDiffRound = (listener: () => void): (() => void) => {
  diffRounds.add(listener);
  return () => diffRounds.delete(listener);
};

export function readDiffsAgain(): void {
  diffRound++;
  diffCache.clear();
  for (const listener of diffRounds) listener();
}

export type DiffState = { diff: LoadedDiff | null; error: string | null };

export function useFileDiff(api: GitUi, repo: string, spec: Spec, file: Changed, options: DiffOptions, version: number | string = 0, on = true): DiffState {
  const request = { repo, spec, path: file.path, ...(file.oldPath === null ? {} : { oldPath: file.oldPath }), context: options.context, ignoreWhitespace: options.ignoreWhitespace, entire: options.entire };
  const base = `${JSON.stringify(request)}|`;
  const key = `${base}${version}.${useSyncExternalStore(onDiffRound, () => diffRound)}`;
  const [state, setState] = useState<DiffState & { key: string }>(() => ({ key, diff: diffCache.get(key) ?? null, error: null }));
  useEffect(() => {
    if (!on) return;
    const cached = diffCache.get(key);
    if (cached !== undefined) {
      setState({ key, diff: cached, error: null });
      return;
    }
    let live = true;
    setState((current) => (current.key === key ? current : { key, diff: current.key.startsWith(base) ? current.diff : null, error: null }));
    api.call('fileDiff', request).then(
      (diff) => {
        remember(key, diff);
        if (live) setState({ key, diff, error: null });
      },
      (error: unknown) => live && setState({ key, diff: null, error: errorText(error) }),
    );
    return () => {
      live = false;
    };
  }, [key, on]);
  return state.key === key ? state : { diff: diffCache.get(key) ?? (state.key.startsWith(base) ? state.diff : null), error: null };
}

export function blobsOf(diff: LoadedDiff): string {
  return [diff.old, diff.new].map((blob) => (blob === null ? '—' : sizeText(blob.size))).join(' → ');
}

function lfsLine(diff: LoadedDiff): string {
  const ids = [diff.old, diff.new].map((blob) => (blob?.lfs == null ? '—' : blob.lfs.oid.slice(0, 8))).join(' → ');
  const missing = [diff.old, diff.new].some((blob) => blob?.lfs != null && !blob.lfs.here);
  return `Git LFS · ${blobsOf(diff)} · ${ids}${missing ? ' · Not downloaded' : ''}`;
}

export type LineMenu = (line: number | null, at: { x: number; y: number }, extra?: MenuEntry[][], pressed?: DiffLine) => void;

const diffHosts = new Map<HTMLElement, DiffControls>();

const inDiff = (): boolean => document.activeElement?.closest('[data-diff-host]') != null;

function activeDiff(): DiffControls | null {
  const active = document.activeElement;
  const scope = active?.closest<HTMLElement>('[data-git-region], [data-large-view]');
  if (active == null || scope == null) return null;
  const inScope = [...scope.querySelectorAll<HTMLElement>('[data-diff-host]')].filter((host) => diffHosts.has(host));
  const top = scope.getBoundingClientRect().top;
  const host = inScope.find((item) => item.contains(active)) ?? inScope.find((item) => item.getBoundingClientRect().bottom > top);
  return host === undefined ? null : (diffHosts.get(host) ?? null);
}

export function useDiffKeys(): void {
  useEffect(() => {
    const offs = [
      registerCommand('next-change', { when: () => activeDiff() !== null, run: () => activeDiff()?.step(1) }),
      registerCommand('previous-change', { when: () => activeDiff() !== null, run: () => activeDiff()?.step(-1) }),
      registerCommand('find', { when: () => inDiff() && activeDiff() !== null, run: () => activeDiff()?.find() }),
    ];
    return () => {
      for (const off of offs) off();
    };
  }, []);
}

const diffFiles = new WeakMap<LoadedDiff, DiffFile>();

export function diffFileOf(file: Changed, diff: LoadedDiff): DiffFile {
  const known = diffFiles.get(diff);
  if (known !== undefined && known.path === file.path && (known.oldPath ?? null) === file.oldPath) return known;
  const made: DiffFile = { path: file.path, ...(file.oldPath === null ? {} : { oldPath: file.oldPath }), hunks: diff.hunks, binary: false, ...(diff.language === null ? {} : { language: diff.language }) };
  diffFiles.set(diff, made);
  return made;
}

export const lineText = (lines: readonly DiffLine[]): string => lines.map((line) => line.text.replace(/\r$/, '')).join('\n');

function copyLines(api: GitUi, line: DiffLine, chosen: readonly DiffLine[]): MenuEntry {
  const text = window.getSelection()?.toString() ?? '';
  const lines = chosen.some((item) => item.kind === line.kind && item.old === line.old && item.now === line.now) ? chosen : [line];
  return { id: 'copy-lines', label: text !== '' ? 'Copy' : lines.length === 1 ? 'Copy the Line' : `Copy ${lines.length} Lines`, run: () => api.copy(text !== '' ? text : lineText(lines)) };
}

const stamped = (blob: Blob | null, stamp: string): Blob | null => (blob === null ? null : { ...blob, url: `${blob.url}&stamp=${encodeURIComponent(stamp)}` });

export type LineActions = Pick<DiffViewProps, 'selection' | 'hunkActions' | 'hunkHead' | 'oneNumber'>;

function modeText([old, now]: readonly [string, string]): string {
  const kind = now === '120000' ? 'a symbolic link' : old === '120000' ? 'a normal file' : now === '100755' ? 'executable' : old === '100755' ? 'not executable' : null;
  return kind === null ? `${old} → ${now}` : `The file is ${kind} now (${old} → ${now}).`;
}

export function DiffBody({ api, file, diff, options, lineMenu, actions, source }: { api: GitUi; file: Changed; diff: LoadedDiff; options: DiffOptions; lineMenu?: LineMenu; actions?: LineActions; source?: { repo: string; spec: Spec } }) {
  const host = useRef<HTMLDivElement>(null);
  const bound = useRef<HTMLElement | null>(null);
  const controls = useCallback((next: DiffControls | null) => {
    if (bound.current !== null) diffHosts.delete(bound.current);
    bound.current = next === null ? null : host.current;
    if (next !== null && host.current !== null) diffHosts.set(host.current, next);
  }, []);
  const picked = actions?.selection?.lines;
  const chosenLines = useMemo(() => (picked === undefined || picked.size === 0 ? [] : linesOfHunks(diff.hunks).filter((_, index) => picked.has(index))), [diff, picked]);
  const notes = (
    <>
      {diff.mode !== null && <p className="px-3 py-1 text-sm text-muted">{modeText(diff.mode)}</p>}
      {diff.cut && <p className="px-3 py-1 text-sm text-red">The diff is cut. It shows the first 4 MiB.</p>}
    </>
  );
  if (diff.kind === 'image') return <ImageDiff api={api} path={file.path} old={stamped(diff.old, diff.stamp)} now={stamped(diff.new, diff.stamp)} />;
  if (diff.kind === 'binary') return <p data-testid="binary-row" className="px-3 py-2 font-mono text-sm text-muted">{`Binary file · ${blobsOf(diff)}`}</p>;
  if (diff.kind === 'lfs') return <p data-testid="lfs-row" className="px-3 py-2 font-mono text-sm text-muted">{lfsLine(diff)}{source !== undefined && <LfsDownload api={api} repo={source.repo} spec={source.spec} path={file.path} diff={diff} />}</p>;
  if (diff.kind === 'submodule') {
    const commits = diff.hunks.flatMap((hunk) => hunk.lines).map((line) => /^([+-])Subproject commit ([0-9a-f]+)/.exec(line));
    const old = commits.find((match) => match?.[1] === '-')?.[2]?.slice(0, 7) ?? '—';
    const now = commits.find((match) => match?.[1] === '+')?.[2]?.slice(0, 7) ?? '—';
    const ids = [commits.find((match) => match?.[1] === '-')?.[2] ?? '', commits.find((match) => match?.[1] === '+')?.[2] ?? ''];
    return (
      <>
        <p className="px-3 py-2 font-mono text-sm text-muted">{`Submodule · ${old} → ${now}`}</p>
        {source !== undefined && <SubmoduleCommits api={api} repo={source.repo} path={file.path} from={ids[0] ?? ''} to={ids[1] ?? ''} />}
      </>
    );
  }
  if (diff.hunks.length === 0) {
    return (
      <>
        {notes}
        <p className="px-3 py-2 text-sm text-muted">{options.ignoreWhitespace && file.status === 'M' && diff.mode === null ? 'Only white space changed. "Ignore white space" is on.' : file.oldPath !== null ? 'Renamed with no change of the text' : diff.mode !== null ? 'Only the file mode changed' : file.status === '?' || file.status === 'A' ? 'The file is empty' : 'No change of the text'}</p>
      </>
    );
  }
  return (
    <div ref={host} data-diff-host="">
      {notes}
      <api.DiffView
        controls={controls}
        file={diffFileOf(file, diff)}
        layout={options.layout}
        wrap={options.wrap || options.layout === 'side-by-side'}
        showWhitespace={options.showWhitespace}
        changeMarks={options.changeMarks}
        syntax={options.syntax}
        fontSize={options.fontSize}
        tabWidth={options.tabWidth}
        {...(lineMenu === undefined ? {} : { onLineMenu: (line, at) => lineMenu(line.now ?? line.old, at, [[copyLines(api, line, chosenLines)]], line) })}
        {...actions}
      />
    </div>
  );
}

type FileDiffProps = { api: GitUi; repo: string; spec: Spec; file: Changed; options: DiffOptions; version?: number | string; lineMenu?: LineMenu };

const fileDiff = ({ api, repo, spec, file, options, lineMenu }: FileDiffProps, { diff, error }: DiffState): ReactNode =>
  error !== null ? (
    <p role="alert" className="px-3 py-2 text-base text-red">{error}</p>
  ) : diff === null ? (
    <api.Wait text="Loading the diff…" className="px-3 py-2" />
  ) : (
    <DiffBody api={api} file={file} diff={diff} options={options} {...(lineMenu === undefined ? {} : { lineMenu })} source={{ repo, spec }} />
  );

export function FileDiffView(props: FileDiffProps) {
  return fileDiff(props, useFileDiff(props.api, props.repo, props.spec, props.file, props.options, props.version));
}

export function FileDiffPane(props: FileDiffProps) {
  const state = useFileDiff(props.api, props.repo, props.spec, props.file, props.options, props.version);
  return (
    <HeldScroll repo={props.repo} name={props.file.path} waits={state.diff === null && state.error === null}>
      {fileDiff(props, state)}
    </HeldScroll>
  );
}

const heldMs = 250;

export function HeldScroll({ repo, name, waits, children }: { repo: string; name: string; waits: boolean; children: ReactNode }) {
  const last = useRef<{ repo: string; shown: ReactNode } | null>(null);
  const [late, setLate] = useState<string | null>(null);
  useEffect(() => {
    setLate(null);
    if (!waits) return;
    const timer = setTimeout(() => setLate(name), heldMs);
    return () => clearTimeout(timer);
  }, [name, waits]);
  if (waits && late !== name && last.current?.repo === repo) return last.current.shown;
  const shown = (
    <div key={name} className="min-h-0 flex-1 overflow-auto">
      {children}
    </div>
  );
  last.current = { repo, shown };
  return shown;
}

export function useHeights() {
  const heights = useRef(new Map<string, number>());
  const [, bump] = useReducer((count: number) => count + 1, 0);
  return { heights: heights.current, bump };
}

export type VirtualProps = {
  count: number;
  keyOf(index: number): string;
  estimate(index: number): number;
  render(index: number): ReactNode;
  head?: ReactNode;
  label: string;
  className?: string;
  onKeyDown?(event: KeyboardEvent<HTMLDivElement>): void;
  scrollTo?: number | null;
  spaceFile?: boolean;
  testId?: string;
};

function Measured({ id, heights, onSize, children }: { id: string; heights: Map<string, number>; onSize(): void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = box.current;
    if (element === null) return;
    const measure = (): void => {
      const height = element.offsetHeight;
      if (height > 0 && heights.get(id) !== height) {
        heights.set(id, height);
        onSize();
      }
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [id]);
  return <div ref={box}>{children}</div>;
}

export function VirtualList({ count, keyOf, estimate, render, head, label, className = '', onKeyDown, scrollTo = null, spaceFile = false, testId }: VirtualProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const headBox = useRef<HTMLDivElement>(null);
  const { heights, bump } = useHeights();
  const [view, setView] = useState({ top: 0, height: 800 });
  const offsets = new Array<number>(count + 1);
  offsets[0] = 0;
  for (let index = 0; index < count; index++) offsets[index + 1] = (offsets[index] as number) + (heights.get(keyOf(index)) ?? estimate(index));
  const headHeight = headBox.current?.offsetHeight ?? 0;
  const top = Math.max(0, view.top - headHeight - 400);
  const bottom = view.top - headHeight + view.height + 400;
  let first = 0;
  while (first < count && (offsets[first + 1] as number) < top) first++;
  let last = first;
  while (last < count && (offsets[last] as number) < bottom) last++;
  useEffect(() => {
    const element = scroller.current;
    if (element === null) return;
    const update = (): void => setView({ top: element.scrollTop, height: element.clientHeight || 800 });
    update();
    element.addEventListener('scroll', update, { passive: true });
    if (typeof ResizeObserver === 'undefined') return () => element.removeEventListener('scroll', update);
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => {
      element.removeEventListener('scroll', update);
      observer.disconnect();
    };
  }, []);
  useEffect(() => {
    const element = scroller.current;
    if (element === null || scrollTo === null || scrollTo < 0 || scrollTo >= count) return;
    const rowTop = (offsets[scrollTo] as number) + headHeight;
    const rowBottom = (offsets[scrollTo + 1] as number) + headHeight;
    if (rowTop < element.scrollTop) element.scrollTop = rowTop;
    else if (rowBottom > element.scrollTop + element.clientHeight) element.scrollTop = Math.max(rowTop, rowBottom - element.clientHeight);
  }, [scrollTo]);
  const rows: ReactNode[] = [];
  for (let index = first; index < last; index++) {
    const id = keyOf(index);
    rows.push(
      <Measured key={id} id={id} heights={heights} onSize={bump}>
        {render(index)}
      </Measured>,
    );
  }
  return (
    <div ref={scroller} role="list" aria-label={label} tabIndex={0} onKeyDown={onKeyDown} data-git-files="" data-space-file={spaceFile ? '' : undefined} data-testid={testId} className={`min-h-0 overflow-auto outline-none ${className}`}>
      {head !== undefined && <div ref={headBox}>{head}</div>}
      <div style={{ height: offsets[first] }} />
      {rows}
      <div style={{ height: (offsets[count] as number) - (offsets[last] as number) }} />
    </div>
  );
}

type TreeRow = { kind: 'folder'; path: string; name: string; depth: number; files: number } | { kind: 'file'; file: Changed; depth: number };

type Folder = { name: string; path: string; folders: Map<string, Folder>; files: Changed[]; count: number };

export function treeRows(files: readonly Changed[], closed: ReadonlySet<string>): TreeRow[] {
  const root: Folder = { name: '', path: '', folders: new Map(), files: [], count: 0 };
  for (const file of files) {
    let folder = root;
    folder.count++;
    const parts = file.path.split('/');
    for (const part of parts.slice(0, -1)) {
      const next = folder.folders.get(part) ?? { name: part, path: folder.path === '' ? part : `${folder.path}/${part}`, folders: new Map(), files: [], count: 0 };
      folder.folders.set(part, next);
      folder = next;
      folder.count++;
    }
    folder.files.push(file);
  }
  const rows: TreeRow[] = [];
  const walk = (folder: Folder, depth: number): void => {
    for (const child of [...folder.folders.values()].sort((a, b) => compareTextLoose(a.name, b.name))) {
      rows.push({ kind: 'folder', path: child.path, name: child.name, depth, files: child.count });
      if (!closed.has(child.path)) walk(child, depth + 1);
    }
    for (const file of [...folder.files].sort((a, b) => compareTextLoose(baseName(a.path), baseName(b.path)))) rows.push({ kind: 'file', file, depth });
  };
  walk(root, 0);
  return rows;
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className={`size-3 flex-none text-faint motion-safe:transition-transform ${open ? 'rotate-90' : ''}`} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="m6 4 4 4-4 4" />
    </svg>
  );
}

export function FileName({ file, full }: { file: Changed; full: boolean }) {
  const folder = folderName(file.path);
  const marked = useSearchMark(file.path);
  return (
    <span className="flex min-w-0 flex-1 items-baseline gap-1.5 truncate" title={file.oldPath === null ? file.path : `${file.oldPath} → ${file.path}`}>
      {file.oldPath !== null && <span className="truncate text-faint line-through">{full ? file.oldPath : baseName(file.oldPath)}</span>}
      {file.oldPath !== null && <span className="text-faint">→</span>}
      <span className={`truncate ${marked ? 'font-semibold text-acc2' : 'text-text'}`}>{baseName(file.path)}</span>
      {full && folder !== '' && <span className="truncate text-faint">{folder}</span>}
    </span>
  );
}

export type FileMenu = (file: Changed, at: { x: number; y: number }) => void;

const unityFile = /\.(meta|unity|prefab)$/i;

export type ListProps = {
  api: GitUi;
  label: string;
  files: readonly Changed[];
  mode: ListMode;
  selected: string | null;
  onSelect(file: Changed): void;
  chosen?: ReadonlySet<string>;
  onChoose?(paths: string[], file: Changed): void;
  onMenu?: FileMenu;
  onFolderMenu?(folder: string, files: Changed[], at: { x: number; y: number }): void;
  onOpen?(file: Changed): void;
  onActivate?(file: Changed): void;
  drag?: { type: string; paths(file: Changed): string[] };
  badge?(file: Changed): ReactNode;
  diff?: { repo: string; spec: Spec; options: DiffOptions; version?: number | string; lineMenu?(file: Changed): LineMenu; body?(file: Changed, diff: LoadedDiff): ReactNode };
  onSpace?(file: Changed): void;
  repo?: string;
  head?: ReactNode;
  startOpen?: boolean;
  allOpen?: boolean | null;
  empty?: string;
  more?: number;
  className?: string;
  testId?: string;
};

type Keys = { ctrl: boolean; shift: boolean };

const plainKeys: Keys = { ctrl: false, shift: false };

const keysOf = (event: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }): Keys => ({ ctrl: event.ctrlKey || event.metaKey, shift: event.shiftKey });

const dragStart = (drag: ListProps['drag'], file: Changed) =>
  drag === undefined
    ? undefined
    : (event: { dataTransfer: DataTransfer }) => {
        event.dataTransfer.setData(drag.type, JSON.stringify(drag.paths(file)));
        event.dataTransfer.effectAllowed = 'move';
      };

const CombinedRow = memo(function CombinedRow({ api, file, open, selected, diff, onToggle, onSelect, onMenu, onOpen, onActivate, onBig, drag, badge }: { api: GitUi; file: Changed; open: boolean; selected: boolean; diff: NonNullable<ListProps['diff']>; onToggle(): void; onSelect(keys: Keys): void; onMenu?: FileMenu | undefined; onOpen?: (() => void) | undefined; onActivate?: (() => void) | undefined; onBig(): void; drag?: ListProps['drag']; badge?: ReactNode }) {
  const state = useFileDiff(api, diff.repo, diff.spec, file, diff.options, diff.version, open);
  const loaded = state.diff;
  useEffect(() => {
    if (loaded !== null && loaded.added + loaded.removed > 500) onBig();
  }, [loaded]);
  const lineMenu = diff.lineMenu?.(file);
  return (
    <div role="listitem" aria-label={file.path} data-file={file.path} className="border-b border-line">
      <div
        onClick={(event) => {
          if (event.detail === 2 && onActivate !== undefined) {
            onToggle();
            return onActivate();
          }
          if (event.detail === 2 && onOpen !== undefined) return onOpen();
          const keys = keysOf(event);
          onSelect(keys);
          if (!keys.ctrl && !keys.shift) onToggle();
        }}
        onContextMenu={(event) => {
          if (onMenu === undefined) return;
          event.preventDefault();
          if (!selected) onSelect(plainKeys);
          onMenu(file, { x: event.clientX, y: event.clientY });
        }}
        draggable={drag !== undefined}
        onDragStart={dragStart(drag, file)}
        aria-expanded={open}
        className={`sticky top-0 z-[1] flex h-[26px] cursor-default items-center gap-2 px-2 text-base shadow-[0_-1px_0_var(--raised)] ${selected ? 'bg-active' : 'bg-raised hover:bg-hover'}`}
      >
        <Chevron open={open} />
        <StatusMark status={file.status} />
        <FileIcon path={file.path} />
        <FileName file={file} full />
        {badge}
        <LfsMark repo={diff.repo} path={file.path} />
        {loaded !== null && loaded.kind === 'text' && loaded.added + loaded.removed > 0 && <span className="flex-none font-mono text-xs text-faint">{`+${loaded.added} −${loaded.removed}`}</span>}
      </div>
      {open && (state.error !== null ? <p role="alert" className="px-3 py-2 text-base text-red">{state.error}</p> : loaded === null ? <api.Wait text="Loading the diff…" className="px-3 py-2" /> : diff.body !== undefined ? diff.body(file, loaded) : <DiffBody api={api} file={file} diff={loaded} options={diff.options} {...(lineMenu === undefined ? {} : { lineMenu })} source={{ repo: diff.repo, spec: diff.spec }} />)}
    </div>
  );
});

const closedKept = new Map<string, ReadonlySet<string>>();

export function FileList({ api, label, files, mode, selected, onSelect, chosen, onChoose, onMenu, onFolderMenu, onOpen, onActivate, drag, badge, diff, onSpace, repo = diff?.repo, head, startOpen = true, allOpen = null, empty = 'No changed files', more = 0, className = '', testId }: ListProps) {
  const closedId = onChoose === undefined || repo === undefined ? null : `${repo}\0${label}`;
  const [closedFolders, setClosedFolders] = useState<ReadonlySet<string>>(() => (closedId === null ? undefined : closedKept.get(closedId)) ?? new Set());
  const [toggled, setToggled] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [big, setBig] = useState<ReadonlySet<string>>(new Set());
  const box = useRef<HTMLDivElement>(null);
  const top = repoPathOf(api, repo ?? null);
  useEffect(() => setToggled(new Map()), [allOpen]);
  const rows: TreeRow[] = useMemo(() => (mode === 'tree' ? treeRows(files, closedFolders) : files.map((file) => ({ kind: 'file' as const, file, depth: 0 }))), [files, mode, closedFolders]);
  const isOpen = (file: Changed): boolean => toggled.get(file.path) ?? (allOpen ?? (startOpen && !unityFile.test(file.path) && !big.has(file.path) && file.status !== '!'));
  const at = rows.findIndex((row) => row.kind === 'file' && row.file.path === selected);
  const [cursor, setCursor] = useState<{ index: number; folder: string | null } | null>(null);
  const point = (index: number): void => {
    const row = rows[index];
    setCursor({ index, folder: row?.kind === 'folder' ? row.path : null });
  };
  const folderAt = cursor === null || cursor.folder === null ? -1 : rows.findIndex((row) => row.kind === 'folder' && row.path === cursor.folder);
  const focused = folderAt !== -1 ? folderAt : at !== -1 ? at : cursor === null || rows.length === 0 ? null : Math.min(cursor.index, rows.length - 1);
  const selectedFile = files.find((file) => file.path === selected) ?? null;
  useEffect(() => {
    const inList = (): boolean => box.current?.contains(document.activeElement) === true && document.activeElement?.closest('input, textarea') == null;
    const offs = [
      registerCommand('copy', { when: () => inList() && selectedFile !== null && (window.getSelection()?.toString() ?? '') === '', run: () => selectedFile !== null && api.copy(fullPath(top, selectedFile.path)) }),
      registerCommand('open-item', { when: () => inList() && selectedFile !== null && onOpen !== undefined, run: () => selectedFile !== null && onOpen?.(selectedFile) }),
      registerCommand('diff-tool', { when: () => inList() && selectedFile !== null && diff !== undefined, run: () => selectedFile !== null && diff !== undefined && runDiffTool(api, diff.repo, diff.spec, selectedFile.path, selectedFile.oldPath) }),
      registerCommand('large-view', { when: () => inList() && selectedFile !== null && onSpace !== undefined, run: () => selectedFile !== null && onSpace?.(selectedFile) }),
    ];
    return () => {
      for (const off of offs) off();
    };
  }, [selectedFile, onOpen, onSpace, diff?.repo, diff?.spec, top]);
  const toggleFolder = (folder: string, open?: boolean): void => {
    const next = new Set(closedFolders);
    if (open ?? next.has(folder)) next.delete(folder);
    else next.add(folder);
    if (closedId !== null) keepIn(closedKept, closedId, next);
    setClosedFolders(next);
  };
  const anchor = useRef<string | null>(null);
  const pick = (index: number, keys: Keys = plainKeys): void => {
    const row = rows[index];
    if (row === undefined) return;
    point(index);
    if (row.kind !== 'file') {
      const first = files.find((file) => file.path.startsWith(`${row.path}/`));
      if (onChoose === undefined || first === undefined) return;
      const start = rows.findIndex((item) => item.kind === 'file' && item.file.path === anchor.current);
      if (!keys.shift || start === -1) return pickFolder(index, row.path, keys);
      const range = new Set(rows.slice(Math.min(start, index), Math.max(start, index) + 1).flatMap((item) => (item.kind === 'file' ? [item.file.path] : files.filter((file) => file.path.startsWith(`${item.path}/`)).map((file) => file.path))));
      return onChoose([...range], first);
    }
    if (onChoose === undefined) return onSelect(row.file);
    const from = rows.findIndex((item) => item.kind === 'file' && item.file.path === anchor.current);
    if (keys.shift && from !== -1) {
      const range = rows.slice(Math.min(from, index), Math.max(from, index) + 1).flatMap((item) => (item.kind === 'file' ? [item.file.path] : []));
      return onChoose(range, row.file);
    }
    anchor.current = row.file.path;
    if (!keys.ctrl) return onChoose([row.file.path], row.file);
    const next = new Set(chosen ?? []);
    if (next.has(row.file.path)) next.delete(row.file.path);
    else next.add(row.file.path);
    onChoose([...next], row.file);
  };
  const pickFolder = (index: number, folder: string, keys: Keys): void => {
    point(index);
    const inside = files.filter((file) => file.path.startsWith(`${folder}/`));
    const first = inside[0];
    if (onChoose === undefined || first === undefined) return;
    anchor.current = first.path;
    const held = new Set(chosen ?? []);
    if (!keys.ctrl) return onChoose(inside.map((file) => file.path), first);
    if (inside.every((file) => held.has(file.path))) for (const file of inside) held.delete(file.path);
    else for (const file of inside) held.add(file.path);
    onChoose([...held], held.has(first.path) ? first : (files.find((file) => held.has(file.path)) ?? first));
  };
  const keys = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.target !== event.currentTarget) return;
    const row = focused === null ? undefined : rows[focused];
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      pick(Math.min(rows.length - 1, Math.max(0, (focused ?? -1) + (event.key === 'ArrowDown' ? 1 : -1))), { ctrl: false, shift: event.shiftKey });
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      pick(event.key === 'Home' ? 0 : rows.length - 1, { ctrl: false, shift: event.shiftKey });
    } else if (event.key.toLowerCase() === 'a' && (event.ctrlKey || event.metaKey) && onChoose !== undefined && files.length > 0) {
      event.preventDefault();
      onChoose(
        rows.flatMap((item) => (item.kind === 'file' ? [item.file.path] : [])),
        selectedFile ?? (files[0] as Changed),
      );
    } else if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && row !== undefined) {
      event.preventDefault();
      const right = event.key === 'ArrowRight';
      const here = focused ?? 0;
      if (mode === 'combined' && row.kind === 'file') setToggled((current) => new Map(current).set(row.file.path, right));
      else if (row.kind === 'folder' && closedFolders.has(row.path) === right) toggleFolder(row.path, right);
      else if (right && row.kind === 'folder') pick(here + 1);
      else if (!right && row.depth > 0) pick(rows.findLastIndex((item, index) => index < here && item.kind === 'folder' && item.depth < row.depth));
    } else if ((event.key === 'Enter' || event.key === ' ') && row !== undefined && !event.ctrlKey) {
      event.preventDefault();
      if (row.kind === 'folder') toggleFolder(row.path);
      else if (mode === 'combined') setToggled((current) => new Map(current).set(row.file.path, !isOpen(row.file)));
    }
  };
  const menu = (file: Changed, index: number) => (event: ReactMouseEvent) => {
    if (onMenu === undefined) return;
    event.preventDefault();
    if (onChoose === undefined) onSelect(file);
    else if (chosen?.has(file.path) !== true) pick(index);
    onMenu(file, { x: event.clientX, y: event.clientY });
  };
  const render = (index: number): ReactNode => {
    const row = rows[index] as TreeRow;
    if (row.kind === 'folder') {
      const open = !closedFolders.has(row.path);
      const inside = onChoose === undefined ? [] : files.filter((file) => file.path.startsWith(`${row.path}/`));
      const whole = inside.length > 0 && inside.every((file) => chosen?.has(file.path) === true) && (inside.length > 1 || focused === index);
      return (
        <div
          role="listitem"
          aria-label={row.path}
          aria-expanded={open}
          {...(onChoose === undefined ? {} : { 'aria-selected': whole })}
          onClick={(event) => (onChoose === undefined ? (point(index), toggleFolder(row.path)) : pickFolder(index, row.path, keysOf(event)))}
          onDoubleClick={() => onChoose !== undefined && toggleFolder(row.path)}
          onContextMenu={(event) => {
            if (onFolderMenu === undefined) return;
            event.preventDefault();
            const inside = files.filter((file) => file.path.startsWith(`${row.path}/`));
            if (onChoose !== undefined && !whole) pickFolder(index, row.path, plainKeys);
            onFolderMenu(row.path, inside, { x: event.clientX, y: event.clientY });
          }}
          style={{ paddingLeft: 8 + row.depth * 14 }}
          className={`flex h-6 cursor-default items-center gap-1.5 border border-transparent pr-2 text-base ${whole ? 'edge text-text' : `text-muted ${focused === index ? 'bg-hover' : 'hover:bg-hover'}`}`}
        >
          <span
            onClick={(event) => {
              if (onChoose === undefined) return;
              event.stopPropagation();
              point(index);
              toggleFolder(row.path);
            }}
            className="flex flex-none"
          >
            <Chevron open={open} />
          </span>
          <FolderIcon open={open} />
          <span title={`${row.files.toLocaleString('en-US')} ${row.files === 1 ? 'file' : 'files'}`} className="truncate text-text">
            {row.name}
          </span>
        </div>
      );
    }
    if (mode === 'combined' && diff !== undefined) {
      return (
        <CombinedRow
          api={api}
          file={row.file}
          open={isOpen(row.file)}
          selected={chosen?.has(row.file.path) ?? row.file.path === selected}
          diff={diff}
          onToggle={() => setToggled((current) => new Map(current).set(row.file.path, !isOpen(row.file)))}
          onSelect={(keys) => pick(index, keys)}
          onMenu={onMenu}
          onOpen={onActivate === undefined && onOpen !== undefined ? () => onOpen(row.file) : undefined}
          onActivate={onActivate === undefined ? undefined : () => onActivate(row.file)}
          drag={drag}
          badge={badge?.(row.file)}
          onBig={() => setBig((current) => (current.has(row.file.path) ? current : new Set(current).add(row.file.path)))}
        />
      );
    }
    const on = chosen?.has(row.file.path) ?? row.file.path === selected;
    return (
      <div
        role="listitem"
        aria-label={row.file.path}
        aria-selected={on}
        data-file={row.file.path}
        onClick={(event) => pick(index, keysOf(event))}
        onDoubleClick={() => (onActivate ?? onOpen)?.(row.file)}
        onContextMenu={menu(row.file, index)}
        draggable={drag !== undefined}
        onDragStart={dragStart(drag, row.file)}
        style={{ paddingLeft: 8 + row.depth * 14 + (mode === 'tree' ? 18 : 0) }}
        className={`flex h-6 cursor-default items-center gap-2 border border-transparent pr-2 text-base ${on ? 'edge' : 'hover:bg-hover'} ${row.file.status === '!' ? 'opacity-60' : ''}`}
      >
        <StatusMark status={row.file.status} />
        <FileIcon path={row.file.path} />
        <FileName file={row.file} full={mode !== 'tree'} />
        {badge?.(row.file)}
        {repo !== undefined && <LfsMark repo={repo} path={row.file.path} />}
      </div>
    );
  };
  return (
    <div ref={box} className={`flex min-h-0 flex-col ${className}`}>
      {files.length === 0 && head === undefined ? (
        <p className="px-3 py-2 text-base text-faint">{empty}</p>
      ) : (
        <VirtualList
          label={label}
          count={rows.length}
          keyOf={(index) => {
            const row = rows[index] as TreeRow;
            return row.kind === 'folder' ? `folder:${row.path}` : `${row.file.path}:${mode === 'combined' && isOpen(row.file) ? 'open' : 'closed'}`;
          }}
          estimate={(index) => {
            const row = rows[index] as TreeRow;
            if (mode !== 'combined' || row.kind === 'folder') return 24;
            return isOpen(row.file) ? 220 : 27;
          }}
          render={render}
          {...(head === undefined ? {} : { head: files.length === 0 ? <>{head}<p className="px-3 py-2 text-base text-faint">{empty}</p></> : head })}
          onKeyDown={keys}
          spaceFile={onSpace !== undefined && selectedFile !== null}
          scrollTo={focused}
          className="flex-1"
          {...(testId === undefined ? {} : { testId })}
        />
      )}
      {more > 0 && <p className="flex-none border-t border-line px-3 py-1 text-sm text-faint">{`and ${more.toLocaleString('en-US')} more`}</p>}
    </div>
  );
}

export function ModeSwitch({ api }: { api: GitUi }) {
  const mode = api.useSetting('fileListMode');
  return (
    <div role="group" aria-label="File list mode" className="flex flex-none items-center gap-0.5">
      {(['list', 'tree', 'combined'] as const).map((item) => (
        <Toggle key={item} on={mode === item} label={`${item[0]?.toUpperCase()}${item.slice(1)}`} onChange={() => api.setSetting('fileListMode', item)}>
          {`${item[0]?.toUpperCase()}${item.slice(1)}`}
        </Toggle>
      ))}
    </div>
  );
}

export function FilterBox({ value, onChange, label = 'Filter the files', inputRef, className = 'field h-6 min-w-0 flex-1 px-2 text-sm' }: { value: string; onChange(value: string): void; label?: string; inputRef?: { current: HTMLInputElement | null }; className?: string }) {
  return (
    <input
      ref={inputRef}
      aria-label={label}
      placeholder="Filter"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && value !== '') {
          event.preventDefault();
          event.stopPropagation();
          onChange('');
        }
      }}
      data-keeps-esc={value === '' ? undefined : ''}
      className={className}
    />
  );
}

export const filtered = (files: readonly Changed[], text: string): Changed[] => {
  const query = text.trim().toLowerCase();
  return query === '' ? [...files] : files.filter((file) => file.path.toLowerCase().includes(query) || (file.oldPath?.toLowerCase().includes(query) ?? false));
};

export function useFindCommand(box: { current: HTMLElement | null }, input: { current: HTMLInputElement | null }): void {
  useEffect(
    () =>
      registerCommand('find', {
        when: () => box.current?.contains(document.activeElement) === true && !inDiff(),
        run: () => {
          input.current?.focus();
          input.current?.select();
        },
      }),
    [],
  );
}

export function pathMenu(region: RegionProps, top: string, file: Changed, at: { x: number; y: number }, extra: MenuEntry[][] = [], line?: number | null): void {
  const { api } = region;
  const path = fullPath(top, file.path);
  api.openMenu({
    label: 'Diff line',
    at,
    groups: [
      ...extra,
      [
        { id: 'open-editor', label: line == null ? 'Open in Editor' : 'Open in Editor at This Line', run: () => api.openPath(path, { editor: true, ...(line == null ? {} : { line }) }) },
        { id: 'show-in-explorer', label: 'Show in File Explorer', run: () => api.showInExplorer(path) },
      ],
      [
        { id: 'copy-path', label: 'Copy Path', run: () => api.copy(file.path) },
        { id: 'copy-full-path', label: 'Copy Full Path', run: () => api.copy(path) },
      ],
    ],
  });
}
