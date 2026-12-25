import fs from 'node:fs';
import path from 'node:path';
import type { z } from '@harness/extension-api';
import type { GitServer } from '../server.ts';
import { RepoView, type GitPart } from '../shared.ts';

export type Repos = GitPart<'tabs' | 'view', 'setView' | 'openRepo' | 'closeRepos' | 'reopenRepo' | 'moveRepo' | 'activateRepo'> & {
  pathOf(repo: string): string | null;
  nameOf(repo: string): string;
  openIds(): string[];
  ready(): Promise<void>;
  open(input: { path: string; activate: boolean }): Promise<{ repo: string } | { error: string }>;
  openMissing(folder: string): Promise<string>;
  close(repos: readonly string[]): Promise<void>;
  mark(repo: string, folder: string, patch: { name?: string | null; color?: string | null }): Promise<void>;
  known(): Promise<Array<{ repo: string; path: string; name: string | null; usedAt: number | null }>>;
};

type View = z.infer<typeof RepoView>;

type Row = { repo: string; path: string; common: string | null; position: number; open: boolean; closedAt: number | null; view: string | null; usedAt: number | null; linked: boolean; name: string | null; color: string | null };

const closedShown = 20;
const shared = ['pinned', 'hidden'] as const;

export const repoIdOf = (folder: string): string => path.resolve(folder).toLowerCase();

const commonIdOf = (common: string): string => path.resolve(common).toLowerCase();

function isLinked(folder: string, common: string | null): boolean {
  if (common === null) return false;
  try {
    const dotGit = path.join(folder, '.git');
    if (!fs.statSync(dotGit).isFile()) return false;
    const target = /^gitdir:\s*(.+)$/m.exec(fs.readFileSync(dotGit, 'utf8'))?.[1]?.trim();
    if (target === undefined) return false;
    return path.resolve(folder, target).toLowerCase().startsWith(path.join(commonIdOf(common), 'worktrees') + path.sep);
  } catch {
    return false;
  }
}

function plainName(row: Row): string {
  const own = path.basename(row.path);
  if (!row.linked || row.common === null) return own;
  const common = path.resolve(row.common);
  const repository = path.basename(common).toLowerCase() === '.git' ? path.basename(path.dirname(common)) : path.basename(common).replace(/\.git$/i, '');
  return `${repository}: ${own}`;
}

export function tabNames(rows: ReadonlyArray<{ repo: string; path: string; name: string }>): Map<string, string> {
  const names = new Map<string, string>();
  const groups = new Map<string, Array<{ repo: string; path: string; name: string }>>();
  for (const row of rows) groups.set(row.name.toLowerCase(), [...(groups.get(row.name.toLowerCase()) ?? []), row]);
  for (const group of groups.values()) {
    if (group.length === 1) {
      for (const row of group) names.set(row.repo, row.name);
      continue;
    }
    const parts = group.map((row) => path.dirname(path.resolve(row.path)).split(/[\\/]+/).filter(Boolean).reverse());
    for (const [index, row] of group.entries()) {
      const own = parts[index] ?? [];
      const at = own.findIndex((part, place) => parts.some((other, which) => which !== index && (other[place] ?? '').toLowerCase() !== part.toLowerCase()));
      names.set(row.repo, at < 0 ? row.name : `${row.name} (${own[at]})`);
    }
  }
  return names;
}

export function createRepos(git: GitServer): Repos {
  const rows = new Map<string, Row>();
  let active: string | null = null;
  let loading: Promise<void> | null = null;
  let names = new Map<string, string>();
  const store = () => git.api.store;

  const openRows = (): Row[] => [...rows.values()].filter((row) => row.open).sort((a, b) => a.position - b.position);

  const rename = (): void => {
    names = tabNames(openRows().map((row) => ({ repo: row.repo, path: row.path, name: plainName(row) })));
  };

  const ready = (): Promise<void> =>
    (loading ??= (async () => {
      const found = await store().all<{ repo: string; path: string; common: string | null; position: number; open: number; closed_at: number | null; view: string | null; used_at: number | null; name: string | null; color: string | null }>('SELECT repo, path, common, position, open, closed_at, view, used_at, name, color FROM ext_git_repos');
      for (const row of found) rows.set(row.repo, { repo: row.repo, path: row.path, common: row.common, position: row.position, open: row.open === 1, closedAt: row.closed_at, view: row.view, usedAt: row.used_at, linked: isLinked(row.path, row.common), name: row.name, color: row.color });
      const [stored] = await store().all<{ value: string | null }>('SELECT value FROM ext_git_state WHERE name = ?', ['active']);
      active = stored?.value != null && rows.get(stored.value)?.open === true ? stored.value : (openRows()[0]?.repo ?? null);
      rename();
    })());

  const save = (row: Row): Promise<void> =>
    store().run(
      'INSERT INTO ext_git_repos (repo, path, common, position, open, closed_at, view, used_at, name, color) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (repo) DO UPDATE SET path = excluded.path, common = excluded.common, position = excluded.position, open = excluded.open, closed_at = excluded.closed_at, view = excluded.view, used_at = excluded.used_at, name = excluded.name, color = excluded.color',
      [row.repo, row.path, row.common, row.position, row.open ? 1 : 0, row.closedAt, row.view, row.usedAt, row.name, row.color],
    );

  const setActive = async (repo: string | null): Promise<void> => {
    active = repo;
    await store().run('INSERT INTO ext_git_state (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value', ['active', repo]);
  };

  const changedTabs = (): void => {
    rename();
    git.api.changed('tabs');
    git.api.changed('workspaces');
  };

  async function commonState(common: string | null): Promise<Record<string, unknown>> {
    if (common === null) return {};
    const [row] = await store().all<{ state: string | null }>('SELECT state FROM ext_git_commons WHERE common = ?', [commonIdOf(common)]);
    try {
      const value: unknown = JSON.parse(row?.state ?? '{}');
      return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }

  const defaults = (): View => ({
    view: 'commits',
    commit: null,
    detailsTab: 'commit',
    sidebar: { open: [], filter: '' },
    pinned: [],
    hidden: [],
    solo: [],
    log: { order: git.api.settings.get('commitOrder') === 'topo' ? 'topo' : 'date', activeBranch: false, remotes: true, tags: true, stashes: true, reflog: false, collapsed: [] },
  });

  async function viewOf(row: Row): Promise<View> {
    let own: Record<string, unknown> = {};
    try {
      own = JSON.parse(row.view ?? '{}') as Record<string, unknown>;
    } catch {}
    const common = await commonState(row.common);
    const parsed = RepoView.partial().safeParse({ ...own, pinned: common.pinned, hidden: common.hidden });
    const view = { ...defaults(), ...(parsed.success ? Object.fromEntries(Object.entries(parsed.data).filter((entry) => entry[1] !== undefined)) : {}) } as View;
    return view.view === 'changes' && row.common !== null && path.resolve(row.common).toLowerCase() === row.repo ? { ...view, view: 'commits' } : view;
  }

  async function open(input: { path: string; activate: boolean }): Promise<{ repo: string; dirty?: boolean } | { error: string }> {
    await ready();
    const folder = path.resolve(input.path);
    let stat: fs.Stats;
    try {
      stat = fs.statSync(folder);
    } catch {
      return { error: 'The folder is not there.' };
    }
    if (!stat.isDirectory()) return { error: 'This is not a folder.' };
    const meta = await git.state.meta(folder);
    if ('error' in meta) return meta;
    const repo = repoIdOf(meta.top);
    const old = rows.get(repo);
    if (old?.open !== true) {
      const last = openRows().at(-1);
      const sibling = old?.view == null ? [...rows.values()].find((row) => row.view !== null && row.common !== null && commonIdOf(row.common) === commonIdOf(meta.commonDir)) : undefined;
      const row: Row = { repo, path: meta.top, common: meta.commonDir, position: (last?.position ?? -1) + 1, open: true, closedAt: null, view: old?.view ?? sibling?.view ?? null, usedAt: Date.now(), linked: meta.gitDir.toLowerCase() !== meta.commonDir.toLowerCase(), name: old?.name ?? null, color: old?.color ?? null };
      rows.set(repo, row);
      await save(row);
    }
    if (input.activate || active === null) await setActive(repo);
    await git.scan.opened(repo);
    changedTabs();
    const known = git.state.summary(repo);
    return { repo, ...(known === null ? {} : { dirty: known.dirty }) };
  }

  async function close(repos: readonly string[]): Promise<void> {
    await ready();
    const order = openRows().map((row) => row.repo);
    const closing = new Set(repos.filter((repo) => rows.get(repo)?.open === true));
    if (closing.size === 0) return;
    let now = Date.now();
    for (const repo of closing) {
      const row = rows.get(repo);
      if (row === undefined) continue;
      row.open = false;
      row.closedAt = now++;
      await save(row);
      git.refresh.forget(repo);
    }
    if (active !== null && closing.has(active)) {
      const at = order.indexOf(active);
      const next = [...order.slice(at + 1), ...order.slice(0, at).reverse()].find((repo) => !closing.has(repo)) ?? null;
      await setActive(next);
    }
    changedTabs();
  }

  return {
    data: {
      tabs: async () => {
        await ready();
        const tabs = openRows().map((row) => {
          const summary = git.state.summary(row.repo);
          return { id: row.repo, path: row.path, name: row.name ?? names.get(row.repo) ?? plainName(row), branch: summary?.branch ?? null, commit: summary?.commit ?? null, dirty: summary?.dirty ?? false, changes: summary?.changes ?? 0, state: summary?.state ?? null, color: row.color, missing: !fs.existsSync(row.path), signIn: git.autoFetch.signIn(row.repo) };
        });
        const closed = [...rows.values()]
          .filter((row) => !row.open && row.closedAt !== null)
          .sort((a, b) => (b.closedAt ?? 0) - (a.closedAt ?? 0))
          .slice(0, closedShown)
          .map((row) => ({ id: row.repo, path: row.path, name: row.name ?? plainName(row) }));
        return { tabs, closed, active };
      },
      view: async (key) => {
        await ready();
        const row = rows.get(key);
        return row === undefined ? null : viewOf(row);
      },
    },
    actions: {
      setView: async ({ repo, patch }) => {
        await ready();
        const row = rows.get(repo);
        if (row === undefined) return null;
        const own: Record<string, unknown> = {};
        const common: Record<string, unknown> = {};
        for (const [name, value] of Object.entries(patch)) if (value !== undefined) ((shared as readonly string[]).includes(name) ? common : own)[name] = value;
        if (Object.keys(own).length > 0) {
          let was: Record<string, unknown> = {};
          try {
            was = JSON.parse(row.view ?? '{}') as Record<string, unknown>;
          } catch {}
          row.view = JSON.stringify({ ...was, ...own });
          await save(row);
        }
        const others = row.common === null ? [] : [...rows.values()].filter((other) => other.common !== null && commonIdOf(other.common) === commonIdOf(row.common ?? '') && other.repo !== repo);
        if (Object.keys(common).length > 0 && row.common !== null) {
          const state = { ...(await commonState(row.common)), ...common };
          await store().run('INSERT INTO ext_git_commons (common, state) VALUES (?, ?) ON CONFLICT (common) DO UPDATE SET state = excluded.state', [commonIdOf(row.common), JSON.stringify(state)]);
          for (const other of others) git.api.changed('view', other.repo);
        }
        git.api.changed('view', repo);
        if (patch.log !== undefined || patch.hidden !== undefined || patch.solo !== undefined) {
          git.log.update(repo);
          for (const other of others) git.log.update(other.repo);
        }
        return null;
      },
      openRepo: open,
      closeRepos: async ({ repos }) => {
        await close(repos);
        return null;
      },
      reopenRepo: async () => {
        await ready();
        const last = [...rows.values()].filter((row) => !row.open && row.closedAt !== null).sort((a, b) => (b.closedAt ?? 0) - (a.closedAt ?? 0))[0];
        if (last !== undefined) await open({ path: last.path, activate: true }).then((result) => ('error' in result ? reopenMissing(last) : undefined));
        return null;
      },
      moveRepo: async ({ repo, index }) => {
        await ready();
        const order = openRows();
        const from = order.findIndex((row) => row.repo === repo);
        if (from < 0) return null;
        const [moved] = order.splice(from, 1);
        if (moved === undefined) return null;
        order.splice(Math.min(index, order.length), 0, moved);
        for (const [position, row] of order.entries()) {
          if (row.position === position) continue;
          row.position = position;
          await save(row);
        }
        changedTabs();
        return null;
      },
      activateRepo: async ({ repo }) => {
        await ready();
        const row = rows.get(repo);
        if (row?.open !== true) return null;
        row.usedAt = Date.now();
        await save(row);
        if (active !== repo) {
          await setActive(repo);
          git.api.changed('tabs');
        }
        return null;
      },
    },
    pathOf: (repo) => {
      const row = rows.get(repo);
      return row?.open === true ? row.path : null;
    },
    nameOf: (repo) => {
      const row = rows.get(repo);
      return row?.name ?? names.get(repo) ?? (row === undefined ? path.basename(repo) : plainName(row));
    },
    openIds: () => openRows().map((row) => row.repo),
    ready,
    open,
    openMissing: async (folder) => {
      await ready();
      const repo = repoIdOf(folder);
      const row = rows.get(repo) ?? { repo, path: path.resolve(folder), common: null, position: 0, open: false, closedAt: null, view: null, usedAt: null, linked: false, name: null, color: null };
      rows.set(repo, row);
      if (!row.open) await reopenMissing(row, false);
      return repo;
    },
    close,
    mark: async (repo, folder, patch) => {
      await ready();
      const row = rows.get(repo) ?? { repo, path: path.resolve(folder), common: null, position: 0, open: false, closedAt: null, view: null, usedAt: null, linked: false, name: null, color: null };
      if (patch.name !== undefined) row.name = patch.name === null || patch.name.trim() === '' ? null : patch.name.trim();
      if (patch.color !== undefined) row.color = patch.color;
      rows.set(repo, row);
      await save(row);
      changedTabs();
    },
    known: async () => {
      await ready();
      return [...rows.values()].map((row) => ({ repo: row.repo, path: row.path, name: row.name, usedAt: row.usedAt }));
    },
  };

  async function reopenMissing(row: Row, activate = true): Promise<void> {
    row.open = true;
    row.closedAt = null;
    row.position = (openRows().at(-1)?.position ?? -1) + 1;
    await save(row);
    if (activate) await setActive(row.repo);
    changedTabs();
  }
}
