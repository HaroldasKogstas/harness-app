import type { MenuEntry } from '@harness/extension-api';
import type { GitUi, RegionProps } from '../Page.tsx';
import { followHead } from '../CommitList.tsx';
import { confirm } from '../confirm.tsx';
import { openDialog } from '../dialog/host.tsx';
import { markFailureShown } from '../failures.ts';
import { plans3 } from '../dialog/plans.ts';
import { inTheWay } from '../dialog/texts.ts';
import { currentBranchOf, defaultRemoteOf, factsOf, remoteBranchesOf, upstreamOf } from './facts.ts';
import { FetchDialog, PullDialog, PushDialog } from './dialogs.tsx';
import { pushWithConfirm } from './push.ts';
import { CloneDialog, InitDialog, RemoteDialog } from './setup.tsx';

export type WebTarget = { commit: string } | { branch: string } | { home: true };

const pathPart = (text: string): string => encodeURIComponent(text).replaceAll('%2F', '/');

const fill = (pattern: string, values: Record<string, string>): string => pattern.replace(/\{(sha|branch|base)\}/g, (_, key: string) => pathPart(values[key] ?? ''));

function opened(region: RegionProps) {
  return (repo: string, name: string): void => region.setPage({ repo, name, view: 'commits', commit: null, commits: [] });
}

export function openFetch(region: RegionProps, remote: string | null = null): void {
  const repo = region.page.repo;
  if (repo === null) return;
  openDialog((close) => <FetchDialog api={region.api} repo={repo} remote={remote} onClose={close} />);
}

export function openPull(region: RegionProps, branch: string | null = null): void {
  const repo = region.page.repo;
  if (repo === null) return;
  openDialog((close) => <PullDialog api={region.api} repo={repo} branch={branch} onDone={() => followHead(repo)} onClose={close} />);
}

export function openPush(region: RegionProps, options: { branches?: readonly string[]; upTo?: string | null } = {}): void {
  const repo = region.page.repo;
  if (repo === null) return;
  openDialog((close) => <PushDialog api={region.api} repo={repo} branches={options.branches ?? null} upTo={options.upTo ?? null} onClose={close} />);
}

export async function quickFetch(region: RegionProps): Promise<void> {
  const repo = region.page.repo;
  const facts = factsOf(repo);
  if (repo === null || facts === null) return;
  const { choices } = facts;
  await region.api.call('fetch', { repo, remote: choices.fetchAll ? null : defaultRemoteOf(facts), all: choices.fetchAll, prune: choices.prune, tags: choices.fetchTags, automatic: false });
}

export async function quickPull(region: RegionProps): Promise<void> {
  const repo = region.page.repo;
  const facts = factsOf(repo);
  if (repo === null || facts === null) return;
  const upstream = upstreamOf(facts);
  if (upstream === null) {
    openPull(region);
    return;
  }
  const pull = (stash: boolean) => region.api.call('pull', { repo, ...upstream, rebase: facts.choices.pullRebase, stash, into: null });
  let { operation } = await pull(facts.choices.pullStash);
  if (operation.state === 'failed' && !facts.choices.pullStash && inTheWay(operation)) {
    markFailureShown(operation.id);
    if (!(await confirm(plans3.stashAndPull(operation.output)))) return;
    ({ operation } = await pull(true));
  }
  if (operation.state === 'done') followHead(repo);
}

export async function quickPush(region: RegionProps): Promise<void> {
  const repo = region.page.repo;
  const facts = factsOf(repo);
  const branch = currentBranchOf(facts);
  if (repo === null || facts === null || branch === null) return;
  const upstream = upstreamOf(facts);
  const remote = upstream?.remote ?? defaultRemoteOf(facts);
  if (remote === null) {
    openPush(region);
    return;
  }
  await region.api.call('push', { repo, branches: [{ local: branch, remote, name: upstream?.branch ?? branch }], tags: facts.choices.pushTags, force: false, track: upstream === null, refspec: null, upTo: null });
}

export async function forcePush(api: GitUi, repo: string | null): Promise<void> {
  const facts = factsOf(repo);
  const branch = currentBranchOf(facts);
  const upstream = upstreamOf(facts);
  if (repo === null || facts === null || branch === null || upstream === null) return;
  const input = { repo, branches: [{ local: branch, remote: upstream.remote, name: upstream.branch }], tags: facts.choices.pushTags, force: true, track: false, refspec: null, upTo: null };
  await pushWithConfirm({ plan: (branches) => api.call('pushPlan', { repo, branches }), ask: confirm, push: (value) => api.call('push', value) }, input);
}

export async function pushAfterCommit(region: RegionProps, rewrites: boolean): Promise<void> {
  const { api, page } = region;
  await (rewrites && upstreamOf(factsOf(page.repo)) !== null ? forcePush(api, page.repo) : quickPush(region));
}

export function openClone(region: RegionProps): void {
  openDialog((close) => <CloneDialog api={region.api} onClose={close} onOpened={opened(region)} />);
}

export function openInit(region: RegionProps, folder: string | null = null): void {
  openDialog((close) => <InitDialog api={region.api} folder={folder} onClose={close} onOpened={opened(region)} />);
}

export function openRemote(region: RegionProps, name: string | null): void {
  const repo = region.page.repo;
  if (repo === null) return;
  const remote = name === null ? undefined : factsOf(repo)?.refs?.remotes.find((item) => item.name === name);
  openDialog((close) => <RemoteDialog api={region.api} repo={repo} was={remote === undefined ? null : { name: remote.name, url: remote.url }} onClose={close} />);
}

async function removeRemote(region: RegionProps, name: string): Promise<void> {
  const repo = region.page.repo;
  if (repo === null) return;
  const count = factsOf(repo)?.refs?.remotes.find((item) => item.name === name)?.branches.length ?? 0;
  if (!(await confirm(plans3.removeRemote(name, count)))) return;
  await region.api.call('remoteRemove', { repo, name });
}

export function baseBranchOf(region: RegionProps, remote: string, branch: string): string {
  const names = remoteBranchesOf(factsOf(region.page.repo), remote);
  return ['main', 'master', 'develop'].find((name) => names.includes(name) && name !== branch) ?? names.find((name) => name !== branch) ?? 'main';
}

export async function createPullRequest(region: RegionProps, branch: string): Promise<void> {
  const { api, page } = region;
  const repo = page.repo;
  const facts = factsOf(repo);
  if (repo === null) return;
  const upstream = upstreamOf(facts, branch);
  const remote = upstream?.remote ?? defaultRemoteOf(facts);
  if (remote === null) {
    api.notice('The Repo has no remote. Add a remote, then push the branch.');
    return;
  }
  const name = upstream?.branch ?? branch;
  const links = await api.call('webLinks', { repo, remote });
  if (links.pullRequest === null) {
    api.notice(`The page does not know the pull request page of ${remote}.`);
    return;
  }
  if (!remoteBranchesOf(facts, remote).includes(name)) {
    if (!(await confirm(plans3.pushFirst(branch, remote)))) return;
    const { operation } = await api.call('push', { repo, branches: [{ local: branch, remote, name }], tags: false, force: false, track: true, refspec: null, upTo: null });
    if (operation.state !== 'done') return;
  }
  window.open(fill(links.pullRequest, { branch: name, base: baseBranchOf(region, remote, name) }), '_blank');
}

export async function openOnWeb(region: RegionProps, target: WebTarget): Promise<void> {
  const { api, page } = region;
  if (page.repo === null) return;
  const links = await api.call('webLinks', { repo: page.repo, remote: null });
  const pattern = 'commit' in target ? links.commit : 'branch' in target ? links.branch : links.home;
  if (pattern === null) {
    api.notice(links.home === null ? 'The remote has no web page.' : 'The page does not know this link for the site of the remote.');
    return;
  }
  const branch = 'branch' in target ? (splitBranch(region, target.branch) ?? target.branch) : '';
  window.open(fill(pattern, { sha: 'commit' in target ? target.commit : '', branch }), '_blank');
}

function splitBranch(region: RegionProps, name: string): string | null {
  const facts = factsOf(region.page.repo);
  const local = upstreamOf(facts, name);
  if (local !== null) return local.branch;
  const remote = (facts?.refs?.remotes ?? []).map((item) => item.name).find((item) => name.startsWith(`${item}/`));
  return remote === undefined ? null : name.slice(remote.length + 1);
}

export async function trustFolder(api: GitUi, folder: string): Promise<boolean> {
  if (!(await confirm(plans3.trustFolder(folder)))) return false;
  const { error } = await api.call('trustFolder', { path: folder });
  if (error !== null) api.notice(`The folder is not trusted. ${error}`);
  return error === null;
}

export const isUnsafe = (text: string): boolean => /dubious ownership|safe\.directory/i.test(text);

function background(region: RegionProps, work: Promise<unknown>): void {
  work.catch((error: unknown) => region.api.notice(error instanceof Error ? error.message : String(error)));
}

export function remoteMenu(region: RegionProps, remote: string | null): MenuEntry[][] {
  const { api } = region;
  const add: MenuEntry = { id: 'add-remote', label: 'Add New Remote…', run: () => openRemote(region, null) };
  if (remote === null) return [[add, { id: 'fetch-all', label: 'Fetch All Remotes', run: () => region.page.repo !== null && background(region, api.call('fetch', { repo: region.page.repo, remote: null, all: true, prune: factsOf(region.page.repo)?.choices.prune ?? true, tags: false, automatic: false })) }]];
  const url = factsOf(region.page.repo)?.refs?.remotes.find((item) => item.name === remote)?.url ?? '';
  return [
    [{ id: 'fetch-dialog', label: `Fetch '${remote}'…`, run: () => openFetch(region, remote) }],
    [
      { id: 'edit-remote', label: `Edit '${remote}'…`, run: () => openRemote(region, remote) },
      { id: 'remove-remote', label: `Delete '${remote}'…`, danger: true, run: () => removeRemote(region, remote) },
    ],
    [add],
    [{ id: 'copy-url', label: 'Copy Remote Address', ...(url === '' ? { off: 'The remote has no URL' } : {}), run: () => api.copy(url) }],
    [
      { id: 'fetch-remote', label: `Fetch '${remote}' Now`, run: () => region.page.repo !== null && background(region, api.call('fetch', { repo: region.page.repo, remote, all: false, prune: factsOf(region.page.repo)?.choices.prune ?? true, tags: factsOf(region.page.repo)?.choices.fetchTags ?? false, automatic: false })) },
      { id: 'open-web', label: 'Open in the Browser', run: () => openRemoteHome(region, remote) },
    ],
  ];
}

async function openRemoteHome(region: RegionProps, remote: string): Promise<void> {
  if (region.page.repo === null) return;
  const links = await region.api.call('webLinks', { repo: region.page.repo, remote });
  if (links.home === null) region.api.notice('The remote has no web page.');
  else window.open(links.home, '_blank');
}
