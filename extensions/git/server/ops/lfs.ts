import fs from 'node:fs';
import path from 'node:path';
import type { GitOperationView, GitReadKind, z } from '@harness/extension-api';
import type { GitServer } from '../../server.ts';
import { Revision, checked, s4Titles, type GitPart, type LfsFile, type LfsLock, type LfsState, type LfsStep } from '../../shared.ts';
import { parseLfsPointer } from '../commit.ts';

export type LfsPart = GitPart<'lfsState', 'lfsFiles' | 'lfsLocks' | 'lfsPlan' | 'lfsRun'>;

type File = z.infer<typeof LfsFile>;
type Lock = z.infer<typeof LfsLock>;
type Step = z.infer<typeof LfsStep>;

export const lfsHookNames = ['pre-push', 'post-checkout', 'post-commit', 'post-merge'] as const;

export function trackedPatterns(attributes: string): string[] {
  return lfsPatterns(attributes).tracked;
}

export function lfsPatterns(attributes: string): { tracked: string[]; macro: string[] } {
  const patterns: string[] = [];
  const direct = new Set<string>();
  const macros = new Set<string>();
  for (const line of attributes.split(/\r?\n/)) {
    const text = line.trim();
    if (text === '' || text.startsWith('#')) continue;
    const match = /^("(?:[^"\\]|\\.)*"|\S+)(.*)$/.exec(text);
    const raw = match?.[1] ?? '';
    const pattern = raw.startsWith('"') ? raw.slice(1, -1) : raw;
    const values = (match?.[2] ?? '').trim().split(/\s+/);
    const lfs = values.includes('filter=lfs') || values.some((value) => macros.has(value));
    if (pattern.startsWith('[attr]')) {
      if (lfs) macros.add(pattern.slice('[attr]'.length));
    } else if (lfs) {
      if (!patterns.includes(pattern)) patterns.push(pattern);
      if (values.includes('filter=lfs')) direct.add(pattern);
    }
  }
  return { tracked: patterns, macro: patterns.filter((pattern) => !direct.has(pattern)) };
}

export function parsePointers(batch: string): Map<string, { oid: string; size: number }> {
  const found = new Map<string, { oid: string; size: number }>();
  let at = 0;
  while (at < batch.length) {
    const end = batch.indexOf('\n', at);
    if (end === -1) break;
    const [id, type, size] = batch.slice(at, end).split(' ');
    if (type !== 'blob' || id === undefined || size === undefined) {
      at = end + 1;
      continue;
    }
    const length = Number(size);
    const pointer = parseLfsPointer(batch.slice(end + 1, end + 1 + length));
    if (pointer !== null) found.set(id, pointer);
    at = end + 1 + length + 1;
  }
  return found;
}

export const prunePlanArgs = [
  '-c',
  "alias.harness-lfs-prune-plan=!set -o pipefail; GIT_LFS_FORCE_PROGRESS=1 git lfs prune --dry-run --verbose 2>&1 | tr '\\r' '\\n' | sed -nE 's/^ *[*] ([0-9a-f]{12})[0-9a-f]* [(]([^)]*)[)].*/\\1 (\\2)/p; s/^ *([0-9]+ files? would be pruned [(][^)]*[)]).*/\\1/p'",
  'harness-lfs-prune-plan',
];

export function parsePruneItems(output: string): string[] {
  const summaries: string[] = [];
  const objects: string[] = [];
  for (const line of output.split(/[\r\n]+/)) {
    const text = line.trim();
    const list = /^\d+ files? would be pruned/.test(text) ? summaries : /^[0-9a-f]{12} \(.+\)$/.test(text) ? objects : null;
    if (list !== null && !list.includes(text)) list.push(text);
  }
  return [...summaries, ...objects];
}

export function parseLocks(output: string): Lock[] | null {
  for (const line of output.split(/\r?\n/)) {
    const text = line.trim();
    if (!text.startsWith('[')) continue;
    try {
      const rows = JSON.parse(text) as unknown;
      if (!Array.isArray(rows)) continue;
      return rows.flatMap((row: { id?: unknown; path?: unknown; owner?: { name?: unknown }; locked_at?: unknown }) =>
        typeof row.id === 'string' && typeof row.path === 'string' ? [{ id: row.id, path: row.path, owner: typeof row.owner?.name === 'string' ? row.owner.name : '', time: typeof row.locked_at === 'string' ? Date.parse(row.locked_at) || 0 : 0 }] : [],
      );
    } catch {
      continue;
    }
  }
  return null;
}

const lastLine = (view: GitOperationView): string => view.output.trim().split(/\r?\n/).filter((line) => !line.startsWith('hint:')).at(-1) ?? 'git lfs failed.';

let installed: Promise<boolean> | null = null;

function findLfs(execPath: string | null): boolean {
  const folders = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean);
  if (execPath !== null) folders.push(execPath, path.resolve(execPath, '..', '..', 'bin'), path.resolve(execPath, '..', '..', '..', 'cmd'));
  return folders.some((folder) => fs.existsSync(path.join(folder, 'git-lfs.exe')) || fs.existsSync(path.join(folder, 'git-lfs')));
}

export function createLfs(git: GitServer): LfsPart {
  const pointerLists = new Map<string, { tree: string; files: Array<{ path: string; oid: string; size: number }> }>();
  const folderOf = (repo: string): string | null => git.repos.pathOf(repo);

  async function read(repo: string, args: string[], kind: GitReadKind, extra: { input?: string } = {}): Promise<string> {
    const folder = folderOf(repo);
    if (folder === null) throw new Error('The Repo is not open.');
    const result = await git.api.core.repos.read({ folder, args, kind, wait: 'user', ...extra });
    if (!result.ok) throw new Error(result.stderr.trim() === '' ? `git ${args[0]} failed: ${result.reason}.` : result.stderr.trim());
    return result.stdout;
  }

  const tryRead = (repo: string, args: string[], kind: GitReadKind): Promise<string | null> => read(repo, args, kind).catch(() => null);

  async function commonDir(repo: string): Promise<string> {
    return path.resolve(folderOf(repo) ?? '', (await read(repo, ['rev-parse', '--path-format=absolute', '--git-common-dir'], 'meta')).trim());
  }

  function isInstalled(repo: string): Promise<boolean> {
    installed ??= tryRead(repo, ['--exec-path'], 'meta').then((out) => findLfs(out === null ? null : out.trim()));
    return installed;
  }

  async function hooks(repo: string): Promise<string[]> {
    const folder = path.join(await commonDir(repo), 'hooks');
    return lfsHookNames.filter((name) => {
      try {
        return /git[ -]lfs/.test(fs.readFileSync(path.join(folder, name), 'utf8'));
      } catch {
        return false;
      }
    });
  }

  async function localFilters(repo: string): Promise<string[]> {
    const out = await tryRead(repo, ['config', '--local', '--get-regexp', '^filter\\.lfs\\.'], 'meta');
    return (out ?? '').split('\n').map((line) => line.split(' ')[0] ?? '').filter((key) => key !== '');
  }

  async function state(repo: string): Promise<z.infer<typeof LfsState> | null> {
    const folder = folderOf(repo);
    if (folder === null) return null;
    let attributes = '';
    try {
      attributes = await fs.promises.readFile(path.join(folder, '.gitattributes'), 'utf8');
    } catch {}
    const [on, filters, isOn] = await Promise.all([hooks(repo).catch(() => []), localFilters(repo), isInstalled(repo)]);
    return { installed: isOn, on: on.length > 0 || filters.length > 0, ...lfsPatterns(attributes) };
  }

  async function headPointers(repo: string): Promise<Array<{ path: string; oid: string; size: number }>> {
    const tree = (await tryRead(repo, ['rev-parse', '--verify', '-q', 'HEAD^{tree}'], 'meta'))?.trim() ?? '';
    if (tree === '') return [];
    const known = pointerLists.get(repo);
    if (known?.tree === tree) return known.files;
    const entries = (await read(repo, ['ls-tree', '-r', '-l', '-z', tree], 'status')).split('\0').flatMap((entry) => {
      const match = /^\d+ blob ([0-9a-f]+)\s+(\d+)\t(.*)$/s.exec(entry);
      return match === null || Number(match[2]) > 1024 ? [] : [{ id: match[1] ?? '', path: match[3] ?? '' }];
    });
    let files: Array<{ path: string; oid: string; size: number }> = [];
    if (entries.length > 0) {
      const attributes = (await read(repo, ['check-attr', '--cached', '-z', '--stdin', 'filter'], 'status', { input: `${entries.map((entry) => entry.path).join('\0')}\0` })).split('\0');
      const lfsPaths = new Set<string>();
      for (let at = 0; at + 2 < attributes.length; at += 3) if (attributes[at + 2] === 'lfs') lfsPaths.add(attributes[at] ?? '');
      const wanted = entries.filter((entry) => lfsPaths.has(entry.path));
      if (wanted.length > 0) {
        const pointers = parsePointers(await read(repo, ['cat-file', '--batch'], 'blob', { input: `${[...new Set(wanted.map((entry) => entry.id))].join('\n')}\n` }));
        files = wanted.flatMap((entry) => {
          const pointer = pointers.get(entry.id);
          return pointer === undefined ? [] : [{ path: entry.path, ...pointer }];
        });
      }
    }
    pointerLists.set(repo, { tree, files });
    return files;
  }

  async function toPush(repo: string): Promise<File[]> {
    const head = await tryRead(repo, ['rev-parse', '--verify', '-q', 'HEAD'], 'meta');
    if (head === null || head.trim() === '') return [];
    const objects = (await read(repo, ['rev-list', '--objects', 'HEAD', '--not', '--remotes'], 'log')).split('\n').flatMap((line) => {
      const space = line.indexOf(' ');
      return space === -1 ? [] : [{ id: line.slice(0, space), path: line.slice(space + 1) }];
    });
    if (objects.length === 0) return [];
    const small = (await read(repo, ['cat-file', '--batch-check'], 'meta', { input: `${objects.map((item) => item.id).join('\n')}\n` })).split('\n').flatMap((line) => {
      const [id, type, size] = line.split(' ');
      return id !== undefined && type === 'blob' && Number(size) <= 1024 ? [id] : [];
    });
    if (small.length === 0) return [];
    const pointers = parsePointers(await read(repo, ['cat-file', '--batch'], 'blob', { input: `${small.join('\n')}\n` }));
    const seen = new Set<string>();
    return objects.flatMap((item) => {
      const pointer = pointers.get(item.id);
      if (pointer === undefined || seen.has(pointer.oid)) return [];
      seen.add(pointer.oid);
      return [{ path: item.path, ...pointer }];
    });
  }

  async function objectFile(repo: string): Promise<(oid: string) => string> {
    const objects = path.join(await commonDir(repo), 'lfs', 'objects');
    return (oid) => path.join(objects, oid.slice(0, 2), oid.slice(2, 4), oid);
  }

  async function defaultRemote(repo: string): Promise<string | null> {
    const names = (await tryRead(repo, ['remote'], 'meta'))?.split('\n').map((line) => line.trim()).filter(Boolean) ?? [];
    return names.includes('origin') ? 'origin' : (names[0] ?? null);
  }

  async function stepsOf(repo: string, input: { step: Step; paths?: string[] | undefined; pattern?: string | undefined; force?: boolean | undefined; ref?: string | undefined }): Promise<{ steps: Array<{ args: string[] }>; network: boolean }> {
    const paths = input.paths ?? [];
    const need = (value: string | undefined, what: string): string => {
      if (value === undefined || value.trim() === '') throw new Error(`Give ${what}.`);
      return value;
    };
    switch (input.step) {
      case 'install':
        return { steps: [{ args: ['lfs', 'install', '--local'] }], network: false };
      case 'remove':
        return { steps: [{ args: ['lfs', 'uninstall', '--local'] }], network: false };
      case 'fetch':
        return { steps: [{ args: ['lfs', 'fetch'] }], network: true };
      case 'pull':
        return { steps: [{ args: ['lfs', 'pull'] }], network: true };
      case 'prune':
        return { steps: [{ args: ['lfs', 'prune', '--verbose'] }], network: false };
      case 'download': {
        if (paths.length === 0) throw new Error('Give the files to download.');
        const include = `--include=${paths.join(',')}`;
        if (input.ref === undefined) return { steps: [{ args: ['lfs', 'pull', include] }], network: true };
        const remote = await defaultRemote(repo);
        if (remote === null) throw new Error('The Repo has no remote.');
        return { steps: [{ args: ['lfs', 'fetch', include, remote, checked(Revision, input.ref)] }], network: true };
      }
      case 'lock':
        if (paths.length === 0) throw new Error('Give the files to lock.');
        return { steps: paths.map((file) => ({ args: ['lfs', 'lock', '--', file] })), network: true };
      case 'unlock':
        if (paths.length === 0) throw new Error('Give the files to unlock.');
        return { steps: paths.map((file) => ({ args: ['lfs', 'unlock', ...(input.force === true ? ['--force'] : []), '--', file] })), network: true };
      case 'track':
        return { steps: [{ args: ['lfs', 'track', '--', need(input.pattern, 'a pattern')] }], network: false };
      case 'untrack':
        return { steps: [{ args: ['lfs', 'untrack', '--', need(input.pattern, 'a pattern')] }], network: false };
    }
  }

  const titleOf = (step: Step): string => s4Titles[`lfs${step[0]?.toUpperCase()}${step.slice(1)}` as keyof typeof s4Titles];

  return {
    data: {
      lfsState: state,
    },
    actions: {
      lfsFiles: async ({ repo }) => {
        const [head, push, fileOf] = await Promise.all([headPointers(repo), toPush(repo), objectFile(repo)]);
        const missing = head.filter((file) => !fs.existsSync(fileOf(file.oid)));
        return { toPush: push, missing };
      },
      lfsLocks: async ({ repo }) => {
        const { operation } = await git.queue.runOperation(repo, { kind: 'lfsLocks', title: 'Read the Git LFS locks', steps: [{ args: ['lfs', 'locks', '--json'] }], network: true });
        const locks = operation.state === 'done' ? parseLocks(operation.output) : null;
        return locks === null ? { locks: [], error: operation.state === 'done' ? 'git lfs gave no lock list.' : lastLine(operation) } : { locks, error: null };
      },
      lfsPlan: async ({ repo, step }) => {
        if (step === 'remove') return { items: [...(await hooks(repo)).map((name) => `hooks/${name}`), ...(await localFilters(repo))] };
        const { operation } = await git.queue.runOperation(repo, { kind: 'lfsPrunePlan', title: 'Git LFS prune: what goes', steps: [{ args: prunePlanArgs }], network: false });
        if (operation.state !== 'done') throw new Error(lastLine(operation));
        const items = parsePruneItems(operation.output);
        return { items: items.some((item) => /^[0-9a-f]{12} /.test(item)) ? items : [] };
      },
      lfsRun: async (input) => {
        const { steps, network } = await stepsOf(input.repo, input);
        const started = await git.queue.runOperation(input.repo, { kind: `lfs-${input.step}`, title: titleOf(input.step), steps, network });
        if (input.step === 'install' || input.step === 'remove' || input.step === 'track' || input.step === 'untrack') git.api.changed('lfsState', input.repo);
        return started;
      },
    },
  };
}
