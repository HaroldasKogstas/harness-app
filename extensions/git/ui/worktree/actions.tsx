import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { MenuEntry, z } from '@harness/extension-api';
import type { Refs, WorktreePlan } from '../../shared.ts';
import type { RegionProps } from '../Page.tsx';
import { registerCommand } from '../commands.ts';
import { confirm, confirmLosses, type ConfirmPlan } from '../confirm.tsx';
import { openDialog } from '../dialog/host.tsx';
import { GitDialog } from '../dialog/GitDialog.tsx';
import { BranchPicker } from '../dialog/parts.tsx';
import { plans3 } from '../dialog/plans.ts';
import { PlaceNote } from '../remote/field.tsx';
import { useNameCheck } from '../branch/actions.tsx';
import { viewOf } from '../phone/stack.ts';

type RefsData = z.infer<typeof Refs>;
type Worktree = RefsData['worktrees'][number];
type Plan = z.infer<typeof WorktreePlan>;

const trimmed = (folder: string): string => folder.replace(/[\\/]+$/, '');
const idOf = (folder: string): string => trimmed(folder).replaceAll('/', '\\').toLowerCase();
const baseName = (folder: string): string => trimmed(folder).split(/[\\/]/).pop() ?? folder;
const parentOf = (folder: string): string => trimmed(folder).replace(/[\\/][^\\/]*$/, '');
const slug = (branch: string): string => branch.replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, '');
const quote = (text: string): string => (/[\s"]/.test(text) ? `"${text.replaceAll('"', '\\"')}"` : text);
const plural = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`;

export function defaultFolder(main: string, branch: string): string {
  const name = slug(branch);
  return `${parentOf(main)}\\${baseName(main)}${name === '' ? '' : `-${name}`}`;
}

const insideStart = (main: string): string => `${trimmed(main)}\\.claude\\worktrees\\`;

async function showRepo(region: RegionProps, folder: string): Promise<void> {
  const opened = await region.api.call('openRepo', { path: folder, activate: true });
  if ('error' in opened) region.api.notice(opened.error);
  else region.setPage({ repo: opened.repo, name: baseName(folder), view: viewOf(region, opened), commit: null, commits: [] });
}

function NewWorktreeDialog({ region, repo, initial, onClose }: { region: RegionProps; repo: string; initial: string | null; onClose(): void }) {
  const { api } = region;
  const refs = api.useData('refs', repo);
  const info = api.useData('repo', repo);
  const space = api.useSetting('branchSpaceCharacter');
  const local = (name: string): boolean => refs?.branches.some((branch) => branch.name === name) === true;
  const [kind, setKind] = useState<'new' | 'existing'>(initial === null ? 'new' : 'existing');
  const [name, setName] = useState('');
  const [from, setFrom] = useState<string | null>(null);
  const [existing, setExisting] = useState<string | null>(initial);
  const [folder, setFolder] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const folderField = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus(), [kind]);
  const busy = new Set((refs?.branches ?? []).filter((branch) => branch.head || branch.worktree !== null).map((branch) => branch.name));
  const remote = kind === 'existing' && existing !== null && !local(existing) ? (refs?.remotes.find((item) => existing.startsWith(`${item.name}/`)) ?? null) : null;
  const branch = kind === 'new' ? name.trim() : remote !== null && existing !== null ? existing.slice(remote.name.length + 1) : (existing ?? '');
  const start = kind === 'new' ? (from ?? info?.head.branch ?? info?.head.sha ?? 'HEAD') : remote !== null ? existing : null;
  const create = kind === 'new' || (remote !== null && !local(branch));
  const main = refs?.worktrees.find((item) => item.main)?.path ?? info?.path ?? repo;
  const shown = folder ?? (branch === '' ? '' : api.opensPaths() ? defaultFolder(main, branch) : `${insideStart(main)}${slug(branch)}`);
  useLayoutEffect(() => {
    if (folder === null && folderField.current !== null) folderField.current.scrollLeft = folderField.current.scrollWidth;
  }, [shown, folder]);
  const command = create ? `git worktree add -b ${branch || '<branch>'} ${quote(shown || '<folder>')} ${start ?? 'HEAD'}` : `git worktree add ${quote(shown || '<folder>')} ${branch || '<branch>'}`;
  const nameError = useNameCheck(api, repo, name.trim(), 'branch', kind !== 'new' || name.trim() === '');
  const off = nameError !== null ? nameError : branch === '' ? (kind === 'new' ? 'Type a name for the branch' : 'Pick a branch') : shown.trim() === '' ? 'Type a folder' : !create && busy.has(branch) ? `The branch ${branch} is checked out in another worktree` : null;
  return (
    <GitDialog
      api={api}
      repo={repo}
      title="New worktree"
      command={command}
      confirm="Create"
      busyText="New worktree…"
      off={off}
      onRun={async () => {
        if (idOf(shown).startsWith(idOf(insideStart(main)))) await api.call('ignore', { repo, pattern: '.claude/worktrees/', file: 'exclude', untrack: [] });
        return api.call('worktreeAdd', { repo, folder: shown.trim(), branch, create, from: create ? start : null });
      }}
      onDone={() => void showRepo(region, shown.trim())}
      onClose={onClose}
    >
      <p className="text-muted">A worktree is a second folder of this repository, with its own branch and its own changes. {api.usePhone() ? 'It opens on this page' : 'It opens as a Repo tab'}, and the New Session page lists it.</p>
      <fieldset className="flex gap-4">
        <api.Radio name="git-worktree-kind" checked={kind === 'new'} onChange={() => setKind('new')}>
          New branch
        </api.Radio>
        <api.Radio name="git-worktree-kind" checked={kind === 'existing'} onChange={() => setKind('existing')}>
          A branch that exists
        </api.Radio>
      </fieldset>
      {kind === 'new' ? (
        <>
          <label className="flex flex-col gap-1">
            <span className="text-muted">Branch name</span>
            <input ref={field} className="field h-7 font-mono" spellCheck={false} value={name} onChange={(event) => setName(event.target.value.replace(/\s/g, space))} />
            {nameError !== null && (
              <span role="alert" className="text-sm text-red">
                {nameError}
              </span>
            )}
          </label>
          <BranchPicker api={api} repo={repo} label="Start point" value={start} onChange={setFrom} kinds={['local', 'remote', 'tag']} />
        </>
      ) : (
        <BranchPicker api={api} repo={repo} label="Branch" value={existing} onChange={setExisting} exclude={[...busy]} />
      )}
      <label className="flex flex-col gap-1">
        <span className="text-muted">Folder</span>
        <span className="flex gap-2">
          <input ref={folderField} title={shown} className="field h-7 min-w-0 flex-1 font-mono text-sm" spellCheck={false} value={shown} onChange={(event) => setFolder(event.target.value)} />
          {api.opensPaths() && (
            <button
              type="button"
              className="btn btn-secondary h-7"
              onClick={() =>
                void api.pickFolder(shown).then((picked) => {
                  if (picked !== null) setFolder(`${trimmed(picked)}\\${baseName(shown) || slug(branch)}`);
                })
              }
            >
              Browse…
            </button>
          )}
        </span>
        <PlaceNote api={api} />
      </label>
    </GitDialog>
  );
}

export function openNewWorktree(region: RegionProps, branch?: string | null): void {
  const repo = region.page.repo;
  if (repo === null) return;
  openDialog((close) => <NewWorktreeDialog region={region} repo={repo} initial={branch ?? null} onClose={close} />);
}

const forgetWords = { title: 'Forget the worktree?', confirm: 'Forget' };

const shownLinks = 5;

export function removePlan(folder: string, branch: string | null, plan: Plan, gone = false): ConfirmPlan {
  const notes = [
    gone ? 'The folder is gone. git then forgets this worktree.' : plan.changed > 0 ? `It has ${plural(plan.changed, 'changed file')}${plan.untracked > 0 ? `, ${plan.untracked} of them untracked` : ''}. They are lost.` : 'It has no uncommitted changes.',
    plan.lost > 0 ? `${plural(plan.lost, 'commit')} of its detached HEAD ${plan.lost === 1 ? 'is' : 'are'} on no branch. ${plan.lost === 1 ? 'It is' : 'They are'} lost.` : null,
    plan.locked !== null ? `The worktree is locked${plan.locked === '' ? '' : `: ${plan.locked}`}.` : null,
    plan.made !== null ? `The Harness made this worktree for the Session ${plan.made}.` : null,
    plan.repos.length === 0 ? null : plan.repos.length === 1 ? 'The repository inside the folder goes too, with its commits.' : `The ${plan.repos.length} repositories inside the folder go too, with their commits.`,
    gone ? null : 'Ignored files in the folder, such as build output, go too.',
    plan.links.length === 0 ? null : plan.links.length === 1 ? 'The link goes, and the folder behind it stays.' : `The ${plan.links.length} links go, and the folders behind them stay.`,
    branch !== null ? `The branch ${branch} stays.` : null,
  ];
  const work = (inner: Plan['repos'][number]): string => [inner.submodule ? 'submodule' : 'repository', ...(inner.changed === 0 ? [] : [plural(inner.changed, 'changed file')]), ...(inner.commits === 0 ? [] : [`${plural(inner.commits, 'commit')} on no remote`])].join(', ');
  return {
    title: 'Remove the worktree?',
    confirm: 'Remove',
    ...(gone ? forgetWords : {}),
    items: [
      { text: folder, detail: branch ?? 'detached HEAD' },
      ...plan.repos.map((inner) => ({ text: inner.path, detail: work(inner) })),
      ...plan.links.slice(0, shownLinks).map((link) => ({ text: link.target === null ? link.path : `${link.path} → ${link.target}`, detail: 'link' })),
      ...(plan.links.length > shownLinks ? [{ text: `and ${plan.links.length - shownLinks} more links` }] : []),
      ...plan.files.map((file) => ({ text: file.path, detail: file.untracked ? 'untracked' : 'changed' })),
      ...(plan.changed > plan.files.length ? [{ text: `and ${plan.changed - plan.files.length} more files` }] : []),
    ],
    note: notes.filter((note) => note !== null).join(' '),
    sessions: plan.sessions,
  };
}

export async function removeWorktree(region: RegionProps, folder: string, branch: string | null = null, main: string | null = null, gone = false): Promise<boolean> {
  const { api, page } = region;
  const repo = page.repo;
  if (repo === null) return false;
  const plan = await confirmLosses({
    loading: { title: 'Remove the worktree?', wait: `Reading the changes of ${baseName(folder)}…`, confirm: 'Remove', ...(gone ? forgetWords : {}) },
    load: async () => {
      const found = await api.call('worktreePlan', { repo, path: folder });
      if (found.worktrees.length > 0) throw new Error(`This worktree holds another worktree in its folder: ${found.worktrees.join(', ')}. Remove or move that one first.`);
      return found;
    },
    lost: ({ files, changed }) => ({ files, total: changed }),
    plan: (found) => removePlan(folder, branch, found, gone),
  });
  if (plan === null) return false;
  const { operation, gone: removed } = await api.call('worktreeRemove', { repo, path: folder, force: plan.changed > 0 || plan.locked !== null || plan.repos.some((inner) => inner.submodule) });
  if (removed && idOf(folder) === idOf(repo) && main !== null) await showRepo(region, main);
  return operation.state === 'done';
}

async function pruneWorktrees(region: RegionProps, missing: readonly Worktree[]): Promise<void> {
  const { api, page } = region;
  const repo = page.repo;
  if (repo === null) return;
  try {
    const plans = await Promise.all(missing.map((worktree) => api.call('worktreePlan', { repo, path: worktree.path })));
    if (!(await confirm(plans3.pruneWorktrees(missing.map((worktree, at) => ({ path: worktree.path, branch: worktree.branch, lost: plans[at]?.lost ?? 0 })))))) return;
    await api.call('worktreePrune', { repo });
  } catch (error) {
    api.notice(error instanceof Error ? error.message : String(error));
  }
}

function LockDialog({ region, repo, folder, onClose }: { region: RegionProps; repo: string; folder: string; onClose(): void }) {
  const { api } = region;
  const [reason, setReason] = useState('');
  return (
    <GitDialog api={api} repo={repo} title="Lock the worktree" command={`git worktree lock${reason.trim() === '' ? '' : ` --reason ${quote(reason.trim())}`} ${quote(folder)}`} confirm="Lock" busyText="Lock worktree…" onRun={() => api.call('worktreeLock', { repo, path: folder, reason: reason.trim() === '' ? null : reason.trim() })} onClose={onClose}>
      <p className="font-mono text-sm [overflow-wrap:anywhere]">{folder}</p>
      <p className="text-muted">git then does not prune, move, or remove this worktree, also when its folder is gone, for example on a drive that is not connected. Unlock it to change it again.</p>
      <label className="flex flex-col gap-1">
        <span className="text-muted">Reason (optional)</span>
        <input autoFocus className="field h-7" value={reason} onChange={(event) => setReason(event.target.value)} />
      </label>
    </GitDialog>
  );
}

function MoveDialog({ region, repo, folder, onClose }: { region: RegionProps; repo: string; folder: string; onClose(): void }) {
  const { api } = region;
  const [to, setTo] = useState(folder);
  const [made, setMade] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api.call('worktreePlan', { repo, path: folder }).then(
      (plan) => live && setMade(plan.made),
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);
  const target = to.trim();
  const off = target === '' ? 'Type the new folder' : idOf(target) === idOf(folder) ? 'Type a new folder' : null;
  const here = idOf(folder) === idOf(repo);
  return (
    <GitDialog
      api={api}
      repo={repo}
      title="Move the worktree"
      command={`git worktree move ${quote(folder)} ${quote(target || '<folder>')}`}
      confirm="Move"
      busyText="Move worktree…"
      off={off}
      sessions
      wide
      onRun={() => api.call('worktreeMove', { repo, path: folder, to: target })}
      onDone={() => {
        if (here) void showRepo(region, target);
      }}
      onClose={onClose}
    >
      <p className="font-mono text-sm [overflow-wrap:anywhere]">{folder}</p>
      <p className="text-muted">git moves the folder and keeps the link to the repository. The new folder must not exist.</p>
      {made !== null && <p className="text-acc2">The Harness made this worktree for the Session {made}. That Session keeps the old folder.</p>}
      <label className="flex flex-col gap-1">
        <span className="text-muted">New folder</span>
        <span className="flex gap-2">
          <input autoFocus className="field h-7 flex-1 font-mono" spellCheck={false} value={to} onChange={(event) => setTo(event.target.value)} />
          {api.opensPaths() && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() =>
                void api.pickFolder(to).then((picked) => {
                  if (picked !== null) setTo(`${trimmed(picked)}\\${baseName(folder)}`);
                })
              }
            >
              Browse…
            </button>
          )}
        </span>
        <PlaceNote api={api} />
      </label>
    </GitDialog>
  );
}

export function worktreeMenu(region: RegionProps, worktree: Worktree, here: boolean, main: string | null): MenuEntry[][] {
  const { api, page } = region;
  const repo = page.repo;
  if (repo === null) return [];
  const locked = worktree.locked != null;
  const show = (render: (close: () => void) => ReactNode) => () => void openDialog(render);
  const unlock = async (): Promise<void> => {
    await api.call('worktreeUnlock', { repo, path: worktree.path });
  };
  return [
    [
      locked
        ? { id: 'unlock', label: 'Unlock', run: unlock }
        : { id: 'lock', label: 'Lock…', ...(worktree.main ? { off: 'git does not lock the main worktree' } : {}), run: show((close) => <LockDialog region={region} repo={repo} folder={worktree.path} onClose={close} />) },
      {
        id: 'move',
        label: 'Move…',
        ...(worktree.main ? { off: 'git does not move the main worktree' } : locked ? { off: 'Unlock it first' } : worktree.missing ? { off: 'The folder is gone' } : {}),
        run: show((close) => <MoveDialog region={region} repo={repo} folder={worktree.path} onClose={close} />),
      },
    ],
    [
      {
        id: 'remove',
        label: worktree.missing ? 'Forget the Worktree…' : 'Remove…',
        ...(worktree.main ? { off: 'The main worktree cannot be removed' } : here && main === null ? { off: 'Open the main worktree to remove this one' } : {}),
        run: () => void removeWorktree(region, worktree.path, worktree.branch, main, worktree.missing).catch((error: unknown) => api.notice(error instanceof Error ? error.message : String(error))),
      },
    ],
  ];
}

export function worktreesMenu(region: RegionProps, refs: RefsData): MenuEntry[][] {
  const { api, page } = region;
  const repo = page.repo;
  if (repo === null) return [];
  const missing = refs.worktrees.filter((worktree) => worktree.missing && worktree.locked == null);
  const gone = missing.length;
  return [
    [
      { id: 'new-worktree', label: 'New Worktree…', run: () => openNewWorktree(region) },
      {
        id: 'prune',
        label: gone > 0 ? `Prune Worktrees (${gone})` : 'Prune Worktrees',
        ...(gone === 0 ? { off: 'No worktree folder is gone' } : {}),
        run: () => pruneWorktrees(region, missing),
      },
    ],
  ];
}

export function useWorktreeCommands(region: RegionProps): void {
  const latest = useRef(region);
  latest.current = region;
  useEffect(() => registerCommand('new-worktree', { when: () => latest.current.page.repo !== null, run: () => openNewWorktree(latest.current) }), []);
}
