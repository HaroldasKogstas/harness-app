import path from 'node:path';
import type { GitServer } from '../../server.ts';
import type { GitPart } from '../../shared.ts';

export type ActivityPart = GitPart<never, 'removeLock' | 'lockPlan'>;

const repoOf = (folder: string): string => path.resolve(folder).toLowerCase();

export function createActivity(git: GitServer): ActivityPart {
  const known = new Set<string>();
  git.api.core.repos.subscribeOperations(() => {
    for (const operation of git.api.core.repos.operations()) {
      if (operation.state !== 'unknown' || operation.endedAt === null || Date.now() - operation.endedAt > 60_000 || known.has(operation.id)) continue;
      known.add(operation.id);
      void Promise.resolve(git.refresh.actions.refresh({ repo: repoOf(operation.folder) })).catch(() => null);
    }
  });
  const folderOf = (repo: string): string => {
    const folder = git.repos.pathOf(repo);
    if (folder === null) throw new Error('The Repo is not open.');
    return folder;
  };
  return {
    data: {},
    actions: {
      removeLock: async ({ repo, sure }) => {
        const result = await git.api.core.repoLocks.remove(folderOf(repo), sure === true);
        if (result.error === null) await Promise.resolve(git.refresh.actions.refresh({ repo })).catch(() => null);
        return result;
      },
      lockPlan: async ({ repo }) => ({ lock: await git.api.core.repoLocks.check(folderOf(repo)) }),
    },
  };
}
