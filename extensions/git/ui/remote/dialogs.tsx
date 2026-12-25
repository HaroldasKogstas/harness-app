import { useEffect, useState } from 'react';
import type { GitUi } from '../Page.tsx';
import { followHead } from '../CommitList.tsx';
import { confirm } from '../confirm.tsx';
import { GitDialog } from '../dialog/GitDialog.tsx';
import { endAtConflict, RefCombo, stashHelp, useMemoryChoice, useSettingChoice } from '../dialog/parts.tsx';
import { canPullFirst } from '../dialog/texts.ts';
import { openDialog } from '../dialog/host.tsx';
import { currentBranchOf, defaultRemoteOf, pruneKey, type Facts, remoteBranchesOf, upstreamOf, useRemoteFacts } from './facts.ts';
import { Field } from './field.tsx';
import { pushWithConfirm, type PushInput, type PushTarget } from './push.ts';
import { RemoteDialog } from './setup.tsx';

export const noRemote = 'The Repo has no remote';
const detached = 'HEAD is detached. Check out a branch first.';

const line = (parts: ReadonlyArray<string | false | null | undefined>): string => parts.filter((part): part is string => typeof part === 'string' && part !== '').join(' ');

function useVerbose(api: GitUi): string | null {
  return api.useSetting('verboseGitOutput') ? '--verbose' : null;
}

function remoteOptions(facts: Facts) {
  return (facts.refs?.remotes ?? []).map((remote) => ({ value: remote.name, label: remote.name, detail: remote.url }));
}

export function FetchDialog({ api, repo, remote: asked, onClose }: { api: GitUi; repo: string; remote: string | null; onClose(): void }) {
  const facts = useRemoteFacts(api, repo);
  const options = remoteOptions(facts);
  const [picked, setPicked] = useState<string | null>(asked);
  const [all, setAll] = useSettingChoice(api, 'fetchAllRemotes');
  const [prune, setPrune] = useMemoryChoice(api, pruneKey, true);
  const [tags, setTags] = useSettingChoice(api, 'fetchAllTags');
  const verbose = useVerbose(api);
  const remote = picked ?? defaultRemoteOf(facts);
  const fetchAll = asked === null && all;
  const command = line(['git fetch --progress', verbose, prune && '--prune', tags && '--tags', fetchAll ? '--all' : remote]);
  return (
    <GitDialog
      api={api}
      repo={repo}
      title="Fetch"
      command={command}
      confirm="Fetch"
      off={options.length === 0 ? noRemote : null}
      onRun={() => api.call('fetch', { repo, remote, all: fetchAll, prune, tags, automatic: false })}
      onClose={onClose}
    >
      <Field label="Remote">
        <api.Select label="Remote" value={remote ?? ''} options={options} onChange={(value: string) => setPicked(value)} disabled={fetchAll} className="min-w-0 flex-1" />
      </Field>
      <div className="flex flex-col gap-1.5 pl-[132px]">
        {asked === null && (
          <api.Checkbox checked={all} onChange={setAll}>
            Fetch all remotes
          </api.Checkbox>
        )}
        <api.Checkbox checked={prune} onChange={setPrune}>
          Prune: remove the remote branches that are gone on the remote
        </api.Checkbox>
        <api.Checkbox checked={tags} onChange={setTags}>
          Fetch all tags
        </api.Checkbox>
      </div>
    </GitDialog>
  );
}

export function PullDialog({ api, repo, branch: asked, onDone, onClose }: { api: GitUi; repo: string; branch: string | null; onDone(): void; onClose(): void }) {
  const facts = useRemoteFacts(api, repo);
  const options = remoteOptions(facts);
  const current = currentBranchOf(facts);
  const locals = facts.refs?.branches.map((branch) => branch.name) ?? [];
  const into = asked !== null && locals.includes(asked) && asked !== current ? asked : null;
  const target = into ?? current;
  const upstream = target === null ? null : upstreamOf(facts, target);
  const [pickedRemote, setRemote] = useState<string | null>(null);
  const [pickedBranch, setBranch] = useState<string | null>(null);
  const [rebase, setRebase] = useSettingChoice(api, 'pullRebase');
  const [stash, setStash] = useSettingChoice(api, 'pullStashAndReapply');
  const verbose = useVerbose(api);
  const remote = pickedRemote ?? upstream?.remote ?? defaultRemoteOf(facts) ?? '';
  const branches = remoteBranchesOf(facts, remote);
  const branch = pickedBranch ?? (upstream !== null && upstream.remote === remote ? upstream.branch : target !== null && branches.includes(target) ? target : (branches[0] ?? ''));
  const all = (facts.refs?.remotes ?? []).flatMap((item) => remoteBranchesOf(facts, item.name).map((name) => ({ remote: item.name, branch: name, value: `${item.name}/${name}` })));
  const command =
    into !== null
      ? line(['git fetch --progress', verbose, remote, `refs/heads/${branch}:refs/heads/${into}`])
      : line(['git pull --progress', verbose, rebase ? '--rebase' : '--no-rebase --no-edit', stash && '--autostash', remote, branch]);
  const own = into !== null && upstream !== null && upstream.remote === remote && upstream.branch === branch ? (facts.refs?.branches.find((item) => item.name === into)?.ahead ?? 0) : 0;
  const off = options.length === 0 ? noRemote : target === null ? detached : branch === '' ? 'The remote has no branch' : own > 0 ? `Check out ${into} first` : null;
  return (
    <GitDialog
      api={api}
      repo={repo}
      title="Pull"
      command={command}
      confirm="Pull"
      sessions
      off={off}
      onRun={() => endAtConflict(api.call('pull', { repo, remote, branch, rebase: into === null && rebase, stash: into === null && stash, into }))}
      onDone={(operation) => into === null && operation !== null && onDone()}
      onClose={onClose}
      help={stashHelp('Stash and Pull', into !== null || stash, () => setStash(true))}
    >
      <Field label="Remote branch">
        <RefCombo
          api={api}
          label="Remote branch"
          value={branch === '' ? '' : `${remote}/${branch}`}
          options={all.map((item) => ({ value: item.value, label: item.value }))}
          onChange={(value) => {
            const found = all.find((item) => item.value === value);
            if (found === undefined) return;
            setRemote(found.remote);
            setBranch(found.branch);
          }}
          className="min-w-0 flex-1"
        />
      </Field>
      <Field label="Into">
        <span className="truncate font-mono text-sm">{target ?? 'No branch'}</span>
        {into === null && target !== null && <span className="text-faint">the current branch</span>}
      </Field>
      {into === null ? (
        <div className="flex flex-col gap-1.5 pl-[132px]">
          <api.Checkbox checked={rebase} onChange={setRebase}>
            Rebase instead of merge
          </api.Checkbox>
          <api.Checkbox checked={stash} onChange={setStash}>
            Stash and reapply local changes
          </api.Checkbox>
        </div>
      ) : own > 0 ? (
        <p className="text-acc2">{`${into} is not checked out, and it has ${plural(own, 'commit')} that ${remote}/${branch} does not have. Check out ${into} first, then pull.`}</p>
      ) : (
        <p className="text-muted">The branch is not checked out. The pull is a fetch into it, and it works only as a fast-forward.</p>
      )}
    </GitDialog>
  );
}

type Plan = { rows: Array<{ local: string; remote: string; name: string; seen: string | null; ahead: number; behind: number }>; submodules: string[] };

const plural = (count: number, one: string): string => `${count} ${one}${count === 1 ? '' : 's'}`;

function usePushPlan(api: GitUi, repo: string, targets: readonly PushTarget[]): Plan | null {
  const [plan, setPlan] = useState<Plan | null>(null);
  const key = JSON.stringify(targets);
  const refs = api.useData('refs', repo);
  useEffect(() => {
    const branches = JSON.parse(key) as PushTarget[];
    if (branches.length === 0 || branches.some((branch) => branch.remote === '' || branch.name === '')) {
      setPlan(null);
      return;
    }
    let live = true;
    api.call('pushPlan', { repo, branches }).then(
      (answer) => live && setPlan(answer),
      () => live && setPlan(null),
    );
    return () => {
      live = false;
    };
  }, [api, repo, key, refs?.version]);
  return plan;
}

export function pullThenPush(api: GitUi, repo: string, branch: string, branches: readonly string[] | null): void {
  const push = (): void => {
    followHead(repo);
    openDialog((close) => <PushDialog api={api} repo={repo} branches={branches} upTo={null} onClose={close} />);
  };
  openDialog((close) => <PullDialog api={api} repo={repo} branch={branch} onDone={push} onClose={close} />);
}

export function PushDialog({ api, repo, branches: asked, upTo, onClose }: { api: GitUi; repo: string; branches: readonly string[] | null; upTo: string | null; onClose(): void }) {
  const facts = useRemoteFacts(api, repo);
  const options = remoteOptions(facts);
  const current = currentBranchOf(facts);
  const [pickedLocal, setLocal] = useState<string | null>(null);
  const many = asked !== null && asked.length > 1;
  const locals = many ? [...asked] : pickedLocal !== null ? [pickedLocal] : asked !== null && asked.length === 1 ? [...asked] : current === null ? [] : [current];
  const first = locals[0] ?? null;
  const upstream = first === null ? null : upstreamOf(facts, first);
  const [pickedRemote, setRemote] = useState<string | null>(null);
  const [pickedName, setName] = useState<string | null>(null);
  const [tags, setTags] = useSettingChoice(api, 'pushAllTags');
  const [pickedForce, setForce] = useState<boolean | null>(null);
  const [pickedTrack, setTrack] = useState<boolean | null>(null);
  const [custom, setCustom] = useState(false);
  const [refspec, setRefspec] = useState('');
  const verbose = useVerbose(api);
  const remote = pickedRemote ?? upstream?.remote ?? defaultRemoteOf(facts) ?? '';
  const single = locals.length === 1;
  const name = single ? (pickedName ?? (upstream !== null && upstream.remote === remote ? upstream.branch : (first ?? ''))) : '';
  const targets: PushTarget[] = locals.map((local) => ({ local, remote, name: single ? name.trim() : (upstreamOf(facts, local)?.remote === remote ? (upstreamOf(facts, local)?.branch ?? local) : local) }));
  const track = pickedTrack ?? (single && (upstream === null || upstream.remote !== remote || upstream.branch !== name.trim()));
  const ownSpec = custom && refspec.trim() !== '' ? refspec.trim() : null;
  const plan = usePushPlan(api, repo, ownSpec === null ? targets : []);
  const canForce = upTo === null && ownSpec === null;
  const rewritten = single && first === current && facts.repo?.upstream?.rewritten === true && upstream !== null && upstream.remote === remote && upstream.branch === name.trim();
  const force = pickedForce ?? rewritten;
  const input: PushInput = { repo, branches: targets, tags, force: canForce && force, track: upTo === null && ownSpec === null && track, refspec: ownSpec, upTo };

  const head = ['git push --progress', verbose];
  const command =
    ownSpec !== null
      ? line([...head, tags && '--tags', remote, ownSpec])
      : upTo !== null
        ? line([...head, tags && '--tags', remote, `${upTo.slice(0, 7)}:refs/heads/${name.trim()}`])
        : line([...head, targets.length > 1 && '--atomic', input.track && '--set-upstream', tags && '--tags', ...(input.force ? targets.map((target) => `--force-with-lease=refs/heads/${target.name}:<${target.remote}/${target.name}>`) : []), remote, ...targets.map((target) => `refs/heads/${target.local}:refs/heads/${target.name}`)]);

  if (options.length === 0) {
    return (
      <api.Dialog
        title="Push"
        onClose={onClose}
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={() => openDialog((close) => <RemoteDialog api={api} repo={repo} was={null} onClose={close} />)}>
              Add a remote…
            </button>
          </>
        }
      >
        <p className="text-muted">This repository has no remote. Add a remote to push to it.</p>
      </api.Dialog>
    );
  }

  const off = locals.length === 0 ? detached : remote === '' ? noRemote : targets.some((target) => target.name === '') && ownSpec === null ? 'Type the name of the remote branch' : null;
  const behind = plan?.rows.filter((row) => row.seen !== null && row.behind > 0) ?? [];
  const mustCheckOut = single && first !== null && first !== current && behind.some((row) => row.ahead > 0);
  const pullFirst =
    single && upTo === null && first !== null && !mustCheckOut ? (
      <button
        type="button"
        className="btn btn-secondary h-7 flex-none"
        onClick={() => {
          onClose();
          pullThenPush(api, repo, first, asked);
        }}
      >
        Pull first…
      </button>
    ) : null;

  return (
    <GitDialog
      api={api}
      repo={repo}
      title={upTo === null ? 'Push' : `Push ${first ?? ''} up to ${upTo.slice(0, 7)}`}
      command={command}
      confirm={input.force ? 'Force push' : 'Push'}
      busyText="Push…"
      off={off}
      onRun={() => pushWithConfirm({ plan: (branches) => api.call('pushPlan', { repo, branches }), ask: confirm, push: (value) => api.call('push', value) }, input)}
      onClose={onClose}
      help={(failed) => (canPullFirst(failed) ? pullFirst : null)}
    >
      <Field label={many ? 'Branches' : 'Branch'}>
        {many || upTo !== null ? (
          <span className="min-w-0 truncate font-mono text-sm" title={locals.join('\n')}>
            {locals.join(', ')}
          </span>
        ) : (
          <RefCombo
            api={api}
            label="Branch"
            value={first ?? ''}
            options={(facts.refs?.branches ?? []).map((branch) => ({ value: branch.name, label: branch.name }))}
            onChange={(value) => {
              setLocal(value);
              setName(null);
              setTrack(null);
            }}
            placeholder="No branch"
            className="min-w-0 flex-1"
          />
        )}
      </Field>
      <Field label="Remote">
        <api.Select
          label="Remote"
          value={remote}
          options={options}
          onChange={(value) => {
            setRemote(value);
            setName(null);
          }}
          className="min-w-0 flex-1"
        />
      </Field>
      {single && (
        <Field label="Remote branch">
          <RefCombo api={api} label="Remote branch" value={name} options={remoteBranchesOf(facts, remote).map((item) => ({ value: item, label: item }))} onChange={setName} free disabled={ownSpec !== null} placeholder="The name on the remote" className="min-w-0 flex-1" />
        </Field>
      )}
      <div className="flex flex-col gap-1.5 pl-[132px]">
        <api.Checkbox checked={tags} onChange={setTags}>
          Push all tags
        </api.Checkbox>
        {upTo === null && (
          <api.Checkbox checked={track} onChange={setTrack} disabled={ownSpec !== null}>
            Track this remote branch
          </api.Checkbox>
        )}
        {canForce && (
          <api.Checkbox checked={force} onChange={setForce} title="It asks first, and it stops when the remote branch moved since the last fetch">
            Force push, with lease
          </api.Checkbox>
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        <button type="button" aria-expanded={custom} className="self-start text-sm text-muted hover:text-text in-data-phone:min-h-11" onClick={() => setCustom(!custom)}>
          {custom ? '▾' : '▸'} Custom refspec
        </button>
        {custom && <input aria-label="Custom refspec" placeholder="refs/heads/main:refs/heads/release" className="field h-7 font-mono text-sm" value={refspec} onChange={(event) => setRefspec(event.target.value)} />}
      </div>
      {plan !== null && ownSpec === null && (
        <ul className="flex flex-col gap-0.5 text-sm text-muted">
          {plan.rows.map((row) => (
            <li key={`${row.local}:${row.remote}/${row.name}`} className="flex font-mono in-data-phone:block in-data-phone:[overflow-wrap:anywhere]">
              <span className="truncate in-data-phone:whitespace-normal">
                {row.local} → {row.remote}/{row.name}
              </span>
              <span className="flex-none whitespace-pre-wrap">
                {': '}
                {row.seen !== null ? (row.ahead === 0 && row.behind === 0 ? 'up to date' : [row.ahead > 0 && `${plural(row.ahead, 'commit')} to push`, row.behind > 0 && `${plural(row.behind, 'commit')} only on the remote`].filter(Boolean).join(', ')) : row.ahead === 0 ? 'a new branch' : `a new branch, ${plural(row.ahead, 'commit')} not on a remote`}
              </span>
            </li>
          ))}
        </ul>
      )}
      {rewritten && input.force && <p className="text-acc2">{first} was rewritten here after its last push. The push replaces the old commits on the remote.</p>}
      {behind.length > 0 && !input.force && (
        <div className="flex items-center gap-3">
          <p className="min-w-0 flex-1 text-acc2">The remote has commits that the branch does not have, so it refuses the push.{mustCheckOut ? ` Check out ${first} and pull first.` : ''}</p>
          {pullFirst}
        </div>
      )}
      {plan !== null && plan.submodules.length > 0 && <p className="text-acc2">These submodules have commits that are not pushed: {plan.submodules.join(', ')}. Push them first, or other people cannot check out this commit.</p>}
    </GitDialog>
  );
}
