import type { z } from '@harness/extension-api';
import type { Refs, Repo } from '../../shared.ts';
import type { GitUi } from '../Page.tsx';

export type RepoData = z.infer<typeof Repo>;
export type RefsData = z.infer<typeof Refs>;

export type Choices = { fetchAll: boolean; fetchTags: boolean; prune: boolean; pullRebase: boolean; pullStash: boolean; pushTags: boolean };

export type Facts = { repo: RepoData | null; refs: RefsData | null; choices: Choices };

const known = new Map<string, Facts>();

export const pruneKey = 'fetch.prune';

export function useRemoteFacts(api: GitUi, repo: string | null): Facts {
  const before = repo === null ? undefined : known.get(repo);
  const data = api.useData('repo', repo) ?? before?.repo ?? null;
  const refs = api.useData('refs', repo) ?? before?.refs ?? null;
  const prune = api.useData('dialogMemory')?.choices[pruneKey];
  const facts: Facts = {
    repo: data,
    refs,
    choices: {
      fetchAll: api.useSetting('fetchAllRemotes'),
      fetchTags: api.useSetting('fetchAllTags'),
      prune: typeof prune === 'boolean' ? prune : true,
      pullRebase: api.useSetting('pullRebase'),
      pullStash: api.useSetting('pullStashAndReapply'),
      pushTags: api.useSetting('pushAllTags'),
    },
  };
  if (repo !== null) known.set(repo, facts);
  return facts;
}

export const factsOf = (repo: string | null): Facts | null => (repo === null ? null : (known.get(repo) ?? null));

export function splitRemoteRef(name: string, remotes: readonly string[]): { remote: string; branch: string } | null {
  const remote = [...remotes].sort((a, b) => b.length - a.length).find((item) => name.startsWith(`${item}/`));
  return remote === undefined ? null : { remote, branch: name.slice(remote.length + 1) };
}

export const remoteNames = (facts: Facts | null): string[] => facts?.refs?.remotes.map((remote) => remote.name) ?? [];

export function upstreamOf(facts: Facts | null, branch?: string): { remote: string; branch: string } | null {
  const ref = branch === undefined ? facts?.repo?.upstream?.ref : facts?.refs?.branches.find((item) => item.name === branch)?.upstream;
  if (ref == null) return null;
  return splitRemoteRef(ref.replace(/^refs\/remotes\//, ''), remoteNames(facts));
}

export function defaultRemoteOf(facts: Facts | null): string | null {
  const names = remoteNames(facts);
  return upstreamOf(facts)?.remote ?? (names.includes('origin') ? 'origin' : (names[0] ?? null));
}

export const currentBranchOf = (facts: Facts | null): string | null => (facts?.repo?.head.detached === true ? null : (facts?.repo?.head.branch ?? facts?.refs?.branches.find((branch) => branch.head)?.name ?? null));

export const remoteBranchesOf = (facts: Facts | null, remote: string): string[] => {
  const found = facts?.refs?.remotes.find((item) => item.name === remote);
  return (found?.branches ?? []).map((branch) => (branch.name.startsWith(`${remote}/`) ? branch.name.slice(remote.length + 1) : branch.name)).filter((name) => name !== 'HEAD');
};
