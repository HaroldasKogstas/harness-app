import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { compareText } from '@harness/extension-api';
import type { GitServer } from '../server.ts';
import type { GitPart } from '../shared.ts';
import { forkAppRepos } from './fork-app.ts';

export type OffersPart = GitPart<'offers', 'sessionFolder'>;

type OfferRow = { path: string; name: string; branch: string | null; source: 'project' | 'worktree' | 'fork-app'; parent: string | null };

const keyOf = (folder: string): string => path.resolve(folder).toLowerCase();
const baseName = (folder: string): string => path.basename(folder) || folder;

export const localAppData = (): string => process.env['LOCALAPPDATA'] ?? path.join(os.homedir(), 'AppData', 'Local');

export function createOffers(git: GitServer): OffersPart {
  const { core } = git.api;

  async function branchOf(folder: string): Promise<string | null> {
    const result = await core.repos.read({ folder, args: ['symbolic-ref', '--short', '-q', 'HEAD'], kind: 'meta', wait: 'user' });
    return result.ok ? result.stdout.trim() || null : null;
  }

  async function projectRows(): Promise<OfferRow[]> {
    const projects = new Map<string, { path: string; name: string }>();
    for (const session of core.sessions.list()) {
      const project = session.project;
      if (project === null || project.folderGone || projects.has(keyOf(project.path))) continue;
      projects.set(keyOf(project.path), { path: project.path, name: project.name });
    }
    const groups = await Promise.all(
      [...projects.values()]
        .sort((one, two) => compareText(one.name, two.name))
        .map(async (project): Promise<OfferRow[]> => {
          const folders = await core.worktrees.folders(project.path);
          if (folders.length === 0) return [];
          const own = folders.find((folder) => keyOf(folder.path) === keyOf(project.path)) ?? folders.find((folder) => folder.main);
          const others = folders.filter((folder) => keyOf(folder.path) !== keyOf(project.path));
          return [
            { path: project.path, name: project.name, branch: own?.branch ?? null, source: 'project', parent: null },
            ...others.map((folder): OfferRow => ({ path: folder.path, name: baseName(folder.path), branch: folder.branch, source: 'worktree', parent: project.path })),
          ];
        }),
    );
    const own = new Set(groups.flatMap(([project]) => (project === undefined ? [] : [keyOf(project.path)])));
    const shown = new Set<string>();
    return groups.flat().filter((row) => {
      const key = keyOf(row.path);
      if (shown.has(key) || (row.source === 'worktree' && own.has(key))) return false;
      shown.add(key);
      return true;
    });
  }

  async function forkRows(): Promise<OfferRow[]> {
    const repos = (await forkAppRepos(localAppData())).filter((repo) => fs.existsSync(repo.path));
    return Promise.all(repos.map(async (repo): Promise<OfferRow> => ({ path: repo.path, name: repo.name, branch: await branchOf(repo.path), source: 'fork-app', parent: null })));
  }

  return {
    data: {
      offers: async () => {
        const [tabs, projects, fork] = await Promise.all([git.repos.data.tabs(), projectRows(), forkRows()]);
        const open = new Set(tabs.tabs.map((tab) => keyOf(tab.path)));
        return { ready: true, rows: [...projects, ...fork].filter((row) => !open.has(keyOf(row.path))) };
      },
    },
    actions: {
      sessionFolder: ({ sessionId }) => {
        const session = core.sessions.get(sessionId);
        return { folder: session?.folder ?? session?.project?.path ?? null };
      },
    },
  };
}
