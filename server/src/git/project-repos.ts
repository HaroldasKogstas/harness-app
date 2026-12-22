import fs from 'node:fs';
import path from 'node:path';
import { repoKeyOf } from '@harness/protocol/project-join';
import { callEach } from '../listeners.ts';

export type ProjectRepos = {
  of(project: string): string | null;
  seed(project: string, repo: string | null): void;
  subscribe(listener: (project: string) => void): () => void;
  settled(): Promise<void>;
  close(): void;
};

export function originUrl(config: string): string | null {
  const urls = new Map<string, string>();
  let remote: string | null = null;
  for (const line of config.split(/\r?\n/)) {
    const section = /^\s*\[\s*([^\s"\]]+)(?:\s+"((?:[^"\\]|\\.)*)")?\s*\]/.exec(line);
    if (section !== null) {
      remote = section[1]?.toLowerCase() === 'remote' && section[2] !== undefined ? section[2] : null;
      continue;
    }
    const url = remote === null ? undefined : /^\s*url\s*=\s*(.*?)\s*$/i.exec(line)?.[1];
    if (remote !== null && url !== undefined && !urls.has(remote)) urls.set(remote, url.replace(/^"(.*)"$/, '$1'));
  }
  return urls.get('origin') ?? (urls.size === 1 ? ([...urls.values()][0] ?? null) : null);
}

type Files = Pick<typeof fs.promises, 'stat' | 'readFile'>;

async function textOf(files: Files, file: string): Promise<string | null> {
  return files.readFile(file, 'utf8').then(String, () => null);
}

async function configOf(files: Files, folder: string): Promise<{ config: string; inside: string } | null> {
  for (let at = folder; ; at = path.dirname(at)) {
    const dotGit = path.join(at, '.git');
    const found = await files.stat(dotGit).then((stat) => (stat.isDirectory() ? 'folder' : 'file'), () => null);
    if (found !== null) {
      const inside = path.relative(at, folder);
      if (found === 'folder') return { config: path.join(dotGit, 'config'), inside };
      const linked = /^gitdir:\s*(.+?)\s*$/m.exec((await textOf(files, dotGit)) ?? '')?.[1];
      if (linked === undefined) return null;
      const gitDir = path.resolve(at, linked);
      const common = await textOf(files, path.join(gitDir, 'commondir'));
      return { config: path.join(common === null ? gitDir : path.resolve(gitDir, common.trim()), 'config'), inside };
    }
    if (path.dirname(at) === at) return null;
  }
}

type Entry = { repo: string | null; checkedAt: number | null; config: string | null; mtime: number };

const againMs = 5 * 60_000;

const localDrive = /^[A-Za-z]:[\\/]/;

export function createProjectRepos(options: { files?: Files; now?: () => number; againMs?: number } = {}): ProjectRepos {
  const files = options.files ?? fs.promises;
  const now = options.now ?? Date.now;
  const again = options.againMs ?? againMs;
  const entries = new Map<string, Entry>();
  const listeners = new Set<(project: string) => void>();
  const lanes = new Map<string, Promise<void>>();
  const waiting = new Set<string>();
  let closed = false;

  async function look(project: string, entry: Entry): Promise<void> {
    if ((await files.stat(project).catch(() => null)) === null) return;
    const place = await configOf(files, project);
    const mtime = place === null ? 0 : await files.stat(place.config).then((stat) => stat.mtimeMs, () => 0);
    if (entry.config === (place?.config ?? null) && entry.mtime === mtime && mtime !== 0) return;
    const text = place === null ? '' : await textOf(files, place.config);
    if (text === null || (place === null && entry.repo !== null && (await files.stat(project).catch(() => null)) === null)) return;
    const url = originUrl(text);
    const repo = url === null || place === null ? null : repoKeyOf(url, place.inside);
    entry.config = place?.config ?? null;
    entry.mtime = mtime;
    if (closed || repo === entry.repo) return;
    entry.repo = repo;
    callEach(listeners, [project]);
  }

  function check(project: string, entry: Entry): void {
    if (closed || waiting.has(project) || !localDrive.test(project)) return;
    if (entry.checkedAt !== null && now() - entry.checkedAt < again) return;
    waiting.add(project);
    const drive = project.slice(0, 1).toLowerCase();
    const lane = (lanes.get(drive) ?? Promise.resolve()).then(async () => {
      if (!closed) await look(project, entry).catch(() => {});
      entry.checkedAt = now();
      waiting.delete(project);
    });
    lanes.set(drive, lane);
  }

  const entryOf = (project: string): Entry => {
    const known = entries.get(project);
    if (known !== undefined) return known;
    const made: Entry = { repo: null, checkedAt: null, config: null, mtime: 0 };
    entries.set(project, made);
    return made;
  };
  const timer = setInterval(() => {
    for (const [project, entry] of entries) check(project, entry);
  }, again);
  timer.unref();

  return {
    of(project) {
      const entry = entryOf(project);
      check(project, entry);
      return entry.repo;
    },
    seed(project, repo) {
      if (!entries.has(project)) entryOf(project).repo = repo;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async settled() {
      while (waiting.size > 0) await Promise.all(lanes.values());
    },
    close() {
      closed = true;
      clearInterval(timer);
    },
  };
}
