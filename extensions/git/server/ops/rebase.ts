import type { GitServer } from '../../server.ts';
import { s3Titles, type GitPart } from '../../shared.ts';

export type RebasePart = GitPart<never, 'rebase'>;

export const rebaseArgs = (onto: string, branch: string | null, autostash: boolean, updateRefs: boolean): string[] => ['rebase', autostash ? '--autostash' : '--no-autostash', updateRefs ? '--update-refs' : '--no-update-refs', '--end-of-options', onto, ...(branch === null ? [] : [branch])];

export function createRebase(git: GitServer): RebasePart {
  return {
    data: {},
    actions: {
      rebase: ({ repo, onto, branch, autostash, updateRefs, expect }) => git.queue.runOperation(repo, { kind: 'rebase', title: s3Titles.rebase, network: false, expect, steps: [{ args: rebaseArgs(onto, branch, autostash, updateRefs) }] }),
    },
  };
}
