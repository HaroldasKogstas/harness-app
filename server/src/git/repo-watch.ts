import fs from 'node:fs';
import path from 'node:path';
import { skippedFileEvent } from '@harness/protocol/file-events';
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

const retryMs = 30_000;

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

export function watchRepo(folder: string, onFlags: (flags: Partial<RepoFlags>) => void): () => void {
  let stopped = false;
  const closers: Array<() => void> = [];
  const timers = new Set<NodeJS.Timeout>();

  const later = (run: () => void): void => {
    const timer = setTimeout(() => {
      timers.delete(timer);
      if (!stopped) run();
    }, retryMs);
    timers.add(timer);
  };

  const open = (target: string, recursive: boolean, flagsOf: (name: string | null) => Partial<RepoFlags> | null): void => {
    let watcher: fs.FSWatcher;
    try {
      watcher = fs.watch(target, { recursive }, (event, name) => {
        if (event === 'change' && name !== null && !written(path.join(target, String(name)))) return;
        const flags = flagsOf(name === null ? null : String(name));
        if (flags !== null) onFlags(flags);
      });
    } catch {
      return later(() => open(target, recursive, flagsOf));
    }
    let closed = false;
    const close = (): void => {
      if (closed) return;
      closed = true;
      watcher.close();
    };
    watcher.on('error', () => {
      close();
      later(() => open(target, recursive, flagsOf));
    });
    closers.push(close);
  };

  const begin = (): void => {
    const places = gitPlaces(folder);
    if (places === null) return later(begin);
    const { top, gitDir, commonDir } = places;
    const unity = fs.existsSync(path.join(top, 'ProjectSettings', 'ProjectVersion.txt'));
    const linked = path.resolve(gitDir).toLowerCase() !== path.resolve(commonDir).toLowerCase();

    open(top, true, (name) => {
      if (name === null) return { tree: true };
      if (name.toLowerCase().split(/[\\/]/).includes('.git') || skippedFileEvent(name, unity)) return null;
      return { tree: true };
    });
    open(gitDir, false, (name) => {
      if (name === null) return null;
      const own = bare(name);
      const flag = gitDirNames[own];
      if (flag !== undefined) return { [flag]: true };
      return !linked && own === 'packed-refs' ? { refs: true } : null;
    });
    if (linked) open(commonDir, false, (name) => (name !== null && bare(name) === 'packed-refs' ? { refs: true } : null));
    open(path.join(commonDir, 'refs'), true, (name) => {
      if (name === null) return { refs: true };
      const ref = bare(name).split(/[\\/]/).join('/');
      return ref === currentBranch(gitDir) ? { refs: true, head: true } : { refs: true };
    });
    open(path.join(commonDir, 'logs', 'refs'), false, (name) => (name !== null && bare(name) === 'stash' ? { refs: true } : null));
  };

  begin();
  return () => {
    stopped = true;
    for (const timer of timers) clearTimeout(timer);
    for (const close of closers) close();
  };
}
