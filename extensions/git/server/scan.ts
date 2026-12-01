import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { compareText } from '@harness/extension-api';
import type { GitServer } from '../server.ts';
import type { GitPart } from '../shared.ts';
import { repoIdOf } from './repos.ts';

export type ScanPart = GitPart<'scanRows', 'scan' | 'managerEdit'> & { opened(repo: string): Promise<void> };

type Job = { found: string[]; done: boolean; error: string | null };

const skipped = new Set(['node_modules', 'appdata', 'application data', 'library', 'temp', 'obj', '$recycle.bin', 'system volume information', 'windows', 'program files', 'program files (x86)', 'programdata']);
const folderLimit = 200_000;
const readsAtOnce = 16;
const recentShown = 10;
const jobsKept = 3;

export async function findRepos(roots: readonly string[], depth: number, onFound: (folder: string) => void = () => {}): Promise<string[]> {
  const found: string[] = [];
  const seen = new Set<string>();
  let queue = roots.map((root) => ({ folder: path.resolve(root), level: 0 }));
  let visited = 0;
  while (queue.length > 0 && visited < folderLimit) {
    const batch = queue.slice(0, readsAtOnce);
    queue = queue.slice(readsAtOnce);
    const next = await Promise.all(
      batch.map(async ({ folder, level }) => {
        const key = folder.toLowerCase();
        if (seen.has(key)) return [];
        seen.add(key);
        visited++;
        let entries: fs.Dirent[];
        try {
          entries = await fs.promises.readdir(folder, { withFileTypes: true });
        } catch {
          return [];
        }
        if (entries.some((entry) => entry.name === '.git' && (entry.isDirectory() || entry.isFile()))) {
          found.push(folder);
          onFound(folder);
        }
        if (level >= depth) return [];
        return entries.filter((entry) => entry.isDirectory() && !entry.name.startsWith('.') && !skipped.has(entry.name.toLowerCase())).map((entry) => ({ folder: path.join(folder, entry.name), level: level + 1 }));
      }),
    );
    queue = [...next.flat(), ...queue];
  }
  return found.sort(compareText);
}

const isRepo = (folder: string): boolean => fs.existsSync(path.join(folder, '.git'));

export function createScan(git: GitServer): ScanPart {
  const jobs = new Map<string, Job>();
  let removed: Set<string> | null = null;
  let count = 0;

  const loadRemoved = async (): Promise<Set<string>> => {
    if (removed !== null) return removed;
    const [row] = await git.api.store.all<{ value: string | null }>('SELECT value FROM ext_git_state WHERE name = ?', ['manager']);
    let list: unknown = [];
    try {
      list = (JSON.parse(row?.value ?? '{}') as { removed?: unknown }).removed ?? [];
    } catch {}
    removed = new Set(Array.isArray(list) ? list.filter((item): item is string => typeof item === 'string') : []);
    return removed;
  };

  const saveRemoved = async (set: Set<string>): Promise<void> => {
    await git.api.store.run('INSERT INTO ext_git_state (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value', ['manager', JSON.stringify({ removed: [...set] })]);
  };

  const changedRows = (): void => {
    for (const job of jobs.keys()) git.api.changed('scanRows', job);
  };

  const roots = (): string[] => {
    const folders = git.api.settings.get('repoSourceFolders') as string[] | null | undefined;
    return folders === null || folders === undefined || folders.length === 0 ? [os.homedir()] : folders;
  };

  return {
    data: {
      scanRows: async (key) => {
        const job = jobs.get(key);
        if (job === undefined) return null;
        const gone = await loadRemoved();
        const known = await git.repos.known();
        const recent = new Set(
          known
            .filter((row) => row.usedAt !== null)
            .sort((a, b) => (b.usedAt ?? 0) - (a.usedAt ?? 0))
            .slice(0, recentShown)
            .map((row) => row.repo),
        );
        const names = new Map(known.map((row) => [row.repo, row.name]));
        const paths = new Map<string, string>();
        for (const row of known) paths.set(row.repo, row.path);
        for (const folder of job.found) if (!paths.has(repoIdOf(folder))) paths.set(repoIdOf(folder), folder);
        const rows = [...paths]
          .filter(([repo]) => !gone.has(repo))
          .map(([repo, folder]) => ({ path: folder, name: names.get(repo) ?? (path.basename(folder) || folder), valid: isRepo(folder), recent: recent.has(repo) }))
          .sort((a, b) => compareText(a.name, b.name) || compareText(a.path, b.path));
        return { rows, done: job.done, error: job.error };
      },
    },
    actions: {
      scan: () => {
        const id = `scan-${++count}`;
        const job: Job = { found: [], done: false, error: null };
        jobs.set(id, job);
        for (const old of [...jobs.keys()].slice(0, -jobsKept)) jobs.delete(old);
        const depth = Number(git.api.settings.get('repoScanDepth') ?? 5);
        void findRepos(roots(), Number.isFinite(depth) ? depth : 5, (folder) => {
          job.found.push(folder);
          git.api.changed('scanRows', id);
        })
          .then(
            (found) => {
              job.found = found;
            },
            (error: unknown) => {
              job.error = error instanceof Error ? error.message : String(error);
            },
          )
          .finally(() => {
            job.done = true;
            git.api.changed('scanRows', id);
          });
        return { job: id };
      },
      managerEdit: async ({ path: folder, name, remove }) => {
        const repo = repoIdOf(folder);
        if (name !== undefined) await git.repos.mark(repo, folder, { name });
        if (remove === true) {
          const set = await loadRemoved();
          set.add(repo);
          await saveRemoved(set);
        }
        changedRows();
        return null;
      },
    },
    opened: async (repo) => {
      const set = await loadRemoved();
      if (!set.delete(repo)) return;
      await saveRemoved(set);
      changedRows();
    },
  };
}
