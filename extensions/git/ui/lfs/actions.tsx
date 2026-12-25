import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { clock, dayWithYear, sortRows, type GitOperationView, type MenuEntry, type z } from '@harness/extension-api';
import type { DiffSpec, FileDiff, LfsFile, LfsLock, LfsState } from '../../shared.ts';
import { registerCommand } from '../commands.ts';
import { confirm } from '../confirm.tsx';
import { GitDialog } from '../dialog/GitDialog.tsx';
import { openDialog } from '../dialog/host.tsx';
import { plans4 } from '../dialog/plans.ts';
import { waitTexts } from '../dialog/texts.ts';
import { readDiffsAgain } from '../FileList.tsx';
import type { GitUi, RegionProps } from '../Page.tsx';
import { patternOf } from './match.ts';

type State = z.infer<typeof LfsState>;
type Lock = z.infer<typeof LfsLock>;
type File = z.infer<typeof LfsFile>;
type Spec = z.infer<typeof DiffSpec>;
type Diff = z.infer<typeof FileDiff>;
type RunInput = { step: 'install' | 'remove' | 'fetch' | 'pull' | 'prune' | 'download' | 'lock' | 'unlock' | 'track' | 'untrack'; paths?: string[]; pattern?: string; force?: boolean; ref?: string };

const macroNote = 'This pattern uses the lfs macro of .gitattributes. Edit that file to change it.';

const states = new Map<string, State>();
const lockLists = new Map<string, readonly Lock[]>();
let version = 0;
const listeners = new Set<() => void>();

const emit = (): void => {
  version++;
  for (const listener of listeners) listener();
};

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const useStore = (): number => useSyncExternalStore(subscribe, () => version);

function keepLocks(repo: string, locks: readonly Lock[]): void {
  lockLists.set(repo, locks);
  emit();
}

const lockOf = (repo: string, file: string): Lock | undefined => lockLists.get(repo)?.find((lock) => lock.path === file);

async function run(region: RegionProps, input: RunInput): Promise<GitOperationView | null> {
  const { page, api } = region;
  if (page.repo === null) return null;
  const { operation } = await api.call('lfsRun', { repo: page.repo, ...input });
  return operation;
}

async function readLocks(api: GitUi, repo: string): Promise<{ locks: readonly Lock[]; error: string | null }> {
  const answer = await api.call('lfsLocks', { repo });
  if (answer.error === null) keepLocks(repo, answer.locks);
  return answer;
}

async function lockStep(region: RegionProps, step: 'lock' | 'unlock', paths: readonly string[], force = false): Promise<void> {
  const operation = await run(region, { step, paths: [...paths], ...(force ? { force } : {}) });
  if (operation !== null && region.page.repo !== null) await readLocks(region.api, region.page.repo).catch(() => null);
}

async function prune(region: RegionProps): Promise<void> {
  const { api, page } = region;
  if (page.repo === null) return;
  const { items } = await api.call('lfsPlan', { repo: page.repo, step: 'prune' });
  if (items.length === 0) {
    api.notice('Git LFS prune: no local Git LFS file can go now.');
    return;
  }
  if (await confirm(plans4.lfsPrune(items))) await run(region, { step: 'prune' });
}

async function removeLfs(region: RegionProps): Promise<void> {
  const { api, page } = region;
  if (page.repo === null) return;
  const { items } = await api.call('lfsPlan', { repo: page.repo, step: 'remove' });
  if (await confirm(plans4.lfsRemove(items))) await run(region, { step: 'remove' });
}

export function useLfsCommands(region: RegionProps): void {
  const state = region.api.useData('lfsState', region.page.repo);
  const latest = useRef(region);
  latest.current = region;
  useEffect(() => {
    if (region.page.repo === null || state == null) return;
    states.set(region.page.repo, state);
    emit();
  }, [region.page.repo, state]);
  useEffect(() => {
    const open = (): boolean => latest.current.page.repo !== null;
    const offs = [
      registerCommand('lfs-status', { when: open, run: () => openLfsStatus(latest.current) }),
      registerCommand('lfs-locks', { when: open, run: () => openLfsLocks(latest.current) }),
      registerCommand('lfs-fetch', { when: open, run: () => run(latest.current, { step: 'fetch' }) }),
      registerCommand('lfs-pull', { when: open, run: () => run(latest.current, { step: 'pull' }) }),
    ];
    return () => {
      for (const off of offs) off();
    };
  }, []);
}

function sizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

function FileRows({ files, label }: { files: readonly File[]; label: string }) {
  const shown = files.slice(0, 300);
  return (
    <ul aria-label={label} className="max-h-40 overflow-y-auto rounded-[3px] border border-line">
      {shown.map((file) => (
        <li key={`${file.oid}:${file.path}`} className="flex justify-between gap-3 px-2 py-0.5 font-mono text-sm">
          <span className="truncate text-text" title={file.path}>
            {file.path}
          </span>
          <span className="flex-none text-faint">{sizeText(file.size)}</span>
        </li>
      ))}
      {files.length === 0 && <li className="px-2 py-0.5 text-faint">None</li>}
      {files.length > shown.length && <li className="px-2 py-0.5 text-faint">and {files.length - shown.length} more</li>}
    </ul>
  );
}

const total = (files: readonly File[]): string => sizeText(files.reduce((sum, file) => sum + file.size, 0));

function LfsStatusDialog({ region, close }: { region: RegionProps; close(): void }) {
  const { api, page } = region;
  const repo = page.repo ?? '';
  const state = api.useData('lfsState', repo);
  const [files, setFiles] = useState<{ toPush: File[]; missing: File[] } | string | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let live = true;
    setFiles(null);
    api.call('lfsFiles', { repo }).then(
      (answer) => live && setFiles(answer),
      (error: unknown) => live && setFiles(errorText(error)),
    );
    return () => {
      live = false;
    };
  }, [repo, round]);
  const again = (): void => setRound((count) => count + 1);
  const step = async (input: RunInput): Promise<void> => {
    await run(region, input);
    again();
  };
  const off = state?.installed === false ? 'Git LFS is not installed on this PC' : undefined;
  return (
    <api.Dialog
      title="Git LFS"
      onClose={close}
      wide
      footer={
        <>
          <api.BusyButton className="btn btn-secondary" disabled={off !== undefined} title={off ?? 'git lfs fetch'} busyText={waitTexts.running('Git LFS fetch')} onClick={() => step({ step: 'fetch' })}>
            Fetch
          </api.BusyButton>
          <api.BusyButton className="btn btn-secondary" disabled={off !== undefined} title={off ?? 'git lfs pull'} busyText={waitTexts.running('Git LFS pull')} onClick={() => step({ step: 'pull' })}>
            Pull
          </api.BusyButton>
          <api.BusyButton className="btn btn-secondary" disabled={off !== undefined} title={off ?? 'git lfs prune'} busyText={waitTexts.running('Git LFS prune')} onClick={() => prune(region).then(again)}>
            Prune…
          </api.BusyButton>
          <button type="button" className="btn btn-secondary" onClick={() => openLfsLocks(region)}>
            Locks…
          </button>
          <span className="flex-1" />
          <button type="button" className="btn btn-secondary" onClick={close}>
            Close
          </button>
        </>
      }
    >
      {state == null ? (
        <api.Wait text={waitTexts.lfs} />
      ) : !state.installed ? (
        <p className="text-acc2">Git LFS is not installed on this PC. Install it from git-lfs.com, then open this dialog again.</p>
      ) : (
        <div className="flex items-center gap-2">
          <p className="flex-1 text-muted">{state.on ? 'Git LFS is on in this repository.' : 'Git LFS is not initialized in this repository.'}</p>
          {state.on ? (
            <api.BusyButton className="btn btn-secondary" busyText={waitTexts.running('Remove Git LFS')} onClick={() => removeLfs(region)}>
              Remove Git LFS…
            </api.BusyButton>
          ) : (
            <api.BusyButton className="btn btn-primary" busyText={waitTexts.running('Initialize Git LFS')} onClick={() => run(region, { step: 'install' })}>
              Initialize Git LFS
            </api.BusyButton>
          )}
        </div>
      )}
      {state != null && (
        <div className="flex flex-col gap-1">
          <span className="text-muted">Tracked patterns</span>
          <ul aria-label="Tracked patterns" className="flex flex-wrap gap-1">
            {state.tracked.map((pattern) => (
              <li key={pattern} className="flex items-center gap-1 rounded-[3px] border border-line px-1.5 font-mono text-sm text-text">
                {pattern}
                <button type="button" aria-label={`Stop tracking ${pattern}`} title={state.macro.includes(pattern) ? macroNote : 'Stop tracking with Git LFS'} disabled={off !== undefined || state.macro.includes(pattern)} className="text-faint hover:text-text disabled:cursor-default disabled:opacity-40 disabled:hover:text-faint" onClick={() => void run(region, { step: 'untrack', pattern })}>
                  ×
                </button>
              </li>
            ))}
            {state.tracked.length === 0 && <li className="text-faint">No pattern</li>}
            <li>
              <button type="button" className="btn btn-secondary h-6" disabled={off !== undefined} onClick={() => openTrackWithLfs(region, null)}>
                Track a pattern…
              </button>
            </li>
          </ul>
        </div>
      )}
      {files === null ? (
        <api.Wait text={waitTexts.lfs} />
      ) : typeof files === 'string' ? (
        <p role="alert" className="text-red">
          {files}
        </p>
      ) : (
        <>
          <div className="flex flex-col gap-1">
            <span className="text-muted">
              Git LFS files to push: {files.toPush.length} ({total(files.toPush)})
            </span>
            <FileRows files={files.toPush} label="Git LFS files to push" />
          </div>
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <span className="flex-1 text-muted">
                Not downloaded: {files.missing.length} ({total(files.missing)})
              </span>
              {files.missing.length > 0 && (
                <api.BusyButton className="btn btn-secondary h-6" disabled={off !== undefined} busyText={waitTexts.running('Download')} onClick={() => step({ step: 'download', paths: [...new Set(files.missing.map((file) => file.path))] })}>
                  Download all
                </api.BusyButton>
              )}
            </div>
            <FileRows files={files.missing} label="Git LFS files that are not downloaded" />
          </div>
        </>
      )}
    </api.Dialog>
  );
}

export function openLfsStatus(region: RegionProps): void {
  if (region.page.repo === null) return;
  openDialog((close) => <LfsStatusDialog region={region} close={close} />);
}

const lockSortList = 'git.lfs-locks';
const lockColumns = { path: (lock: Lock) => lock.path, owner: (lock: Lock) => lock.owner, time: (lock: Lock) => lock.time };

function LfsLocksDialog({ region, close }: { region: RegionProps; close(): void }) {
  const { api, page } = region;
  const repo = page.repo ?? '';
  useStore();
  const [answer, setAnswer] = useState<{ error: string | null } | null>(null);
  const [round, setRound] = useState(0);
  const [filter, setFilter] = useState('');
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [force, setForce] = useState(false);
  const sort = api.useListSort(lockSortList);
  useEffect(() => {
    let live = true;
    setAnswer(null);
    readLocks(api, repo).then(
      (result) => live && setAnswer({ error: result.error }),
      (error: unknown) => live && setAnswer({ error: errorText(error) }),
    );
    return () => {
      live = false;
    };
  }, [repo, round]);
  const needle = filter.trim().toLowerCase();
  const locks = sortRows(
    (lockLists.get(repo) ?? []).filter((lock) => needle === '' || lock.path.toLowerCase().includes(needle) || lock.owner.toLowerCase().includes(needle)),
    sort ?? { by: 'path', direction: 'asc' },
    lockColumns,
  );
  const chosen = locks.filter((lock) => picked.has(lock.id));
  const toggle = (id: string, on: boolean): void => setPicked((current) => new Set(on ? [...current, id] : [...current].filter((item) => item !== id)));
  return (
    <api.Dialog
      title="Git LFS locks"
      onClose={close}
      wide
      footer={
        <>
          <api.Checkbox checked={force} onChange={setForce} title="Unlock files that other people locked">
            Force
          </api.Checkbox>
          <span className="flex-1" />
          <button type="button" className="btn btn-secondary" onClick={() => setRound((count) => count + 1)}>
            Refresh
          </button>
          <button type="button" className="btn btn-secondary" onClick={close}>
            Close
          </button>
          <api.BusyButton
            className="btn btn-primary"
            disabled={chosen.length === 0}
            busyText={waitTexts.running('Unlock')}
            onClick={async () => {
              await lockStep(region, 'unlock', chosen.map((lock) => lock.path), force);
              setPicked(new Set());
            }}
          >
            {chosen.length > 1 ? `Unlock ${chosen.length} files` : 'Unlock'}
          </api.BusyButton>
        </>
      }
    >
      <input aria-label="Filter the locks" className="field h-7" placeholder="Filter" value={filter} onChange={(event) => setFilter(event.target.value)} />
      {answer === null && <api.Wait text={waitTexts.locks} />}
      {answer?.error != null && (
        <p role="alert" className="text-red">
          {answer.error}
        </p>
      )}
      <div className="max-h-80 overflow-y-auto rounded-[3px] border border-line">
        <table aria-label="Git LFS locks" className="w-full table-fixed text-left text-base">
          <colgroup>
            <col className="w-8" />
            <col />
            <col className="w-[22%]" />
            <col className="w-[22%]" />
          </colgroup>
          <thead className="text-muted">
            <tr>
              <th className="py-1 pl-2">
                <api.Checkbox label="Select all" checked={locks.length > 0 && chosen.length === locks.length} onChange={(on) => setPicked(new Set(on ? locks.map((lock) => lock.id) : []))} />
              </th>
              <api.SortHeader list={lockSortList} column="path" first="asc" className="py-1 pr-2 font-normal">
                File
              </api.SortHeader>
              <api.SortHeader list={lockSortList} column="owner" first="asc" className="py-1 pr-2 font-normal">
                Owner
              </api.SortHeader>
              <api.SortHeader list={lockSortList} column="time" className="py-1 pr-2 font-normal">
                Locked
              </api.SortHeader>
            </tr>
          </thead>
          <tbody>
            {locks.map((lock) => (
              <tr key={lock.id} className={picked.has(lock.id) ? 'bg-active' : 'hover:bg-hover'}>
                <td className="py-0.5 pl-2">
                  <api.Checkbox label={`Select ${lock.path}`} checked={picked.has(lock.id)} onChange={(on) => toggle(lock.id, on)} />
                </td>
                <td className="truncate py-0.5 pr-2 font-mono" title={lock.path}>
                  {lock.path}
                </td>
                <td className="truncate py-0.5 pr-2">{lock.owner}</td>
                <td className="truncate py-0.5 pr-2 text-muted">{lock.time === 0 ? '' : `${dayWithYear(lock.time)} ${clock(lock.time)}`}</td>
              </tr>
            ))}
            {answer !== null && locks.length === 0 && (
              <tr>
                <td colSpan={4} className="px-2 py-1 text-faint">
                  No locks
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </api.Dialog>
  );
}

export function openLfsLocks(region: RegionProps): void {
  if (region.page.repo === null) return;
  openDialog((close) => <LfsLocksDialog region={region} close={close} />);
}

type TrackChoice = 'kind' | 'file' | 'pattern';

function TrackDialog({ region, file, close }: { region: RegionProps; file: string | null; close(): void }) {
  const { api, page } = region;
  const extension = file === null ? null : /\.([^./]+)$/.exec(file)?.[1] ?? null;
  const [choice, setChoice] = useState<TrackChoice>(extension !== null ? 'kind' : file !== null ? 'file' : 'pattern');
  const [custom, setCustom] = useState(extension === null ? '' : `*.${extension}`);
  const pattern = choice === 'kind' ? `*.${extension ?? ''}` : choice === 'file' ? (file ?? '') : custom.trim();
  return (
    <GitDialog
      api={api}
      repo={page.repo ?? ''}
      title="Track with Git LFS"
      command={`git lfs track "${pattern}"`}
      confirm="Track"
      off={pattern === '' ? 'Give a pattern' : null}
      onRun={() => api.call('lfsRun', { repo: page.repo ?? '', step: 'track', pattern })}
      onClose={close}
    >
      <p className="text-muted">The pattern goes to .gitattributes. Git LFS then stores the files that match it.</p>
      <fieldset className="flex flex-col gap-1.5">
        {extension !== null && (
          <api.Radio name="lfs-track" checked={choice === 'kind'} onChange={() => setChoice('kind')}>
            All .{extension} files
          </api.Radio>
        )}
        {file !== null && (
          <api.Radio name="lfs-track" checked={choice === 'file'} onChange={() => setChoice('file')}>
            Only {file}
          </api.Radio>
        )}
        <api.Radio name="lfs-track" checked={choice === 'pattern'} onChange={() => setChoice('pattern')}>
          A pattern
        </api.Radio>
      </fieldset>
      {choice === 'pattern' && <input aria-label="Pattern" className="field h-7 font-mono" placeholder="*.psd" value={custom} onChange={(event) => setCustom(event.target.value)} autoFocus />}
    </GitDialog>
  );
}

export function openTrackWithLfs(region: RegionProps, path: string | null): void {
  if (region.page.repo === null) return;
  openDialog((close) => <TrackDialog region={region} file={path} close={close} />);
}

export async function downloadLfs(region: RegionProps, paths: readonly string[], ref?: string): Promise<void> {
  await run(region, { step: 'download', paths: [...paths], ...(ref === undefined ? {} : { ref }) });
}

export function lfsFileMenu(region: RegionProps, paths: readonly string[]): { own: MenuEntry[]; track: MenuEntry[] } {
  const repo = region.page.repo;
  if (repo === null || paths.length === 0) return { own: [], track: [] };
  const state = states.get(repo);
  if (state === undefined) return { own: [], track: [] };
  const off = state.installed ? undefined : 'Git LFS is not installed on this PC';
  const first = paths[0] as string;
  const pattern = patternOf(state.tracked, first);
  const tracked = paths.some((file) => patternOf(state.tracked, file) !== null);
  const locks = paths.map((file) => lockOf(repo, file)).filter((lock) => lock !== undefined);
  const owners = [...new Set(locks.map((lock) => lock.owner))].join(', ');
  const items: MenuEntry[] = [
    ...(tracked ? [{ id: 'lfs-download', label: 'Download', ...(off === undefined ? {} : { off }), run: () => downloadLfs(region, paths) }] : []),
    { id: 'lfs-lock', label: paths.length > 1 ? `Lock ${paths.length} Files` : 'Lock', ...(off === undefined ? {} : { off }), run: () => lockStep(region, 'lock', paths) },
    { id: 'lfs-unlock', label: locks.length > 0 ? `Unlock (locked by ${owners})` : 'Unlock', ...(off === undefined ? {} : { off }), run: () => lockStep(region, 'unlock', paths) },
    { id: 'lfs-unlock-force', label: 'Unlock with Force', ...(off === undefined ? {} : { off }), run: () => lockStep(region, 'unlock', paths, true) },
    pattern === null
      ? { id: 'lfs-track', label: 'Track with Git LFS…', ...(off === undefined ? {} : { off }), run: () => openTrackWithLfs(region, first) }
      : { id: 'lfs-untrack', label: `Stop Tracking ${pattern}`, ...(off !== undefined ? { off } : state.macro.includes(pattern) ? { off: macroNote } : {}), run: () => run(region, { step: 'untrack', pattern }) },
    { id: 'lfs-status', label: 'Git LFS Status…', run: () => openLfsStatus(region) },
    { id: 'lfs-locks', label: 'Git LFS Locks…', run: () => openLfsLocks(region) },
  ];
  if (state.tracked.length === 0 && locks.length === 0) return { own: [], track: items.filter((item) => item.id === 'lfs-track') };
  return { own: [{ id: 'lfs', label: 'Git LFS', items }], track: [] };
}

export function LfsMark({ repo, path }: { repo: string; path: string }) {
  useStore();
  const state = states.get(repo);
  const lock = lockOf(repo, path);
  if (state === undefined || (patternOf(state.tracked, path) === null && lock === undefined)) return null;
  return (
    <span className="flex flex-none items-center gap-1" title={lock === undefined ? 'Git LFS' : `Git LFS · locked by ${lock.owner}`}>
      <span className="rounded-[2px] border border-line2 px-1 font-mono text-2xs text-faint">LFS</span>
      {lock !== undefined && (
        <span data-testid="lfs-lock" className="flex items-center gap-0.5 text-xs text-acc2">
          <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" className="size-3">
            <path d="M4 7.5h8v6H4ZM5.5 7.5V5a2.5 2.5 0 0 1 5 0v2.5" />
          </svg>
          {lock.owner}
        </span>
      )}
    </span>
  );
}

const missingRev = (spec: Spec, side: 'old' | 'new'): string | undefined => {
  if (spec.kind === 'commit' || spec.kind === 'stash') return side === 'new' ? spec.sha : `${spec.sha}^`;
  if (spec.kind === 'range') return side === 'new' ? spec.to : spec.from;
  if (spec.kind === 'commit-to-worktree' && side === 'old') return spec.sha;
  return undefined;
};

export function LfsDownload({ api, repo, spec, path, diff }: { api: GitUi; repo: string; spec: Spec; path: string; diff: Diff }) {
  const sides = (['old', 'new'] as const).filter((side) => diff[side]?.lfs != null && diff[side]?.lfs?.here === false);
  const state = api.useData('lfsState', repo);
  if (sides.length === 0) return null;
  const region: RegionProps = { api, page: { repo, name: null, view: 'commits', commit: null, commits: [] }, setPage: () => {} };
  return (
    <api.BusyButton
      className="btn btn-secondary ml-3 h-6"
      disabled={state?.installed === false}
      title={state?.installed === false ? 'Git LFS is not installed on this PC' : 'Download the Git LFS objects of this file'}
      busyText={waitTexts.running('Download')}
      onClick={async () => {
        let good = true;
        for (const rev of [...new Set(sides.map((side) => missingRev(spec, side)))]) good = (await run(region, { step: 'download', paths: [path], ...(rev === undefined ? {} : { ref: rev }) }))?.state === 'done' && good;
        if (good) readDiffsAgain();
      }}
    >
      Download
    </api.BusyButton>
  );
}
