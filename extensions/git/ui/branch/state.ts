import type { z } from '@harness/extension-api';
import type { Refs, Repo, RepoView } from '../../shared.ts';
import type { GitUi } from '../Page.tsx';

export type RefsData = z.infer<typeof Refs>;
export type RepoData = z.infer<typeof Repo>;
export type ViewData = z.infer<typeof RepoView>;

export type BranchSettings = { submodules: boolean; checkoutStash: boolean; syncStash: boolean };

type Known = { refs: RefsData | null; info: RepoData | null; view: ViewData | null };

const known = new Map<string, Known>();
let settings: BranchSettings = { submodules: true, checkoutStash: false, syncStash: false };

export function useBranchState(api: GitUi, repo: string | null): void {
  const refs = api.useData('refs', repo);
  const info = api.useData('repo', repo);
  const view = api.useData('view', repo);
  settings = { submodules: api.useSetting('updateSubmodulesOnCheckout'), checkoutStash: api.useSetting('checkoutStashAndReapply'), syncStash: api.useSetting('checkoutAndSyncStashAndReapply') };
  if (repo !== null) known.set(repo, { refs: refs ?? null, info: info ?? null, view: view ?? null });
}

export function knownOf(repo: string | null): Known {
  return (repo === null ? undefined : known.get(repo)) ?? { refs: null, info: null, view: null };
}

export function useKnownRefs(api: GitUi, repo: string): RefsData | null {
  return api.useData('refs', repo) ?? knownOf(repo).refs;
}

export function useKnownInfo(api: GitUi, repo: string): RepoData | null {
  return api.useData('repo', repo) ?? knownOf(repo).info;
}

export function branchSettings(): BranchSettings {
  return settings;
}

export function remoteOf(refs: RefsData | null, name: string): { remote: string; branch: string } | null {
  const remote = [...(refs?.remotes ?? [])].sort((a, b) => b.name.length - a.name.length).find((item) => name.startsWith(`${item.name}/`));
  return remote === undefined ? null : { remote: remote.name, branch: name.slice(remote.name.length + 1) };
}

export function remoteSha(refs: RefsData | null, name: string): string | null {
  const split = remoteOf(refs, name);
  if (split === null) return null;
  return refs?.remotes.find((remote) => remote.name === split.remote)?.branches.find((branch) => branch.name === split.branch)?.sha ?? null;
}

export function changeCount(info: RepoData | null): number {
  return info === null ? 0 : info.counts.staged + info.counts.unstaged + info.counts.conflicted;
}

export function spaced(name: string, character: string): string {
  return name.replace(/\s/g, character);
}

export function folderCompletion(text: string, branches: readonly string[]): string | null {
  const folders = new Set<string>();
  for (const branch of branches) {
    const parts = branch.split('/');
    for (let index = 1; index < parts.length; index++) folders.add(`${parts.slice(0, index).join('/')}/`);
  }
  const lower = text.toLowerCase();
  const hits = [...folders].filter((folder) => folder.toLowerCase().startsWith(lower) && folder.length > text.length);
  if (hits.length === 0) return null;
  const nearest = hits.filter((folder) => !hits.some((other) => other !== folder && folder.toLowerCase().startsWith(other.toLowerCase())));
  if (nearest.length === 1) return nearest[0] ?? null;
  let common = nearest[0] ?? '';
  for (const hit of nearest) while (!hit.toLowerCase().startsWith(common.toLowerCase())) common = common.slice(0, -1);
  return common.length > text.length ? common : null;
}
