import type { GitServer } from '../../server.ts';
import { leanSteps, s4Titles, type GitPart } from '../../shared.ts';

export type LeanPart = GitPart<never, 'lean' | 'commitCount'>;

export async function commitsBetween(git: GitServer, folder: string, from: string, to: string): Promise<number | null> {
  const result = await git.api.core.repos.read({ folder, args: ['rev-list', '--count', '--end-of-options', `${from}..${to}`, '--'], kind: 'meta', wait: 'user' });
  const value = result.ok ? Number(result.stdout.trim()) : NaN;
  return Number.isInteger(value) && value >= 0 ? value : null;
}

export function createLean(git: GitServer): LeanPart {
  const folderOf = (repo: string): string => {
    const folder = git.repos.pathOf(repo);
    if (folder === null) throw new Error('The Repo is not open.');
    return folder;
  };
  return {
    data: {},
    actions: {
      lean: async ({ repo, step, name, target, noFf, deleteBranch }) => {
        const folder = folderOf(repo);
        const head = await git.api.core.repos.read({ folder, args: ['symbolic-ref', '--short', '-q', 'HEAD'], kind: 'meta', wait: 'user' });
        const current = head.ok ? head.stdout.trim() || null : null;
        const branch = name?.trim() || (step === 'start' ? '' : (current ?? ''));
        if (branch === '') throw new Error(step === 'start' ? 'Give a name.' : 'Check out the branch first.');
        if (step !== 'start' && branch === target) throw new Error(`The branch ${branch} is the main branch.`);
        const commits = step === 'finish' ? await commitsBetween(git, folder, target, branch) : null;
        return git.queue.runOperation(repo, { kind: 'lean', title: `${s4Titles.lean}: ${step} ${branch}`, steps: leanSteps(step, branch, target, noFf, deleteBranch, commits), network: false });
      },
      commitCount: ({ repo, from, to }) => commitsBetween(git, folderOf(repo), from, to),
    },
  };
}
