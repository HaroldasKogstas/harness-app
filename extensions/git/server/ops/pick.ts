import type { GitServer } from '../../server.ts';
import { s3Titles, type GitPart } from '../../shared.ts';

export type PickPart = GitPart<never, 'cherryPick' | 'revert'>;

const parentArgs = (parent: number | null): string[] => (parent === null ? [] : ['-m', String(parent)]);

export function createPick(git: GitServer): PickPart {
  return {
    data: {},
    actions: {
      cherryPick: ({ repo, shas, origin, noCommit, parent, expect }) =>
        git.queue.runOperation(repo, { kind: 'cherryPick', title: s3Titles.cherryPick, network: false, expect, steps: [{ args: ['cherry-pick', ...(origin ? ['-x'] : []), ...(noCommit ? ['--no-commit'] : []), ...parentArgs(parent), '--end-of-options', ...shas] }] }),
      revert: ({ repo, sha, noCommit, parent, expect }) => git.queue.runOperation(repo, { kind: 'revert', title: s3Titles.revert, network: false, expect, steps: [{ args: ['revert', '--no-edit', ...(noCommit ? ['--no-commit'] : []), ...parentArgs(parent), '--end-of-options', sha] }] }),
    },
  };
}
