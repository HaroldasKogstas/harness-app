import { use, useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { fullTime, type GitOperationView } from '@harness/extension-api';
import type { GitUi, RegionProps } from '../Page.tsx';
import { openDialog } from '../dialog/host.tsx';
import { GitDialog, Running } from '../dialog/GitDialog.tsx';
import { BranchPicker, ChangesChoicePicker, endAtConflict, OperationFailure, RefCombo, stashHelp, useSettingChoice, type ChangesChoice } from '../dialog/parts.tsx';
import { confirmCheckoutDiscard } from '../dialog/losses.ts';
import { offerUndo } from '../dialog/undo.ts';
import { plans3 } from '../dialog/plans.ts';
import { nameWarning, refNameProblem, type NameAnswer } from '../../ref-names.ts';
import { confirm, type ConfirmPlan } from '../confirm.tsx';
import { setQuickLaunch } from '../QuickLaunch.tsx';
import { branchSettings, changeCount, folderCompletion, knownOf, remoteOf, remoteSha, spaced, useKnownInfo, useKnownRefs, type RefsData } from './state.ts';
import { viewOf } from '../phone/stack.ts';
import { removeWorktree } from '../worktree/actions.tsx';

export type CheckoutKind = 'local' | 'remote' | 'tag' | 'commit';

type Sync = 'none' | 'fast-forward' | 'merge' | 'rebase' | 'reset';

const syncArgs = { 'fast-forward': ['merge', '--ff-only'], merge: ['merge', '--no-edit'], rebase: ['rebase'], reset: ['reset', '--keep'] } as const;

export const refName = (ref: string): string => ref.replace(/^refs\/(heads|remotes|tags)\//, '');
const shortSha = (sha: string): string => sha.slice(0, 7);
const isSha = (value: string): boolean => /^[0-9a-f]{40,64}$/.test(value);
const shortRef = (ref: string): string => (isSha(ref) ? shortSha(ref) : ref);
const quote = (arg: string): string => (/^[\w./@{}:=^~-]+$/.test(arg) ? arg : `"${arg.replaceAll('"', '\\"')}"`);
const line = (...args: string[]): string => `git ${args.map(quote).join(' ')}`;
const baseName = (folder: string): string => folder.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? folder;
const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

async function start(api: GitUi, work: () => Promise<unknown>): Promise<void> {
  try {
    await work();
  } catch (error) {
    api.notice(messageOf(error));
  }
}

function show(render: (close: () => void) => ReactNode): void {
  openDialog(render);
}

export async function openWorktreeTab(region: RegionProps, folder: string): Promise<void> {
  const result = await region.api.call('openRepo', { path: folder, activate: true });
  if ('error' in result) region.api.notice(result.error);
  else region.setPage({ repo: result.repo, name: baseName(folder), view: viewOf(region, result), commit: null, commits: [] });
}

export function useNameCheck(api: GitUi, repo: string, name: string, kind: 'branch' | 'tag', skip = false): string | null {
  const [answer, setAnswer] = useState<NameAnswer | null>(null);
  const local = skip || name === '' ? null : refNameProblem(name);
  useEffect(() => {
    if (skip || name === '' || local !== null) return;
    let live = true;
    const timer = setTimeout(() => {
      api.call('refNameCheck', { repo, name, kind }).then(
        (result) => live && setAnswer({ name, error: result.error }),
        () => {},
      );
    }, 150);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [api, repo, name, kind, skip, local]);
  return skip ? null : nameWarning(name, answer);
}

function NameField({ api, repo, label, value, onChange, kind, error, completion = false, whole = false }: { api: GitUi; repo: string; label: string; value: string; onChange(value: string): void; kind: 'branch' | 'tag'; error: string | null; completion?: boolean; whole?: boolean }) {
  const refs = api.useData('refs', repo);
  const space = api.useSetting('branchSpaceCharacter');
  const running = use(Running);
  const names = useMemo(() => (kind === 'branch' ? (refs?.branches ?? []).map((branch) => branch.name) : []), [refs, kind]);
  const onKey = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (!completion || event.key !== 'Tab' || event.shiftKey) return;
    const next = folderCompletion(value, names);
    if (next === null) return;
    event.preventDefault();
    onChange(next);
  };
  return (
    <label className="flex flex-col gap-1">
      <span className="text-muted">{label}</span>
      <input autoFocus aria-label={label} spellCheck={false} className="field h-7 font-mono" value={value} onFocus={(event) => whole && event.target.select()} onKeyDown={onKey} onChange={(event) => onChange(spaced(event.target.value, space))} />
      {error !== null && value !== '' && !running && (
        <span role="alert" className="text-sm text-red">
          {error}
        </span>
      )}
    </label>
  );
}

function useStartCommit(api: GitUi, repo: string, value: string): { sha: string; subject: string } | null {
  const [found, setFound] = useState<{ value: string; sha: string; subject: string } | null>(null);
  useEffect(() => {
    let live = true;
    api.call('commitDetails', { repo, sha: isSha(value) ? value : `${value}^{commit}` }).then(
      (details) => live && setFound({ value, sha: details.sha, subject: details.subject }),
      () => live && setFound(null),
    );
    return () => {
      live = false;
    };
  }, [api, repo, value]);
  return found?.value === value ? found : null;
}

function StartPoint({ api, repo, value, onChange, label = 'Start point' }: { api: GitUi; repo: string; value: string; onChange(value: string): void; label?: string }) {
  const refs = useKnownRefs(api, repo);
  const head = useKnownInfo(api, repo)?.head;
  const [first] = useState(value);
  const target = useStartCommit(api, repo, value);
  const names = [
    ...(refs?.branches.map((branch) => branch.name) ?? []),
    ...(refs?.remotes.flatMap((remote) => remote.branches.map((branch) => (branch.name.startsWith(`${remote.name}/`) ? branch.name : `${remote.name}/${branch.name}`))) ?? []),
    ...(refs?.tags.map((tag) => tag.name) ?? []),
  ];
  const commit = isSha(first) ? [{ value: first, label: `commit ${shortSha(first)}` }] : [];
  const atHead = target !== null && head?.sha != null && target.sha === head.sha;
  return (
    <div className="flex flex-col gap-1">
      <span className="text-muted">{label}</span>
      <RefCombo api={api} label={label} value={value} options={[...commit, ...names.map((name) => ({ value: name, label: name === head?.branch ? `${name} (HEAD)` : name }))]} onChange={onChange} />
      {target !== null && (
        <p data-testid="git-start-commit" className={`truncate text-sm ${atHead ? 'text-muted' : 'text-acc'}`}>
          {atHead ? 'HEAD' : 'Not HEAD'}: <span className="font-mono">{shortSha(target.sha)}</span> {target.subject}
        </p>
      )}
    </div>
  );
}

function NewBranchDialog({ region, repo, from: first, onClose }: { region: RegionProps; repo: string; from: string; onClose(): void }) {
  const { api } = region;
  const memory = api.useData('dialogMemory');
  const info = useKnownInfo(api, repo);
  const [typed, setTyped] = useState<string | null>(null);
  const name = typed ?? memory?.branchPrefix ?? '';
  const [from, setFrom] = useState(first);
  const [checkout, setCheckout] = useSettingChoice(api, 'createBranchCheckout');
  const [changes, setChanges] = useState<ChangesChoice>(() => (branchSettings().checkoutStash ? 'stash' : 'keep'));
  const error = useNameCheck(api, repo, name, 'branch');
  const dirty = changeCount(info ?? null) > 0;
  const command = checkout ? `${dirty && changes === 'stash' ? 'git stash push && ' : ''}${line('checkout', ...(dirty && changes === 'discard' ? ['--force'] : []), '-b', name || '<name>', shortRef(from))}${dirty && changes === 'stash' ? ' && git stash pop' : ''}` : line('branch', name || '<name>', shortRef(from));
  const off = name === '' || name.endsWith('/') ? 'Type a name' : error;
  return (
    <GitDialog
      api={api}
      repo={repo}
      title="New branch"
      command={command}
      confirm={checkout ? 'Create and check out' : 'Create branch'}
      busyText="New branch…"
      off={off}
      sessions={checkout}
      onClose={onClose}
      onRun={async () => {
        if (checkout && dirty && changes === 'discard' && !(await confirmCheckoutDiscard(api, repo, from))) return false;
        const prefix = name.includes('/') ? name.slice(0, name.lastIndexOf('/') + 1) : null;
        if (prefix !== (memory?.branchPrefix ?? null)) void api.call('setDialogMemory', { branchPrefix: prefix });
        return endAtConflict(api.call('branchCreate', { repo, name, from, checkout, changes: dirty ? changes : 'keep' }));
      }}
      help={stashHelp('Stash and reapply', changes === 'stash', () => setChanges('stash'))}
    >
      <NameField api={api} repo={repo} label="Branch name" value={name} onChange={setTyped} kind="branch" error={typed === null ? null : error} completion />
      <StartPoint api={api} repo={repo} value={from} onChange={setFrom} />
      <api.Checkbox checked={checkout} onChange={setCheckout}>
        Check out after create
      </api.Checkbox>
      {checkout && <ChangesChoicePicker api={api} repo={repo} value={changes} onChange={setChanges} />}
    </GitDialog>
  );
}

export function openNewBranch(region: RegionProps, from?: string | null): void {
  const repo = region.page.repo;
  if (repo === null) return;
  const head = knownOf(repo).info?.head;
  const start = from ?? head?.branch ?? head?.sha ?? 'HEAD';
  show((close) => <NewBranchDialog region={region} repo={repo} from={start} onClose={close} />);
}

function StashBranchDialog({ region, repo, sha, onClose }: { region: RegionProps; repo: string; sha: string; onClose(): void }) {
  const { api } = region;
  const [name, setName] = useState('');
  const error = useNameCheck(api, repo, name, 'branch');
  const index = api.useData('refs', repo)?.stashes.find((stash) => stash.sha === sha)?.index ?? 0;
  return (
    <GitDialog api={api} repo={repo} title="New branch from this stash" command={line('stash', 'branch', name || '<name>', `stash@{${index}}`)} confirm="Create branch" busyText="New branch…" off={name === '' ? 'Type a name' : error} onClose={onClose} onRun={() => api.call('branchFromStash', { repo, name, sha })}>
      <p className="text-muted">The branch starts at the base commit of the stash. git applies the stash there and deletes it.</p>
      <NameField api={api} repo={repo} label="Branch name" value={name} onChange={setName} kind="branch" error={error} completion />
    </GitDialog>
  );
}

export function openBranchFromStash(region: RegionProps, sha: string): void {
  const repo = region.page.repo;
  if (repo !== null) show((close) => <StashBranchDialog region={region} repo={repo} sha={sha} onClose={close} />);
}

type CheckoutInput = { repo: string; ref: string; changes: ChangesChoice; track: string | null; detach: boolean; sync: Sync; submodules: boolean };

type CheckoutTarget = { kind: CheckoutKind; name: string; sync?: Sync };

function CheckoutDialog({ region, repo, target, onClose }: { region: RegionProps; repo: string; target: CheckoutTarget; onClose(): void }) {
  const { api } = region;
  const refs = useKnownRefs(api, repo);
  const info = useKnownInfo(api, repo);
  const submodules = api.useSetting('updateSubmodulesOnCheckout');
  const phone = api.usePhone();
  const detach = target.kind === 'tag' || target.kind === 'commit';
  const local = target.kind === 'remote' ? (remoteOf(refs, target.name)?.branch ?? target.name) : target.name;
  const existing = target.kind === 'remote' ? refs?.branches.find((branch) => branch.name === local) : undefined;
  const linked = existing !== undefined && existing.upstream === target.name;
  const behind = linked ? existing.behind : 0;
  const ahead = linked ? existing.ahead : 0;
  const [changes, setChanges] = useState<ChangesChoice>(() => (branchSettings().checkoutStash ? 'stash' : 'keep'));
  const [sync, setSync] = useState<Sync>(target.sync ?? (existing === undefined ? 'none' : ahead === 0 && behind > 0 ? 'fast-forward' : 'none'));
  const dirty = changeCount(info) > 0;
  const ref = target.name;
  const syncLine = sync === 'none' ? '' : ` && ${line(...syncArgs[sync], target.kind === 'remote' ? target.name : '@{u}')}`;
  const main = detach ? line('checkout', '--detach', ref) : target.kind === 'remote' && existing === undefined ? line('checkout', '-b', local, '--track', target.name) : line('checkout', target.kind === 'remote' ? local : ref);
  const command = `${dirty && changes === 'stash' ? 'git stash push && ' : ''}${dirty && changes === 'discard' ? main.replace('git checkout', 'git checkout --force') : main}${syncLine}${dirty && changes === 'stash' ? ' && git stash pop' : ''}`;
  const title = detach ? `Check out ${target.kind === 'tag' ? `the tag ${target.name}` : `the commit ${shortSha(target.name)}`}` : `Check out ${local}`;
  const syncChoices: ReadonlyArray<[Sync, string]> = [
    ['none', `Check out ${local} as it is`],
    ['fast-forward', `Fast-forward to ${target.name}`],
    ['merge', `Merge ${target.name} into it`],
    ['rebase', `Rebase it on ${target.name}`],
    ['reset', `Reset it to ${target.name}`],
  ];
  return (
    <GitDialog
      api={api}
      repo={repo}
      title={title}
      command={command}
      confirm="Check out"
      busyText="Checkout…"
      sessions
      onClose={onClose}
      onRun={async () => {
        if (dirty && changes === 'discard' && !(await confirmCheckoutDiscard(api, repo, existing === undefined ? ref : local))) return false;
        if (sync === 'reset' && ahead > 0) {
          const { commits, more } = await api.call('resetPlan', { repo, to: target.name, from: local });
          if (!(await confirm(plans3.resetTo(local, target.name, commits, more, phone)))) return false;
        }
        return endAtConflict(callCheckout(api, { repo, ref, changes: dirty ? changes : 'keep', track: target.kind === 'remote' ? local : null, detach, sync, submodules }));
      }}
      help={stashHelp('Stash and reapply', changes === 'stash', () => setChanges('stash'))}
    >
      {detach && <p className="text-muted">HEAD then is detached. A commit there is on no branch.</p>}
      {target.kind === 'remote' && existing === undefined && (
        <p className="text-muted">
          A new local branch <code className="font-mono text-text">{local}</code> tracks {target.name}.
        </p>
      )}
      {existing !== undefined && (
        <fieldset className="flex flex-col gap-1.5">
          <legend className="pb-1 text-muted">
            The local branch {local} exists{linked ? ` (${ahead} ahead, ${behind} behind)` : ''}.
          </legend>
          {syncChoices.map(([choice, label]) => (
            <api.Radio key={choice} name="git-checkout-sync" checked={sync === choice} disabled={choice === 'fast-forward' && linked && ahead > 0} onChange={() => setSync(choice)}>
              {label}
            </api.Radio>
          ))}
        </fieldset>
      )}
      {target.kind === 'local' && target.sync === 'fast-forward' && <p className="text-muted">Then fast-forward to its upstream branch.</p>}
      <ChangesChoicePicker api={api} repo={repo} value={changes} onChange={setChanges} />
    </GitDialog>
  );
}

const checkoutsRunning = new Map<string, number>();

async function callCheckout(api: GitUi, input: CheckoutInput): Promise<{ operation: GitOperationView }> {
  const count = (by: number): void => void checkoutsRunning.set(input.repo, (checkoutsRunning.get(input.repo) ?? 0) + by);
  count(1);
  try {
    return await api.call('checkout', input);
  } finally {
    count(-1);
  }
}

function openCheckout(region: RegionProps, repo: string, target: CheckoutTarget): void {
  show((close) => <CheckoutDialog region={region} repo={repo} target={target} onClose={close} />);
}

function runCheckout(region: RegionProps, repo: string, input: { ref: string; track: string | null; detach: boolean; sync: Sync; changes?: ChangesChoice }): Promise<void> {
  return start(region.api, () => callCheckout(region.api, { repo, ref: input.ref, changes: input.changes ?? 'keep', track: input.track, detach: input.detach, sync: input.sync, submodules: branchSettings().submodules }));
}

export async function checkoutRef(region: RegionProps, ref: string, kind: CheckoutKind): Promise<void> {
  const repo = region.page.repo;
  if (repo === null) return;
  const { refs, info } = knownOf(repo);
  const name = refName(ref);
  const dirty = changeCount(info) > 0;
  if (kind === 'tag' || kind === 'commit') {
    openCheckout(region, repo, { kind, name });
    return;
  }
  const local = kind === 'remote' ? (remoteOf(refs, name)?.branch ?? name) : name;
  const branch = refs?.branches.find((item) => item.name === local);
  if (branch?.worktree != null) {
    if (await confirm(plans3.openWorktree(local))) await openWorktreeTab(region, branch.worktree);
    return;
  }
  if (kind === 'remote' && branch !== undefined && branch.sha !== remoteSha(refs, name)) {
    openCheckout(region, repo, { kind, name });
    return;
  }
  if ((checkoutsRunning.get(repo) ?? 0) === 0 && (info === null ? branch?.head === true : info.head.branch === local)) return;
  if (dirty) {
    openCheckout(region, repo, branch !== undefined ? { kind: 'local', name: local } : { kind, name });
    return;
  }
  await runCheckout(region, repo, branch !== undefined ? { ref: local, track: null, detach: false, sync: 'none' } : { ref: name, track: local, detach: false, sync: 'none' });
}

export async function checkoutAndSync(region: RegionProps, name: string): Promise<void> {
  const repo = region.page.repo;
  if (repo === null) return;
  const { info } = knownOf(repo);
  const stash = branchSettings().syncStash;
  if (changeCount(info) > 0 && !stash) {
    openCheckout(region, repo, { kind: 'local', name, sync: 'fast-forward' });
    return;
  }
  await runCheckout(region, repo, { ref: name, track: null, detach: false, sync: 'fast-forward', changes: stash ? 'stash' : 'keep' });
}

function RenameDialog({ region, repo, name, remote, onClose }: { region: RegionProps; repo: string; name: string; remote: boolean; onClose(): void }) {
  const { api } = region;
  const refs = useKnownRefs(api, repo);
  const split = remote ? remoteOf(refs, name) : null;
  const [to, setTo] = useState(split?.branch ?? name);
  const same = to === (split?.branch ?? name);
  const error = useNameCheck(api, repo, to, 'branch', remote || same);
  const command = remote && split !== null ? `${line('push', split.remote, `refs/remotes/${name}:refs/heads/${to}`)} && ${line('push', split.remote, '--delete', split.branch)}` : line('branch', '-m', name, to || '<name>');
  return (
    <GitDialog
      api={api}
      repo={repo}
      title={`Rename ${name}`}
      command={command}
      confirm="Rename"
      busyText="Rename branch…"
      off={to === '' ? 'Type a name' : same ? 'Type a new name' : error}
      onClose={onClose}
      onRun={async () => {
        if (remote && split !== null && !(await confirm(plans3.renameRemoteBranch(name, `${split.remote}/${to}`)))) return false;
        return api.call('branchRename', { repo, from: name, to, remote });
      }}
    >
      <NameField api={api} repo={repo} label={remote && split !== null ? `New name on ${split.remote}` : 'New name'} value={to} onChange={setTo} kind="branch" error={error} completion={!remote} whole />
    </GitDialog>
  );
}

export function openRenameBranch(region: RegionProps, name: string): void {
  const repo = region.page.repo;
  if (repo === null) return;
  const refs = knownOf(repo).refs;
  const local = refs?.branches.some((branch) => branch.name === refName(name)) ?? true;
  show((close) => <RenameDialog region={region} repo={repo} name={refName(name)} remote={!local} onClose={close} />);
}

export async function moveBranchToFolder(region: RegionProps, name: string, folder: string): Promise<void> {
  const repo = region.page.repo;
  if (repo === null) return;
  const from = refName(name);
  const leaf = from.split('/').pop() ?? from;
  const to = folder === '' ? leaf : `${folder.replace(/\/+$/, '')}/${leaf}`;
  if (to === from) return;
  await start(region.api, () => region.api.call('branchRename', { repo, from, to, remote: false }));
}

function ChoiceConfirm({ api, plan, choice, wait = null, onRun, onClose }: { api: GitUi; plan: ConfirmPlan; choice: ReactNode; wait?: string | null; onRun(): Promise<{ operation: GitOperationView }>; onClose(): void }) {
  const [failed, setFailed] = useState<GitOperationView | null>(null);
  return (
    <api.Dialog
      title={plan.title}
      onClose={onClose}
      footer={
        <>
          <button type="button" autoFocus onClick={onClose} className="btn btn-secondary">
            {failed === null ? 'Cancel' : 'Close'}
          </button>
          <api.BusyButton
            className="btn btn-danger"
            disabled={wait !== null}
            busyText={`${plan.confirm}…`}
            onClick={async () => {
              setFailed(null);
              try {
                const { operation } = await onRun();
                if (operation.state === 'done') onClose();
                else setFailed(operation);
              } catch (error) {
                api.notice(messageOf(error));
                onClose();
              }
            }}
          >
            {plan.confirm}
          </api.BusyButton>
        </>
      }
    >
      <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto">
        {plan.items.map((item, index) => (
          <li key={index} data-testid="confirm-item" className="flex justify-between gap-3">
            <span className="truncate font-mono">{item.text}</span>
            {item.detail !== undefined && <span className={`flex-none font-mono text-xs ${item.detail === 'merged' ? 'text-muted' : 'text-acc2'}`}>{item.detail}</span>}
          </li>
        ))}
      </ul>
      {wait !== null && <api.Wait text={wait} />}
      {choice}
      {plan.note !== undefined && <p className="text-muted">{plan.note}</p>}
      {failed !== null && <OperationFailure view={failed} />}
    </api.Dialog>
  );
}

type PlanRow = { name: string; merged: boolean; only: number; upstream: string | null };

function DeleteBranchesDialog({ region, repo, names, onClose }: { region: RegionProps; repo: string; names: readonly string[]; onClose(): void }) {
  const { api } = region;
  const [read, setRead] = useState<readonly PlanRow[] | null>(null);
  const [seen, setSeen] = useState<Record<string, string>>({});
  useEffect(() => {
    let live = true;
    api.call('branchDeletePlan', { repo, names: [...names] }).then(
      (answer) => {
        if (!live) return;
        setRead(answer.rows);
        setSeen(answer.seen);
      },
      (error: unknown) => {
        if (!live) return;
        api.notice(messageOf(error));
        onClose();
      },
    );
    return () => {
      live = false;
    };
  }, [api, repo]);
  const rows: readonly PlanRow[] = read ?? names.map((name) => ({ name, merged: true, only: 0, upstream: null }));
  const refs = knownOf(repo).refs;
  const locals = rows.filter((row) => refs?.branches.some((branch) => branch.name === row.name) ?? true);
  const remoteNames = rows.filter((row) => !locals.includes(row));
  const upstreams = locals.filter((row) => row.upstream !== null);
  const [remotes, setRemotes] = useState(false);
  const [wider, setWider] = useState<readonly PlanRow[] | null>(null);
  const toggle = (next: boolean): void => {
    setRemotes(next);
    if (!next || wider !== null) return;
    const names = [...rows.map((row) => row.name), ...upstreams.flatMap((row) => (row.upstream === null || rows.some((other) => other.name === row.upstream) ? [] : [row.upstream]))];
    api.call('branchDeletePlan', { repo, names }).then(
      (result) => setWider(result.rows),
      () => {},
    );
  };
  const shown = remotes && wider !== null ? rows.map((row) => wider.find((item) => item.name === row.name) ?? row) : rows;
  const ready = plans3.deleteBranches(shown, (remotes && upstreams.length > 0) || remoteNames.length > 0);
  const plan = read === null ? { ...ready, items: rows.map((row) => ({ text: row.name })) } : ready;
  const choice =
    upstreams.length === 0 ? null : (
      <api.Checkbox checked={remotes} onChange={toggle}>
        {upstreams.length === 1 ? `Delete the remote branch ${upstreams[0]?.upstream ?? ''} too` : `Delete the remote branches too (${upstreams.length})`}
      </api.Checkbox>
    );
  const run = async (): Promise<{ operation: GitOperationView }> => {
    const answer = await api.call('branchDelete', { repo, names: rows.map((row) => row.name), remotes, force: rows.some((row) => !row.merged), seen });
    offerUndo(api, repo, rows.length === 1 ? `Deleted the branch ${rows[0]?.name ?? ''}.` : `Deleted ${rows.length} branches.`, answer);
    return answer;
  };
  return <ChoiceConfirm api={api} plan={plan} choice={choice} wait={read === null ? 'Looking for commits that only these branches have…' : null} onClose={onClose} onRun={run} />;
}

export async function deleteBranches(region: RegionProps, names: readonly string[]): Promise<void> {
  const { api, page } = region;
  const repo = page.repo;
  if (repo === null || names.length === 0) return;
  const head = knownOf(repo).info?.head.branch ?? null;
  const shown = [...new Set(names.map(refName))].filter((name) => name !== head);
  if (shown.length < names.length && head !== null && names.map(refName).includes(head)) api.notice(`${head} is the current branch. It stays.`);
  const refs = knownOf(repo).refs;
  const folderOf = (name: string): string | null => refs?.branches.find((branch) => branch.name === name)?.worktree ?? null;
  const held = shown.filter((name) => folderOf(name) !== null);
  const worktree = shown.length === 1 && held.length === 1 ? refs?.worktrees.find((item) => item.branch === held[0] && !item.main) : undefined;
  if (worktree !== undefined) {
    const name = held[0] ?? '';
    if (!(await confirm(plans3.worktreeFirst(name, worktree.path)))) return;
    const removed = await removeWorktree(region, worktree.path, name, null, worktree.missing).catch((error: unknown) => {
      api.notice(messageOf(error));
      return false;
    });
    if (!removed) return;
  } else if (held.length > 0) api.notice(held.length === 1 ? `${held[0]} stays, because a worktree has it checked out.` : `${held.length} branches stay, because worktrees have them checked out: ${held.join(', ')}.`);
  const free = worktree === undefined ? shown.filter((name) => !held.includes(name)) : shown;
  if (free.length === 0) return;
  show((close) => <DeleteBranchesDialog region={region} repo={repo} names={free} onClose={close} />);
}

function TrackDialog({ region, repo, name, onClose }: { region: RegionProps; repo: string; name: string; onClose(): void }) {
  const { api } = region;
  const branch = useKnownRefs(api, repo)?.branches.find((item) => item.name === name);
  const [upstream, setUpstream] = useState<string | null>(branch?.upstream ?? null);
  const [off, setOff] = useState(false);
  const command = off ? line('branch', '--unset-upstream', name) : line('branch', `--set-upstream-to=${upstream ?? '<remote branch>'}`, name);
  return (
    <GitDialog
      api={api}
      repo={repo}
      title={`Track: ${name}`}
      command={command}
      confirm={off ? 'Stop tracking' : 'Track'}
      busyText="Track…"
      off={!off && upstream === null ? 'Pick a remote branch' : null}
      onClose={onClose}
      onRun={() => api.call('branchTrack', { repo, name, upstream: off ? null : upstream })}
    >
      <p className="text-muted">Upstream now: {branch?.upstream ?? 'none'}</p>
      <api.Radio name="git-track" checked={!off} onChange={() => setOff(false)}>
        Track a remote branch
      </api.Radio>
      {!off && <BranchPicker api={api} repo={repo} label="Remote branch" value={upstream} onChange={setUpstream} kinds={['remote']} />}
      <api.Radio name="git-track" checked={off} onChange={() => setOff(true)} disabled={branch?.upstream == null}>
        Stop tracking
      </api.Radio>
    </GitDialog>
  );
}

export function openTrack(region: RegionProps, name: string): void {
  const repo = region.page.repo;
  if (repo !== null) show((close) => <TrackDialog region={region} repo={repo} name={refName(name)} onClose={close} />);
}

export async function untrack(region: RegionProps, name: string): Promise<void> {
  const repo = region.page.repo;
  if (repo !== null) await start(region.api, () => region.api.call('branchTrack', { repo, name, upstream: null }));
}

export async function fastForward(region: RegionProps, names: readonly string[]): Promise<void> {
  const repo = region.page.repo;
  if (repo === null || names.length === 0) return;
  await start(region.api, () => region.api.call('fastForward', { repo, names: names.map(refName) }));
}

export async function selectStaleBranches(region: RegionProps): Promise<string[]> {
  const repo = region.page.repo;
  if (repo === null) return [];
  try {
    return (await region.api.call('staleBranches', { repo })).names;
  } catch (error) {
    region.api.notice(messageOf(error));
    return [];
  }
}

export function quickCheckout(region: RegionProps): void {
  if (region.page.repo !== null) setQuickLaunch(true, 'branches');
}

function RemoteSelect({ api, refs, value, onChange }: { api: GitUi; refs: RefsData | null | undefined; value: string | null; onChange(value: string): void }) {
  const remotes = refs?.remotes ?? [];
  if (remotes.length <= 1) return null;
  return <api.Select label="Remote" value={value ?? ''} options={remotes.map((remote) => ({ value: remote.name, label: remote.name, detail: remote.url }))} onChange={onChange} />;
}

function NewTagDialog({ region, repo, at: first, onClose }: { region: RegionProps; repo: string; at: string; onClose(): void }) {
  const { api } = region;
  const refs = api.useData('refs', repo);
  const [name, setName] = useState('');
  const [at, setAt] = useState(first);
  const [message, setMessage] = useState('');
  const [push, setPush] = useSettingChoice(api, 'createTagPush');
  const [picked, setPicked] = useState<string | null>(null);
  const remote = picked ?? refs?.remotes.find((item) => item.name === 'origin')?.name ?? refs?.remotes[0]?.name ?? null;
  const error = useNameCheck(api, repo, name, 'tag');
  const pushing = push && remote !== null;
  const command = `${message.trim() === '' ? line('tag', name || '<name>', shortRef(at)) : line('tag', '-a', name || '<name>', '-m', '<message>', shortRef(at))}${pushing ? ` && ${line('push', remote, `refs/tags/${name || '<name>'}`)}` : ''}`;
  return (
    <GitDialog api={api} repo={repo} title="New tag" command={command} confirm="Create tag" busyText="New tag…" off={name === '' ? 'Type a name' : error} onClose={onClose} onRun={() => api.call('tagCreate', { repo, name, at, message: message.trim() === '' ? null : message, push: pushing, remote: pushing ? remote : null })}>
      <NameField api={api} repo={repo} label="Tag name" value={name} onChange={setName} kind="tag" error={error} />
      <StartPoint api={api} repo={repo} value={at} onChange={setAt} label="Commit" />
      <label className="flex flex-col gap-1">
        <span className="text-muted">Message (with a message, the tag is annotated)</span>
        <textarea aria-label="Tag message" rows={3} className="field resize-y py-1" value={message} onChange={(event) => setMessage(event.target.value)} />
      </label>
      <api.Checkbox checked={push} onChange={setPush} disabled={(refs?.remotes.length ?? 0) === 0} title={(refs?.remotes.length ?? 0) === 0 ? 'The Repo has no remote' : undefined}>
        Push the tag
      </api.Checkbox>
      {push && <RemoteSelect api={api} refs={refs} value={remote} onChange={setPicked} />}
    </GitDialog>
  );
}

export function openNewTag(region: RegionProps, at?: string | null): void {
  const repo = region.page.repo;
  if (repo === null) return;
  const head = knownOf(repo).info?.head;
  const start = at ?? head?.branch ?? head?.sha ?? 'HEAD';
  show((close) => <NewTagDialog region={region} repo={repo} at={start} onClose={close} />);
}

function DeleteTagsDialog({ region, repo, names, onClose }: { region: RegionProps; repo: string; names: readonly string[]; onClose(): void }) {
  const { api } = region;
  const refs = api.useData('refs', repo);
  const [onRemote, setOnRemote] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const remote = picked ?? refs?.remotes.find((item) => item.name === 'origin')?.name ?? refs?.remotes[0]?.name ?? null;
  const tags = names.map((name) => ({ name, sha: refs?.tags.find((tag) => tag.name === name)?.sha ?? '' }));
  const target = onRemote ? remote : null;
  const plan = plans3.deleteTags(tags, target);
  const choice =
    remote === null ? null : (
      <div className="flex flex-col gap-1">
        <api.Checkbox checked={onRemote} onChange={setOnRemote}>
          Delete on the remote too
        </api.Checkbox>
        {onRemote && <RemoteSelect api={api} refs={refs} value={remote} onChange={setPicked} />}
      </div>
    );
  const run = async (): Promise<{ operation: GitOperationView }> => {
    const answer = await api.call('tagDelete', { repo, names: [...names], remote: target });
    offerUndo(api, repo, names.length === 1 ? `Deleted the tag ${names[0] ?? ''}.` : `Deleted ${names.length} tags.`, answer);
    return answer;
  };
  return <ChoiceConfirm api={api} plan={plan} choice={choice} onClose={onClose} onRun={run} />;
}

export async function deleteTags(region: RegionProps, names: readonly string[]): Promise<void> {
  const repo = region.page.repo;
  if (repo === null || names.length === 0) return;
  show((close) => <DeleteTagsDialog region={region} repo={repo} names={[...new Set(names.map(refName))]} onClose={close} />);
}

function PushTagsDialog({ region, repo, names, onClose }: { region: RegionProps; repo: string; names: readonly string[]; onClose(): void }) {
  const { api } = region;
  const refs = api.useData('refs', repo);
  const [picked, setPicked] = useState<string | null>(null);
  const remote = picked ?? refs?.remotes.find((item) => item.name === 'origin')?.name ?? refs?.remotes[0]?.name ?? null;
  return (
    <GitDialog
      api={api}
      repo={repo}
      title={names.length === 1 ? `Push the tag ${names[0] ?? ''}` : `Push ${names.length} tags`}
      command={line('push', remote ?? '<remote>', ...names.map((name) => `refs/tags/${name}`))}
      confirm="Push"
      busyText="Push tags…"
      off={remote === null ? 'The Repo has no remote' : null}
      onClose={onClose}
      onRun={() => api.call('pushTags', { repo, names: [...names], remote: remote ?? '', delete: false })}
    >
      <ul className="flex max-h-40 flex-col gap-0.5 overflow-y-auto font-mono">
        {names.map((name) => (
          <li key={name}>{name}</li>
        ))}
      </ul>
      <RemoteSelect api={api} refs={refs} value={remote} onChange={setPicked} />
    </GitDialog>
  );
}

export function openPushTags(region: RegionProps, names: readonly string[]): void {
  const repo = region.page.repo;
  if (repo !== null && names.length > 0) show((close) => <PushTagsDialog region={region} repo={repo} names={names.map(refName)} onClose={close} />);
}

type Details = { name: string; sha: string; tagger: string | null; time: number | null; message: string | null };

function TagDetailsDialog({ region, repo, name, onClose }: { region: RegionProps; repo: string; name: string; onClose(): void }) {
  const { api } = region;
  const [details, setDetails] = useState<Details | string | null>(null);
  useEffect(() => {
    let live = true;
    api.call('tagDetails', { repo, name }).then(
      (result) => live && setDetails(result),
      (error: unknown) => live && setDetails(messageOf(error)),
    );
    return () => {
      live = false;
    };
  }, [api, repo, name]);
  return (
    <api.Dialog
      title={`Tag ${name}`}
      onClose={onClose}
      footer={
        <button type="button" onClick={onClose} className="btn btn-secondary">
          Close
        </button>
      }
    >
      {details === null ? (
        <api.Wait text="Reading the tag…" />
      ) : typeof details === 'string' ? (
        <p className="text-red">{details}</p>
      ) : (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          <dt className="text-muted">Commit</dt>
          <dd className="font-mono">
            <button type="button" className="text-acc hover:underline" onClick={() => (onClose(), region.setPage({ view: 'commits', commit: details.sha, commits: [] }))}>
              {shortSha(details.sha)}
            </button>
          </dd>
          <dt className="text-muted">Kind</dt>
          <dd>{details.tagger === null ? 'Lightweight' : 'Annotated'}</dd>
          {details.tagger !== null && (
            <>
              <dt className="text-muted">Tagger</dt>
              <dd>{details.tagger}</dd>
            </>
          )}
          {details.time !== null && (
            <>
              <dt className="text-muted">Date</dt>
              <dd>{fullTime(details.time)}</dd>
            </>
          )}
          {details.message !== null && (
            <>
              <dt className="text-muted">Message</dt>
              <dd className="whitespace-pre-wrap">{details.message}</dd>
            </>
          )}
        </dl>
      )}
    </api.Dialog>
  );
}

export function showTagDetails(region: RegionProps, name: string): void {
  const repo = region.page.repo;
  if (repo !== null) show((close) => <TagDetailsDialog region={region} repo={repo} name={refName(name)} onClose={close} />);
}

export function compareWithCurrent(region: RegionProps, sha: string, time: number): void {
  const repo = region.page.repo;
  if (repo === null) return;
  const { refs, info } = knownOf(repo);
  const head = info?.head.sha ?? null;
  if (head === null || head === sha) return;
  const headTime = refs?.branches.find((branch) => branch.head)?.time ?? Date.now();
  const [older, newer] = time <= headTime ? [sha, head] : [head, sha];
  region.setPage({ view: 'commits', commit: newer, commits: [older, newer] });
}
