import type { GitOperationStart, GitOperationView } from '@harness/extension-api';
import type { GitServer } from '../../server.ts';

export type OperationStart = Omit<GitOperationStart, 'folder'>;

export type Queue = { runOperation(repo: string, start: OperationStart): Promise<{ operation: GitOperationView }> };

export function createQueue(git: GitServer): Queue {
  return {
    async runOperation(repo, start) {
      const folder = git.repos.pathOf(repo);
      if (folder === null) throw new Error('The Repo is not open.');
      const operation = await git.api.core.repos.run({ ...start, folder });
      await Promise.resolve(git.refresh.actions.refresh({ repo })).catch(() => null);
      return { operation };
    },
  };
}
