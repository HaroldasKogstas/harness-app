import { useEffect, useRef, useState, type DragEvent, type HTMLAttributes } from 'react';
import type { MenuEntry, z } from '@harness/extension-api';
import type { LogRow } from '../../shared.ts';
import type { GitUi, RegionProps } from '../Page.tsx';
import { registerCommand } from '../commands.ts';
import { confirm, plans } from '../confirm.tsx';
import { GitDialog } from '../dialog/GitDialog.tsx';
import { openDialog } from '../dialog/host.tsx';
import { plans4 } from '../dialog/plans.ts';
import { waitTexts } from '../dialog/texts.ts';
import { leaveDrop, markDrop } from '../drop-mark.ts';
import { errorText } from '../FileList.tsx';
import { changeOf, fullMessage, moveRows, planRows, problemOf, setAction, stepsOf, type PlanRow } from './plan.ts';
import { RebaseDialog, remoteOf, shortDate } from './RebaseDialog.tsx';

export type QuickRebase = 'reword' | 'edit' | 'squash' | 'fixup' | 'drop';

type Plan = { rows: PlanRow[]; onto: string | null; merges: number };

type Now = { repo: string | null; branch: string | null; head: string | null; remote: string; staged: number; changes: number; ahead: number; upstream: boolean; backup: boolean; updateRefs: boolean; autostash: boolean };

let now: Now = { repo: null, branch: null, head: null, remote: 'the remote', staged: 0, changes: 0, ahead: 0, upstream: false, backup: false, updateRefs: false, autostash: false };

const repoOf = (region: RegionProps): string => {
  if (region.page.repo === null) throw new Error('Open a Repo first.');
  return region.page.repo;
};

const expectNow = (): { head?: string } => (now.head === null ? {} : { head: now.head });

export function openInteractiveRebase(region: RegionProps, from: string | null, branch: string | null = null): void {
  const repo = region.page.repo;
  if (repo === null) return;
  openDialog((close) => <RebaseDialog api={region.api} repo={repo} from={from} branch={branch} onClose={close} />);
}

async function planOf(region: RegionProps, shas: readonly string[], depth: '^' | '~2'): Promise<Plan> {
  const repo = repoOf(region);
  let base = shas[0];
  for (let tries = 0; base !== undefined && tries <= shas.length; tries++) {
    const plan = await region.api.call('rebasePlan', { repo, from: `${base}${depth}`, branch: null });
    const missing = shas.filter((sha) => !plan.rows.some((row) => row.sha === sha));
    if (missing.length === 0) {
      if (plan.merges > 0) throw new Error('Merge commits come after this commit. Use "Rebase to here interactively", which leaves them out.');
      return { rows: planRows(plan.rows), onto: plan.onto, merges: plan.merges };
    }
    if (missing[0] === base) break;
    base = missing[0];
  }
  throw new Error('The commit is not on the current branch, or it is a merge commit.');
}

async function runPlan(region: RegionProps, plan: Plan, rows: PlanRow[], label: string): Promise<void> {
  const problem = problemOf(rows);
  if (problem !== null) throw new Error(problem);
  const change = changeOf(rows, plan.rows);
  if (change.from === null) return;
  if (change.pushed.length > 0 && !(await confirm(plans.rewritePushed(now.remote, change.pushed, label)))) return;
  await region.api.call('rebaseRun', {
    repo: repoOf(region),
    onto: plan.onto,
    branch: null,
    rows: stepsOf(rows),
    backup: now.backup,
    updateRefs: now.updateRefs,
    autosquash: false,
    autostash: now.changes > 0 && now.autostash,
    expect: expectNow(),
  });
}

export async function quickRebase(region: RegionProps, kind: QuickRebase, shas: readonly string[]): Promise<void> {
  if (shas.length === 0) return;
  if (kind === 'reword') {
    const plan = await planOf(region, shas.slice(0, 1), '^');
    const row = plan.rows.find((item) => item.sha === shas[0]);
    if (row === undefined) return;
    const repo = repoOf(region);
    openDialog((close) => <RewordDialog region={region} repo={repo} plan={plan} row={row} onClose={close} />);
    return;
  }
  const plan = await planOf(region, shas, kind === 'drop' || kind === 'edit' ? '^' : '~2');
  const labels = { edit: 'Edit', squash: 'Squash', fixup: 'Fixup', drop: 'Drop' } as const;
  const dropped = plan.rows.filter((row) => shas.includes(row.sha));
  if (kind === 'drop' && !dropped.some((row) => row.pushed) && !(await confirm(plans4.dropCommits(dropped)))) return;
  await runPlan(region, plan, setAction(plan.rows, new Set(shas), kind), labels[kind]);
}

export async function moveCommit(region: RegionProps, sha: string, onto: string, kind: 'move' | 'squash'): Promise<void> {
  if (sha === onto) return;
  const plan = await planOf(region, [sha, onto], '^');
  const target = plan.rows.findIndex((row) => row.sha === onto);
  const moved = moveRows(plan.rows, new Set([sha]), target + 1);
  await runPlan(region, plan, kind === 'squash' ? setAction(moved, new Set([sha]), 'squash') : moved, kind === 'squash' ? 'Squash' : 'Move');
}

function RewordDialog({ region, repo, plan, row, onClose }: { region: RegionProps; repo: string; plan: Plan; row: PlanRow; onClose(): void }) {
  const { api } = region;
  const [subject, setSubject] = useState(row.subject);
  const [description, setDescription] = useState(row.body);
  const message = description.trim() === '' ? subject.trim() : `${subject.trim()}\n\n${description.trimEnd()}`;
  const rows = plan.rows.map((item) => (item.sha === row.sha ? { ...item, action: 'reword' as const, message } : item));
  const change = changeOf(rows, plan.rows);
  return (
    <GitDialog
      api={api}
      repo={repo}
      title="Edit the message"
      command={`git rebase --interactive ${plan.onto === null ? '--root' : plan.onto.slice(0, 7)}  # reword ${row.sha.slice(0, 7)}`}
      confirm="Save the message"
      busyText="Interactive rebase…"
      off={subject.trim() === '' ? 'Write a subject.' : message === fullMessage(row) ? 'The message is the same.' : null}
      sessions
      onRun={async () => {
        if (change.pushed.length > 0 && !(await confirm(plans.rewritePushed(now.remote, change.pushed, 'Save the message')))) throw new Error('The message did not change.');
        return api.call('rebaseRun', { repo, onto: plan.onto, branch: null, rows: stepsOf(rows), backup: now.backup, updateRefs: now.updateRefs, autosquash: false, autostash: now.changes > 0 && now.autostash, expect: expectNow() });
      }}
      onClose={onClose}
    >
      <input aria-label="Subject" className="field h-8" value={subject} onChange={(event) => setSubject(event.target.value)} autoFocus spellCheck />
      <textarea aria-label="Description" className="field h-36 resize-y font-mono text-sm" value={description} onChange={(event) => setDescription(event.target.value)} spellCheck />
      {change.from !== null && <p className="text-muted">{changeText(change.rewritten)}</p>}
      {change.pushed.length > 0 && <p className="text-acc2">{change.pushed.length === 1 ? '1 of these commits is' : `${change.pushed.length} of these commits are`} on {now.remote}. The branch then needs a force push.</p>}
    </GitDialog>
  );
}

const changeText = (count: number): string => `${count === 1 ? '1 commit gets' : `${count} commits get`} a new ID.`;

type Candidate = { sha: string; subject: string; author: string; time: number };

function FixupDialog({ api, repo, onClose }: { api: GitUi; repo: string; onClose(): void }) {
  const log = api.useData('log', repo);
  const [rows, setRows] = useState<Candidate[] | { error: string } | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const snapshot = log?.snapshot ?? null;
  useEffect(() => {
    if (snapshot === null || rows !== null) return;
    let live = true;
    api.call('logRows', { repo, snapshot, from: 0, count: 300 }).then(
      (answer) => {
        if (!live || !('rows' in answer)) return;
        const list = answer.rows.filter((row) => row.onHead && row.kind === 'commit' && row.parents.length <= 1).slice(0, 50);
        setRows(list);
        setChosen(list[0]?.sha ?? null);
      },
      (error: unknown) => live && setRows({ error: errorText(error) }),
    );
    return () => {
      live = false;
    };
  }, [api, repo, snapshot, rows]);
  return (
    <GitDialog
      api={api}
      repo={repo}
      title="Commit as a fixup of…"
      command={`git commit --fixup=${chosen?.slice(0, 7) ?? '<commit>'}`}
      confirm="Commit"
      busyText="Committing…"
      off={now.staged === 0 ? 'Stage the changes first.' : chosen === null ? 'Pick a commit.' : null}
      onRun={() => api.call('commit', { repo, subject: '', description: '', amend: false, noVerify: false, fixup: chosen, expect: { head: now.head } })}
      onClose={onClose}
    >
      <p className="text-muted">The staged changes become a fixup! commit. An interactive rebase with Autosquash later joins it into the commit that you pick.</p>
      {rows === null ? (
        <api.Wait text={waitTexts.plan} />
      ) : 'error' in rows ? (
        <p role="alert" className="text-red">{rows.error}</p>
      ) : (
        <ul role="listbox" aria-label="Commits of the current branch" className="h-64 overflow-y-auto rounded-[3px] border border-line">
          {rows.map((row) => (
            <li
              key={row.sha}
              role="option"
              aria-selected={row.sha === chosen}
              onClick={() => setChosen(row.sha)}
              className={`flex cursor-default items-center gap-2 px-2 py-1 ${row.sha === chosen ? 'bg-active text-text' : 'text-muted hover:bg-hover'}`}
            >
              <span className="flex-none font-mono text-sm text-faint">{row.sha.slice(0, 7)}</span>
              <span className="min-w-0 flex-1 truncate">{row.subject}</span>
              <span className="flex-none text-sm text-faint">{shortDate(row.time)}</span>
            </li>
          ))}
          {rows.length === 0 && <li className="px-2 py-1 text-faint">No commits</li>}
        </ul>
      )}
    </GitDialog>
  );
}

export function openFixupCommit(region: RegionProps): void {
  const repo = region.page.repo;
  if (repo === null) return;
  openDialog((close) => <FixupDialog api={region.api} repo={repo} onClose={close} />);
}

export function rootRebaseEntry(region: RegionProps, branch: string): MenuEntry {
  return { id: 'rebase-root', label: 'Rebase Interactively from the First Commit…', run: () => openInteractiveRebase(region, null, branch) };
}

let dragging: string | null = null;

const dropKind = 'application/x-harness-commit';

export function commitDrag(region: RegionProps, row: Pick<z.infer<typeof LogRow>, 'sha' | 'onHead' | 'kind' | 'parents'>): HTMLAttributes<HTMLDivElement> {
  if (!row.onHead || row.kind !== 'commit' || row.parents.length > 1) return {};
  return {
    draggable: true,
    onDragStart: (event: DragEvent<HTMLDivElement>) => {
      dragging = row.sha;
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData(dropKind, row.sha);
    },
    onDragEnd: () => {
      dragging = null;
      markDrop(null);
    },
    onDragOver: (event: DragEvent<HTMLDivElement>) => {
      if (dragging === null || dragging === row.sha) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      markDrop(event.currentTarget);
    },
    onDragLeave: leaveDrop,
    onDrop: (event: DragEvent<HTMLDivElement>) => {
      const sha = dragging;
      dragging = null;
      markDrop(null);
      if (sha === null || sha === row.sha) return;
      event.preventDefault();
      region.api.openMenu({
        label: 'Drop a commit',
        at: { x: event.clientX, y: event.clientY },
        groups: [
          [
            { id: 'move', label: 'Move Here', run: () => moveCommit(region, sha, row.sha, 'move') },
            { id: 'squash', label: `Squash into ${row.sha.slice(0, 7)}`, run: () => moveCommit(region, sha, row.sha, 'squash') },
          ],
        ],
      });
    },
  };
}

export function RebaseCommands(region: RegionProps) {
  const { api, page } = region;
  const data = api.useData('repo', page.repo);
  const refs = api.useData('refs', page.repo);
  const backup = api.useSetting('rebaseBackup');
  const updateRefs = api.useSetting('interactiveRebaseUpdateRefs');
  const autostash = api.useSetting('rebaseAutostash');
  const latest = useRef(region);
  latest.current = region;
  useEffect(() => {
    now = {
      repo: page.repo,
      branch: data?.head.branch ?? null,
      head: data?.head.sha ?? null,
      remote: remoteOf(data?.upstream?.ref, refs?.remotes),
      staged: data?.counts.staged ?? 0,
      changes: data == null ? 0 : data.counts.staged + data.counts.unstaged + data.counts.conflicted,
      ahead: data?.upstream?.ahead ?? 0,
      upstream: data?.upstream != null,
      backup,
      updateRefs,
      autostash,
    };
  });
  useEffect(
    () =>
      registerCommand('interactive-rebase', {
        when: () => latest.current.page.repo !== null && now.branch !== null,
        run: () => openInteractiveRebase(latest.current, now.upstream && now.ahead > 0 ? '@{upstream}' : 'HEAD~10'),
      }),
    [],
  );
  return null;
}
