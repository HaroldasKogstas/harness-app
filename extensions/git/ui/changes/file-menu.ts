import type { MenuEntry } from '@harness/extension-api';
import type { RegionProps } from '../Page.tsx';
import type { Changed, Spec } from '../FileList.tsx';
import { openBlame } from '../blame/actions.tsx';
import { claudeFileEntries } from '../claude/actions.tsx';
import { customCommands, diffToolNames, openInDiffTool } from '../commands/actions.tsx';
import { openFileHistory, openFolderHistory } from '../history/actions.tsx';
import { lfsFileMenu, openTrackWithLfs } from '../lfs/actions.tsx';
import { moreMenu } from '../more.ts';
import { conflictNames } from '../merge/Conflicts.tsx';
import { repoFacts } from '../merge/facts.ts';
import { openExternalMerge, markResolved, openMerger, resetConflict, resolveUsing } from '../merger/actions.tsx';
import { copyPatch, resetFiles, savePatch } from '../patch/actions.tsx';
import { openSaveStash } from '../stash/actions.tsx';
import { discardFiles, ignoreFiles, moveAll, moveFiles, openIgnore, pathsOf, type Side } from './actions.tsx';
import { extensionOf, folderOf, ignorePattern } from './ignore.ts';

export type FileMenuPlace = { region: RegionProps; top: string };

const windowsPath = (top: string, file: string): string => (file === '' ? top.replace(/[\\/]+$/, '') : `${top.replace(/[\\/]+$/, '')}\\${file.replaceAll('/', '\\')}`);
const nameOf = (file: string): string => file.split('/').at(-1) ?? file;
const hint = (region: RegionProps, name: string): string => `${region.api.name}.${name}`;
const oneFile = { off: 'Select one file.' };
const noFolder = { off: 'A folder has no such view.' };
const usable = (files: readonly Changed[]): Changed[] => files.filter((file) => file.status !== '!');
const tracked = (files: readonly Changed[]): string[] => usable(files).flatMap((file) => (file.status === '?' || file.status === 'A' ? [] : [file.path]));

function externalDiff(region: RegionProps, spec: Spec, file: Changed | null): MenuEntry {
  const tools = diffToolNames();
  const off = file === null ? oneFile : {};
  const run = (name?: string) => () => file !== null && openInDiffTool(region, spec, file.path, file.oldPath, name);
  if (tools.length === 0) return { id: 'diff-tool', label: 'External Diff', hint: hint(region, 'diff-tool'), ...off, run: run() };
  return { id: 'diff-tool', label: 'External Diff', ...off, items: tools.map((name, index) => ({ id: `diff-tool:${name}`, label: name, ...(index === 0 ? { hint: hint(region, 'diff-tool') } : {}), run: run(name) })) };
}

function copies({ region, top }: FileMenuPlace, paths: readonly string[]): MenuEntry[] {
  return [
    { id: 'copy-path', label: 'Copy Path', run: () => region.api.copy(paths.join('\n')) },
    { id: 'copy-full-path', label: 'Copy Full Path', hint: hint(region, 'copy'), run: () => region.api.copy(paths.map((file) => windowsPath(top, file)).join('\n')) },
  ];
}

function opens({ region, top }: FileMenuPlace, path: string | null, diff: MenuEntry): MenuEntry[] {
  const off = path === null ? oneFile : {};
  return [
    { id: 'open', label: 'Open', hint: hint(region, 'open-item'), ...off, run: () => path !== null && region.api.openPath(windowsPath(top, path)) },
    diff,
    { id: 'show-in-explorer', label: 'Show in File Explorer', ...off, run: () => path !== null && region.api.showInExplorer(windowsPath(top, path)) },
  ];
}

function views(region: RegionProps, path: string | null, rev: string | null, folder: boolean, noHistory?: string): MenuEntry[] {
  const off = path === null ? oneFile : noHistory === undefined ? {} : { off: noHistory };
  return [
    { id: 'blame', label: 'Blame/Timeline…', ...(folder ? noFolder : off), run: () => path !== null && openBlame(region, path, rev) },
    { id: 'history', label: 'History…', ...off, run: () => path !== null && (folder ? openFolderHistory(region, path, rev) : openFileHistory(region, path, rev)) },
  ];
}

function ignoreMenu(region: RegionProps, files: readonly Changed[], folder: string | null): MenuEntry {
  const file = files[0] as Changed;
  const untrack = tracked(files);
  const quick = (id: string, label: string, pattern: string): MenuEntry => ({ id, label, run: () => ignoreFiles(region, pattern, 'gitignore', untrack) });
  const extension = folder === null ? extensionOf(file.path) : null;
  const parent = folder ?? folderOf(file.path);
  return {
    id: 'ignore',
    label: 'Ignore',
    items: [
      ...(files.length === 1 && folder === null ? [quick('ignore-file', `Ignore '${nameOf(file.path)}'`, ignorePattern(file.path, 'file'))] : []),
      ...(extension === null ? [] : [quick('ignore-extension', `Ignore All ${extension} Files`, ignorePattern(file.path, 'extension'))]),
      ...(parent === null ? [] : [quick('ignore-folder', `Ignore Folder '${parent}/'`, ignorePattern(`${parent}/${nameOf(file.path)}`, 'folder'))]),
      { id: 'ignore-pattern', label: 'Custom Pattern…', run: () => openIgnore(region, files) },
    ],
  };
}

export function localFileMenu(place: FileMenuPlace, side: Side, files: readonly Changed[], large: ReadonlySet<string>, folder: string | null = null): MenuEntry[][] {
  const { region } = place;
  const { api, page } = region;
  const spec: Spec = side === 'staged' ? { kind: 'index' } : { kind: 'worktree' };
  const single = folder === null && files.length === 1 ? (files[0] as Changed) : null;
  const subject = folder ?? single?.path ?? null;
  const work = usable(files);
  const paths = pathsOf(files);
  const shown = folder === null ? files.map((file) => file.path) : [folder];
  const fresh = single !== null && (single.status === '?' || single.status === 'A') ? 'git has no history of this file yet.' : undefined;
  const head = [opens(place, subject, side === 'conflicted' ? { id: 'merge-tool', label: 'External Merge…', ...(single === null ? oneFile : {}), run: () => single !== null && openExternalMerge(region, single.path) } : externalDiff(region, spec, single)), views(region, subject, null, folder !== null, fresh)];
  const custom = single === null || single.status === '!' ? { own: [], more: [] } : customCommands(region, { kind: 'file', file: single.path });
  const lfs = lfsFileMenu(region, work.map((file) => file.path));
  if (side === 'conflicted') {
    const names = conflictNames(page.repo);
    const list = files.map((file) => file.path);
    return [
      ...head,
      [
        { id: 'resolve-ours', label: `Resolve Using '${names.ours}'`, run: () => resolveUsing(region, list, 'ours') },
        { id: 'resolve-theirs', label: `Resolve Using '${names.theirs}'`, run: () => resolveUsing(region, list, 'theirs') },
      ],
      [{ id: 'mark-resolved', label: 'Mark as Resolved', run: () => markResolved(region, list) }],
      copies(place, shown),
      [
        { id: 'merger', label: 'Open in the Conflict Resolver', ...(single === null ? oneFile : {}), run: () => single !== null && openMerger(region, single.path) },
        { id: 'reset-conflict', label: 'Reset to the Conflict…', ...(single === null ? oneFile : {}), run: () => single !== null && resetConflict(region, single.path) },
        { id: 'open-editor', label: 'Open in Editor', ...(single === null ? oneFile : {}), run: () => single !== null && api.openPath(windowsPath(place.top, single.path), { editor: true }) },
      ],
    ];
  }
  const count = folder === null ? files.length : work.length;
  const stashLabel = count === 1 ? 'Stash 1 File…' : `Stash ${count.toLocaleString('en-US')} Files…`;
  const none = work.length === 0 ? { off: 'git ignores these files.' } : {};
  const untrack = tracked(files);
  const big = paths.filter((file) => large.has(file));
  const stateKind = repoFacts(page.repo)?.state?.kind ?? '';
  const track = big.length > 0 ? big.slice(0, 1).map((file) => ({ id: 'track-lfs', label: 'Track with Git LFS…', run: () => openTrackWithLfs(region, file) })) : lfs.track;
  const extras: MenuEntry[] = [
    ...(side === 'staged' ? [{ id: 'discard', label: 'Discard the Changes and the Staged Changes…', danger: true, hint: hint(region, 'discard'), ...none, run: () => void discardFiles(region, side, files) }] : []),
    ...(big.length > 0 ? track : []),
    ...(single !== null && ['merge', 'rebase', 'cherry-pick', 'revert'].includes(stateKind) ? [{ id: 'reset-conflict', label: 'Reset to the Conflict…', run: () => resetConflict(region, single.path) }] : []),
  ];
  const stashAndPatch: MenuEntry[] = [
    { id: 'stash', label: stashLabel, ...none, run: () => openSaveStash(region, paths) },
    { id: 'save-patch', label: 'Save as Patch…', ...none, run: () => savePatch(region, { spec, paths }) },
  ];
  const actions: MenuEntry[][] =
    side === 'staged'
      ? [[{ id: 'unstage', label: 'Unstage', hint: hint(region, 'stage'), ...none, run: () => moveFiles(region, side, files) }], [{ id: 'unstage-all', label: 'Unstage All', hint: hint(region, 'stage-all'), run: () => moveAll(region, 'staged') }], stashAndPatch]
      : [
          [
            { id: 'stage', label: 'Stage', hint: hint(region, 'stage'), ...none, run: () => moveFiles(region, side, files) },
            { id: 'discard', label: 'Discard Changes…', danger: true, hint: hint(region, 'discard'), ...none, run: () => void discardFiles(region, side, files) },
          ],
          [{ id: 'stage-all', label: 'Stage All', hint: hint(region, 'stage-all'), run: () => moveAll(region, 'unstaged') }],
          work.length === 0 ? [] : [ignoreMenu(region, work, folder)],
          stashAndPatch,
        ];
  return [
    ...head,
    ...actions,
    copies(place, shown),
    extras,
    [
      ...(single === null || single.status === '!' ? [] : [{ id: 'claude', label: 'Claude', items: claudeFileEntries(region, spec, single.path, single.status === '?' ? 'git does not track this file yet. Stage it first.' : undefined) }]),
      ...lfs.own,
      ...custom.own,
      ...moreMenu([
        [
          { id: 'open-editor', label: 'Open in Editor', ...(single === null ? oneFile : {}), run: () => single !== null && api.openPath(windowsPath(place.top, single.path), { editor: true }) },
          { id: 'copy-patch', label: 'Copy as Patch', ...(paths.length === 0 ? { off: 'No change to copy.' } : {}), run: () => copyPatch(region, { spec, paths }) },
        ],
        [...(side === 'unstaged' && untrack.length > 0 ? [{ id: 'untrack', label: 'Stop Tracking', run: () => api.call('untrack', { repo: page.repo ?? '', paths: untrack }) }] : []), ...(big.length > 0 ? [] : track)],
        custom.more,
      ]),
    ],
  ];
}

export function commitFileMenu(place: FileMenuPlace, spec: Spec, file: Changed, onTree: (path: string) => void): MenuEntry[][] {
  const { region, top } = place;
  const { api, page } = region;
  const repo = page.repo ?? '';
  const rev = spec.kind === 'range' ? spec.to : 'sha' in spec ? spec.sha : 'HEAD';
  const before = spec.kind === 'range' ? spec.from : spec.kind === 'commit' ? `${spec.sha}^` : null;
  const gone = file.status === 'D';
  const version = gone ? { rev: before ?? `${rev}^`, path: file.oldPath ?? file.path } : { rev, path: file.path };
  const reset = (to: string, label: string): MenuEntry => ({ id: `reset-${label}`, label, run: () => resetFiles(region, [file.path], to) });
  const resets = spec.kind === 'stash' ? [] : [reset(rev, 'State At Commit…'), ...(before === null ? [] : [reset(before, 'State Before Commit…')])];
  const save = async (): Promise<void> => {
    const to = await api.saveDialog({ defaultPath: nameOf(file.path), filters: [] });
    if (to === null) return;
    const saved = await api.call('saveFile', { repo, ...version, to });
    if (saved.error !== null) throw new Error(saved.error);
  };
  const openVersion = async (): Promise<void> => {
    const saved = await api.call('saveFile', { repo, ...version, to: null });
    if (saved.error !== null || saved.path === null) throw new Error(saved.error ?? 'The file could not be saved.');
    api.openPath(saved.path);
  };
  const paths = [file.path];
  const custom = customCommands(region, { kind: 'file', file: file.path, ...(spec.kind === 'commit' ? { sha: spec.sha } : {}) });
  return [
    opens(place, file.path, externalDiff(region, spec, file)),
    resets.length === 0 ? [] : [{ id: 'reset-file', label: 'Reset File to', items: resets }],
    views(region, file.path, rev, false, gone ? 'The file is not in this commit.' : undefined),
    [
      { id: 'show-in-tree', label: 'Show in File Tree', ...(gone ? { off: 'The file is not in this commit.' } : {}), run: () => onTree(file.path) },
      { id: 'save-as', label: 'Save as…', run: save },
    ],
    copies(place, paths),
    [
      { id: 'claude', label: 'Claude', items: claudeFileEntries(region, spec, file.path) },
      ...lfsFileMenu(region, paths).own,
      ...custom.own,
      ...moreMenu([
        [
          { id: 'open-version', label: 'Open This Version', run: openVersion },
          { id: 'open-editor', label: 'Open in Editor', run: () => api.openPath(windowsPath(top, file.path), { editor: true }) },
        ],
        [
          { id: 'save-patch', label: 'Save as Patch…', run: () => savePatch(region, { spec, paths }) },
          { id: 'copy-patch', label: 'Copy as Patch', run: () => copyPatch(region, { spec, paths }) },
        ],
        custom.more,
      ]),
    ],
  ];
}

export function treeFileMenu(place: FileMenuPlace, rev: string, path: string): MenuEntry[][] {
  const { region, top } = place;
  const { api, page } = region;
  const repo = page.repo ?? '';
  const revision = async (to: string | null): Promise<string | null> => {
    const saved = await api.call('saveFile', { repo, rev, path, to });
    if (saved.error !== null) throw new Error(saved.error);
    return saved.path;
  };
  const custom = customCommands(region, { kind: 'file', file: path, sha: rev });
  return [
    [
      {
        id: 'open',
        label: 'Open',
        hint: hint(region, 'open-item'),
        run: async () => {
          const copy = await revision(null);
          if (copy !== null) api.openPath(copy);
        },
      },
      { id: 'show-in-explorer', label: 'Show in File Explorer', run: () => api.showInExplorer(windowsPath(top, path)) },
    ],
    views(region, path, rev, false),
    [
      {
        id: 'save-as',
        label: 'Save as…',
        run: async () => {
          const to = await api.saveDialog({ defaultPath: nameOf(path), filters: [] });
          if (to !== null) await revision(to);
        },
      },
    ],
    copies(place, [path]),
    [{ id: 'open-editor', label: 'Open in Editor', run: () => api.openPath(windowsPath(top, path), { editor: true }) }],
    [...custom.own, ...custom.more],
  ];
}

export function folderMenu(place: FileMenuPlace, folder: string, rev: string | null): MenuEntry[][] {
  const { region, top } = place;
  return [
    [{ id: 'show-in-explorer', label: 'Show in File Explorer', run: () => region.api.showInExplorer(windowsPath(top, folder)) }],
    views(region, folder, rev, true),
    copies(place, [folder]),
  ];
}
