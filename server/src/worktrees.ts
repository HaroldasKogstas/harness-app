import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { MadeWorktree, WorktreeFolder } from '@harness/extension-api';
import { readLane } from './git/runner.ts';

export type FolderFacts = { git: boolean; hasCommit: boolean; repo: string | null; unity: boolean };

const excludeLine = '.claude/worktrees/';

const gitLimitMs = 30_000;

const longGitMs = 10 * 60_000;

export const listBytes = 256 * 1024 * 1024;

export { gitEnv, quietDiff } from './git/runner.ts';

const defaultBuffer = 1024 * 1024;

export type GitOptions = { maxBuffer?: number; limitMs?: number; cutAt?: number; input?: string };

export async function gitResult(cwd: string, args: string[], options: GitOptions = {}): Promise<{ stdout: string | null; error: string }> {
  const { limitMs = gitLimitMs, cutAt, input, maxBuffer = defaultBuffer } = options;
  const result = await readLane.run({ folder: cwd, args, limitMs, ...(cutAt === undefined ? { failAt: maxBuffer } : { cutAt }), ...(input === undefined ? {} : { input }) }).done;
  return result.ok ? { stdout: result.stdout, error: result.stderr.trim() } : { stdout: null, error: result.stderr.trim() || result.reason };
}

export async function runGit(cwd: string, args: string[], options: GitOptions = {}): Promise<string | null> {
  return (await gitResult(cwd, args, options)).stdout;
}

export async function git(cwd: string, args: string[]): Promise<string | null> {
  return (await runGit(cwd, args))?.trim() ?? null;
}

export type ListedWorktree = WorktreeFolder & { head: string | null; detached: boolean };

export function parseWorktrees(out: string): ListedWorktree[] {
  return out.split(/\r?\n\r?\n/).flatMap((block, index) => {
    const lines = block.split(/\r?\n/);
    const value = (name: string): string | undefined => lines.find((line) => line.startsWith(`${name} `))?.slice(name.length + 1);
    const folder = value('worktree');
    if (folder === undefined) return [];
    return [{ path: path.resolve(folder), branch: value('branch')?.replace(/^refs\/heads\//, '') ?? null, main: index === 0, head: value('HEAD') ?? null, detached: lines.includes('detached') }];
  });
}

export async function listWorktrees(folder: string): Promise<ListedWorktree[] | null> {
  const out = fs.existsSync(folder) ? await git(folder, ['worktree', 'list', '--porcelain']) : null;
  return out === null ? null : parseWorktrees(out);
}

export async function worktreeFolders(project: string): Promise<WorktreeFolder[]> {
  return ((await listWorktrees(project)) ?? []).filter((folder) => fs.existsSync(folder.path)).map(({ path: folder, branch, main }) => ({ path: folder, branch, main }));
}

export function shortName(text: string, hex: string): string {
  const words = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const short = words.slice(0, 4).join('-').slice(0, 30).replace(/-+$/, '');
  return `${short === '' ? 'session' : short}-${hex}`;
}

export function worktreePlace(repo: string, name: string): { folder: string; branch: string } {
  return { folder: path.join(repo, '.claude', 'worktrees', name), branch: `claude/${name}` };
}

export async function folderFacts(folder: string): Promise<FolderFacts> {
  const unity = fs.existsSync(path.join(folder, 'ProjectSettings', 'ProjectVersion.txt'));
  const common = fs.existsSync(folder) ? await git(folder, ['rev-parse', '--path-format=absolute', '--git-common-dir']) : null;
  if (common === null) return { git: false, hasCommit: false, repo: null, unity };
  const hasCommit = (await git(folder, ['rev-parse', '--verify', '--quiet', 'HEAD'])) !== null;
  return { git: true, hasCommit, repo: path.dirname(path.resolve(common)), unity };
}

export async function makeWorktree(folder: string, name: string, options: { copyChanges?: boolean } = {}): Promise<{ folder: string; branch: string }> {
  const facts = await folderFacts(folder);
  if (!facts.git || facts.repo === null) throw new Error('The folder is not in a git repo.');
  if (!facts.hasCommit) throw new Error('The repo has no commit yet.');
  const exclude = path.join(facts.repo, '.git', 'info', 'exclude');
  const lines = fs.existsSync(exclude) ? fs.readFileSync(exclude, 'utf8').split(/\r?\n/) : [];
  if (!lines.includes(excludeLine)) {
    fs.mkdirSync(path.dirname(exclude), { recursive: true });
    const text = lines.join('\n');
    fs.writeFileSync(exclude, `${text}${text === '' || text.endsWith('\n') ? '' : '\n'}${excludeLine}\n`);
  }
  const place = worktreePlace(facts.repo, name);
  const added = await gitResult(folder, ['worktree', 'add', '-q', '-b', place.branch, place.folder, 'HEAD'], { limitMs: longGitMs });
  if (added.stdout === null) throw new Error(`git worktree add failed: ${added.error}`);
  if (options.copyChanges === true) await copyChanges(folder, place.folder);
  return place;
}

async function copyChanges(source: string, target: string): Promise<void> {
  const top = await git(source, ['rev-parse', '--show-toplevel']);
  if (top === null) return;
  const patch = await gitResult(top, ['diff', 'HEAD', '--binary'], { maxBuffer: listBytes, limitMs: longGitMs });
  if (patch.stdout === null) throw new Error(`git diff HEAD failed: ${patch.error}`);
  if (patch.stdout !== '') {
    const file = path.join(os.tmpdir(), `harness-fork-${process.pid}-${Date.now()}.patch`);
    fs.writeFileSync(file, patch.stdout);
    try {
      const applied = await gitResult(target, ['apply', '--binary', '--whitespace=nowarn', file], { limitMs: longGitMs });
      if (applied.stdout === null) throw new Error(`git apply failed: ${applied.error}`);
    } finally {
      fs.rmSync(file, { force: true });
    }
  }
  const untracked = await gitResult(top, ['ls-files', '--others', '--exclude-standard', '-z'], { maxBuffer: listBytes });
  if (untracked.stdout === null) throw new Error(`git ls-files failed: ${untracked.error}`);
  for (const relative of untracked.stdout.split('\0').filter((item) => item !== '')) {
    const to = path.join(target, relative);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(top, relative), to);
  }
}

export type WorktreeRecord = { record(folder: string, branch: string, sessionId: string): void; list(): MadeWorktree[] };

export function openWorktreeRecord(db: DatabaseSync, now: () => number = Date.now): WorktreeRecord {
  const upsert = db.prepare('INSERT INTO worktrees (path, branch, session_id, created) VALUES (?, ?, ?, ?) ON CONFLICT (path) DO UPDATE SET branch = excluded.branch, session_id = excluded.session_id');
  return {
    record(folder, branch, sessionId) {
      upsert.run(folder, branch, sessionId, now());
    },
    list: () => db.prepare('SELECT path, branch, session_id AS sessionId, created FROM worktrees').all() as MadeWorktree[],
  };
}

export function openSessionFolders(db: DatabaseSync): { record(sessionId: string, folder: string): void } {
  const upsert = db.prepare('INSERT INTO session_folders (session_id, folder) VALUES (?, ?) ON CONFLICT (session_id) DO UPDATE SET folder = excluded.folder');
  return {
    record(sessionId, folder) {
      upsert.run(sessionId, folder);
    },
  };
}
