import fs from 'node:fs';
import path from 'node:path';
import type { GitReadResult, RepoChange, z } from '@harness/extension-api';
import type { GitServer } from '../server.ts';
import type { ChangedFile, GitPart, InProgressKind, Repo, Status } from '../shared.ts';

export type State = GitPart<'repo' | 'status'> & {
  meta(folder: string): Promise<Meta | { error: string }>;
  read(repo: string, change: RepoChange): Promise<boolean>;
  summary(repo: string): Summary | null;
  versions(repo: string): { status: number; refs: number };
  setupMoved(repo: string): boolean;
  forget(repo: string): void;
};

export type Meta = { top: string; gitDir: string; commonDir: string; bare: boolean };

type File = z.infer<typeof ChangedFile>;
type RepoData = z.infer<typeof Repo>;
type StatusData = z.infer<typeof Status>;
type Kind = z.infer<typeof InProgressKind>;
type Summary = { branch: string | null; commit: string | null; dirty: boolean; changes: number; state: Kind | null; missing: boolean };

export type ParsedStatus = {
  branch: string | null;
  sha: string | null;
  detached: boolean;
  unborn: boolean;
  upstream: { ref: string; ahead: number; behind: number; gone: boolean } | null;
  staged: File[];
  unstaged: File[];
  conflicted: File[];
  untracked: number;
};

export type InProgress = { kind: Kind; step: number | null; total: number | null; onto: string | null; commit: string | null; edit?: boolean };

export const listLimit = 5000;
const slowMs = 2000;
const stampedFiles = 2000;
const statusCut = 32 * 1024 * 1024;

function fieldsOf(entry: string, count: number): { fields: string[]; rest: string } {
  const fields: string[] = [];
  let at = 0;
  for (let index = 0; index < count; index++) {
    const next = entry.indexOf(' ', at);
    if (next < 0) return { fields, rest: '' };
    fields.push(entry.slice(at, next));
    at = next + 1;
  }
  return { fields, rest: entry.slice(at) };
}

const codes = new Set(['A', 'M', 'D', 'R', 'C', 'T']);
const codeOf = (code: string): File['status'] => (codes.has(code) ? (code as File['status']) : 'M');
const modeOf = (from: string, to: string): [string, string] | null => (from !== to && !/^0+$/.test(from) && !/^0+$/.test(to) ? [from, to] : null);

export function parseStatus(output: string): ParsedStatus {
  const parsed: ParsedStatus = { branch: null, sha: null, detached: false, unborn: false, upstream: null, staged: [], unstaged: [], conflicted: [], untracked: 0 };
  let upstream: string | null = null;
  let ab: [number, number] | null = null;
  const parts = output.split('\0');
  for (let index = 0; index < parts.length; index++) {
    const entry = parts[index] ?? '';
    if (entry === '') continue;
    const kind = entry[0];
    if (kind === '#') {
      const { fields, rest } = fieldsOf(entry, 2);
      const name = fields[1];
      if (name === 'branch.oid') {
        if (rest === '(initial)') parsed.unborn = true;
        else parsed.sha = rest;
      } else if (name === 'branch.head') {
        if (rest === '(detached)') parsed.detached = true;
        else parsed.branch = rest;
      } else if (name === 'branch.upstream') upstream = rest;
      else if (name === 'branch.ab') {
        const match = /^\+(\d+) -(\d+)$/.exec(rest);
        if (match !== null) ab = [Number(match[1]), Number(match[2])];
      }
    } else if (kind === '1' || kind === '2') {
      const { fields, rest } = fieldsOf(entry, kind === '1' ? 8 : 9);
      const [x = '.', y = '.'] = fields[1] ?? '..';
      const submodule = (fields[2] ?? 'N').startsWith('S');
      const [, , , head = '', index_ = '', tree = ''] = fields;
      const oldPath = kind === '2' ? (parts[++index] ?? null) : null;
      if (x !== '.') parsed.staged.push({ path: rest, oldPath: x === 'R' || x === 'C' ? oldPath : null, status: codeOf(x), submodule, mode: modeOf(head, index_) });
      if (y !== '.') parsed.unstaged.push({ path: rest, oldPath: y === 'R' || y === 'C' ? oldPath : null, status: codeOf(y), submodule, mode: modeOf(index_, tree) });
    } else if (kind === 'u') {
      const { fields, rest } = fieldsOf(entry, 10);
      parsed.conflicted.push({ path: rest, oldPath: null, status: 'U', submodule: (fields[2] ?? 'N').startsWith('S'), mode: null });
    } else if (kind === '?') {
      parsed.unstaged.push({ path: entry.slice(2), oldPath: null, status: '?', submodule: false, mode: null });
      parsed.untracked++;
    }
  }
  if (upstream !== null) parsed.upstream = { ref: upstream, ahead: ab?.[0] ?? 0, behind: ab?.[1] ?? 0, gone: ab === null };
  parsed.unstaged.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return parsed;
}

function textOf(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8').trim();
  } catch {
    return null;
  }
}

const numberOf = (file: string): number | null => {
  const text = textOf(file);
  return text === null || !/^\d+$/.test(text) ? null : Number(text);
};

const firstLine = (text: string | null): string | null => text?.split('\n')[0]?.trim() || null;

export function readInProgress(gitDir: string): InProgress | null {
  const at = (...names: string[]): string => path.join(gitDir, ...names);
  if (fs.existsSync(at('rebase-merge'))) {
    return { kind: 'rebase', step: numberOf(at('rebase-merge', 'msgnum')), total: numberOf(at('rebase-merge', 'end')), onto: firstLine(textOf(at('rebase-merge', 'onto'))), commit: firstLine(textOf(at('rebase-merge', 'stopped-sha'))), ...(fs.existsSync(at('rebase-merge', 'amend')) ? { edit: true } : {}) };
  }
  if (fs.existsSync(at('rebase-apply'))) {
    const am = fs.existsSync(at('rebase-apply', 'applying'));
    return { kind: am ? 'am' : 'rebase', step: numberOf(at('rebase-apply', 'next')), total: numberOf(at('rebase-apply', 'last')), onto: am ? null : firstLine(textOf(at('rebase-apply', 'onto'))), commit: am ? null : firstLine(textOf(at('rebase-apply', 'original-commit'))) };
  }
  const picked = firstLine(textOf(at('CHERRY_PICK_HEAD')));
  if (picked !== null) return { kind: 'cherry-pick', step: null, total: null, onto: null, commit: picked };
  const reverted = firstLine(textOf(at('REVERT_HEAD')));
  if (reverted !== null) return { kind: 'revert', step: null, total: null, onto: null, commit: reverted };
  const merged = firstLine(textOf(at('MERGE_HEAD')));
  if (merged !== null) return { kind: 'merge', step: null, total: null, onto: null, commit: merged };
  if (fs.existsSync(at('BISECT_LOG')) || fs.existsSync(at('BISECT_START'))) return { kind: 'bisect', step: null, total: null, onto: null, commit: null };
  return null;
}

export function rewritten({ branch, upstream }: Pick<ParsedStatus, 'branch' | 'upstream'>, refsText: string | null, commonDir: string): boolean {
  if (branch === null || upstream === null || upstream.ahead === 0 || upstream.behind === 0) return false;
  const tip = refsText?.split('\n').find((line) => line.endsWith(` refs/remotes/${upstream.ref}`))?.split(' ')[0];
  const log = tip === undefined ? null : textOf(path.join(commonDir, 'logs', 'refs', 'heads', ...branch.split('/')));
  return tip !== undefined && log !== null && log.split('\n').some((line) => line.split(' ', 2).includes(tip));
}

type Entry = { repo: RepoData; status: StatusData; statusText: string; refsText: string | null; meta: Meta | null };

const noFiles: StatusData = { version: 0, staged: [], unstaged: [], conflicted: [], more: { staged: 0, unstaged: 0 } };

function errorText(result: Extract<GitReadResult, { ok: false }>): string {
  if (result.reason === 'no-git') return 'Git is not installed. Get it from git-scm.com, and then restart the Harness.';
  if (result.reason === 'not-a-repo') return 'This folder is not in a git repository.';
  if (result.reason === 'timeout') return 'The read of the Repo took too long.';
  return result.stderr.trim() || 'git failed.';
}

function stashStamp(commonDir: string): string {
  try {
    const stat = fs.statSync(path.join(commonDir, 'logs', 'refs', 'stash'));
    return `${stat.size}:${stat.mtimeMs}`;
  } catch {
    return '-';
  }
}

export function setupStamp(commonDir: string): string {
  const stampOf = (file: string): string => {
    const stat = fs.statSync(file, { throwIfNoEntry: false });
    return stat === undefined ? '-' : `${stat.size}:${stat.mtimeMs}`;
  };
  let worktrees: string[] = [];
  try {
    worktrees = fs.readdirSync(path.join(commonDir, 'worktrees')).sort();
  } catch {}
  const parts = (folder: string): string => ['HEAD', 'locked', 'gitdir'].map((file) => stampOf(path.join(folder, file))).join(':');
  return [stampOf(path.join(commonDir, 'config')), parts(commonDir), ...worktrees.map((name) => `${name}:${parts(path.join(commonDir, 'worktrees', name))}`)].join(' ');
}

export async function contentStamp(folder: string, files: ReadonlyArray<{ path: string }>): Promise<string> {
  const stamps = await Promise.all(
    files.slice(0, stampedFiles).map(async (file) => {
      const stat = await fs.promises.lstat(path.join(folder, file.path)).catch(() => null);
      return stat === null ? '-' : `${stat.mtimeMs}:${stat.size}`;
    }),
  );
  return stamps.join(' ');
}

export function createState(git: GitServer): State {
  const entries = new Map<string, Entry>();
  const versions = new Map<string, { status: number; refs: number }>();
  const firstVersion = Math.floor(Date.now() / 1000);
  const versionOf = (repo: string) => versions.get(repo) ?? { status: firstVersion, refs: 0 };
  const repos = () => git.api.core.repos;

  async function meta(folder: string): Promise<Meta | { error: string }> {
    const args = ['rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir', '--is-bare-repository'];
    let result = await repos().read({ folder, args: [...args, '--show-toplevel'], kind: 'meta', wait: 'user' });
    if (!result.ok && /must be run in a work tree/i.test(result.stderr)) result = await repos().read({ folder, args, kind: 'meta', wait: 'user' });
    if (!result.ok) return { error: /safe\.bareRepository/.test(result.stderr) ? 'The Harness does not open a bare Repo.' : errorText(result) };
    const [gitDir = '', commonDir = '', bare = '', top = ''] = result.stdout.split(/\r?\n/);
    if (bare !== 'true' && top === '') return { error: 'This folder is inside the git folder of a repository. Open the worktree folder.' };
    return { gitDir: path.resolve(gitDir), commonDir: path.resolve(commonDir), bare: bare === 'true', top: path.resolve(bare === 'true' ? gitDir : top) };
  }

  function failed(repo: string, folder: string, error: string, old: Entry | undefined): Entry {
    const base = old?.repo;
    return {
      repo: {
        id: repo,
        path: folder,
        name: git.repos.nameOf(repo),
        gitDir: base?.gitDir ?? '',
        commonDir: base?.commonDir ?? '',
        main: base?.main ?? true,
        bare: base?.bare ?? false,
        head: base?.head ?? { branch: null, sha: null, detached: false, unborn: false },
        upstream: null,
        state: null,
        counts: { staged: 0, unstaged: 0, untracked: 0, conflicted: 0 },
        versions: versionOf(repo),
        readAt: Date.now(),
        slow: false,
        lfs: false,
        error,
      },
      status: { ...noFiles, version: versionOf(repo).status },
      statusText: `error:${error}`,
      refsText: old?.refsText ?? null,
      meta: null,
    };
  }

  async function headOfBare(folder: string): Promise<{ branch: string | null; sha: string | null }> {
    const [branch, sha] = await Promise.all([
      repos().read({ folder, args: ['symbolic-ref', '-q', '--short', 'HEAD'], kind: 'meta' }),
      repos().read({ folder, args: ['rev-parse', '-q', '--verify', 'HEAD'], kind: 'meta' }),
    ]);
    return { branch: branch.ok ? branch.stdout.trim() || null : null, sha: sha.ok ? sha.stdout.trim() || null : null };
  }

  async function readEntry(repo: string, folder: string, change: RepoChange, old: Entry | undefined): Promise<Entry> {
    if (!fs.existsSync(folder)) return failed(repo, folder, 'The folder is gone.', old);
    const started = Date.now();
    let found = old?.meta ?? null;
    if (found === null) {
      const read = await meta(folder);
      if ('error' in read) return failed(repo, folder, read.error, old);
      found = read;
    }
    const wait = change.forced ? 'user' : 'background';
    let parsed: ParsedStatus;
    let statusText: string;
    if (found.bare) {
      const head = await headOfBare(folder);
      parsed = { ...parseStatus(''), branch: head.branch, sha: head.sha, detached: head.branch === null && head.sha !== null, unborn: head.sha === null };
      statusText = `bare:${head.branch}:${head.sha}`;
    } else {
      const result = await repos().read({ folder, args: ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all'], kind: 'status', key: 'status', cutAt: statusCut, wait });
      if (!result.ok) return failed(repo, folder, errorText(result), old);
      parsed = parseStatus(result.stdout);
      statusText = `${result.stdout}\0${await contentStamp(folder, [...parsed.conflicted, ...parsed.unstaged])}`;
    }
    const inProgress = readInProgress(found.gitDir);
    statusText += `\0${JSON.stringify(inProgress)}`;
    let refsText = old?.refsText ?? null;
    if (refsText === null || change.refs || change.head || change.state || change.forced) {
      const refs = await repos().read({ folder, args: ['for-each-ref', '--format=%(objectname) %(refname)'], kind: 'refs', key: 'refs-stamp', wait });
      refsText = refs.ok ? `${parsed.sha}\n${stashStamp(found.commonDir)}\n${setupStamp(found.commonDir)}\n${refs.stdout}` : refsText;
    }
    const tracked = parsed.unstaged.length - parsed.untracked;
    const repoData: RepoData = {
      id: repo,
      path: folder,
      name: git.repos.nameOf(repo),
      gitDir: found.gitDir,
      commonDir: found.commonDir,
      main: path.resolve(found.gitDir).toLowerCase() === path.resolve(found.commonDir).toLowerCase(),
      bare: found.bare,
      head: { branch: parsed.branch, sha: parsed.sha, detached: parsed.detached, unborn: parsed.unborn },
      upstream: parsed.upstream !== null && rewritten(parsed, refsText, found.commonDir) ? { ...parsed.upstream, rewritten: true } : parsed.upstream,
      state: inProgress,
      counts: { staged: parsed.staged.length, unstaged: tracked, untracked: parsed.untracked, conflicted: parsed.conflicted.length },
      versions: versionOf(repo),
      readAt: Date.now(),
      slow: Date.now() - started > slowMs,
      lfs: fs.existsSync(path.join(found.commonDir, 'lfs')),
      error: null,
    };
    const status: StatusData = {
      version: versionOf(repo).status,
      staged: parsed.staged.slice(0, listLimit),
      unstaged: parsed.unstaged.slice(0, listLimit),
      conflicted: parsed.conflicted,
      more: { staged: Math.max(0, parsed.staged.length - listLimit), unstaged: Math.max(0, parsed.unstaged.length - listLimit) },
    };
    return { repo: repoData, status, statusText, refsText, meta: found };
  }

  const summaryOf = (entry: Entry): Summary => {
    const { head, counts, state, error } = entry.repo;
    const changes = counts.staged + counts.unstaged + counts.untracked + counts.conflicted;
    return {
      branch: head.branch,
      commit: head.detached && head.sha !== null ? head.sha.slice(0, 7) : null,
      dirty: changes > 0,
      changes,
      state: state?.kind ?? null,
      missing: error === 'The folder is gone.',
    };
  };

  const sameRepo = (a: RepoData, b: RepoData): boolean => JSON.stringify({ ...a, readAt: 0, versions: null }) === JSON.stringify({ ...b, readAt: 0, versions: null });

  async function read(repo: string, change: RepoChange): Promise<boolean> {
    const folder = git.repos.pathOf(repo);
    if (folder === null) return false;
    const old = entries.get(repo);
    const next = await readEntry(repo, folder, change, old);
    if (git.repos.pathOf(repo) === null) return false;
    const was = versionOf(repo);
    const statusChanged = old === undefined || old.statusText !== next.statusText;
    const refsChanged = old === undefined || old.refsText !== next.refsText;
    const now = { status: was.status + (statusChanged ? 1 : 0), refs: was.refs + (refsChanged ? 1 : 0) };
    versions.set(repo, now);
    next.repo.versions = now;
    next.status.version = now.status;
    const repoChanged = old === undefined || !sameRepo(old.repo, next.repo) || statusChanged || refsChanged;
    const tabChanged = old === undefined || JSON.stringify(summaryOf(old)) !== JSON.stringify(summaryOf(next));
    entries.set(repo, next);
    if (repoChanged || next.repo.slow || old?.repo.slow === true) git.api.changed('repo', repo);
    if (statusChanged) {
      git.api.changed('status', repo);
      git.api.changed('changesView', repo);
    }
    if (refsChanged) {
      git.api.changed('refs', repo);
      git.api.changed('log', repo);
    }
    if (refsChanged || old?.repo.state?.kind !== next.repo.state?.kind) git.api.changed('commitBox', repo);
    if (tabChanged) git.api.changed('tabs');
    return repoChanged;
  }

  const ensure = async (repo: string): Promise<Entry | null> => {
    await git.repos.ready();
    if (git.repos.pathOf(repo) === null) return null;
    if (!entries.has(repo)) await git.refresh.request(repo);
    return entries.get(repo) ?? null;
  };

  return {
    data: {
      repo: async (key) => (await ensure(key))?.repo ?? null,
      status: async (key) => (await ensure(key))?.status ?? null,
    },
    actions: {},
    meta,
    read,
    summary: (repo) => {
      const entry = entries.get(repo);
      return entry === undefined ? null : summaryOf(entry);
    },
    versions: versionOf,
    setupMoved: (repo) => {
      const entry = entries.get(repo);
      return entry?.refsText != null && entry.meta !== null && entry.refsText.split('\n')[2] !== setupStamp(entry.meta.commonDir);
    },
    forget(repo) {
      entries.delete(repo);
    },
  };
}
