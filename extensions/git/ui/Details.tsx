import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { MenuEntry, z } from '@harness/extension-api';
import type { CommitDetails, PageState } from '../shared.ts';
import type { GitUi, RegionProps } from './Page.tsx';
import { authorMarks, showCommit } from './CommitList.tsx';
import { laneBg } from './Graph.tsx';
import { AvatarPicture } from './github/Picture.tsx';
import { RefChip, refChips } from './refLabels.tsx';
import { selectInTree, FileTree } from './FileTree.tsx';
import { Split, useTall, type Pane } from './Split.tsx';
import { keepIn } from './kept.ts';
import { comparedSha, copyPatch, stopCompare, useCompared } from './patch/actions.tsx';
import { lineHistoryMenu } from './history/actions.tsx';
import { commitFileMenu, folderMenu as folderEntries } from './changes/file-menu.ts';
import { DiffTitle, DiffToolbar, errorText, FileDiffPane, FileList, FilterBox, filtered, fullPath, ModeSwitch, pathMenu, repoPathOf, useDiffOptions, useFindCommand, type Changed, type DiffPlace, type Spec } from './FileList.tsx';

type Details = z.infer<typeof CommitDetails>;
type Tab = 'commit' | 'changes' | 'tree';

export type Target = { kind: 'commit'; sha: string; stash?: boolean } | { kind: 'range'; from: string; to: string } | { kind: 'local'; sha: string };

export function targetOf(page: PageState, head: string | null | undefined, stashes: ReadonlyArray<{ sha: string }> = []): Target | null {
  const [from, to] = page.commits;
  if (page.commits.length === 2 && from !== undefined && to !== undefined) return { kind: 'range', from, to };
  const local = page.commits.length === 0 ? comparedSha(page.repo, page.commit) : null;
  if (local !== null) return { kind: 'local', sha: local };
  const sha = page.commit ?? head ?? null;
  return sha === null || sha === '' ? null : stashes.some((stash) => stash.sha === sha) ? { kind: 'commit', sha, stash: true } : { kind: 'commit', sha };
}

export const specOf = (target: Target): Spec => (target.kind === 'commit' ? { kind: target.stash === true ? 'stash' : 'commit', sha: target.sha } : target.kind === 'local' ? { kind: 'commit-to-worktree', sha: target.sha } : { kind: 'range', from: target.from, to: target.to });

export const revOf = (target: Target): string => (target.kind === 'range' ? target.to : target.sha);

export type LargeFile = { spec: Spec; file: Changed };

let largeOpen = false;
let largeFile: LargeFile | null = null;
const largeListeners = new Set<() => void>();
const tellLarge = (): void => {
  for (const listener of largeListeners) listener();
};

export function openLargeView(): void {
  largeOpen = true;
  largeFile = null;
  tellLarge();
}

export function openLargeFile(next: LargeFile): void {
  largeOpen = true;
  largeFile = next;
  tellLarge();
}

export function largeViewOpen(): boolean {
  return largeOpen;
}

export function closeLargeView(): void {
  largeOpen = false;
  largeFile = null;
  tellLarge();
}

const subscribeLarge = (listener: () => void): (() => void) => {
  largeListeners.add(listener);
  return () => largeListeners.delete(listener);
};

export function useLargeViewOpen(): boolean {
  return useSyncExternalStore(subscribeLarge, () => largeOpen);
}

export function useLargeFile(): LargeFile | null {
  return useSyncExternalStore(subscribeLarge, () => largeFile);
}

let collapsed: boolean | null = null;
const collapseListeners = new Set<() => void>();

export function setDetailsCollapsed(api: GitUi, next: boolean): void {
  collapsed = next;
  for (const listener of collapseListeners) listener();
  api.call('setPane', { key: 'details.hidden', size: next ? 1 : null }).catch(() => {});
}

export function useDetailsCollapsed(api: GitUi): boolean {
  const saved = api.useData('layout')?.panes['details.hidden'] === 1;
  const now = useSyncExternalStore(
    (listener) => {
      collapseListeners.add(listener);
      return () => collapseListeners.delete(listener);
    },
    () => collapsed,
  );
  return now ?? saved;
}

function CollapseButton({ api, side }: { api: GitUi; side: boolean }) {
  const shut = useDetailsCollapsed(api);
  const label = shut ? 'Show the Details pane' : 'Collapse the Details pane';
  const turn = side ? (shut ? 'rotate-90' : '-rotate-90') : shut ? 'rotate-180' : '';
  return (
    <button type="button" title={label} aria-label={label} aria-expanded={!shut} onClick={() => setDetailsCollapsed(api, !shut)} className="my-1 flex items-center rounded-[3px] px-2 text-muted hover:bg-hover hover:text-text">
      <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" className={`size-4 ${turn}`}>
        <path d="m4 6 4 4 4-4" />
      </svg>
    </button>
  );
}

const lanes = ['bg-lane-1', 'bg-lane-2', 'bg-lane-3', 'bg-lane-4', 'bg-lane-5', 'bg-lane-6', 'bg-lane-7', 'bg-lane-8'];

export function laneOfName(name: string): number {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  return hash % lanes.length;
}

export function Avatar({ name, size = 'size-10 text-lg' }: { name: string; size?: string }) {
  const initials =
    name
      .split(/\s+/)
      .filter((part) => part !== '')
      .slice(0, 2)
      .map((part) => [...part][0]?.toUpperCase() ?? '')
      .join('') || '?';
  return (
    <span aria-hidden="true" className={`flex flex-none items-center justify-center rounded-[3px] font-semibold text-on-grad ${lanes[laneOfName(name)]} ${size}`}>
      {initials}
    </span>
  );
}

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function dateInZone(time: number, zone: string): string {
  const match = /^([+-])(\d{2}):(\d{2})$/.exec(zone);
  const offset = match === null ? 0 : (match[1] === '-' ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3]));
  const date = new Date(time + offset * 60_000);
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${date.getUTCDate()} ${months[date.getUTCMonth()]} ${date.getUTCFullYear()} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())} ${zone}`;
}

export function MessageText({ text, onCommit }: { text: string; onCommit(sha: string): void }) {
  const parts: ReactNode[] = [];
  const pattern = /(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])|\b([0-9a-f]{7,40})\b/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const at = match.index ?? 0;
    const [whole, url, sha] = match;
    if (sha !== undefined && !/\d/.test(sha)) continue;
    parts.push(text.slice(last, at));
    parts.push(
      url !== undefined ? (
        <a key={at} href={url} target="_blank" rel="noreferrer" className="text-acc2 hover:underline">
          {url}
        </a>
      ) : (
        <button key={at} type="button" onClick={() => onCommit(sha as string)} className="font-mono text-acc2 hover:underline">
          {sha}
        </button>
      ),
    );
    last = at + whole.length;
  }
  parts.push(text.slice(last));
  return <>{parts}</>;
}

function Field({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="contents">
      <dt className="pt-0.5 text-right text-xs font-semibold uppercase tracking-wide text-faint">{name}</dt>
      <dd className="flex min-w-0 flex-wrap items-center gap-1.5 text-base">{children}</dd>
    </div>
  );
}

const colorNames = ['Orange', 'Green', 'Blue', 'Yellow', 'Purple', 'Teal', 'Red', 'Peach'];

type Highlight = { color: number | undefined; set(color: number | null): void };

function colorRow(highlight: Highlight): MenuEntry {
  return {
    id: 'highlight',
    label: 'Highlight This Author',
    icons: laneBg.map((fill, color) => ({
      id: `color-${color}`,
      label: highlight.color === color ? `Remove the ${colorNames[color]?.toLowerCase()} highlight` : `Highlight in ${colorNames[color]?.toLowerCase()}`,
      checked: highlight.color === color,
      icon: (
        <span className={`flex size-4 items-center justify-center rounded-[3px] text-sm leading-none font-bold text-on-grad ${fill}`}>{highlight.color === color ? '×' : ''}</span>
      ),
      run: () => highlight.set(highlight.color === color ? null : color),
    })),
  };
}

function Person({ api, label, name, email, time, zone, highlight }: { api: RegionProps['api']; label: string; name: string; email: string; time: number; zone: string; highlight: Highlight | null }) {
  return (
    <div className="flex min-w-0 items-start gap-3">
      <span className="flex w-16 flex-none justify-end">
        <AvatarPicture api={api} email={email} className="size-10">
          <Avatar name={name} />
        </AvatarPicture>
      </span>
      <div className="min-w-0">
        <p className="text-xs font-semibold uppercase tracking-wide text-faint">{label}</p>
        <p className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <span className="font-semibold text-text">{name}</span>
          <button
            type="button"
            aria-label={`Menu of ${email}`}
            title={email}
            onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              api.openMenu({
                label: 'Author',
                at: { x: rect.left, y: rect.bottom },
                groups: [
                  ...(highlight === null ? [] : [[colorRow(highlight)]]),
                  [
                    { id: 'copy-name', label: 'Copy Name', run: () => api.copy(name) },
                    { id: 'copy-email', label: 'Copy Email', run: () => api.copy(email) },
                    { id: 'copy-both', label: 'Copy Name and Email', run: () => api.copy(`${name} <${email}>`) },
                  ],
                ],
              });
            }}
            className="flex min-w-0 items-center gap-0.5 rounded-[3px] text-sm text-muted hover:text-text"
          >
            <span className="truncate">{email}</span>
            <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="size-3 flex-none">
              <path d="m4.5 6.5 3.5 3.5 3.5-3.5" />
            </svg>
          </button>
        </p>
        <p className="font-mono text-sm text-muted">{dateInZone(time, zone)}</p>
      </div>
    </div>
  );
}

function useFileMenu(region: RegionProps, target: Target, onTree: (file: string) => void) {
  const { api, page } = region;
  const top = repoPathOf(api, page.repo);
  const menu = (file: Changed, at: { x: number; y: number }): void => api.openMenu({ label: 'File menu', at, groups: commitFileMenu({ region, top }, specOf(target), file, onTree) });
  const folderMenu = (folder: string, _files: Changed[], at: { x: number; y: number }): void => api.openMenu({ label: 'Folder menu', at, groups: folderEntries({ region, top }, folder, revOf(target)) });
  const lineMenu = (file: Changed) => (line: number | null, at: { x: number; y: number }, extra: MenuEntry[][] = []) => pathMenu(region, top, file, at, [[...extra.flat(), { id: 'copy-patch', label: 'Copy the File as a Patch', run: () => copyPatch(region, { spec: specOf(target), paths: [file.path] }) }], ...(file.status === 'D' ? [] : lineHistoryMenu(region, file.path, revOf(target), line, at))], line);
  return { menu, folderMenu, lineMenu };
}

export const localSpec = (spec: Spec): boolean => spec.kind === 'worktree' || spec.kind === 'index' || spec.kind === 'commit-to-worktree';

function useLocalVersion({ api, page }: RegionProps, spec: Spec): number {
  const version = api.useData('status', page.repo)?.version ?? 0;
  return localSpec(spec) ? version : 0;
}

const filesKept = new Map<string, Changed[]>();
const detailsKept = new Map<string, Details>();

function useChangedFiles(region: RegionProps, spec: Spec, first?: { files: Changed[]; more: number }) {
  const { api, page } = region;
  const repo = page.repo ?? '';
  const place = JSON.stringify([repo, spec]);
  const key = `${place}${useLocalVersion(region, spec)}`;
  const [state, setState] = useState<{ key: string; files: Changed[] | null; error: string | null }>({ key: '', files: null, error: null });
  const ready = first !== undefined && first.more === 0;
  const kept = localSpec(spec) ? undefined : filesKept.get(place);
  useEffect(() => {
    if (ready || kept !== undefined) return;
    let live = true;
    api.call('changedFiles', { repo, spec, from: 0, count: 1_000_000 }).then(
      ({ files }) => {
        if (!localSpec(spec)) keepIn(filesKept, place, files);
        if (live) setState({ key, files, error: null });
      },
      (error: unknown) => live && setState({ key, files: null, error: errorText(error) }),
    );
    return () => {
      live = false;
    };
  }, [key, ready]);
  if (ready) return { files: first.files, error: null };
  if (kept !== undefined) return { files: kept, error: null };
  return state.key.startsWith(place) ? state : { files: null, error: null };
}

const lateMs = 250;

function CommitTab({ region, target, onTree }: { region: RegionProps; target: Target; onTree(file: string): void }) {
  const { api, page } = region;
  const repo = page.repo ?? '';
  const sha = target.kind === 'commit' ? target.sha : null;
  const [state, setState] = useState<{ sha: string | null; details: Details | null; error: string | null }>({ sha: null, details: null, error: null });
  const [allOpen, setAllOpen] = useState<boolean | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const options = useDiffOptions(api, 'details');
  const menus = useFileMenu(region, target, onTree);
  const top = repoPathOf(api, page.repo);
  const refs = api.useData('refs', page.repo);
  const marks = api.useData('marks', page.repo);
  const highlightOf = (person: string): Highlight | null =>
    page.repo === null ? null : { color: marks?.authors[person], set: (color) => void api.call('setMarks', { repo, authors: authorMarks(marks?.authors ?? {}, person, color) }) };
  const refsVersion = api.useData('repo', page.repo)?.versions.refs ?? 0;
  useEffect(() => setAllOpen(null), [repo, sha]);
  useEffect(() => {
    if (sha === null) return;
    let live = true;
    api.call('commitDetails', { repo, sha }).then(
      (details) => {
        keepIn(detailsKept, `${repo} ${sha}`, details);
        if (live) setState({ sha, details, error: null });
      },
      (error: unknown) => live && setState({ sha, details: null, error: errorText(error) }),
    );
    return () => {
      live = false;
    };
  }, [repo, sha, refsVersion]);
  const last = useRef<{ repo: string; shown: ReactNode } | null>(null);
  const [late, setLate] = useState<string | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setLate(sha), lateMs);
    return () => clearTimeout(timer);
  }, [repo, sha]);
  const details = (state.sha === sha ? state.details : null) ?? detailsKept.get(`${repo} ${sha}`) ?? null;
  const spec = specOf(target);
  const listed = useChangedFiles(region, spec, details === null || spec.kind === 'stash' ? undefined : { files: details.files, more: details.moreFiles });
  const version = useLocalVersion(region, spec);
  if (state.sha === sha && state.error !== null) return /bad object|unknown revision|bad revision/i.test(state.error) ? <p className="m-auto p-3 text-center text-base text-faint">This commit is no longer in the Repo</p> : <p role="alert" className="px-3 py-2 text-base text-red">{state.error}</p>;
  if (sha !== null && details === null) return late !== sha && last.current?.repo === repo ? last.current.shown : <api.Wait text="Loading the commit…" className="px-3 py-2" />;
  const files = listed.files;
  const head = (
    <div className="px-4 pt-3">
      {details !== null ? (
        <>
          <div className="flex flex-wrap gap-x-8 gap-y-3">
            <Person api={api} label="Author" {...details.author} highlight={highlightOf(details.author.name)} />
            {details.committer !== null && <Person api={api} label="Committer" {...details.committer} highlight={highlightOf(details.committer.name)} />}
          </div>
          <dl className="mt-3 grid grid-cols-[64px_minmax(0,1fr)] gap-x-3 gap-y-1.5">
            {details.refs.length > 0 && (
              <Field name="Refs">
                {refChips(details.refs, refs, false).map((chip) => (
                  <RefChip key={`${chip.label.kind}:${chip.label.name}`} chip={{ ...chip, current: false }} color={null} />
                ))}
              </Field>
            )}
            <Field name="SHA">
              <span className="flex min-w-0 flex-1 items-center gap-1.5">
                <span title={details.sha} className="min-w-0 truncate select-text font-mono text-sm text-text">{details.sha}</span>
                <api.CopyButton text={details.sha} className="flex-none rounded-[3px] px-1.5 text-sm text-muted hover:bg-hover hover:text-text">
                  Copy
                </api.CopyButton>
              </span>
            </Field>
            <Field name="Parents">
              {details.parents.length === 0 ? (
                <span className="text-faint">None: this is a root commit</span>
              ) : (
                details.parents.map((parent) => (
                  <button key={parent.sha} type="button" title={parent.subject} onClick={() => showCommit(region, parent.sha)} className="font-mono text-sm text-acc2 hover:underline">
                    {parent.sha.slice(0, 7)}
                  </button>
                ))
              )}
            </Field>
          </dl>
          <div className="mt-3 border-t border-line pt-3">
            <p className="select-text text-md font-semibold text-text">
              <MessageText text={details.subject} onCommit={(id) => showCommit(region, id)} />
            </p>
            {details.body !== '' && (
              <p className="mt-2 select-text whitespace-pre-wrap text-base text-muted">
                <MessageText text={details.body} onCommit={(id) => showCommit(region, id)} />
              </p>
            )}
          </div>
        </>
      ) : target.kind === 'local' ? (
        <p className="flex flex-wrap items-center gap-x-1 text-base text-muted">
          {'Changes from '}
          <span className="font-mono text-text">{target.sha.slice(0, 7)}</span>
          {' to Local Changes'}
          <button type="button" onClick={stopCompare} className="ml-2 rounded-[3px] px-1.5 text-sm text-acc2 hover:bg-hover">
            Show the commit
          </button>
        </p>
      ) : (
        target.kind === 'range' && (
          <p className="text-base text-muted">
            {'Changes from '}
            <span className="font-mono text-text">{target.from.slice(0, 7)}</span>
            {' to '}
            <span className="font-mono text-text">{target.to.slice(0, 7)}</span>
          </p>
        )
      )}
      <div className="mt-3 flex items-center border-t border-line pt-2 pb-1">
        <span className="text-sm text-faint">{files === null ? '' : `${files.length.toLocaleString('en-US')} ${files.length === 1 ? 'file' : 'files'}`}</span>
        <span className="flex-1" />
        <button type="button" onClick={() => setAllOpen((current) => !(current ?? false))} className="rounded-[3px] px-2 py-0.5 text-sm text-muted hover:bg-hover hover:text-text">
          {allOpen === true ? 'Collapse All' : 'Expand All'}
        </button>
      </div>
    </div>
  );
  if (listed.error !== null) return <p role="alert" className="px-3 py-2 text-base text-red">{listed.error}</p>;
  if (files === null) {
    return (
      <div className="min-h-0 flex-1 overflow-auto">
        {head}
        <api.Wait text="Loading the files…" className="px-4 py-2" />
      </div>
    );
  }
  const shown = (
    <FileList
      key={JSON.stringify(spec)}
      api={api}
      label="Changed files"
      files={files}
      mode="combined"
      selected={selected}
      onSelect={(file) => setSelected(file.path)}
      onMenu={menus.menu}
      onFolderMenu={menus.folderMenu}
      onOpen={(file) => api.openPath(fullPath(top, file.path))}
      onSpace={(file) => openLargeFile({ spec, file })}
      diff={{ repo, spec, options, version, lineMenu: menus.lineMenu }}
      head={head}
      startOpen={false}
      allOpen={allOpen}
      className="flex-1"
      testId="commit-files"
    />
  );
  last.current = { repo, shown };
  return shown;
}

const detailsFilesPane: Pane = { key: 'details.files', label: 'Width of the file list', sized: 'first', unit: 'px', initial: 300, least: 200, restLeast: 360 };
const largeFilesPane: Pane = { ...detailsFilesPane, key: 'large.files', initial: 320 };
const stackBelow = 560;
const stackedFilesPane: Pane = { key: 'details.filesTop', label: 'Height of the file list', sized: 'first', unit: 'share', initial: 0.35, least: 96, restLeast: 200 };

export function ChangesView({ region, target, place, onTree }: { region: RegionProps; target: Target; place: DiffPlace; onTree?(file: string): void }) {
  const { api, page } = region;
  const repo = page.repo ?? '';
  const spec = specOf(target);
  const savedMode = api.useSetting('fileListMode');
  const mode = place === 'large' && savedMode === 'combined' ? 'list' : savedMode;
  const options = useDiffOptions(api, place);
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const menus = useFileMenu(region, target, onTree ?? (() => {}));
  const listed = useChangedFiles(region, spec);
  const version = useLocalVersion(region, spec);
  const box = useRef<HTMLDivElement>(null);
  const stacked = useTall(box, stackBelow);
  const filterBox = useRef<HTMLInputElement>(null);
  useFindCommand(box, filterBox);
  const files = listed.files === null ? null : filtered(listed.files, filter);
  const chosen = files?.find((file) => file.path === selected) ?? files?.[0] ?? null;
  const top = repoPathOf(api, page.repo);
  const list = (combined: boolean) =>
    files === null ? (
      listed.error !== null ? (
        <p role="alert" className="px-3 py-2 text-base text-red">{listed.error}</p>
      ) : (
        <api.Wait text="Loading the files…" className="px-3 py-2" />
      )
    ) : (
      <FileList
        api={api}
        label="Changed files"
        files={files}
        repo={repo}
        mode={combined ? 'combined' : mode}
        selected={chosen?.path ?? null}
        onSelect={(file) => setSelected(file.path)}
        onMenu={menus.menu}
        onFolderMenu={menus.folderMenu}
        onOpen={(file) => api.openPath(fullPath(top, file.path))}
        onSpace={(file) => openLargeFile({ spec, file })}
        {...(combined ? { diff: { repo, spec, options, version, lineMenu: menus.lineMenu } } : {})}
        empty={filter === '' ? 'No changed files' : 'No file fits the filter'}
        className="flex-1"
        testId="changes-files"
      />
    );
  const bar = (
    <div className="flex flex-none items-center gap-2 border-b border-line px-2 py-1">
      {place !== 'large' && <ModeSwitch api={api} />}
      <FilterBox value={filter} onChange={setFilter} inputRef={filterBox} />
      <span className="flex-none font-mono text-xs text-faint">{files === null ? '' : files.length.toLocaleString('en-US')}</span>
    </div>
  );
  return (
    <div ref={box} data-git-find="" className="flex min-h-0 min-w-0 flex-1 flex-col">
      {mode === 'combined' ? (
        <>
          {bar}
          <DiffToolbar api={api} options={options} />
          {list(true)}
        </>
      ) : (
        <Split
          api={api}
          pane={stacked ? stackedFilesPane : place === 'large' ? largeFilesPane : detailsFilesPane}
          row={!stacked}
          className="flex-1"
          first={
            <>
              {bar}
              {list(false)}
            </>
          }
          second={
            <>
              <DiffToolbar api={api} options={options}>
                {chosen !== null && <DiffTitle path={chosen.path} />}
              </DiffToolbar>
              {chosen === null ? files !== null && <p className="px-3 py-2 text-base text-faint">No file</p> : <FileDiffPane api={api} repo={repo} spec={spec} file={chosen} options={options} version={version} lineMenu={menus.lineMenu(chosen)} />}
            </>
          }
        />
      )}
    </div>
  );
}

const tabNames: Record<Tab, string> = { commit: 'Commit', changes: 'Changes', tree: 'File Tree' };

function DetailsBody({ region, target }: { region: RegionProps; target: Target }) {
  const { api, page } = region;
  const side = api.useSetting('layout') === 'side-by-side';
  const shut = useDetailsCollapsed(api);
  const repo = page.repo ?? '';
  const view = api.useData('view', page.repo);
  const [picked, setPicked] = useState<Tab | null>(null);
  const tab = picked ?? view?.detailsTab ?? 'commit';
  const setTab = (next: Tab): void => {
    setPicked(next);
    api.call('setView', { repo, patch: { detailsTab: next } }).catch(() => {});
  };
  const onTree = (file: string): void => {
    selectInTree(repo, file);
    setTab('tree');
  };
  if (shut) {
    return (
      <div className={`flex min-h-0 min-w-0 flex-1 ${side ? 'flex-col items-center' : 'items-start justify-end px-2'}`}>
        <CollapseButton api={api} side={side} />
      </div>
    );
  }
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-8 flex-none items-stretch border-b border-line px-2">
        <div role="tablist" aria-label="Details" className="flex items-stretch">
          {(Object.keys(tabNames) as Tab[]).map((item) => (
            <button key={item} type="button" role="tab" aria-selected={tab === item} onClick={() => setTab(item)} className={`relative px-4 text-base ${tab === item ? 'font-semibold text-text' : 'text-muted hover:text-text'}`}>
              {tabNames[item]}
              {tab === item && <span aria-hidden="true" className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-acc" />}
            </button>
          ))}
        </div>
        <span className="flex-1" />
        <button type="button" title="Open in the Large view (Space)" aria-label="Open in the Large view" onClick={openLargeView} className="my-1 flex items-center rounded-[3px] px-2 text-muted hover:bg-hover hover:text-text">
          <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" className="size-4">
            <path d="M9.5 2.5h4v4M13.5 2.5 8.5 7.5M6.5 13.5h-4v-4M2.5 13.5l5-5" />
          </svg>
        </button>
        <CollapseButton api={api} side={side} />
      </div>
      <div role="tabpanel" aria-label={tabNames[tab]} className="flex min-h-0 min-w-0 flex-1 flex-col">
        {tab === 'commit' ? <CommitTab region={region} target={target} onTree={onTree} /> : tab === 'changes' ? <ChangesView region={region} target={target} place="details" onTree={onTree} /> : <FileTree {...region} rev={revOf(target)} />}
      </div>
    </div>
  );
}

const burstMs = 150;
const restMs = 100;

function useSettled(repo: string | null, target: Target | null): Target | null {
  const key = JSON.stringify([repo, target]);
  const moved = useRef({ key, at: 0 });
  const settled = useRef({ key, repo, target });
  const [, setRound] = useState(0);
  if (moved.current.key !== key) {
    const quick = Date.now() - moved.current.at < burstMs;
    moved.current = { key, at: Date.now() };
    if (!quick || settled.current.repo !== repo || settled.current.target === null || target === null) settled.current = { key, repo, target };
  }
  useEffect(() => {
    if (settled.current.key === key) return;
    const timer = setTimeout(() => {
      settled.current = { key, repo, target };
      setRound((round) => round + 1);
    }, restMs);
    return () => clearTimeout(timer);
  }, [key]);
  return settled.current.target;
}

export function Details(region: RegionProps) {
  const head = region.api.useData('repo', region.page.repo)?.head.sha;
  const compared = useCompared();
  const target = targetOf(region.page, head, region.api.useData('refs', region.page.repo)?.stashes);
  const settled = useSettled(region.page.repo, target);
  const comparing = useRef(false);
  useEffect(() => {
    if (target?.kind === 'local') comparing.current = true;
    else if (compared === null) comparing.current = false;
    else if (comparing.current) {
      comparing.current = false;
      stopCompare();
    }
  });
  if (region.page.commits.length > 2) return <p className="m-auto p-3 text-center text-base text-muted">{`${region.page.commits.length.toLocaleString('en-US')} commits selected`}</p>;
  if (region.page.repo === null || target === null) return <p className="m-auto p-3 text-center text-base text-faint">Select a commit to see its details</p>;
  return <DetailsBody region={region} target={settled ?? target} />;
}
