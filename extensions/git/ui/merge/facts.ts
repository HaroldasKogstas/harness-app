import type { z } from '@harness/extension-api';
import type { Refs, Repo } from '../../shared.ts';

export type RepoData = z.infer<typeof Repo>;
type RefsData = z.infer<typeof Refs>;

const known = new Map<string, RepoData>();
const knownRefs = new Map<string, RefsData>();

export function noteRepo(repo: string | null, data: RepoData | null | undefined, refs: RefsData | null | undefined): void {
  if (repo === null) return;
  if (data != null) known.set(repo, data);
  if (refs != null) knownRefs.set(repo, refs);
}

export const repoFacts = (repo: string | null): RepoData | undefined => (repo === null ? undefined : known.get(repo));

export const localBranch = (repo: string, name: string): boolean => knownRefs.get(repo)?.branches.some((branch) => branch.name === name) ?? true;

export const branchLabel = (data: RepoData | null | undefined): string => data?.head.branch ?? 'HEAD';
