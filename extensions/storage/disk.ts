import fs from 'node:fs';
import path from 'node:path';
import { compareText, skippedFileEvent, skippedFolders, type ExtensionStore, type FolderSizes } from '@harness/extension-api';
import type { DiskView, FolderRow } from './shared.ts';

export const tables = [
  'CREATE TABLE ext_storage_projects (path TEXT PRIMARY KEY, size INTEGER NOT NULL, walked_at INTEGER NOT NULL)',
  'CREATE TABLE ext_storage_folders (project TEXT NOT NULL, path TEXT NOT NULL, branch TEXT, size INTEGER NOT NULL, PRIMARY KEY (project, path))',
];

export const dayMs = 24 * 60 * 60 * 1000;

export const startDelayMs = 10 * 60 * 1000;

export const dirtyMost = 10_000;

export type Watch = (folder: string, onChange: (file: string | null) => void) => () => void;

export type DiskOptions = {
  store: ExtensionStore;
  projects(): Array<{ path: string; name: string }>;
  sessions(): Array<{ sessionId: string; project: string | null }>;
  sessionSize(sessionId: string): Promise<number>;
  folders(project: string): Promise<Array<{ path: string; branch: string | null; main: boolean }>>;
  made(): Promise<string[]>;
  changed(): void;
  walk: FolderSizes['walk'];
  watch?: Watch;
  now?: () => number;
  pauseMs?: number;
};

export type DiskUse = {
  view(): Promise<DiskView>;
  refresh(): Promise<void>;
  tick(): Promise<void>;
  sessionChanged(sessionId: string): void;
  sessionRemoved(sessionId: string): void;
  running(project: string, sessionId: string, on: boolean): void;
  turnEnded(project: string): Promise<void>;
  idle(): Promise<void>;
};

const key = (folder: string): string => path.resolve(folder).toLowerCase();

export const isInside = (child: string, parent: string): boolean => {
  const relative = path.relative(key(parent), key(child));
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
};

const within = (child: string, parent: string): boolean => key(child) === key(parent) || isInside(child, parent);

const breathe = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

async function ownSize(dir: string): Promise<{ size: number; dirs: string[] } | null> {
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  let size = 0;
  const dirs: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) dirs.push(full);
    else if (entry.isFile()) size += await fs.promises.stat(full).then((stat) => stat.size, () => 0);
  }
  return { size, dirs };
}

type Tree = { sizes: Map<string, number>; children: Map<string, Set<string>> };

const unityAt = (root: string): boolean => fs.existsSync(path.join(root, 'ProjectSettings', 'ProjectVersion.txt'));

const skippedAt = (relative: string, unity: boolean): boolean => {
  const parts = relative.split(path.sep);
  return parts.some((_, index) => skippedFileEvent(parts.slice(0, index + 1).join(path.sep), unity));
};

function setSize(tree: Tree, dir: string, size: number): void {
  tree.sizes.set(dir, size);
  const parent = key(path.dirname(dir));
  const children = tree.children.get(parent) ?? new Set<string>();
  tree.children.set(parent, children.add(dir));
}

function drop(tree: Tree, dir: string): void {
  for (const child of tree.children.get(key(dir)) ?? []) drop(tree, child);
  tree.children.delete(key(dir));
  tree.sizes.delete(dir);
  tree.children.get(key(path.dirname(dir)))?.delete(dir);
}

const defaultWatch: Watch = (folder, onChange) => {
  if (!fs.existsSync(folder)) return () => {};
  const watcher = fs.watch(folder, { recursive: true }, (_event, file) => onChange(file === null ? null : path.join(folder, file.toString())));
  watcher.on('error', () => onChange(null));
  return () => watcher.close();
};

type Folder = { path: string; branch: string | null; main: boolean };

export function createDiskUse(options: DiskOptions): DiskUse {
  const now = options.now ?? Date.now;
  const sessionMeasureMs = 5000;
  const watch = options.watch ?? defaultWatch;
  const trees = new Map<string, { roots: string[]; folders: Folder[]; tree: Tree }>();
  const sessionSizes = new Map<string, number>();
  const measuring = new Map<string, boolean>();
  const measuredAt = new Map<string, number>();
  const pending = new Map<string, NodeJS.Timeout>();
  const watchers = new Map<string, { sessions: Set<string>; dirs: Set<string>; overflow: boolean; close: () => void }>();
  const due = new Map<string, string>();
  const startedAt = now();
  const pauseMs = options.pauseMs ?? 60_000;
  let lane: Promise<void> | null = null;
  let queue: Promise<void> = Promise.resolve();
  let walking = 0;
  let sessionsRead: Promise<void> | null = null;

  const later = (work: () => Promise<void>, quiet = false): Promise<void> => {
    const count = quiet ? 0 : 1;
    walking += count;
    const next = queue.then(work).finally(() => {
      walking -= count;
      options.changed();
    });
    queue = next.catch(() => {});
    return next;
  };

  async function save(project: string, walkedAt: number | null): Promise<void> {
    const known = trees.get(project);
    if (known === undefined) return;
    const owners = new Map<string, string | null>(known.folders.map((folder) => [key(folder.path), folder.path]));
    const ownerOf = (dir: string): string | null => {
      const at = key(dir);
      const found = owners.get(at);
      if (found !== undefined) return found;
      const parent = path.dirname(dir);
      const owner = parent === dir ? null : ownerOf(parent);
      owners.set(at, owner);
      return owner;
    };
    const sizes = new Map(known.folders.map((folder) => [folder.path, 0]));
    let total = 0;
    for (const [dir, size] of known.tree.sizes) {
      total += size;
      const owner = ownerOf(dir);
      if (owner !== null) sizes.set(owner, (sizes.get(owner) ?? 0) + size);
    }
    if (walkedAt === null) await options.store.run('UPDATE ext_storage_projects SET size = ? WHERE path = ?', [total, project]);
    else await options.store.run('INSERT INTO ext_storage_projects (path, size, walked_at) VALUES (?, ?, ?) ON CONFLICT (path) DO UPDATE SET size = excluded.size, walked_at = excluded.walked_at', [project, total, walkedAt]);
    await options.store.run('DELETE FROM ext_storage_folders WHERE project = ?', [project]);
    for (const folder of known.folders) {
      await options.store.run('INSERT INTO ext_storage_folders (project, path, branch, size) VALUES (?, ?, ?, ?) ON CONFLICT (project, path) DO UPDATE SET branch = excluded.branch, size = excluded.size', [project, folder.path, folder.branch, sizes.get(folder.path) ?? 0]);
    }
  }

  async function walkInto(tree: Tree, roots: string[], folders: Folder[], starts: string[], background: boolean): Promise<boolean> {
    let sizes: Array<{ path: string; size: number }>;
    try {
      sizes = await options.walk({
        walks: starts.map((start) => path.resolve(start)),
        skips: roots.flatMap((root) => skippedFolders(unityAt(root)).map((folder) => path.resolve(root, folder))),
        folders: folders.map((folder) => path.resolve(folder.path)),
        background,
      });
    } catch {
      return false;
    }
    for (const [index, item] of sizes.entries()) {
      setSize(tree, item.path, item.size);
      if (index % 1000 === 999) await breathe();
    }
    return true;
  }

  async function walkProject(project: string, background: boolean): Promise<void> {
    due.delete(key(project));
    if (!fs.existsSync(project)) {
      trees.delete(project);
      await options.store.run('DELETE FROM ext_storage_projects WHERE path = ?', [project]);
      await options.store.run('DELETE FROM ext_storage_folders WHERE project = ?', [project]);
      return;
    }
    const found = await options.folders(project);
    const folders = found.length === 0 ? [{ path: project, branch: null, main: true }] : found;
    const roots = folders.map((folder) => folder.path).filter((folder) => !folders.some((other) => isInside(folder, other.path)));
    const tree: Tree = { sizes: new Map(), children: new Map() };
    if (!(await walkInto(tree, roots, folders, roots, background))) return;
    trees.set(project, { roots, folders, tree });
    await save(project, now());
  }

  function walkDue(): Promise<void> {
    if (lane !== null || now() - startedAt < startDelayMs) return lane ?? Promise.resolve();
    lane = (async () => {
      for (let next = due.values().next(); !next.done; next = due.values().next()) {
        await later(() => walkProject(next.value, true)).catch(() => {});
        if (due.size > 0) await new Promise((resolve) => setTimeout(resolve, pauseMs).unref());
      }
    })().finally(() => {
      lane = null;
      if (due.size > 0) void walkDue();
    });
    return lane;
  }

  function walkAgain(project: string): Promise<void> {
    due.set(key(project), project);
    return walkDue();
  }

  async function measure(project: string, dirs: Iterable<string>): Promise<void> {
    const known = trees.get(project);
    if (known === undefined) {
      void walkAgain(project);
      return;
    }
    const fresh: string[] = [];
    for (const dir of dirs) {
      if (!known.roots.some((item) => within(dir, item))) continue;
      const own = await ownSize(dir);
      if (own === null) {
        drop(known.tree, dir);
        continue;
      }
      setSize(known.tree, dir, own.size);
      const kept = new Set(own.dirs.map(key));
      for (const item of [...(known.tree.children.get(key(dir)) ?? [])]) if (!kept.has(key(item))) drop(known.tree, item);
      fresh.push(...own.dirs.filter((child) => !known.tree.sizes.has(child)));
    }
    if (fresh.length > 0 && !(await walkInto(known.tree, known.roots, known.folders, fresh, true))) return;
    await save(project, null);
  }

  async function measureSession(sessionId: string): Promise<void> {
    if (measuring.has(sessionId)) {
      measuring.set(sessionId, true);
      return;
    }
    measuring.set(sessionId, false);
    try {
      do {
        measuring.set(sessionId, false);
        sessionSizes.set(sessionId, await options.sessionSize(sessionId));
      } while (measuring.get(sessionId) === true);
    } finally {
      measuring.delete(sessionId);
    }
    options.changed();
  }

  function readSessions(): Promise<void> {
    sessionsRead ??= (async () => {
      for (const session of options.sessions()) if (!sessionSizes.has(session.sessionId)) sessionSizes.set(session.sessionId, await options.sessionSize(session.sessionId));
      options.changed();
    })();
    return sessionsRead;
  }

  async function lastWalk(): Promise<number | null> {
    const rows = await options.store.all<{ path: string; walked_at: number }>('SELECT path, walked_at FROM ext_storage_projects');
    const walked = new Map(rows.map((row) => [key(row.path), row.walked_at]));
    const times = options.projects().filter((project) => fs.existsSync(project.path)).flatMap((project) => walked.get(key(project.path)) ?? []);
    return times.length === 0 ? null : Math.min(...times);
  }

  const refresh = (): Promise<void> =>
    later(async () => {
      for (const project of options.projects()) await walkProject(project.path, false).catch(() => {});
    });

  return {
    async view() {
      void readSessions();
      const rows = await options.store.all<{ path: string; size: number; walked_at: number }>('SELECT path, size, walked_at FROM ext_storage_projects');
      const folderRows = await options.store.all<{ project: string; path: string; branch: string | null; size: number }>('SELECT project, path, branch, size FROM ext_storage_folders');
      const made = new Set((await options.made()).map(key));
      const walked = new Map(rows.map((row) => [key(row.path), row]));
      const projects = options.projects();
      const sessionSize = new Map<string, number>();
      for (const session of options.sessions()) {
        if (session.project !== null) sessionSize.set(key(session.project), (sessionSize.get(key(session.project)) ?? 0) + (sessionSizes.get(session.sessionId) ?? 0));
      }
      const list = projects.map((project) => {
        const row = walked.get(key(project.path));
        const folders: FolderRow[] = folderRows
          .filter((folder) => key(folder.project) === key(project.path))
          .map((folder): FolderRow => ({
            path: folder.path,
            branch: folder.branch,
            size: folder.size,
            maker: key(folder.path) === key(project.path) ? null : made.has(key(folder.path)) ? 'harness' : isInside(folder.path, path.join(project.path, '.claude', 'worktrees')) ? 'app' : 'you',
          }))
          .sort((a, b) => (a.maker === null ? -1 : b.maker === null ? 1 : compareText(a.path, b.path)));
        const outer = projects.find((other) => other.path !== project.path && isInside(project.path, other.path) && walked.has(key(other.path)));
        return { path: project.path, name: project.name, folderSize: row?.size ?? null, walkedAt: row?.walked_at ?? null, sessionSize: sessionSize.get(key(project.path)) ?? 0, insideOf: outer?.path ?? null, folders };
      });
      return {
        projects: list,
        totals: {
          folders: list.filter((project) => project.insideOf === null).reduce((sum, project) => sum + (project.folderSize ?? 0), 0),
          sessions: list.reduce((sum, project) => sum + project.sessionSize, 0),
        },
        lastWalk: await lastWalk(),
        walking: walking > 0,
        sessionsRead: sessionsRead !== null && sessionSizes.size >= options.sessions().length,
      };
    },
    refresh: () => {
      const done = refresh();
      options.changed();
      return done;
    },
    async tick() {
      if (now() - startedAt < startDelayMs) return;
      const rows = await options.store.all<{ path: string; walked_at: number }>('SELECT path, walked_at FROM ext_storage_projects');
      const walked = new Map(rows.map((row) => [key(row.path), row.walked_at]));
      for (const project of options.projects()) {
        const at = walked.get(key(project.path));
        if ((at === undefined || now() - at > dayMs) && fs.existsSync(project.path)) due.set(key(project.path), project.path);
      }
      await walkDue();
    },
    sessionChanged(sessionId) {
      if (sessionsRead === null || pending.has(sessionId)) return;
      const wait = (measuredAt.get(sessionId) ?? -Infinity) + sessionMeasureMs - now();
      const go = (): void => {
        pending.delete(sessionId);
        measuredAt.set(sessionId, now());
        void measureSession(sessionId);
      };
      if (wait <= 0) go();
      else {
        const timer = setTimeout(go, wait);
        timer.unref();
        pending.set(sessionId, timer);
      }
    },
    sessionRemoved(sessionId) {
      clearTimeout(pending.get(sessionId));
      pending.delete(sessionId);
      sessionSizes.delete(sessionId);
      options.changed();
    },
    running(project, sessionId, on) {
      const current = watchers.get(key(project));
      if (on) {
        if (current !== undefined) {
          current.sessions.add(sessionId);
          return;
        }
        if (!fs.existsSync(project)) return;
        const roots = trees.get(project)?.roots ?? [project];
        const entry = { sessions: new Set([sessionId]), dirs: new Set<string>(), overflow: false, close: () => {} };
        const closers = roots.map((root) => {
          const unity = unityAt(root);
          return watch(root, (file) => {
            if (file === null) {
              void walkAgain(project);
              return;
            }
            if (entry.overflow || skippedAt(path.relative(root, file), unity)) return;
            entry.dirs.add(path.dirname(file));
            entry.dirs.add(file);
            if (entry.dirs.size <= dirtyMost) return;
            entry.dirs.clear();
            entry.overflow = true;
          });
        });
        entry.close = () => closers.forEach((close) => close());
        watchers.set(key(project), entry);
        return;
      }
      if (current === undefined || !current.sessions.delete(sessionId) || current.sessions.size > 0) return;
      current.close();
      watchers.delete(key(project));
      if (current.overflow) void walkAgain(project);
      else if (current.dirs.size > 0) void later(() => measure(project, current.dirs), true).catch(() => {});
    },
    async turnEnded(project) {
      const current = watchers.get(key(project));
      if (current?.overflow === true) {
        current.overflow = false;
        return walkAgain(project);
      }
      if (current === undefined || current.dirs.size === 0) return;
      const dirs = [...current.dirs];
      current.dirs.clear();
      await later(() => measure(project, dirs), true);
    },
    idle: async () => {
      await lane;
      await queue;
    },
  };
}
