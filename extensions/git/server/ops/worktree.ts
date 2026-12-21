import path from 'node:path';
import type { GitReadKind, z } from '@harness/extension-api';
import type { GitServer } from '../../server.ts';
import { checked, s3Titles, SaveTarget, type GitPart, type Refs, type WorktreePlan } from '../../shared.ts';
import { parseWorktrees } from '../refs.ts';

export type WorktreePart = GitPart<never, 'worktreeAdd' | 'worktreeRemove' | 'worktreePlan' | 'worktreePrune' | 'worktreeLock' | 'worktreeUnlock' | 'worktreeMove'>;

type Row = z.infer<typeof Refs>['worktrees'][number];
type Plan = z.infer<typeof WorktreePlan>;
type Kind = 'worktreeAdd' | 'worktreeRemove' | 'worktreePrune' | 'worktreeLock' | 'worktreeUnlock' | 'worktreeMove';

const idOf = (folder: string): string => path.resolve(folder).toLowerCase();
const shownFiles = 10;

export function parseStatusFiles(output: string): Array<{ path: string; untracked: boolean }> {
  const parts = output.split('\0');
  const files: Array<{ path: string; untracked: boolean }> = [];
  for (let at = 0; at < parts.length; at++) {
    const entry = parts[at] ?? '';
    if (entry.length < 4) continue;
    const code = entry.slice(0, 2);
    if (code === '!!') continue;
    files.push({ path: entry.slice(3), untracked: code === '??' });
    if (code[0] === 'R' || code[0] === 'C') at++;
  }
  return files;
}

function argOf(text: string, what: string): string {
  if (text.trim() === '' || text.startsWith('-')) throw new Error(`"${text}" is not a ${what}.`);
  return text;
}

export function createWorktree(git: GitServer): WorktreePart {
  const { core } = git.api;

  const folderOf = (repo: string): string => {
    const folder = git.repos.pathOf(repo);
    if (folder === null) throw new Error('The Repo is not open.');
    return folder;
  };

  async function read(folder: string, args: string[], kind: GitReadKind): Promise<string> {
    const result = await core.repos.read({ folder, args, kind, wait: 'user' });
    if (!result.ok) throw new Error(result.stderr.trim() === '' ? `git ${args[0]} failed: ${result.reason}.` : result.stderr.trim());
    return result.stdout;
  }

  const list = async (repo: string): Promise<Row[]> => parseWorktrees(await read(folderOf(repo), ['worktree', 'list', '--porcelain', '-z'], 'refs'));

  async function find(repo: string, folder: string): Promise<{ row: Row; rows: Row[] }> {
    const rows = await list(repo);
    const row = rows.find((item) => idOf(item.path) === idOf(folder));
    if (row === undefined) throw new Error(`${folder} is not a worktree of this repository.`);
    return { row, rows };
  }

  const runFolder = (repo: string, rows: readonly Row[], target: string | null): string => {
    const own = folderOf(repo);
    if (target === null || idOf(own) !== idOf(target)) return own;
    const other = rows.find((row) => !row.missing && idOf(row.path) !== idOf(target));
    if (other === undefined) throw new Error('No other worktree of this repository can run the command.');
    return other.path;
  };

  async function sync(repo: string, before: readonly Row[]): Promise<void> {
    const after = await list(repo).catch(() => [] as Row[]);
    const open = new Set(git.repos.openIds());
    const ids = new Set([repo, ...[...before, ...after].map((row) => idOf(row.path))]);
    await Promise.resolve(git.refresh.actions.refresh({ repo })).catch(() => null);
    for (const id of ids) {
      if (!open.has(id)) continue;
      if (await git.refs.load(id).catch(() => false)) git.api.changed('refs', id);
    }
  }

  async function run(repo: string, kind: Kind, args: string[], rows: readonly Row[], target: string | null = null) {
    const operation = await core.repos.run({ folder: runFolder(repo, rows, target), kind, title: s3Titles[kind], steps: [{ args }], network: false });
    await sync(repo, rows);
    return { operation };
  }

  async function sessionNames(folder: string): Promise<{ sessions: string[]; made: string | null }> {
    const nameOf = (sessionId: string): string => core.sessions.get(sessionId)?.name ?? sessionId.slice(0, 8);
    const sessions = core.sessions
      .list()
      .filter((session) => session.folder !== null && idOf(session.folder) === idOf(folder) && core.states.state(session.sessionId).state !== 'idle')
      .map((session) => session.name ?? session.sessionId.slice(0, 8));
    const record = (await core.worktrees.made().catch(() => [])).find((item) => idOf(item.path) === idOf(folder));
    return { sessions, made: record === undefined ? null : record.sessionId === null ? 'a Session' : nameOf(record.sessionId) };
  }

  return {
    data: {},
    actions: {
      worktreeAdd: async ({ repo, folder, branch, create, from }) => {
        if (!path.isAbsolute(folder)) throw new Error('The folder must be a full path.');
        checked(SaveTarget, folder);
        const rows = await list(repo);
        const args = create ? ['worktree', 'add', '-b', argOf(branch, 'branch name'), '--end-of-options', folder, argOf(from ?? 'HEAD', 'commit')] : ['worktree', 'add', '--end-of-options', folder, argOf(branch, 'branch name')];
        return run(repo, 'worktreeAdd', args, rows);
      },
      worktreeRemove: async ({ repo, path: folder, force }) => {
        const { row, rows } = await find(repo, folder);
        if (row.main) throw new Error('The main worktree cannot be removed.');
        const forced = force ? (row.locked != null ? ['--force', '--force'] : ['--force']) : [];
        const result = await run(repo, 'worktreeRemove', ['worktree', 'remove', ...forced, row.path], rows, row.path);
        if (result.operation.state === 'done') await git.repos.actions.closeRepos({ repos: [idOf(row.path)] });
        return result;
      },
      worktreePlan: async ({ repo, path: folder }): Promise<Plan> => {
        const { row } = await find(repo, folder);
        const names = await sessionNames(row.path);
        if (row.missing) return { changed: 0, untracked: 0, files: [], lost: 0, locked: row.locked ?? null, ...names };
        const files = parseStatusFiles(await read(row.path, ['status', '--porcelain', '-z', '--untracked-files=all'], 'status'));
        const lost = row.branch === null && row.sha !== null ? Number((await read(row.path, ['rev-list', '--count', 'HEAD', '--not', '--branches', '--tags', '--remotes'], 'log')).trim()) || 0 : 0;
        const untracked = files.filter((file) => file.untracked).length;
        return { changed: files.length, untracked, files: files.slice(0, shownFiles), lost, locked: row.locked ?? null, ...names };
      },
      worktreePrune: async ({ repo }) => run(repo, 'worktreePrune', ['worktree', 'prune', '-v'], await list(repo)),
      worktreeLock: async ({ repo, path: folder, reason }) => {
        const { row, rows } = await find(repo, folder);
        const text = reason?.trim() ?? '';
        return run(repo, 'worktreeLock', ['worktree', 'lock', ...(text === '' ? [] : ['--reason', text]), row.path], rows);
      },
      worktreeUnlock: async ({ repo, path: folder }) => {
        const { row, rows } = await find(repo, folder);
        return run(repo, 'worktreeUnlock', ['worktree', 'unlock', row.path], rows);
      },
      worktreeMove: async ({ repo, path: folder, to }) => {
        if (!path.isAbsolute(to)) throw new Error('The new folder must be a full path.');
        checked(SaveTarget, to);
        const { row, rows } = await find(repo, folder);
        if (row.main) throw new Error('The main worktree cannot be moved.');
        const wasOpen = git.repos.openIds().includes(idOf(row.path));
        const result = await run(repo, 'worktreeMove', ['worktree', 'move', '--end-of-options', row.path, to], rows, row.path);
        if (result.operation.state === 'done' && wasOpen) {
          await git.repos.actions.closeRepos({ repos: [idOf(row.path)] });
          await git.repos.actions.openRepo({ path: to, activate: false });
        }
        return result;
      },
    },
  };
}
