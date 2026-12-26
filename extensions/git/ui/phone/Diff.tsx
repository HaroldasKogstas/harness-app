import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { MenuEntry } from '@harness/extension-api';
import type { GitUi, RegionProps } from '../Page.tsx';
import { discardFiles, moveFiles } from '../changes/actions.tsx';
import { commitFileMenu, localFileMenu } from '../changes/file-menu.ts';
import { useLineActions } from '../changes/lines.tsx';
import { revOf, specOf } from '../Details.tsx';
import { baseName, DiffBody, diffFileOf, folderName, repoPathOf, useDiffOptions, useFileDiff, type Changed, type DiffOptions, type LineActions, type LineMenu, type LoadedDiff, type Spec } from '../FileList.tsx';
import { lineHistoryMenu } from '../history/actions.tsx';
import { copyPatch } from '../patch/actions.tsx';
import { useLocalFiles } from './Changes.tsx';
import { fileFirst, phoneMenu } from './menus.ts';
import { Bar, Dock, ErrorNote, Glyph, openItem, RowButton } from './parts.tsx';
import { pop, push, swap, useTop, type LocalSide, type ScreenProps } from './stack.ts';
import { useTarget } from './target.ts';
import { useWrap, wrapEntry } from './wrap.ts';

const contexts = [1, 3, 6, 12, 25] as const;

function useOptions(api: GitUi): DiffOptions {
  const options = useDiffOptions(api, 'details');
  return { ...options, layout: 'unified', wrap: useWrap(), fontSize: 12 };
}

function viewMenu(region: RegionProps, options: DiffOptions): MenuEntry[] {
  const { api } = region;
  return [
    wrapEntry(options.wrap),
    {
      id: 'view',
      label: 'View of the Diff',
      groups: [
        [
          { id: 'ignore-space', label: 'Ignore White Space', toggle: true, checked: options.ignoreWhitespace, run: () => api.setSetting('diffIgnoreWhitespace', !options.ignoreWhitespace) },
          { id: 'show-space', label: 'Show White Space', toggle: true, checked: options.showWhitespace, run: () => api.setSetting('diffShowWhitespace', !options.showWhitespace) },
          { id: 'entire', label: 'Show the Whole File', toggle: true, checked: options.entire, run: () => api.setSetting('diffEntireFile', !options.entire) },
        ],
        [{ id: 'context', label: 'Lines Around a Change', heading: true }, ...contexts.map((count) => ({ id: `context-${count}`, label: count === 1 ? '1 line' : `${count} lines`, checked: !options.entire && options.context === count, run: () => (api.setSetting('diffEntireFile', false), api.setSetting('diffContext', count)) }))],
      ],
    },
  ];
}

const counts = (diff: LoadedDiff | null): string | null => (diff === null || (diff.added === 0 && diff.removed === 0) ? null : `+${diff.added.toLocaleString('en-US')} −${diff.removed.toLocaleString('en-US')}`);

function placeOf(part: LoadedDiff['hunks'][number]): string {
  const [first, count] = part.newLines > 0 ? [part.newStart, part.newLines] : [part.oldStart, part.oldLines];
  return count === 1 ? `Line ${first}` : `Lines ${first}–${first + count - 1}`;
}

function HunkBar({ diff, hunk, tall = false, children }: { diff: LoadedDiff; hunk: number; tall?: boolean; children?: ReactNode }) {
  const part = diff.hunks[hunk];
  return (
    <div data-testid="phone-hunk" className={`sticky left-0 flex w-[100cqw] items-center border-b border-line bg-raised pl-3 font-sans text-sm leading-none text-faint select-none ${hunk === 0 ? '' : 'border-t'} ${tall ? 'h-11 pr-1' : 'h-8 pr-3'}`}>
      <span className="min-w-0 flex-1 truncate leading-normal">{part === undefined ? '' : placeOf(part)}</span>
      {children}
    </div>
  );
}

const textButton = 'h-11 flex-none rounded-[3px] px-3 text-sm font-semibold active:bg-hover';

function DiffFrame({ region, file, sub, before, after, onStep, options, menu, error, onAgain, waiting, dock, children, diffKey }: { region: RegionProps; file: Changed; sub: string; before: Changed | undefined; after: Changed | undefined; onStep(to: Changed | undefined): void; options: DiffOptions; menu: MenuEntry[][]; error: string | null; onAgain?(): void; waiting: boolean; dock?: ReactNode; children: ReactNode; diffKey: string }) {
  const { api } = region;
  const shown = useTop();
  const area = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (area.current !== null) area.current.scrollTo?.(0, 0);
  }, [diffKey]);
  return (
    <div data-testid="phone-diff" data-path={file.path} className={shown ? 'flex min-h-0 min-w-0 flex-1 flex-col' : 'hidden'}>
      <Bar
        api={api}
        title={baseName(file.path)}
        sub={sub}
        back={() => pop()}
        actions={
          before !== undefined || after !== undefined ? (
            <>
              <button type="button" data-repeat aria-label="Previous file" disabled={before === undefined} onClick={() => onStep(before)}>
                <Glyph name="up" />
              </button>
              <button type="button" data-repeat aria-label="Next file" disabled={after === undefined} onClick={() => onStep(after)}>
                <Glyph name="down" />
              </button>
            </>
          ) : undefined
        }
        menu={[viewMenu(region, options), ...menu]}
      />
      <div ref={area} role="region" aria-label={`Diff of ${file.path}`} tabIndex={-1} className="no-scrollbar relative min-h-0 flex-1 overflow-auto overscroll-contain border-t border-line [container-type:inline-size] outline-none">
        {file.oldPath !== null && <p className="px-3 py-2 text-sm [overflow-wrap:anywhere] text-muted">{`${file.status === 'C' ? 'Copied' : 'Renamed'} from ${file.oldPath}`}</p>}
        {error !== null ? (
          <ErrorNote text={error}>
            {onAgain !== undefined && (
              <button type="button" className="btn btn-secondary" onClick={onAgain}>
                Try again
              </button>
            )}
          </ErrorNote>
        ) : waiting ? (
          <api.Wait text="Loading the diff…" className="px-3 py-3 text-md" />
        ) : (
          children
        )}
        <div className="h-6" />
      </div>
      {dock}
    </div>
  );
}

const sideSpec = (side: LocalSide): Spec => (side === 'staged' ? { kind: 'index' } : { kind: 'worktree' });

export function FileDiff({ api, repo, spec, file }: { api: GitUi; repo: string; spec: Spec; file: Changed }) {
  const options = useOptions(api);
  const { diff, error } = useFileDiff(api, repo, spec, file, options);
  return (
    <div className="no-scrollbar overflow-x-auto border-t border-line [container-type:inline-size]">
      {error !== null ? <ErrorNote text={error} /> : diff === null ? <api.Wait text="Loading the diff…" className="px-3 py-3 text-md" /> : <DiffBody api={api} file={file} diff={diff} options={options} actions={{ oneNumber: true, hunkHead: (hunk) => <HunkBar diff={diff} hunk={hunk} /> }} source={{ repo, spec }} />}
    </div>
  );
}

export function LocalFile({ region, screen }: ScreenProps<'local'>) {
  const { api, page } = region;
  const repo = page.repo ?? '';
  const top = repoPathOf(api, page.repo);
  const options = useOptions(api);
  const { status, view, lists } = useLocalFiles(region);
  const files = useMemo(() => lists[screen.side].filter((item) => item.status !== '!'), [lists, screen.side]);
  const found = files.findIndex((item) => item.path === screen.path);
  const last = useRef<{ file: Changed; index: number } | null>(null);
  if (found !== -1) last.current = { file: files[found] as Changed, index: found };
  const [reloads, setReloads] = useState(0);
  const reload = useCallback(() => setReloads((count) => count + 1), []);
  const file: Changed = found === -1 ? (last.current?.file ?? { path: screen.path, oldPath: null, status: 'M', submodule: false, mode: null }) : (files[found] as Changed);
  const spec = sideSpec(screen.side);
  const version = `${status?.version ?? 0}.${reloads}`;
  const { diff, error } = useFileDiff(api, repo, spec, file, options, version, found !== -1);
  const gone = status != null && found === -1;
  const place = gone ? Math.min(last.current?.index ?? 0, files.length) : found;
  const before = files[place - 1];
  const after = files[gone ? place : place + 1];
  useFileDiff(api, repo, spec, after ?? file, options, version, after !== undefined && diff !== null);
  const step = (to: Changed | undefined): void => {
    if (to !== undefined) swap(screen.id, { kind: 'local', side: screen.side, path: to.path });
  };
  const mine = useRef(false);
  useEffect(() => {
    if (diff !== null && (diff.kind !== 'text' || diff.hunks.length > 0)) mine.current = false;
  }, [diff]);
  useEffect(() => {
    if (!gone || (last.current !== null && !mine.current)) return;
    mine.current = false;
    const next = last.current === null ? undefined : (after ?? before);
    if (next === undefined) pop(screen.id);
    else step(next);
  }, [gone, files]);
  const target = useMemo(() => (gone || diff === null || diff.kind !== 'text' || diff.cut ? null : { path: file.path, oldPath: file.oldPath, side: screen.side, untracked: file.status === '?', diff, file: diffFileOf(file, diff), reload }), [gone, file.path, file.oldPath, file.status, screen.side, diff, reload]);
  const lines = useLineActions(region, target);
  const picked = lines.selection?.lines ?? new Set<number>();
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => setBusy(null), [diff, picked.size]);
  const staged = screen.side === 'staged';
  const large = useMemo(() => new Set(view?.large ?? []), [view?.large]);
  const act = (op: 'stage' | 'unstage' | 'discard', hunk: number, indexes: number[] | null): void => {
    const action = lines.hunkActions?.find((item) => item.id === op);
    if (action === undefined || action.off !== undefined) return;
    mine.current = true;
    action.run(hunk, indexes);
  };
  const hunkHead = (hunk: number): ReactNode => {
    if (diff === null) return null;
    if (target === null || picked.size > 0) return <HunkBar diff={diff} hunk={hunk} tall={target !== null || gone} />;
    return (
      <HunkBar diff={diff} hunk={hunk} tall>
        {!staged && (
          <button type="button" className={`${textButton} text-muted`} onClick={() => act('discard', hunk, null)}>
            Discard…
          </button>
        )}
        <button
          type="button"
          disabled={busy !== null}
          className={`${textButton} text-acc2 disabled:opacity-50`}
          onClick={() => {
            setBusy(`hunk-${hunk}`);
            act(staged ? 'unstage' : 'stage', hunk, null);
          }}
        >
          {staged ? 'Unstage' : 'Stage'}
        </button>
      </HunkBar>
    );
  };
  const actions: LineActions = {
    hunkHead,
    oneNumber: true,
    ...(lines.selection === undefined
      ? {}
      : {
          selection: {
            lines: picked,
            onChange: (next) => {
              const [only] = next;
              if (next.size > 1) return lines.selection?.onChange(next);
              if (only === undefined) return picked.size === 1 ? lines.selection?.onChange(next) : undefined;
              const both = new Set(picked);
              if (!both.delete(only)) both.add(only);
              lines.selection?.onChange(both);
            },
          },
        }),
  };
  const lineMenu: LineMenu = (line, at, extra = [], pressed) => {
    const [moves = [], patch = []] = lines.patchMenu?.(pressed) ?? [];
    const moving = moves.map((entry) => ({
      ...entry,
      run: () => {
        mine.current = true;
        return entry.run?.();
      },
    }));
    openItem(api, line === null ? 'Line' : `Line ${line}`, [moving, [...extra.flat(), ...patch], ...(file.status === '?' || file.status === 'A' ? [] : lineHistoryMenu(region, file.path, null, line, at))], at);
  };
  const whole = (action: typeof moveFiles): void => {
    mine.current = true;
    void action(region, screen.side, [file]);
  };
  const verb = staged ? 'Unstage' : 'Stage';
  const dock = gone ? (
    <Dock testId="phone-file-gone">
      <p className="flex min-h-11 min-w-0 flex-1 items-center text-md text-muted">{`Nothing is left to ${staged ? 'unstage' : 'stage'}.`}</p>
      {after !== undefined && (
        <button type="button" className="btn btn-secondary h-11 px-4 text-md" onClick={() => step(after)}>
          Next file
        </button>
      )}
    </Dock>
  ) : picked.size > 0 ? (
      <Dock testId="phone-lines" className="gap-2 py-2 pr-2 pl-1">
        <RowButton label="Clear the selection" onClick={() => lines.selection?.onChange(new Set())}>
          <Glyph name="x" />
        </RowButton>
        <span className="min-w-0 flex-1 truncate text-md text-muted">{picked.size === 1 ? '1 line' : `${picked.size} lines`}</span>
        {!staged && (
          <button type="button" className="btn btn-secondary h-11 px-4 text-md" onClick={() => act('discard', 0, [...picked].sort((a, b) => a - b))}>
            Discard…
          </button>
        )}
        <button type="button" className="btn btn-primary h-11 px-4 text-md" onClick={() => act(staged ? 'unstage' : 'stage', 0, [...picked].sort((a, b) => a - b))}>
          {verb}
        </button>
      </Dock>
    ) : (
      <Dock testId="phone-file-actions">
        {!staged && (
          <button type="button" className="btn btn-secondary h-11 flex-1 text-md" onClick={() => whole(discardFiles)}>
            Discard file…
          </button>
        )}
        <button type="button" className="btn btn-primary h-11 flex-1 text-md" onClick={() => whole(moveFiles)}>
          {`${verb} file`}
        </button>
      </Dock>
    );
  const sub = [files.length > 1 && !gone ? `${found + 1} of ${files.length}` : null, counts(diff), staged ? 'Staged' : null, folderName(file.path)].filter(Boolean).join(' · ');
  return (
    <DiffFrame
      region={region}
      file={file}
      sub={sub}
      before={before}
      after={after}
      onStep={step}
      options={options}
      menu={phoneMenu(api, localFileMenu({ region, top }, screen.side, [file], large).map((group) => group.filter((entry) => !['stage', 'unstage', 'stage-all', 'unstage-all', ...(staged ? [] : ['discard'])].includes(entry.id))), fileFirst)}
      error={error}
      onAgain={reload}
      waiting={diff === null}
      dock={dock}
      diffKey={`${screen.side}:${file.path}`}
    >
      {diff !== null && <DiffBody api={api} file={file} diff={diff} options={options} lineMenu={lineMenu} actions={actions} source={{ repo, spec }} />}
    </DiffFrame>
  );
}

export function CommitFile({ region, screen }: ScreenProps<'file'>) {
  const { api, page } = region;
  const repo = page.repo ?? '';
  const top = repoPathOf(api, page.repo);
  const options = useOptions(api);
  const { target } = screen;
  const read = useTarget(region, target);
  const files = read.files ?? [];
  const index = files.findIndex((item) => item.path === screen.path);
  const file: Changed = files[index] ?? { path: screen.path, oldPath: null, status: 'M', submodule: false, mode: null };
  const spec = specOf(target);
  const [reloads, setReloads] = useState(0);
  const version = `${read.version}.${reloads}`;
  const { diff, error } = useFileDiff(api, repo, spec, file, options, version, read.files !== null || read.error !== null);
  const following = files[index + 1];
  useFileDiff(api, repo, spec, following ?? file, options, version, following !== undefined && diff !== null);
  const actions: LineActions = { oneNumber: true, hunkHead: (hunk) => (diff === null ? null : <HunkBar diff={diff} hunk={hunk} />) };
  const lineMenu: LineMenu = (line, at, extra = []) =>
    openItem(api, line === null ? 'Line' : `Line ${line}`, [[...extra.flat(), { id: 'copy-patch', label: 'Copy the File as a Patch', run: () => copyPatch(region, { spec, paths: [file.path] }) }], ...(file.status === 'D' ? [] : lineHistoryMenu(region, file.path, revOf(target), line, at))], at);
  const step = (to: Changed | undefined): void => {
    if (to !== undefined) swap(screen.id, { kind: 'file', target, path: to.path });
  };
  const place = target.kind === 'commit' ? target.sha.slice(0, 7) : target.kind === 'range' ? `${target.from.slice(0, 7)} → ${target.to.slice(0, 7)}` : `${target.sha.slice(0, 7)} → now`;
  const sub = [index !== -1 && files.length > 1 ? `${index + 1} of ${files.length}` : place, counts(diff), folderName(file.path)].filter(Boolean).join(' · ');
  return (
    <DiffFrame
      region={region}
      file={file}
      sub={sub}
      before={files[index - 1]}
      after={following}
      onStep={step}
      options={options}
      menu={phoneMenu(api, commitFileMenu({ region, top }, spec, file, (path) => push({ kind: 'tree', rev: revOf(target), path, file: true })), fileFirst)}
      error={error ?? (read.files === null ? read.error : null)}
      onAgain={() => setReloads((count) => count + 1)}
      waiting={diff === null}
      diffKey={file.path}
    >
      {diff !== null && <DiffBody api={api} file={file} diff={diff} options={options} lineMenu={lineMenu} actions={actions} source={{ repo, spec }} />}
    </DiffFrame>
  );
}
