import type { GitServer } from '../../server.ts';
import { Revision, checked, s3Titles, type GitPart } from '../../shared.ts';
import { lossesOf } from './losses.ts';
import { readerOf, textOf } from './merge.ts';

export type ResetPart = GitPart<never, 'reset' | 'resetPlan' | 'checkoutLosses' | 'undoCommit'>;

const shownCommits = 10;

export function createReset(git: GitServer): ResetPart {
  return {
    data: {},
    actions: {
      reset: ({ repo, to, mode, expect }) => git.queue.runOperation(repo, { kind: 'reset', title: s3Titles.reset, network: false, expect, steps: [{ args: ['reset', `--${mode}`, '--end-of-options', to] }] }),
      checkoutLosses: ({ repo, to }) => lossesOf(readerOf(git, repo), checked(Revision, to)),
      resetPlan: async ({ repo, to, from = 'HEAD' }) => {
        const reader = readerOf(git, repo);
        const { read } = reader;
        const range = `${checked(Revision, to)}..${checked(Revision, from)}`;
        const [lost, log, total, local, upstream] = await Promise.all([
          lossesOf(reader, to),
          read(['log', '--format=%H%x1f%s', '-n', String(shownCommits), range], 'log'),
          read(['rev-list', '--count', range], 'log'),
          read(['rev-list', '--count', range, '--not', '--remotes'], 'log'),
          read(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}']),
        ]);
        if (!log.ok || !total.ok) throw new Error(log.ok ? 'git could not count the commits.' : log.stderr.trim() || 'git could not read the commits.');
        const commits = textOf(log)
          .split('\n')
          .filter((line) => line !== '')
          .map((line) => {
            const [sha = '', subject = ''] = line.split('\x1f');
            return { sha, subject };
          });
        const count = Number(textOf(total)) || 0;
        const pushed = local.ok && (Number(textOf(local)) || 0) < count;
        const ref = textOf(upstream);
        return {
          lost,
          commits,
          more: Math.max(0, count - commits.length),
          pushed,
          remote: pushed ? (ref === '' ? 'the remote' : (ref.split('/')[0] ?? ref)) : null,
        };
      },
      undoCommit: async ({ repo, expect }) => {
        const message = await readerOf(git, repo).read(['log', '-1', '--format=%B', 'HEAD'], 'log');
        const result = await git.queue.runOperation(repo, { kind: 'undoCommit', title: s3Titles.undoCommit, network: false, expect, steps: [{ args: ['reset', '--soft', 'HEAD~1'] }] });
        if (message.ok && result.operation.state === 'done') await git.commitBox.giveBack(repo, message.stdout);
        return result;
      },
    },
  };
}
