import fs from 'node:fs';
import path from 'node:path';
import type { GitFacts } from '@harness/extension-api';
import { skippedFileEvent } from '@harness/protocol/file-events';
import type { WorktreeRow } from '@harness/protocol/launch';
import { git, listWorktrees, quietDiff } from '../worktrees.ts';
import { oneRunAtATime } from './one-run.ts';
import { written } from './repo-watch.ts';

export type { GitFacts } from '@harness/extension-api';

const factsRuns = oneRunAtATime<GitFacts | null>();

const listRuns = oneRunAtATime<WorktreeRow[] | null>();

export function gitWorktrees(folder: string): Promise<WorktreeRow[] | null> {
  return listRuns(path.resolve(folder).toLowerCase(), async () =>
    (await listWorktrees(folder))?.map((item) => ({
      path: item.path,
      name: path.basename(item.path),
      branch: item.branch,
      commit: item.detached && item.head !== null ? item.head.slice(0, 7) : null,
      main: item.main,
      off: fs.existsSync(item.path) ? null : 'The folder is gone',
    })) ?? null,
  );
}

function lines(shortstat: string | null): [number, number] {
  return [Number(/(\d+) insertion/.exec(shortstat ?? '')?.[1] ?? 0), Number(/(\d+) deletion/.exec(shortstat ?? '')?.[1] ?? 0)];
}

export function gitFacts(folder: string): Promise<GitFacts | null> {
  return factsRuns(path.resolve(folder).toLowerCase(), () => readFacts(folder));
}

async function readFacts(folder: string): Promise<GitFacts | null> {
  if (!fs.existsSync(folder)) return null;
  const top = await git(folder, ['rev-parse', '--show-toplevel']);
  if (top === null) return null;
  const [branch, gitDir, commonDir, unstaged, staged] = await Promise.all([
    git(folder, ['symbolic-ref', '--short', '-q', 'HEAD']),
    git(folder, ['rev-parse', '--git-dir']),
    git(folder, ['rev-parse', '--git-common-dir']),
    git(folder, [...quietDiff, 'diff', '--shortstat']),
    git(folder, [...quietDiff, 'diff', '--cached', '--shortstat']),
  ]);
  const linked = gitDir !== null && commonDir !== null && path.resolve(folder, gitDir) !== path.resolve(folder, commonDir);
  const [addedUnstaged, removedUnstaged] = lines(unstaged);
  const [addedStaged, removedStaged] = lines(staged);
  return {
    branch: branch === '' ? null : branch,
    commit: branch === null || branch === '' ? await git(folder, ['rev-parse', '--short', 'HEAD']) : null,
    worktree: linked ? path.basename(top) : null,
    added: addedUnstaged + addedStaged,
    removed: removedUnstaged + removedStaged,
  };
}

export function watchGit(folder: string, listener: () => void): () => void {
  const unity = fs.existsSync(path.join(folder, 'ProjectSettings', 'ProjectVersion.txt'));
  let timer: NodeJS.Timeout | undefined;
  let watcher: fs.FSWatcher | undefined;
  try {
    watcher = fs.watch(folder, { recursive: true }, (event, name) => {
      if (timer !== undefined || (name !== null && (skippedFileEvent(name, unity) || (event === 'change' && !written(path.join(folder, name)))))) return;
      timer = setTimeout(() => {
        timer = undefined;
        listener();
      }, 300);
    });
    watcher.on('error', () => watcher?.close());
  } catch {
    return () => {};
  }
  return () => {
    clearTimeout(timer);
    watcher?.close();
  };
}
