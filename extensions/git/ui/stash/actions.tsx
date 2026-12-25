import { useState, type KeyboardEvent } from 'react';
import type { MenuEntry } from '@harness/extension-api';
import type { GitUi, RegionProps } from '../Page.tsx';
import type { Stash } from '../sidebar/rows.ts';
import { confirm, plans } from '../confirm.tsx';
import { openDialog } from '../dialog/host.tsx';
import { GitDialog } from '../dialog/GitDialog.tsx';
import { endAtConflict, useMemoryChoice, useSettingChoice } from '../dialog/parts.tsx';
import { offerUndo } from '../dialog/undo.ts';
import { openBranchFromStash } from '../branch/actions.tsx';
import { savePatch } from '../patch/actions.tsx';

const known = new Map<string, readonly Stash[]>();

export function rememberStashes(repo: string, stashes: readonly Stash[]): void {
  known.set(repo, stashes);
}

const quote = (text: string): string => (/^[\w./@{}:-]+$/.test(text) ? text : `"${text.replaceAll('"', '\\"')}"`);

function useStash(api: GitUi, repo: string, sha: string): Stash | undefined {
  return api.useData('refs', repo)?.stashes.find((stash) => stash.sha === sha);
}

function SaveStashDialog({ api, repo, paths, snapshot, close }: { api: GitUi; repo: string; paths: readonly string[] | null; snapshot: boolean; close(): void }) {
  const [message, setMessage] = useState('');
  const [untracked, setUntracked] = useSettingChoice(api, 'stashStageNewFiles');
  const [keepIndex, setKeepIndex] = useMemoryChoice(api, 'stashKeepIndex', false);
  const counts = api.useData('repo', repo)?.counts;
  const empty = counts != null && counts.staged + counts.unstaged + counts.untracked + counts.conflicted === 0;
  const onlyNew = paths === null && !untracked && counts != null && counts.untracked > 0 && counts.staged + counts.unstaged + counts.conflicted === 0;
  const fileArgs = paths === null ? '' : ` -- ${paths.slice(0, 3).map(quote).join(' ')}${paths.length > 3 ? ' ...' : ''}`;
  const command =
    snapshot && !untracked && paths === null
      ? `git stash create${message === '' ? '' : ` ${quote(message)}`} && git stash store`
      : `git stash push${message === '' ? '' : ` -m ${quote(message)}`}${untracked ? ' --include-untracked' : ''}${keepIndex && !snapshot ? ' --keep-index' : ''}${fileArgs}${snapshot ? ' && git stash apply --index' : ''}`;
  const confirmText = snapshot ? 'Save snapshot' : 'Save stash';
  return (
    <GitDialog
      api={api}
      repo={repo}
      title={snapshot ? 'Save snapshot' : paths === null ? 'Save stash' : 'Stash these files'}
      command={command}
      confirm={confirmText}
      off={empty ? 'There are no local changes to stash.' : onlyNew ? 'Only new files are there. Turn on "Stage new files".' : null}
      onRun={async () => {
        const answer = await api.call('stashSave', { repo, message: message.trim(), untracked, keepIndex: keepIndex && !snapshot, paths: paths === null ? null : [...paths], snapshot });
        if (/^No local changes to save/m.test(answer.operation.output)) api.notice('git found nothing to stash. It does not stash the changes inside a submodule.');
        return answer;
      }}
      onClose={close}
    >
      <label className="flex flex-col gap-1">
        <span className="text-muted">Message</span>
        <input autoFocus className="field h-8 px-2" placeholder="Optional" value={message} onChange={(event) => setMessage(event.target.value)} />
      </label>
      {paths !== null && (
        <div className="flex flex-col gap-1">
          <span className="text-muted">{paths.length === 1 ? '1 file' : `${paths.length} files`}</span>
          <ul className="max-h-32 overflow-y-auto rounded-[3px] border border-line px-2 py-1">
            {paths.slice(0, 200).map((file) => (
              <li key={file} className="truncate font-mono text-sm">
                {file}
              </li>
            ))}
          </ul>
        </div>
      )}
      <api.Checkbox checked={untracked} onChange={setUntracked}>
        Stage new files
      </api.Checkbox>
      {!snapshot && (
        <api.Checkbox checked={keepIndex} onChange={setKeepIndex}>
          Keep the staged files in the working tree
        </api.Checkbox>
      )}
      {onlyNew && <p className="text-acc2">Only new files are there. Without "Stage new files", git has nothing to stash.</p>}
      {snapshot && <p className="text-muted">The changes stay in the working tree.</p>}
    </GitDialog>
  );
}

function ApplyStashDialog({ region, repo, sha, close }: { region: RegionProps; repo: string; sha: string; close(): void }) {
  const { api } = region;
  const stash = useStash(api, repo, sha);
  const [drop, setDrop] = useSettingChoice(api, 'applyStashDelete');
  const name = stash === undefined ? sha.slice(0, 7) : `stash@{${stash.index}}`;
  return (
    <GitDialog
      api={api}
      repo={repo}
      title="Apply stash"
      command={`git stash apply --index ${sha.slice(0, 7)}${drop ? ` && git stash drop ${name}` : ''}`}
      confirm="Apply"
      off={stash === undefined ? 'The stash is gone.' : null}
      onRun={() => endAtConflict(api.call('stashApply', { repo, sha, drop }))}
      onDone={() => showChanges(region)}
      onClose={close}
    >
      <p className="truncate font-mono text-sm" title={stash?.message}>
        {stash?.message ?? sha}
      </p>
      <api.Checkbox checked={drop} onChange={setDrop}>
        Delete the stash after the apply
      </api.Checkbox>
      <p className="text-muted">The apply tries to bring the staged state back. After a conflict, the stash stays.</p>
    </GitDialog>
  );
}

function RenameStashDialog({ api, repo, sha, close }: { api: GitUi; repo: string; sha: string; close(): void }) {
  const stash = useStash(api, repo, sha);
  const [message, setMessage] = useState<string | null>(null);
  const shown = message ?? stash?.message ?? '';
  const text = shown.trim();
  return (
    <GitDialog
      api={api}
      repo={repo}
      title="Rename stash"
      command={`git stash store -m ${quote(text)} ${sha.slice(0, 7)}`}
      confirm="Rename"
      off={stash === undefined ? 'The stash is gone.' : text === '' ? 'Type a message.' : text === stash.message ? 'The message is the same.' : null}
      onRun={() => api.call('stashRename', { repo, sha, message: text })}
      onClose={close}
    >
      <label className="flex flex-col gap-1">
        <span className="text-muted">Message</span>
        <input autoFocus className="field h-8 px-2" value={shown} onChange={(event) => setMessage(event.target.value)} onFocus={(event) => event.currentTarget.select()} />
      </label>
    </GitDialog>
  );
}

export function openSaveStash(region: RegionProps, paths: readonly string[] | null, snapshot = false): void {
  const repo = region.page.repo;
  if (repo === null) return;
  openDialog((close) => <SaveStashDialog api={region.api} repo={repo} paths={paths} snapshot={snapshot} close={close} />);
}

const showChanges = ({ phone, setPage }: RegionProps): void => {
  if (phone) setPage({ view: 'changes' });
};

export function applyStash(region: RegionProps, sha: string): void {
  const repo = region.page.repo;
  if (repo === null) return;
  openDialog((close) => <ApplyStashDialog region={region} repo={repo} sha={sha} close={close} />);
}

export async function applyStashNow(region: RegionProps, sha: string, drop: boolean): Promise<void> {
  const repo = region.page.repo;
  if (repo === null) return;
  const { operation } = await region.api.call('stashApply', { repo, sha, drop });
  if (operation.state === 'done' || operation.failure === 'conflict') showChanges(region);
}

export function renameStash(region: RegionProps, sha: string): void {
  const repo = region.page.repo;
  if (repo === null) return;
  openDialog((close) => <RenameStashDialog api={region.api} repo={repo} sha={sha} close={close} />);
}

export async function dropStashes(region: RegionProps, shas: readonly string[]): Promise<void> {
  const { api, page } = region;
  const repo = page.repo;
  if (repo === null || shas.length === 0) return;
  const list = known.get(repo) ?? [];
  try {
    const items = await Promise.all(
      shas.map(async (sha) => {
        const { total } = await api.call('changedFiles', { repo, spec: { kind: 'stash', sha }, from: 0, count: 1 });
        return { message: list.find((stash) => stash.sha === sha)?.message ?? sha.slice(0, 7), files: total };
      }),
    );
    if (!(await confirm(plans.dropStashes(items)))) return;
    offerUndo(api, repo, items.length === 1 ? `Deleted the stash "${items[0]?.message ?? ''}".` : `Deleted ${items.length} stashes.`, await api.call('stashDrop', { repo, shas: [...shas] }));
  } catch (error) {
    api.notice(error instanceof Error ? error.message : String(error));
  }
}

export function stashMenu(region: RegionProps, sha: string): MenuEntry[][] {
  return [
    [
      { id: 'stash-apply', label: 'Apply…', run: () => applyStash(region, sha) },
      { id: 'stash-rename', label: 'Rename…', hint: `${region.api.name}.rename`, run: () => renameStash(region, sha) },
      { id: 'stash-patch', label: 'Save as Patch…', run: () => savePatch(region, { spec: { kind: 'stash', sha }, paths: null }) },
    ],
    [{ id: 'stash-delete', label: 'Delete…', danger: true, hint: `${region.api.name}.delete`, run: () => void dropStashes(region, [sha]) }],
    [
      { id: 'stash-pop', label: 'Apply and Delete the Stash', run: () => applyStashNow(region, sha, true) },
      { id: 'stash-branch', label: 'New Branch from This Stash…', run: () => openBranchFromStash(region, sha) },
    ],
  ];
}
