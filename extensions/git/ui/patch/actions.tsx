import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { z } from '@harness/extension-api';
import type { DiffSpec, PatchCheck } from '../../shared.ts';
import type { RegionProps } from '../Page.tsx';
import { registerCommand } from '../commands.ts';
import { confirm, type ConfirmPlan } from '../confirm.tsx';
import { openDialog } from '../dialog/host.tsx';
import { GitDialog } from '../dialog/GitDialog.tsx';
import { useMemoryChoice } from '../dialog/parts.tsx';
import { waitTexts } from '../dialog/texts.ts';
import { openFolder } from '../OpenPage.tsx';

type Spec = z.infer<typeof DiffSpec>;
type Check = z.infer<typeof PatchCheck>;
type Mode = 'worktree' | 'index' | 'am';

export type PatchSource = { spec: Spec; paths: string[] | null } | { shas: string[] };
export type PatchFrom = { text: string } | { file: string };

const patchFilters = [
  { name: 'Patch files', extensions: ['patch', 'diff'] },
  { name: 'All files', extensions: ['*'] },
];

const short = (sha: string): string => (/^[0-9a-f]{40,64}$/.test(sha) ? sha.slice(0, 7) : sha);
const nameOf = (file: string): string => file.split(/[\\/]/).pop() ?? file;
const folderOf = (file: string): string => file.replace(/[\\/][^\\/]*$/, '');
const plural = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`;

export function isPatch(text: string): boolean {
  return /^diff --git /m.test(text) || /^--- \S.*\r?\n\+\+\+ \S/m.test(text) || /^From [0-9a-f]{40} /m.test(text);
}

let patchFolder: string | null = null;

export function fileNameOf(source: PatchSource): string {
  if ('shas' in source) return `${source.shas.length === 1 ? short(source.shas[0] ?? '') : `${short(source.shas[0] ?? '')}-${short(source.shas.at(-1) ?? '')}`}.patch`;
  const { spec, paths } = source;
  const named = paths?.length === 1 ? nameOf(paths[0] ?? '') : null;
  if (spec.kind === 'stash') return `stash-${short(spec.sha)}${named === null ? '' : `-${named}`}.patch`;
  if (spec.kind === 'commit') return `${short(spec.sha)}${named === null ? '' : `-${named}`}.patch`;
  return `${named ?? 'changes'}.patch`;
}

export async function savePatch(region: RegionProps, source: PatchSource): Promise<void> {
  const { api, page } = region;
  if (page.repo === null) return;
  const name = fileNameOf(source);
  const to = await api.saveDialog({ defaultPath: patchFolder === null ? name : `${patchFolder}\\${name}`, filters: patchFilters });
  if (to === null) return;
  const saved = await api.call('patchSave', { repo: page.repo, ...source, to });
  if (saved.error !== null) throw new Error(saved.error);
  patchFolder = folderOf(to);
  void api.call('setDialogMemory', { patchFolder });
}

export async function copyPatch(region: RegionProps, source: PatchSource): Promise<void> {
  const { api, page } = region;
  if (page.repo === null) return;
  const { text } = await api.call('patchText', { repo: page.repo, ...source });
  api.copy(text);
}

export function openApplyPatch(region: RegionProps, from?: PatchFrom | null): void {
  const { api, page } = region;
  const repo = page.repo;
  if (repo === null) return;
  const show = (source: PatchFrom): void => void openDialog((close) => <ApplyPatchDialog region={region} repo={repo} source={source} onClose={close} />);
  if (from != null) {
    show(from);
    return;
  }
  void api.openDialog({ filters: patchFilters }).then((file) => {
    if (file !== null) show({ file });
  });
}

const modes: ReadonlyArray<[Mode, string]> = [
  ['worktree', 'Apply to the working tree'],
  ['index', 'Apply and stage'],
  ['am', 'Apply as commits (git am)'],
];

function ApplyPatchDialog({ region, repo, source, onClose }: { region: RegionProps; repo: string; source: PatchFrom; onClose(): void }) {
  const { api } = region;
  const [check, setCheck] = useState<Check | null>(null);
  const [saved, setMode] = useMemoryChoice<Mode>(api, 'applyPatchMode', 'worktree');
  useEffect(() => {
    let live = true;
    api.call('patchCheck', { repo, ...source }).then(
      (answer) => live && setCheck(answer),
      (error: unknown) => live && setCheck({ files: [], applies: false, commits: 0, error: error instanceof Error ? error.message : String(error) }),
    );
    return () => {
      live = false;
    };
  }, []);
  const mode: Mode = saved === 'am' && check !== null && check.commits === 0 ? 'worktree' : saved;
  const target = 'file' in source ? source.file : '<the patch>';
  const command = mode === 'am' ? `git am --3way --keep-cr ${target}` : `git apply${mode === 'index' ? ' --index' : ''} --whitespace=nowarn ${target}`;
  const off = check === null ? waitTexts.patch : check.files.length === 0 ? (check.error ?? 'The patch has no changes.') : null;
  return (
    <GitDialog api={api} repo={repo} title={'file' in source ? `Apply patch: ${nameOf(source.file)}` : 'Apply the patch of the clipboard'} command={command} confirm="Apply" busyText="Apply patch…" off={off} wide onRun={() => api.call('patchApply', { repo, ...source, mode })} onClose={onClose}>
      {check === null ? (
        <api.Wait text={waitTexts.patch} delay={0} />
      ) : (
        <>
          {check.files.length > 0 && (
            <ul data-testid="patch-files" className="flex max-h-56 flex-col gap-0.5 overflow-y-auto rounded-[3px] border border-line p-1.5">
              {check.files.map((file) => (
                <li key={file.path} className="flex justify-between gap-3">
                  <span className="truncate font-mono text-[12px]">{file.path}</span>
                  <span className="flex-none font-mono text-[11px]">
                    <span className="text-green">+{file.added}</span> <span className="text-red">−{file.removed}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {check.files.length > 0 &&
            (check.applies ? (
              <p data-testid="patch-state" className="text-green">
                The patch applies with no conflict.
              </p>
            ) : (
              <p data-testid="patch-state" className="whitespace-pre-wrap text-red">
                {`The patch does not apply cleanly.${check.error === null ? '' : `\n${check.error.split('\n').slice(0, 4).join('\n')}`}`}
              </p>
            ))}
          {check.files.length === 0 && <p className="text-red">{check.error ?? 'The patch has no changes.'}</p>}
          {check.commits > 0 && <p className="text-muted">The patch has {plural(check.commits, 'commit')} with their messages.</p>}
          <fieldset className="flex flex-col gap-1">
            <legend className="pb-1 text-muted">Apply</legend>
            {modes.map(([value, label]) => (
              <api.Radio key={value} name="git-patch-mode" checked={mode === value} disabled={value === 'am' && check.commits === 0} onChange={() => setMode(value)}>
                {label}
              </api.Radio>
            ))}
          </fieldset>
        </>
      )}
    </GitDialog>
  );
}

function resetPlan(paths: readonly string[], rev: string): ConfirmPlan {
  return {
    title: paths.length === 1 ? `Reset ${nameOf(paths[0] ?? '')} to ${short(rev)}?` : `Reset ${paths.length} files to ${short(rev)}?`,
    items: paths.map((file) => ({ text: file })),
    note: 'The working tree gets the content of the file at that commit. The changes of these files in the working tree are lost. Staged changes stay.',
    confirm: 'Reset',
  };
}

export async function resetFiles(region: RegionProps, paths: readonly string[], rev: string): Promise<void> {
  const { api, page } = region;
  if (page.repo === null || paths.length === 0) return;
  if (!(await confirm(resetPlan(paths, rev)))) return;
  await api.call('fileReset', { repo: page.repo, paths: [...paths], rev });
}

type Compared = { repo: string; sha: string } | null;
let compared: Compared = null;
const comparedListeners = new Set<() => void>();
const setCompared = (next: Compared): void => {
  compared = next;
  for (const listener of comparedListeners) listener();
};

export function comparedSha(repo: string | null, commit: string | null): string | null {
  return compared !== null && compared.repo === repo && compared.sha === commit ? compared.sha : null;
}

export function useCompared(): Compared {
  return useSyncExternalStore(
    (listener) => {
      comparedListeners.add(listener);
      return () => comparedListeners.delete(listener);
    },
    () => compared,
  );
}

export function stopCompare(): void {
  setCompared(null);
}

export function compareToLocal(region: RegionProps, sha: string): void {
  if (region.page.repo === null) return;
  setCompared({ repo: region.page.repo, sha });
  region.setPage({ view: 'commits', commit: sha, commits: [] });
}

const inField = (): boolean => {
  const element = document.activeElement;
  return element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || (element instanceof HTMLElement && element.isContentEditable);
};

export function usePatchWays(region: RegionProps, shell: { current: HTMLElement | null }): void {
  const memory = region.api.useData('dialogMemory');
  if (patchFolder === null && memory?.patchFolder != null) patchFolder = memory.patchFolder;
  const latest = useRef(region);
  latest.current = region;
  useEffect(() => {
    const open = (): boolean => latest.current.page.repo !== null && document.querySelector('[role="dialog"]') === null;
    const offs = [
      registerCommand('apply-patch', { when: () => latest.current.page.repo !== null, run: () => openApplyPatch(latest.current) }),
      registerCommand('paste-patch', {
        when: () => open() && !inField(),
        run: async () => {
          const text = await navigator.clipboard.readText().catch(() => '');
          if (isPatch(text)) openApplyPatch(latest.current, { text });
        },
      }),
    ];
    const element = shell.current;
    const free = (): boolean => document.querySelector('[role="dialog"]') === null;
    const onOver = (event: DragEvent): void => {
      if (!free() || !(event.dataTransfer?.types.includes('Files') ?? false)) return;
      event.preventDefault();
      if (event.dataTransfer !== null) event.dataTransfer.dropEffect = 'copy';
    };
    const onDrop = (event: DragEvent): void => {
      const file = event.dataTransfer?.files[0];
      const folder = event.dataTransfer?.items[0]?.webkitGetAsEntry()?.isDirectory === true && file !== undefined ? latest.current.api.pathOf(file) : null;
      if (folder !== null && free()) {
        event.preventDefault();
        void openFolder(latest.current.api, folder, 'commits');
        return;
      }
      if (!open() || file === undefined || !/\.(patch|diff)$/i.test(file.name)) return;
      event.preventDefault();
      const full = latest.current.api.pathOf(file);
      void file.text().then((text) => {
        if (isPatch(text)) openApplyPatch(latest.current, full === null ? { text } : { file: full });
        else latest.current.api.notice(`${file.name} is not a patch.`);
      });
    };
    element?.addEventListener('dragover', onOver);
    element?.addEventListener('drop', onDrop);
    return () => {
      for (const off of offs) off();
      element?.removeEventListener('dragover', onOver);
      element?.removeEventListener('drop', onDrop);
    };
  }, []);
}
