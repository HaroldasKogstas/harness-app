import fs from 'node:fs';
import path from 'node:path';
import type { GitOperationView, z } from '@harness/extension-api';
import type { GitServer } from '../../server.ts';
import { hasGitPart, type ChangedFile, type ChangesView, type GitPart } from '../../shared.ts';
import { listLimit, parseStatus, type ParsedStatus } from '../state.ts';
import { behindLinks } from './links.ts';
import type { OperationStart } from './queue.ts';

export type ChangesPart = GitPart<'changesView', 'stage' | 'unstage' | 'discard' | 'discardPlan' | 'ignore' | 'untrack' | 'setChangesView'>;

type File = z.infer<typeof ChangedFile>;
type View = z.infer<typeof ChangesView>;
type FileSet = { repo: string; paths: string[] } | { repo: string; all: true };
type Refused = Array<{ path: string; reason: string }>;

export type DiscardWork = { restore: string[]; restoreHead: string[]; uncache: string[]; bin: string[]; refused: Refused };

const largeBytes = 10 * 1024 * 1024;

export function discardWork(status: Pick<ParsedStatus, 'staged' | 'unstaged' | 'conflicted'>, paths: readonly string[] | null, staged: boolean): DiscardWork {
  const work: DiscardWork = { restore: [], restoreHead: [], uncache: [], bin: [], refused: [] };
  const inIndex = new Map(status.staged.map((file) => [file.path, file]));
  const inTree = new Map(status.unstaged.map((file) => [file.path, file]));
  const conflicted = new Set(status.conflicted.map((file) => file.path));
  const all = staged ? [...new Set([...inIndex.keys(), ...inTree.keys()])] : [...inTree.keys()];
  const wanted = paths === null ? all.sort() : [...new Set(paths)];
  for (const file of wanted) {
    const index = inIndex.get(file);
    const tree = inTree.get(file);
    if (conflicted.has(file)) work.refused.push({ path: file, reason: 'A conflict. Resolve it first.' });
    else if (index?.submodule === true || tree?.submodule === true) work.refused.push({ path: file, reason: 'A submodule. Use the menu of the submodule.' });
    else if (tree?.status === '?' && repoFolder(file)) work.refused.push({ path: file, reason: 'The folder is a repository of its own. Open it as a Repo to discard its changes.' });
    else if (tree?.status === '?') work.bin.push(file);
    else if (!staged) {
      if (tree === undefined) continue;
      if (tree.status === 'A') {
        work.uncache.push(file);
        work.bin.push(file);
      } else work.restore.push(file);
    } else if (index?.status === 'A' || (index === undefined && tree?.status === 'A')) {
      work.uncache.push(file);
      work.bin.push(file);
    } else if (index !== undefined || tree !== undefined) work.restoreHead.push(file);
  }
  return work;
}

export function parseNumstat(output: string): Map<string, { added: number; removed: number }> {
  const counts = new Map<string, { added: number; removed: number }>();
  for (const entry of output.split('\0')) {
    const match = /^(\d+|-)\t(\d+|-)\t(.+)$/s.exec(entry.replace(/^\n/, ''));
    if (match === null) continue;
    counts.set(match[3] as string, { added: match[1] === '-' ? 0 : Number(match[1]), removed: match[2] === '-' ? 0 : Number(match[2]) });
  }
  return counts;
}

const repoFolder = (file: string): boolean => file.endsWith('/');

export function stagePaths(status: Pick<ParsedStatus, 'unstaged'>, untracked: boolean): string[] {
  return status.unstaged.filter((file) => file.status !== '!' && !repoFolder(file.path) && (untracked || file.status !== '?')).map((file) => file.path);
}

const leftOut = (folders: readonly string[]): string => `${folders.length === 1 ? `${folders[0]?.replace(/\/$/, '')} is a repository of its own` : `These ${folders.length} folders are repositories of their own`}, so git can add only a link to ${folders.length === 1 ? 'it' : 'them'}. "Add Submodule…" adds one as a submodule.`;

const pathspec = (args: string[], paths: readonly string[]): OperationStart['steps'][number] => ({ args: ['--literal-pathspecs', ...args, '--pathspec-from-file=-', '--pathspec-file-nul'], input: paths.join('\0') });

const inside = (top: string, file: string): string | null => {
  const full = path.resolve(top, file);
  const base = path.resolve(top);
  return full.toLowerCase().startsWith(`${base.toLowerCase()}${path.sep}`) && !hasGitPart(file) ? full : null;
};

export function createChanges(git: GitServer): ChangesPart {
  const core = () => git.api.core;

  const folderOf = (repo: string): string => {
    const folder = git.repos.pathOf(repo);
    if (folder === null) throw new Error('The Repo is not open.');
    return folder;
  };

  async function freshStatus(folder: string): Promise<ParsedStatus> {
    const result = await core().repos.read({ folder, args: ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all', '--no-renames'], kind: 'status', wait: 'user' });
    if (!result.ok) throw new Error(result.stderr.trim() || 'git could not read the changes.');
    return parseStatus(result.stdout);
  }

  const pathsOf = (input: FileSet): string[] | null => ('paths' in input ? input.paths : null);

  const run = (repo: string, start: OperationStart): Promise<GitOperationView> => git.queue.runOperation(repo, start).then((answer) => answer.operation);

  const refresh = async (repo: string): Promise<void> => {
    await git.refresh.request(repo).catch(() => false);
  };

  async function readView(repo: string): Promise<Pick<View, 'hideUntracked' | 'showIgnored'>> {
    const [row] = await git.api.store.all<{ value: string | null }>('SELECT value FROM ext_git_state WHERE name = ?', [`changes:${repo}`]);
    const stored = JSON.parse(row?.value ?? 'null') as Partial<View> | null;
    return { hideUntracked: stored?.hideUntracked === true, showIgnored: stored?.showIgnored === true };
  }

  async function ignoredFiles(folder: string): Promise<File[]> {
    const result = await core().repos.read({ folder, args: ['ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--directory'], kind: 'status', wait: 'background' });
    if (!result.ok) return [];
    return result.stdout
      .split('\0')
      .filter((entry) => entry !== '')
      .slice(0, listLimit)
      .map((entry) => ({ path: entry.replace(/\/$/, ''), oldPath: null, status: '!' as const, submodule: false, mode: null }));
  }

  async function largeFiles(repo: string, folder: string): Promise<string[]> {
    const status = await git.state.data.status(repo);
    if (status == null) return [];
    const added = [...status.unstaged.filter((file) => file.status === '?'), ...status.staged.filter((file) => file.status === 'A')].map((file) => file.path);
    const sizes = await Promise.all(
      [...new Set(added)].map(async (file) => {
        const full = inside(folder, file);
        if (full === null) return null;
        const stat = await fs.promises.stat(full).catch(() => null);
        return stat !== null && stat.isFile() && stat.size > largeBytes ? file : null;
      }),
    );
    const big = sizes.filter((file): file is string => file !== null);
    if (big.length === 0) return [];
    const attrs = await core().repos.read({ folder, args: ['check-attr', '-z', '--stdin', 'filter'], kind: 'meta', input: `${big.join('\0')}\0`, wait: 'background' });
    if (!attrs.ok) return big;
    const parts = attrs.stdout.split('\0');
    const lfs = new Set<string>();
    for (let index = 0; index + 2 < parts.length; index += 3) if (parts[index + 2] === 'lfs') lfs.add(parts[index] as string);
    return big.filter((file) => !lfs.has(file));
  }

  async function workOf(folder: string, status: ParsedStatus, input: FileSet & { staged: boolean }): Promise<DiscardWork> {
    const work = discardWork(status, pathsOf(input), input.staged);
    const linked = await behindLinks(folder, work.bin);
    if (linked.size === 0) return work;
    const own = (file: string): boolean => !linked.has(file);
    return { ...work, uncache: work.uncache.filter(own), bin: work.bin.filter(own), refused: [...work.refused, ...[...linked].map(([file, link]) => ({ path: file, reason: `${link} is a link to another folder, so its files stay.` }))] };
  }

  async function plan(input: FileSet & { staged: boolean }) {
    const folder = folderOf(input.repo);
    const status = await freshStatus(folder);
    const work = await workOf(folder, status, input);
    const args = input.staged ? (status.unborn ? null : ['diff', 'HEAD', '--numstat', '-z', '--no-renames', '--no-ext-diff', '--no-textconv']) : ['diff', '--numstat', '-z', '--no-renames', '--no-ext-diff', '--no-textconv'];
    const result = args === null ? null : await core().repos.read({ folder, args, kind: 'diff', wait: 'user' });
    const counts = result?.ok === true ? parseNumstat(result.stdout) : new Map<string, { added: number; removed: number }>();
    return { folder, work, counts };
  }

  return {
    data: {
      changesView: async (repo) => {
        await git.repos.ready();
        const folder = git.repos.pathOf(repo);
        if (folder === null) return null;
        const view = await readView(repo);
        const [ignored, large] = await Promise.all([view.showIgnored ? ignoredFiles(folder) : Promise.resolve([]), largeFiles(repo, folder)]);
        return { ...view, ignored, large };
      },
    },
    actions: {
      stage: async (input) => {
        const asked = pathsOf(input);
        let paths = asked?.filter((file) => !repoFolder(file)) ?? null;
        if (asked !== null && paths?.length === 0) throw new Error(leftOut(asked));
        if (paths === null) {
          const [status, { hideUntracked }] = await Promise.all([freshStatus(folderOf(input.repo)), readView(input.repo)]);
          const folders = hideUntracked ? [] : status.unstaged.flatMap((file) => (repoFolder(file.path) ? [file.path] : []));
          if (status.conflicted.length > 0 || hideUntracked || folders.length > 0) paths = stagePaths(status, !hideUntracked);
          if (paths?.length === 0) throw new Error(status.conflicted.length > 0 ? 'Only conflicts are left. Resolve them first.' : folders.length > 0 ? leftOut(folders) : 'No file to stage. Untracked files are hidden.');
        }
        const steps = paths === null ? [{ args: ['add', '-A'] }] : [pathspec(['add', '-A'], paths)];
        return { operation: await run(input.repo, { kind: 'stage', title: 'Stage', steps, network: false }) };
      },
      unstage: async (input) => {
        const folder = folderOf(input.repo);
        const head = await core().repos.read({ folder, args: ['rev-parse', '-q', '--verify', 'HEAD'], kind: 'meta', wait: 'user' });
        const unborn = !head.ok || head.stdout.trim() === '';
        const paths = pathsOf(input) ?? (await freshStatus(folder)).staged.map((file) => file.path);
        if (paths.length === 0) throw new Error('No file is staged.');
        const step = pathspec(unborn ? ['rm', '--cached', '-r', '-q', '--ignore-unmatch'] : ['reset', '-q'], paths);
        return { operation: await run(input.repo, { kind: 'unstage', title: 'Unstage', steps: [step], network: false }) };
      },
      discardPlan: async (input) => {
        const { work, counts } = await plan(input);
        const tracked = [...work.restore, ...work.restoreHead].map((file) => ({ path: file, ...(counts.get(file) ?? { added: 0, removed: 0 }), untracked: false }));
        const binned = work.bin.map((file) => ({ path: file, added: 0, removed: 0, untracked: true }));
        return { files: [...tracked, ...binned].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)), refused: work.refused };
      },
      discard: async (input) => {
        const folder = folderOf(input.repo);
        const work = await workOf(folder, await freshStatus(folder), input);
        const steps: OperationStart['steps'] = [];
        if (work.uncache.length > 0) steps.push(pathspec(['rm', '--cached', '-f', '-q', '--ignore-unmatch'], work.uncache));
        if (work.restore.length > 0) steps.push(pathspec(['restore', '--worktree'], work.restore));
        if (work.restoreHead.length > 0) steps.push(pathspec(['restore', '--source=HEAD', '--staged', '--worktree'], work.restoreHead));
        let operation: GitOperationView | null = null;
        if (steps.length > 0) {
          operation = await run(input.repo, { kind: 'discard', title: 'Discard', steps, network: false });
          if (operation.state !== 'done') return { operation, refused: work.refused };
        }
        const refused = [...work.refused];
        const files = work.bin.flatMap((file) => {
          const full = inside(folder, file);
          if (full === null) refused.push({ path: file, reason: 'The path is outside the Repo.' });
          return full === null || !fs.existsSync(full) ? [] : [full];
        });
        if (files.length > 0) {
          const moved = await core().recycleBin.move(files);
          for (const item of moved.refused) refused.push({ path: path.relative(folder, item.path).replaceAll('\\', '/'), reason: item.reason });
          if (operation === null) await refresh(input.repo);
        }
        return { operation, refused };
      },
      ignore: async ({ repo, pattern, file, untrack }) => {
        const folder = folderOf(repo);
        let target = path.join(folder, '.gitignore');
        if (file === 'exclude') {
          const meta = await git.state.meta(folder);
          if ('error' in meta) throw new Error(meta.error);
          target = path.join(meta.commonDir, 'info', 'exclude');
          fs.mkdirSync(path.dirname(target), { recursive: true });
        }
        const text = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : '';
        const line = pattern.replace(/[\r\n]+/g, '').replace(/^\s+/, '');
        if (line === '') throw new Error('The pattern is empty.');
        if (!text.split(/\r?\n/).some((item) => item === line)) {
          const end = text.includes('\r\n') ? '\r\n' : '\n';
          fs.appendFileSync(target, `${text === '' || text.endsWith('\n') ? '' : end}${line}${end}`);
        }
        if (untrack.length === 0) {
          await refresh(repo);
          return { operation: null };
        }
        return { operation: await run(repo, { kind: 'unstage', title: 'Stop tracking', steps: [pathspec(['rm', '--cached', '-r', '-q', '--ignore-unmatch'], untrack)], network: false }) };
      },
      untrack: async ({ repo, paths }) => ({ operation: await run(repo, { kind: 'unstage', title: 'Stop tracking', steps: [pathspec(['rm', '--cached', '-r', '-q', '--ignore-unmatch'], paths)], network: false }) }),
      setChangesView: async ({ repo, hideUntracked, showIgnored }) => {
        const now = await readView(repo);
        const next = { hideUntracked: hideUntracked ?? now.hideUntracked, showIgnored: showIgnored ?? now.showIgnored };
        await git.api.store.run('INSERT INTO ext_git_state (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value', [`changes:${repo}`, JSON.stringify(next)]);
        git.api.changed('changesView', repo);
        return null;
      },
    },
  };
}
