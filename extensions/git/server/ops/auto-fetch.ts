import fs from 'node:fs';
import path from 'node:path';
import type { GitOperationView } from '@harness/extension-api';
import type { GitServer } from '../../server.ts';
import { repoIdOf } from '../repos.ts';
import { remoteUrls } from './web.ts';

export type AutoFetch = { signIn(repo: string): boolean; note(repo: string, view: GitOperationView): void; stop(): void };

const devMs = Number(process.env['HARNESS_DEV_AUTO_FETCH_MS']) || null;
const everyMs = devMs ?? 10 * 60_000;
const tickMs = devMs ?? 60_000;
const networkKinds = new Set(['fetch', 'pull', 'push', 'pushTags', 'clone']);

function fetchedAt(folders: ReadonlyArray<string | undefined>): number {
  let newest = 0;
  for (const folder of folders) {
    if (folder === undefined) continue;
    const stat = fs.statSync(path.join(folder, 'FETCH_HEAD'), { throwIfNoEntry: false });
    if (stat !== undefined) newest = Math.max(newest, stat.mtimeMs);
  }
  return newest;
}

export function createAutoFetch(git: GitServer): AutoFetch {
  const signIns = new Set<string>();
  const tried = new Map<string, number>();
  const running = new Set<string>();

  const networkRuns = (repo: string): boolean => git.api.core.repos.operations().some((operation) => operation.endedAt === null && networkKinds.has(operation.kind) && repoIdOf(operation.folder) === repo);

  async function fetchIfDue(repo: string): Promise<void> {
    const folder = git.repos.pathOf(repo);
    if (folder === null || running.has(repo) || networkRuns(repo)) return;
    const data = await git.state.data.repo(repo);
    if (data === null || data.error !== null || data.bare) return;
    const last = Math.max(fetchedAt([data.gitDir, data.commonDir]), tried.get(repo) ?? 0);
    if (Date.now() - last < everyMs) return;
    if ((await remoteUrls(git, folder)).size === 0) return;
    tried.set(repo, Date.now());
    running.add(repo);
    try {
      await git.remote.actions.fetch({ repo, remote: null, all: git.api.settings.get('fetchAllRemotes') === true, prune: true, tags: git.api.settings.get('fetchAllTags') === true, automatic: true });
    } finally {
      running.delete(repo);
    }
  }

  function tick(): void {
    if (git.api.settings.get('autoFetch') === false) return;
    for (const repo of git.refresh.shownIds()) void fetchIfDue(repo).catch(() => {});
  }

  const timer = setInterval(tick, tickMs);
  timer.unref?.();

  return {
    signIn: (repo) => signIns.has(repo),
    note(repo, view) {
      if (!networkKinds.has(view.kind)) return;
      const before = signIns.has(repo);
      if (view.automatic && view.failure === 'auth') signIns.add(repo);
      else if (!view.automatic && view.state === 'done') signIns.delete(repo);
      if (before !== signIns.has(repo)) git.api.changed('tabs');
    },
    stop: () => clearInterval(timer),
  };
}
