import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { GitServer } from '../server.ts';
import type { GitPart } from '../shared.ts';
import { forkAppSettingsFile } from './fork-app.ts';
import { localAppData } from './offers.ts';
import { repoIdOf } from './repos.ts';

export type WorkspacesPart = GitPart<'workspaces', 'workspaceSave' | 'workspaceRemove' | 'workspaceSwitch' | 'tabMark'>;

type Stored = { name: string; position: number; repos: string[]; active: string | null };

export type ForkWorkspace = { name: string; repos: string[]; active: string | null };

const record = (value: unknown): Record<string, unknown> | null => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null);

const absolute = (item: unknown): string | null => (typeof item === 'string' && item.trim() !== '' && path.win32.isAbsolute(item.trim()) ? path.win32.normalize(item.trim()).replace(/[\\/]+$/, '') : null);

export function parseForkWorkspaces(text: string): { rows: ForkWorkspace[]; active: string | null } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch {
    return { rows: [], active: null };
  }
  const workspaces = record(record(parsed)?.['Workspaces']);
  const all = workspaces?.['All'];
  if (!Array.isArray(all)) return { rows: [], active: null };
  const seen = new Set<string>();
  const rows = all.flatMap((item): ForkWorkspace[] => {
    const workspace = record(item);
    const name = typeof workspace?.['Name'] === 'string' ? workspace['Name'].trim() : '';
    if (workspace === null || name === '' || seen.has(name.toLowerCase())) return [];
    seen.add(name.toLowerCase());
    const list = Array.isArray(workspace['Repositories']) ? workspace['Repositories'] : [];
    const repos = [...new Map(list.flatMap((repo) => (absolute(repo) === null ? [] : [[(absolute(repo) as string).toLowerCase(), absolute(repo) as string] as const]))).values()];
    return [{ name, repos, active: absolute(workspace['ActiveRepository']) }];
  });
  const active = typeof workspaces?.['ActiveWorkspace'] === 'string' ? workspaces['ActiveWorkspace'] : null;
  return { rows, active: rows.some((row) => row.name === active) ? active : (rows[0]?.name ?? null) };
}

export function createWorkspaces(git: GitServer): WorkspacesPart {
  const store = () => git.api.store;
  let loading: Promise<void> | null = null;
  let stored: Stored[] = [];
  let current: string | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  const serial = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work, work);
    queue = next.catch(() => {});
    return next;
  };

  const write = (row: Stored): Promise<void> =>
    store().run('INSERT INTO ext_git_workspaces (name, position, repos, active) VALUES (?, ?, ?, ?) ON CONFLICT (name) DO UPDATE SET position = excluded.position, repos = excluded.repos, active = excluded.active', [row.name, row.position, JSON.stringify(row.repos), row.active]);

  const writeCurrent = (name: string): Promise<void> => store().run('INSERT INTO ext_git_state (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value', ['workspace', name]);

  async function firstRows(): Promise<{ rows: ForkWorkspace[]; active: string | null }> {
    try {
      const fork = parseForkWorkspaces(await fs.readFile(forkAppSettingsFile(localAppData()), 'utf8'));
      if (fork.rows.length > 0) return fork;
    } catch {}
    return { rows: [{ name: 'Default', repos: [], active: null }], active: 'Default' };
  }

  const ready = (): Promise<void> =>
    (loading ??= (async () => {
      const found = await store().all<{ name: string; position: number; repos: string; active: string | null }>('SELECT name, position, repos, active FROM ext_git_workspaces ORDER BY position');
      stored = found.map((row) => {
        let repos: string[] = [];
        try {
          const value: unknown = JSON.parse(row.repos);
          repos = Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
        } catch {}
        return { name: row.name, position: row.position, repos, active: row.active };
      });
      const [saved] = await store().all<{ value: string | null }>('SELECT value FROM ext_git_state WHERE name = ?', ['workspace']);
      current = saved?.value ?? null;
      if (stored.length === 0) {
        const first = await firstRows();
        stored = first.rows.map((row, position) => ({ ...row, position }));
        for (const row of stored) await write(row);
        current = first.active;
      }
      if (!stored.some((row) => row.name === current)) current = stored[0]?.name ?? null;
      if (current !== null) await writeCurrent(current);
    })().catch((error: unknown) => {
      loading = null;
      throw error;
    }));

  const liveRepos = async (): Promise<{ repos: string[]; active: string | null }> => {
    const tabs = await git.repos.data.tabs();
    return { repos: tabs.tabs.map((tab) => tab.path), active: tabs.tabs.find((tab) => tab.id === tabs.active)?.path ?? null };
  };

  const find = (name: string): Stored | undefined => stored.find((row) => row.name.toLowerCase() === name.toLowerCase());

  const changed = (): void => git.api.changed('workspaces');

  async function saveCurrent(): Promise<void> {
    const row = current === null ? undefined : find(current);
    if (row === undefined) return;
    const live = await liveRepos();
    row.repos = live.repos;
    row.active = live.active;
    await write(row);
  }

  async function switchTo(name: string): Promise<null> {
    await ready();
    const target = find(name);
    if (target === undefined) throw new Error(`There is no workspace ${name}.`);
    if (target.name === current) return null;
    await saveCurrent();
    await git.repos.close(git.repos.openIds());
    current = target.name;
    await writeCurrent(target.name);
    let first: string | null = null;
    let active: string | null = null;
    for (const folder of target.repos) {
      const opened = existsSync(folder) ? await git.repos.open({ path: folder, activate: false }) : { repo: await git.repos.openMissing(folder) };
      if ('error' in opened) continue;
      first ??= opened.repo;
      if (target.active !== null && repoIdOf(target.active) === opened.repo) active = opened.repo;
    }
    const shown = active ?? first;
    if (shown !== null) await git.repos.actions.activateRepo({ repo: shown });
    changed();
    return null;
  }

  return {
    data: {
      workspaces: async () => {
        await ready();
        const live = await liveRepos();
        return { rows: stored.map((row) => (row.name === current ? { name: row.name, repos: live.repos, active: live.active } : { name: row.name, repos: row.repos, active: row.active })), current };
      },
    },
    actions: {
      workspaceSave: ({ name, repos, was }) =>
        serial(async () => {
          await ready();
          const clean = name.trim().replace(/\s*\/\s*/g, '/').replace(/^\/+|\/+$/g, '');
          if (clean === '') throw new Error('Type a name.');
          const old = was === null ? undefined : find(was);
          if (was !== null && old === undefined) throw new Error(`There is no workspace ${was}.`);
          const same = find(clean);
          if (same !== undefined && same !== old) throw new Error(`A workspace with the name ${same.name} exists.`);
          const list = [...new Map(repos.map((repo) => [repo.toLowerCase(), path.resolve(repo)] as const)).values()];
          if (old === undefined) {
            const row: Stored = { name: clean, position: Math.max(-1, ...stored.map((item) => item.position)) + 1, repos: list, active: null };
            stored.push(row);
            await write(row);
          } else {
            if (old.name !== clean) await store().run('DELETE FROM ext_git_workspaces WHERE name = ?', [old.name]);
            if (old.name === current) {
              current = clean;
              await writeCurrent(clean);
            } else {
              old.repos = list;
              if (old.active !== null && !list.some((repo) => repo.toLowerCase() === old.active?.toLowerCase())) old.active = null;
            }
            old.name = clean;
            await write(old);
          }
          changed();
          return null;
        }),
      workspaceRemove: ({ name }) =>
        serial(async () => {
          await ready();
          const row = find(name);
          if (row === undefined) return null;
          if (row.name === current) throw new Error('This is the current workspace. Switch to another workspace first.');
          stored = stored.filter((item) => item !== row);
          await store().run('DELETE FROM ext_git_workspaces WHERE name = ?', [row.name]);
          changed();
          return null;
        }),
      workspaceSwitch: ({ name }) => serial(() => switchTo(name)),
      tabMark: ({ repo, name, color, workspace }) =>
        serial(async () => {
          await ready();
          const tabs = await git.repos.data.tabs();
          const tab = tabs.tabs.find((item) => item.id === repo);
          const folder = tab?.path ?? git.repos.pathOf(repo) ?? repo;
          if (name !== undefined || color !== undefined) await git.repos.mark(repo, folder, { ...(name === undefined ? {} : { name }), ...(color === undefined ? {} : { color }) });
          if (workspace === undefined || workspace === null) return null;
          const target = find(workspace);
          if (target === undefined) throw new Error(`There is no workspace ${workspace}.`);
          if (target.name === current) return null;
          if (!target.repos.some((item) => repoIdOf(item) === repo)) target.repos = [...target.repos, folder];
          await write(target);
          await git.repos.close([repo]);
          changed();
          return null;
        }),
    },
  };
}
