import fs from 'node:fs';
import path from 'node:path';
import { skippedFileEvent, skippedFolders } from '@harness/protocol/file-events';
import { watchFolder, watchTree, type FolderEvent } from '../watch-tree.ts';
import type { RepoFlags } from './pace.ts';

export type GitPlaces = { top: string; gitDir: string; commonDir: string };

const gitDirNames: Record<string, keyof RepoFlags> = {
  head: 'head',
  index: 'index',
  orig_head: 'state',
  fetch_head: 'refs',
  merge_head: 'state',
  cherry_pick_head: 'state',
  revert_head: 'state',
  bisect_log: 'state',
  'rebase-merge': 'state',
  'rebase-apply': 'state',
  sequencer: 'state',
};

const retryMs = { first: 1000, most: 30_000 };

const allFlags: RepoFlags = { tree: true, index: true, head: true, refs: true, state: true };

const writeSlackMs = 10_000;

const bare = (name: string): string => name.toLowerCase().replace(/\.lock$/, '');

export function gitPlaces(folder: string): GitPlaces | null {
  for (let top = path.resolve(folder); ; top = path.dirname(top)) {
    const dotGit = path.join(top, '.git');
    try {
      const stat = fs.statSync(dotGit);
      const gitDir = stat.isDirectory() ? dotGit : path.resolve(top, /^gitdir:\s*(.+)$/m.exec(fs.readFileSync(dotGit, 'utf8'))?.[1]?.trim() ?? '');
      const common = path.join(gitDir, 'commondir');
      const commonDir = fs.existsSync(common) ? path.resolve(gitDir, fs.readFileSync(common, 'utf8').trim()) : gitDir;
      return { top, gitDir, commonDir };
    } catch {}
    if (path.dirname(top) === top) return null;
  }
}

export function written(file: string): boolean {
  try {
    const stat = fs.statSync(file);
    return !stat.isDirectory() && stat.mtimeMs > Date.now() - writeSlackMs;
  } catch {
    return true;
  }
}

function currentBranch(gitDir: string): string | null {
  try {
    return /^ref:\s*refs\/(.+)$/m.exec(fs.readFileSync(path.join(gitDir, 'HEAD'), 'utf8'))?.[1]?.trim().toLowerCase() ?? null;
  } catch {
    return null;
  }
}

type Start = (folder: string, onEvent: FolderEvent, onEnd: () => void) => () => void;

const flat: Start = (folder, onEvent, onEnd) => watchFolder(folder, false, onEvent, onEnd);

const deep: Start = (folder, onEvent, onEnd) => watchFolder(folder, true, onEvent, onEnd);

function ignoresModules(top: string): boolean {
  try {
    return /^\/?node_modules\/?\s*$/m.test(fs.readFileSync(path.join(top, '.gitignore'), 'utf8'));
  } catch {
    return false;
  }
}

type OnFlags = (flags: Partial<RepoFlags>, file: string) => void;

const shared = new Map<string, { listeners: Set<OnFlags>; stop: () => void }>();

export function watchRepo(folder: string, onFlags: OnFlags): () => void {
  const key = path.resolve(folder).toLowerCase();
  const own: OnFlags = (flags, file) => onFlags(flags, file);
  const known = shared.get(key);
  const watch = known ?? { listeners: new Set([own]), stop: () => {} };
  watch.listeners.add(own);
  if (known === undefined) {
    shared.set(key, watch);
    watch.stop = openRepo(folder, (flags, file) => {
      for (const each of [...watch.listeners]) each(flags, file);
    });
  }
  return () => {
    if (!watch.listeners.delete(own) || watch.listeners.size > 0) return;
    shared.delete(key);
    watch.stop();
  };
}

function openRepo(folder: string, onFlags: OnFlags): () => void {
  let stopped = false;
  let begun = false;
  const closers: Array<() => void> = [];
  const timers = new Set<NodeJS.Timeout>();

  const later = (wait: number, run: () => void): void => {
    const timer = setTimeout(() => {
      timers.delete(timer);
      if (!stopped) run();
    }, wait);
    timers.add(timer);
  };

  const open = (start: Start, target: string, flagsOf: (name: string | null) => Partial<RepoFlags> | null, wait = 0): void => {
    const openedAt = Date.now();
    const again = (): void => {
      const next = Date.now() - openedAt > retryMs.most ? retryMs.first : Math.min(retryMs.most, Math.max(retryMs.first, wait * 2));
      later(next, () => open(start, target, flagsOf, next));
    };
    const onEvent: FolderEvent = (event, name) => {
      if (event === 'change' && name !== null && !written(path.join(target, name))) return;
      const flags = flagsOf(name);
      if (flags !== null) onFlags(flags, `${flags.tree === true ? '' : ':'}${name?.toLowerCase() ?? ''}`);
    };
    try {
      closers.push(start(target, onEvent, again));
    } catch {
      return again();
    }
    if (wait > 0) onFlags(allFlags, '');
  };

  const begin = (): void => {
    if (begun) return;
    const places = gitPlaces(folder);
    if (places === null) {
      return later(retryMs.most, () => {
        begin();
        if (begun) onFlags(allFlags, '');
      });
    }
    begun = true;
    const { top, gitDir, commonDir } = places;
    const unity = fs.existsSync(path.join(top, 'ProjectSettings', 'ProjectVersion.txt'));
    const linked = path.resolve(gitDir).toLowerCase() !== path.resolve(commonDir).toLowerCase();

    const skipped = [...skippedFolders(unity), ...(ignoresModules(top) ? ['node_modules'] : [])];
    const tree: Start = linked ? deep : (place, onEvent, onEnd) => watchTree(place, skipped, onEvent, onEnd);
    open(tree, top, (name) => {
      if (name === null) return { tree: true };
      if (name.toLowerCase().split(/[\\/]/).includes('.git') || skippedFileEvent(name, unity)) return null;
      return { tree: true };
    });
    open(flat, gitDir, (name) => {
      if (name === null) return null;
      const own = bare(name);
      const flag = gitDirNames[own];
      if (flag !== undefined) return { [flag]: true };
      return !linked && own === 'packed-refs' ? { refs: true } : null;
    });
    if (linked) open(flat, commonDir, (name) => (name !== null && bare(name) === 'packed-refs' ? { refs: true } : null));
    open(deep, path.join(commonDir, 'refs'), (name) => {
      if (name === null) return { refs: true };
      const ref = bare(name).split(/[\\/]/).join('/');
      return ref === currentBranch(gitDir) ? { refs: true, head: true } : { refs: true };
    });
    open(flat, path.join(commonDir, 'logs', 'refs'), (name) => (name !== null && bare(name) === 'stash' ? { refs: true } : null));
  };

  begin();
  if (!begun) {
    open(flat, folder, (name) => {
      if (begun || name !== '.git') return null;
      begin();
      return { tree: true, index: true, head: true, refs: true };
    });
  }
  return () => {
    stopped = true;
    for (const timer of timers) clearTimeout(timer);
    for (const close of closers) close();
  };
}
