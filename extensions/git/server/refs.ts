import fs from 'node:fs';
import path from 'node:path';
import type { GitRead, z } from '@harness/extension-api';
import type { GitServer } from '../server.ts';
import type { GitPart, Refs } from '../shared.ts';

export type RefsValue = z.infer<typeof Refs>;
type Content = Omit<RefsValue, 'version'>;

export type RefsPart = GitPart<'refs'> & { load(repo: string): Promise<boolean> };

const field = '%00';

export const refsFormat = ['%(refname)', '%(objectname)', '%(objecttype)', '%(*objectname)', '%(upstream:short)', '%(upstream:track,nobracket)', '%(HEAD)', '%(worktreepath)', '%(creatordate:unix)', '%(contents:subject)'].join(field);

export const stashFormat = '%H%x00%P%x00%ct%x00%gs';

const windowsPath = (folder: string): string => (/^[A-Za-z]:\//.test(folder) ? folder.replaceAll('/', '\\') : folder);

const samePath = (a: string, b: string): boolean => windowsPath(a).replace(/[\\/]+$/, '').toLowerCase() === windowsPath(b).replace(/[\\/]+$/, '').toLowerCase();

function track(text: string): { ahead: number; behind: number; gone: boolean } {
  return { ahead: Number(/ahead (\d+)/.exec(text)?.[1] ?? 0), behind: Number(/behind (\d+)/.exec(text)?.[1] ?? 0), gone: text === 'gone' };
}

export function parseRefs(output: string, folder: string, remoteNames: readonly string[]): Pick<Content, 'branches' | 'remotes' | 'tags'> {
  const branches: Content['branches'] = [];
  const tags: Content['tags'] = [];
  const remotes = new Map<string, Content['remotes'][number]>(remoteNames.map((name) => [name, { name, url: '', branches: [] }]));
  const byLength = [...remoteNames].sort((a, b) => b.length - a.length);
  for (const line of output.split('\n')) {
    if (line === '') continue;
    const [ref = '', sha = '', type = '', peeled = '', upstream = '', tracking = '', head = '', worktree = '', time = '', subject = ''] = line.split('\0');
    const at = Number(time) * 1000 || 0;
    if (ref.startsWith('refs/heads/')) {
      const other = worktree !== '' && !samePath(worktree, folder) ? windowsPath(worktree) : null;
      branches.push({ name: ref.slice(11), sha, upstream: upstream === '' ? null : upstream, ...track(tracking), head: head === '*', worktree: other, time: at });
    } else if (ref.startsWith('refs/tags/')) {
      const annotated = type === 'tag';
      tags.push({ name: ref.slice(10), sha: annotated && peeled !== '' ? peeled : sha, annotated, time: at, subject: annotated && subject !== '' ? subject : null });
    } else if (ref.startsWith('refs/remotes/')) {
      const rest = ref.slice(13);
      const remote = byLength.find((name) => rest.startsWith(`${name}/`)) ?? rest.split('/')[0] ?? rest;
      const name = rest.slice(remote.length + 1);
      if (name === 'HEAD' || name === '') continue;
      const entry = remotes.get(remote) ?? { name: remote, url: '', branches: [] };
      remotes.set(remote, entry);
      entry.branches.push({ name, sha, time: at });
    }
  }
  return { branches, remotes: [...remotes.values()], tags };
}

export function parseRemoteUrls(output: string): Map<string, string> {
  const urls = new Map<string, string>();
  for (const line of output.split('\n')) {
    const match = /^(\S+)\t(.*?) \(fetch\)(?: \[[^\]]*\])?$/.exec(line.trim());
    if (match?.[1] !== undefined && match[2] !== undefined) urls.set(match[1], match[2]);
  }
  return urls;
}

export function parseStashes(output: string): Content['stashes'] {
  return output
    .split('\n')
    .filter((line) => line !== '')
    .map((line, index) => {
      const [sha = '', parents = '', time = '', message = ''] = line.split('\0');
      return { index, sha, base: parents.split(' ')[0] ?? '', message, time: Number(time) * 1000 || 0 };
    });
}

export function parseWorktrees(output: string): Content['worktrees'] {
  const rows: Content['worktrees'] = [];
  let row: Content['worktrees'][number] | null = null;
  for (const line of output.split('\0')) {
    if (line === '') {
      row = null;
      continue;
    }
    if (line.startsWith('worktree ')) {
      row = { path: windowsPath(line.slice(9)), branch: null, sha: null, main: rows.length === 0, missing: false };
      rows.push(row);
    } else if (row !== null) {
      if (line.startsWith('HEAD ')) row.sha = line.slice(5);
      else if (line.startsWith('branch ')) row.branch = line.slice(7).replace(/^refs\/heads\//, '');
      else if (line === 'prunable' || line.startsWith('prunable ')) row.missing = true;
      else if (line === 'locked' || line.startsWith('locked ')) row.locked = line.slice(7);
    }
  }
  return rows;
}

const submoduleStates = { ' ': 'ok', '+': 'changed', '-': 'off', U: 'conflict' } as const;

export function parseSubmodules(output: string): Content['submodules'] {
  const rows: Content['submodules'] = [];
  for (const line of output.split('\n')) {
    const match = /^([ +\-U])([0-9a-f]{40,64}) (.*?)(?: \([^)]*\))?$/.exec(line.replace(/\r$/, ''));
    if (match === null) continue;
    const state = submoduleStates[match[1] as keyof typeof submoduleStates];
    const sha = match[2] ?? '';
    rows.push({ path: match[3] ?? '', sha: /^0+$/.test(sha) ? null : sha, state });
  }
  return rows;
}

export async function readRefs(read: (request: GitRead) => Promise<{ ok: boolean; stdout?: string }>, folder: string): Promise<Omit<Content, 'submodules'> | null> {
  const ask = async (key: string, args: string[]): Promise<string | null> => {
    const result = await read({ folder, args, kind: 'refs', key, wait: 'background' });
    return result.ok ? (result.stdout ?? '') : null;
  };
  const [refs, remotes, stashes, worktrees] = await Promise.all([
    ask('refs', ['for-each-ref', `--format=${refsFormat}`, 'refs/heads', 'refs/remotes', 'refs/tags']),
    ask('remotes', ['remote', '-v']),
    ask('stashes', ['stash', 'list', `--format=${stashFormat}`]),
    ask('worktrees', ['worktree', 'list', '--porcelain', '-z']),
  ]);
  if (refs === null) return null;
  const urls = parseRemoteUrls(remotes ?? '');
  const parsed = parseRefs(refs, folder, [...urls.keys()]);
  return {
    ...parsed,
    remotes: parsed.remotes.map((remote) => ({ ...remote, url: urls.get(remote.name) ?? '' })),
    stashes: parseStashes(stashes ?? ''),
    worktrees: parseWorktrees(worktrees ?? ''),
  };
}

type Entry = { content: Content; text: string; version: number };

export function createRefs(git: GitServer): RefsPart {
  const cache = new Map<string, Entry>();
  const running = new Map<string, { version: number; entry: Promise<Entry | null> }>();
  const submoduleReads = new Map<string, Promise<void>>();
  const folderOf = (repo: string): string => git.repos.pathOf(repo) ?? repo;

  const keep = (repo: string, content: Content, version: number): Entry => {
    const entry: Entry = { content, text: JSON.stringify(content), version };
    cache.set(repo, entry);
    return entry;
  };

  const readSubmodules = (repo: string): void => {
    const next: Promise<void> = (submoduleReads.get(repo) ?? Promise.resolve())
      .then(async () => {
        if (submoduleReads.get(repo) !== next) return;
        const result = await git.api.core.repos.read({ folder: folderOf(repo), args: ['submodule', 'status'], kind: 'refs', key: 'submodules', wait: 'background' });
        const old = cache.get(repo);
        if (!result.ok || old === undefined) return;
        if (keep(repo, { ...old.content, submodules: parseSubmodules(result.stdout) }, old.version).text !== old.text) git.api.changed('refs', repo);
      })
      .catch(() => {})
      .finally(() => {
        if (submoduleReads.get(repo) === next) submoduleReads.delete(repo);
      });
    submoduleReads.set(repo, next);
  };

  const fetch = (repo: string): Promise<Entry | null> => {
    const version = git.refresh.versionsOf(repo).refs;
    const now = running.get(repo);
    if (now !== undefined && now.version === version) return now.entry;
    const folder = folderOf(repo);
    const read = () => readRefs((request) => git.api.core.repos.read(request), folder);
    const next: Promise<Entry | null> = (now === undefined ? read() : now.entry.catch(() => null).then(read))
      .then((content) => {
        if (content === null) return null;
        const modules = fs.existsSync(path.join(folder, '.gitmodules'));
        if (modules) readSubmodules(repo);
        return keep(repo, { ...content, submodules: modules ? (cache.get(repo)?.content.submodules ?? []) : [] }, version);
      })
      .finally(() => {
        if (running.get(repo)?.entry === next) running.delete(repo);
      });
    running.set(repo, { version, entry: next });
    return next;
  };

  return {
    data: {
      refs: async (repo) => {
        const version = git.refresh.versionsOf(repo).refs;
        let entry = cache.get(repo) ?? null;
        if (entry === null || entry.version !== version) entry = await fetch(repo);
        return entry === null ? null : { version, ...entry.content };
      },
    },
    actions: {},
    load: async (repo) => {
      const before = cache.get(repo)?.text;
      const entry = await fetch(repo);
      return entry !== null && entry.text !== before;
    },
  };
}
