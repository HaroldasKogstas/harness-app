import type { GitServer } from '../../server.ts';
import { leanSteps, s4Titles, type GitPart } from '../../shared.ts';

export type LeanPart = GitPart<never, 'lean'>;

export function createLean(git: GitServer): LeanPart {
  return {
    data: {},
    actions: {
      lean: async ({ repo, step, name, target, noFf, deleteBranch }) => {
        const folder = git.repos.pathOf(repo);
        if (folder === null) throw new Error('The Repo is not open.');
        const head = await git.api.core.repos.read({ folder, args: ['symbolic-ref', '--short', '-q', 'HEAD'], kind: 'meta', wait: 'user' });
        const current = head.ok ? head.stdout.trim() || null : null;
        const branch = name?.trim() || (step === 'start' ? '' : (current ?? ''));
        if (branch === '') throw new Error(step === 'start' ? 'Give a name.' : 'Check out the branch first.');
        if (step !== 'start' && branch === target) throw new Error(`The branch ${branch} is the main branch.`);
        return git.queue.runOperation(repo, { kind: 'lean', title: `${s4Titles.lean}: ${step} ${branch}`, steps: leanSteps(step, branch, target, noFf, deleteBranch), network: false });
      },
    },
  };
}
