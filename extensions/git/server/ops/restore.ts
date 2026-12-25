import type { z } from '@harness/extension-api';
import type { GitServer } from '../../server.ts';
import { s3Titles, type Deleted, type GitPart } from '../../shared.ts';

export type RestorePart = GitPart<never, 'restoreDeleted'>;

type Gone = z.infer<typeof Deleted>;

export const nothingDeleted: Gone = { branches: [], tags: [], stashes: [], remotes: [] };

export function restoreSteps({ branches, tags, stashes, remotes }: Gone): Array<{ args: string[] }> {
  const pushes = new Map<string, Gone['remotes']>();
  for (const item of remotes) pushes.set(item.remote, [...(pushes.get(item.remote) ?? []), item]);
  return [
    ...[...pushes].map(([remote, refs]) => ({ args: ['push', '--progress', ...refs.map(({ ref }) => `--force-with-lease=${ref}:`), '--end-of-options', remote, ...refs.map(({ ref, sha }) => `${sha}:${ref}`)] })),
    ...branches.flatMap(({ name, sha, remote, merge }) => [
      { args: ['branch', '--no-track', '--end-of-options', name, sha] },
      ...(remote === null || merge === null ? [] : [{ args: ['config', `branch.${name}.remote`, remote] }, { args: ['config', `branch.${name}.merge`, merge] }]),
    ]),
    ...tags.map(({ name, sha }) => ({ args: ['tag', '--end-of-options', name, sha] })),
    ...[...stashes].reverse().map(({ sha, message }) => ({ args: ['stash', 'store', '-m', message, sha] })),
  ];
}

export function createRestore(git: GitServer): RestorePart {
  return {
    data: {},
    actions: {
      restoreDeleted: ({ repo, deleted }) => git.queue.runOperation(repo, { kind: 'restoreDeleted', title: s3Titles.restoreDeleted, network: deleted.remotes.length > 0, steps: restoreSteps(deleted) }),
    },
  };
}
