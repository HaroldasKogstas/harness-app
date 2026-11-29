import { useEffect, useState, type ReactNode } from 'react';
import type { GitOperationView } from '@harness/extension-api';
import type { GitUi } from '../Page.tsx';
import { confirm } from '../confirm.tsx';
import { GitDialog } from '../dialog/GitDialog.tsx';
import { ChangesChoicePicker, ForecastLine, useMemoryChoice, useSettingChoice, type ChangesChoice } from '../dialog/parts.tsx';
import { plans3 } from '../dialog/plans.ts';
import { waitTexts } from '../dialog/texts.ts';
import { branchLabel, type RepoData } from './facts.ts';

type Base = { api: GitUi; repo: string; close(): void };
type Commit = { sha: string; subject: string; parents: Array<{ sha: string; subject: string }> };
type MergeType = 'default' | 'no-ff' | 'squash' | 'ff-only';
type ResetMode = 'soft' | 'mixed' | 'hard';
type Plan = { files: number; commits: Array<{ sha: string; subject: string }>; more: number; pushed: boolean; remote: string | null };

const short = (sha: string): string => (/^[0-9a-f]{40,64}$/.test(sha) ? sha.slice(0, 7) : sha);
const plural = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`;
const expectOf = (data: RepoData | null | undefined) => (data?.head.sha == null ? {} : { head: data.head.sha });
const shownCommits = 10;

const endAtConflict = async (run: Promise<{ operation: GitOperationView }>): Promise<{ operation: GitOperationView } | null> => {
  const answer = await run;
  return answer.operation.failure === 'conflict' ? null : answer;
};

function Ref({ children }: { children: ReactNode }) {
  return <span className="font-mono text-text">{children}</span>;
}

function CommitLine({ commit, sha }: { commit: Commit | null | undefined; sha: string }) {
  return (
    <span className="flex min-w-0 gap-2">
      <span className="flex-none font-mono text-muted">{short(sha)}</span>
      <span className="min-w-0 truncate text-text">{commit?.subject ?? ''}</span>
    </span>
  );
}

function useCommits(api: GitUi, repo: string, shas: readonly string[]): Map<string, Commit> | null {
  const [found, setFound] = useState<Map<string, Commit> | null>(null);
  const key = shas.join(' ');
  useEffect(() => {
    let live = true;
    void Promise.all(
      key
        .split(' ')
        .slice(0, 50)
        .map((sha) => api.call('commitDetails', { repo, sha }).catch(() => null)),
    ).then((list) => live && setFound(new Map(list.filter((item) => item !== null).map((item) => [item.sha, { sha: item.sha, subject: item.subject, parents: item.parents }]))));
    return () => {
      live = false;
    };
  }, [api, repo, key]);
  return found;
}

const findCommit = (commits: Map<string, Commit> | null, sha: string): Commit | undefined => commits?.get(sha) ?? [...(commits?.values() ?? [])].find((item) => item.sha.startsWith(sha));

function ParentPicker({ api, commit, value, onChange }: { api: GitUi; commit: Commit | undefined; value: number; onChange(value: number): void }) {
  if (commit === undefined || commit.parents.length < 2) return null;
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="pb-1 text-muted">The commit is a merge. Take the changes relative to:</legend>
      {commit.parents.map((parent, index) => (
        <api.Radio key={parent.sha} name="git-parent" checked={value === index + 1} onChange={() => onChange(index + 1)}>
          <span className="font-mono text-muted">Parent {index + 1}</span> <span className="font-mono">{short(parent.sha)}</span> {parent.subject}
        </api.Radio>
      ))}
    </fieldset>
  );
}

const mergeTypes: ReadonlyArray<[MergeType, string]> = [
  ['default', 'Default: a fast-forward when it can'],
  ['no-ff', 'Always make a merge commit'],
  ['squash', 'Squash: the changes go to Local Changes'],
  ['ff-only', 'Fast-forward only'],
];

export function mergeCommand(ref: string, type: MergeType, noCommit: boolean, unrelated: boolean, into: string | null): string {
  const flags = type === 'squash' ? ['--squash'] : type === 'ff-only' ? ['--ff-only'] : type === 'no-ff' || noCommit ? ['--no-ff'] : [];
  const merge = ['git merge', ...flags, ...(noCommit && type !== 'squash' ? ['--no-commit'] : []), ...(unrelated ? ['--allow-unrelated-histories'] : []), '--no-edit', ref].join(' ');
  return into === null ? merge : `git checkout ${into} && ${merge}`;
}

export function MergeDialog({ api, repo, close, ref, into }: Base & { ref: string; into: string | null }) {
  const data = api.useData('repo', repo);
  const [type, setType] = useSettingChoice(api, 'mergeType');
  const [noCommit, setNoCommit] = useMemoryChoice(api, 'merge.noCommit', false);
  const [unrelated, setUnrelated] = useMemoryChoice(api, 'merge.unrelated', false);
  const target = into ?? branchLabel(data);
  return (
    <GitDialog
      api={api}
      repo={repo}
      title="Merge"
      command={mergeCommand(ref, type, noCommit, unrelated, into)}
      confirm="Merge"
      sessions
      onClose={close}
      onRun={() => endAtConflict(api.call('merge', { repo, ref, type, noCommit, unrelated, expect: expectOf(data), ...(into === null ? {} : { into }) }))}
    >
      <p>
        Merge <Ref>{ref}</Ref> into <Ref>{target}</Ref>
      </p>
      <fieldset className="flex flex-col gap-1">
        <legend className="pb-1 text-muted">Kind of merge</legend>
        {mergeTypes.map(([value, label]) => (
          <api.Radio key={value} name="git-merge-type" checked={type === value} onChange={() => setType(value)}>
            {label}
          </api.Radio>
        ))}
      </fieldset>
      <api.Checkbox checked={noCommit} disabled={type === 'squash'} onChange={setNoCommit}>
        Do not commit
      </api.Checkbox>
      <api.Checkbox checked={unrelated} onChange={setUnrelated}>
        Allow unrelated histories
      </api.Checkbox>
      <ForecastLine api={api} repo={repo} kind="merge" refs={into === null ? [ref] : [ref, into]} />
    </GitDialog>
  );
}

export function RebaseDialog({ api, repo, close, onto, branch }: Base & { onto: string; branch: string | null }) {
  const data = api.useData('repo', repo);
  const [autostash, setAutostash] = useSettingChoice(api, 'rebaseAutostash');
  const [updateRefs, setUpdateRefs] = useSettingChoice(api, 'rebaseUpdateRefs');
  const command = ['git rebase', autostash ? '--autostash' : '--no-autostash', updateRefs ? '--update-refs' : '--no-update-refs', onto, ...(branch === null ? [] : [branch])].join(' ');
  return (
    <GitDialog api={api} repo={repo} title="Rebase" command={command} confirm="Rebase" sessions onClose={close} onRun={() => endAtConflict(api.call('rebase', { repo, onto, branch, autostash, updateRefs, expect: expectOf(data) }))}>
      <p>
        Rebase <Ref>{branch ?? branchLabel(data)}</Ref> on <Ref>{short(onto)}</Ref>
      </p>
      <api.Checkbox checked={autostash} onChange={setAutostash}>
        Stash and reapply local changes
      </api.Checkbox>
      <api.Checkbox checked={updateRefs} onChange={setUpdateRefs}>
        Update the branches on the way
      </api.Checkbox>
      <ForecastLine api={api} repo={repo} kind="rebase" refs={branch === null ? [onto] : [onto, branch]} />
    </GitDialog>
  );
}

export function CherryPickDialog({ api, repo, close, shas }: Base & { shas: readonly string[] }) {
  const data = api.useData('repo', repo);
  const commits = useCommits(api, repo, shas);
  const [origin, setOrigin] = useMemoryChoice(api, 'cherryPick.origin', false);
  const [noCommit, setNoCommit] = useMemoryChoice(api, 'cherryPick.noCommit', false);
  const [parent, setParent] = useState(1);
  const merge = shas.map((sha) => findCommit(commits, sha)).find((commit) => commit !== undefined && commit.parents.length > 1);
  const parentArg = merge === undefined ? null : parent;
  const command = ['git cherry-pick', ...(origin ? ['-x'] : []), ...(noCommit ? ['--no-commit'] : []), ...(parentArg === null ? [] : ['-m', String(parentArg)]), ...shas.map(short)].join(' ');
  return (
    <GitDialog
      api={api}
      repo={repo}
      title={shas.length === 1 ? 'Cherry-pick commit' : `Cherry-pick ${shas.length} commits`}
      command={command}
      confirm="Cherry-pick"
      onClose={close}
      onRun={() => endAtConflict(api.call('cherryPick', { repo, shas: [...shas], origin, noCommit, parent: parentArg, expect: expectOf(data) }))}
    >
      <p>
        Onto <Ref>{branchLabel(data)}</Ref>, the oldest first:
      </p>
      <ul className="flex flex-col gap-0.5">
        {shas.slice(0, shownCommits).map((sha) => (
          <li key={sha}>
            <CommitLine sha={sha} commit={findCommit(commits, sha)} />
          </li>
        ))}
        {shas.length > shownCommits && <li className="text-muted">and {shas.length - shownCommits} more</li>}
      </ul>
      <ParentPicker api={api} commit={merge} value={parent} onChange={setParent} />
      <api.Checkbox checked={origin} onChange={setOrigin}>
        Add the origin line (-x)
      </api.Checkbox>
      <api.Checkbox checked={noCommit} onChange={setNoCommit}>
        Do not commit
      </api.Checkbox>
      <ForecastLine api={api} repo={repo} kind="cherry-pick" refs={shas} />
    </GitDialog>
  );
}

export function RevertDialog({ api, repo, close, sha }: Base & { sha: string }) {
  const data = api.useData('repo', repo);
  const commits = useCommits(api, repo, [sha]);
  const commit = findCommit(commits, sha);
  const [noCommit, setNoCommit] = useMemoryChoice(api, 'revert.noCommit', false);
  const [parent, setParent] = useState(1);
  const parentArg = commit !== undefined && commit.parents.length > 1 ? parent : null;
  const command = ['git revert --no-edit', ...(noCommit ? ['--no-commit'] : []), ...(parentArg === null ? [] : ['-m', String(parentArg)]), short(sha)].join(' ');
  return (
    <GitDialog api={api} repo={repo} title="Revert commit" command={command} confirm="Revert" onClose={close} onRun={() => endAtConflict(api.call('revert', { repo, sha, noCommit, parent: parentArg, expect: expectOf(data) }))}>
      <p>
        A new commit on <Ref>{branchLabel(data)}</Ref> undoes the changes of:
      </p>
      <CommitLine sha={sha} commit={commit} />
      <ParentPicker api={api} commit={commit} value={parent} onChange={setParent} />
      <api.Checkbox checked={noCommit} onChange={setNoCommit}>
        Do not commit
      </api.Checkbox>
      <ForecastLine api={api} repo={repo} kind="revert" refs={[sha]} />
    </GitDialog>
  );
}

const resetModes: ReadonlyArray<[ResetMode, string, string]> = [
  ['soft', 'Soft', 'Keep the changes staged'],
  ['mixed', 'Mixed', 'Keep the changes in the working tree'],
  ['hard', 'Hard', 'Discard the changes'],
];

export function ResetDialog({ api, repo, close, sha }: Base & { sha: string }) {
  const data = api.useData('repo', repo);
  const commits = useCommits(api, repo, [sha]);
  const [mode, setMode] = useMemoryChoice<string>(api, 'reset.mode', 'mixed');
  const chosen: ResetMode = mode === 'soft' || mode === 'hard' ? mode : 'mixed';
  const [plan, setPlan] = useState<Plan | string | null>(null);
  const head = data?.head.sha ?? null;
  useEffect(() => {
    let live = true;
    setPlan(null);
    api.call('resetPlan', { repo, to: sha }).then(
      (answer) => live && setPlan(answer),
      (error: unknown) => live && setPlan(error instanceof Error ? error.message : String(error)),
    );
    return () => {
      live = false;
    };
  }, [api, repo, sha, head]);
  const branch = branchLabel(data);
  const run = async () => {
    if (chosen === 'hard') {
      const fresh = await api.call('resetPlan', { repo, to: sha });
      if (!(await confirm(plans3.resetHard(branch, fresh.files, fresh.commits, fresh.more)))) return false;
    }
    return api.call('reset', { repo, to: sha, mode: chosen, expect: expectOf(data) });
  };
  return (
    <GitDialog api={api} repo={repo} title={`Reset ${branch}`} command={`git reset --${chosen} ${short(sha)}`} confirm={chosen === 'hard' ? 'Reset hard' : 'Reset'} sessions onClose={close} onRun={run}>
      <p>
        Move <Ref>{branch}</Ref> to:
      </p>
      <CommitLine sha={sha} commit={findCommit(commits, sha)} />
      <fieldset className="flex flex-col gap-1">
        <legend className="pb-1 text-muted">The changes of the files</legend>
        {resetModes.map(([value, label, text]) => (
          <api.Radio key={value} name="git-reset-mode" checked={chosen === value} onChange={() => setMode(value)}>
            <span className="text-text">{label}</span> <span className="text-muted">{text}</span>
          </api.Radio>
        ))}
      </fieldset>
      {plan === null && <api.Wait text={waitTexts.plan} />}
      {typeof plan === 'string' && <p className="text-red">{plan}</p>}
      {plan !== null && typeof plan !== 'string' && (
        <div className="flex flex-col gap-1">
          {plan.commits.length > 0 ? (
            <>
              <p className="text-muted">{plural(plan.commits.length + plan.more, 'commit')} leave the branch:</p>
              <ul className="flex flex-col gap-0.5">
                {plan.commits.map((commit) => (
                  <li key={commit.sha}>
                    <CommitLine sha={commit.sha} commit={{ ...commit, parents: [] }} />
                  </li>
                ))}
                {plan.more > 0 && <li className="text-muted">and {plan.more} more</li>}
              </ul>
            </>
          ) : (
            <p className="text-muted">No commit leaves the branch.</p>
          )}
          {plan.pushed && <p className="text-acc2">These commits are on {plan.remote ?? 'the remote'}. The branch then needs a force push.</p>}
          {chosen === 'hard' && plan.files > 0 && <p className="text-red">The changes of {plural(plan.files, 'changed file')} are lost.</p>}
        </div>
      )}
    </GitDialog>
  );
}

export function CheckoutCommitDialog({ api, repo, close, sha }: Base & { sha: string }) {
  const data = api.useData('repo', repo);
  const commits = useCommits(api, repo, [sha]);
  const stashFirst = api.useSetting('checkoutStashAndReapply');
  const submodules = api.useSetting('updateSubmodulesOnCheckout');
  const [changes, setChanges] = useState<ChangesChoice>(stashFirst ? 'stash' : 'keep');
  const changed = (data?.counts.staged ?? 0) + (data?.counts.unstaged ?? 0) + (data?.counts.conflicted ?? 0);
  const command = changes === 'stash' ? `git stash && git checkout --detach ${short(sha)} && git stash pop` : changes === 'discard' ? `git checkout --force --detach ${short(sha)}` : `git checkout --detach ${short(sha)}`;
  const run = async () => {
    if (changes === 'discard' && changed > 0 && !(await confirm(plans3.checkoutDiscard(changed)))) return false;
    return api.call('checkout', { repo, ref: sha, changes, track: null, detach: true, sync: 'none', submodules, expect: expectOf(data) });
  };
  return (
    <GitDialog api={api} repo={repo} title="Checkout commit" command={command} confirm="Check out" sessions onClose={close} onRun={run}>
      <CommitLine sha={sha} commit={findCommit(commits, sha)} />
      <p className="text-muted">HEAD becomes detached. A commit there is on no branch.</p>
      <ChangesChoicePicker api={api} repo={repo} value={changes} onChange={setChanges} />
    </GitDialog>
  );
}
