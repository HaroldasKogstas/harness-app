import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { GitOperationView, z } from '@harness/extension-api';
import type { GitServer } from '../../server.ts';
import { RefName, RemoteUrl, checked, s3Titles, saveTargetProblem, type GitPart, type PushTarget } from '../../shared.ts';
import type { OperationStart } from './queue.ts';

export type RemotePart = GitPart<never, 'fetch' | 'pull' | 'push' | 'pushPlan' | 'pushTags' | 'clone' | 'init' | 'remoteSave' | 'remoteRemove' | 'remoteTest' | 'trustFolder'>;

type Target = z.infer<typeof PushTarget>;

export type PushOptions = { tags: boolean; force: boolean; track: boolean; refspec: string | null; upTo: string | null; verbose: boolean };

const shownRemoved = 50;
const checkedSubmodules = 20;
const unitSeparator = '\x1f';

export function fetchArgs(options: { remote: string | null; all: boolean; prune: boolean; tags: boolean; verbose: boolean }): string[] {
  return ['fetch', '--progress', ...(options.verbose ? ['--verbose'] : []), ...(options.prune ? ['--prune'] : []), ...(options.tags ? ['--tags'] : []), ...(options.all ? ['--all'] : options.remote === null ? [] : ['--end-of-options', options.remote])];
}

export function pullArgs(options: { remote: string; branch: string; rebase: boolean; stash: boolean; into: string | null; verbose: boolean }): string[] {
  const verbose = options.verbose ? ['--verbose'] : [];
  if (options.into !== null) return ['fetch', '--progress', ...verbose, '--end-of-options', options.remote, `refs/heads/${options.branch}:refs/heads/${options.into}`];
  return ['pull', '--progress', ...verbose, ...(options.rebase ? ['--rebase'] : ['--no-rebase', '--no-edit']), ...(options.stash ? ['--autostash'] : []), checked(RefName, options.remote), checked(RefName, options.branch)];
}

export function pushSteps(branches: readonly Target[], options: PushOptions, leases: ReadonlyMap<string, string | null>): string[][] {
  const head = ['push', '--progress', ...(options.verbose ? ['--verbose'] : [])];
  const first = branches[0];
  if (first === undefined) return [];
  if (options.refspec !== null) return [[...head, ...(options.tags ? ['--tags'] : []), '--end-of-options', first.remote, options.refspec]];
  if (options.upTo !== null) {
    const lease = leases.get(`${first.remote}/${first.name}`);
    return [[...head, ...(options.tags ? ['--tags'] : []), ...(options.force ? [`--force-with-lease=refs/heads/${first.name}:${lease ?? ''}`] : []), '--end-of-options', first.remote, `${options.upTo}:refs/heads/${first.name}`]];
  }
  const groups = new Map<string, Target[]>();
  for (const branch of branches) groups.set(branch.remote, [...(groups.get(branch.remote) ?? []), branch]);
  return [...groups].map(([remote, group]) => [
    ...head,
    ...(group.length > 1 ? ['--atomic'] : []),
    ...(options.track ? ['--set-upstream'] : []),
    ...(options.tags ? ['--tags'] : []),
    ...(options.force ? group.map((branch) => `--force-with-lease=refs/heads/${branch.name}:${leases.get(`${remote}/${branch.name}`) ?? ''}`) : []),
    '--end-of-options',
    remote,
    ...group.map((branch) => `refs/heads/${branch.local}:refs/heads/${branch.name}`),
  ]);
}

const folderFaults: Record<string, string> = { EPERM: 'Windows refused the access', EACCES: 'Windows refused the access', EEXIST: 'a file has this name', ENOTDIR: 'a file has the name of a folder in this path', ENOENT: 'its drive is not there, or Windows does not allow this name', ENOSPC: 'the disk is full' };

function makeFolder(folder: string): void {
  try {
    fs.mkdirSync(folder, { recursive: true });
  } catch (error) {
    const reason = folderFaults[(error as NodeJS.ErrnoException).code ?? ''];
    throw reason === undefined ? error : new Error(`The folder ${folder} could not be made: ${reason}.`);
  }
}

export const safeDirectory = (folder: string): string => path.resolve(folder).replaceAll('\\', '/');

const lastLine = (text: string): string =>
  text
    .trim()
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .at(-1) ?? '';

export function createRemote(git: GitServer): RemotePart {
  const cloning = new Set<string>();
  const read = async (folder: string, args: string[], kind: 'meta' | 'refs' | 'log' = 'meta'): Promise<string | null> => {
    const result = await git.api.core.repos.read({ folder, args, kind, wait: 'user' });
    return result.ok ? result.stdout : null;
  };
  const folderOf = (repo: string): string => {
    const folder = git.repos.pathOf(repo);
    if (folder === null) throw new Error('The Repo is not open.');
    return folder;
  };
  const verbose = (): boolean => git.api.settings.get('verboseGitOutput') === true;
  const run = async (repo: string, start: OperationStart): Promise<{ operation: GitOperationView }> => {
    const answer = await git.queue.runOperation(repo, start);
    git.autoFetch.note(repo, answer.operation);
    return answer;
  };
  const shaOf = async (folder: string, ref: string): Promise<string | null> => (await read(folder, ['rev-parse', '--verify', '-q', `${ref}^{commit}`]))?.trim() || null;

  async function leasesOf(folder: string, branches: readonly Target[]): Promise<Map<string, string | null>> {
    const leases = new Map<string, string | null>();
    for (const branch of branches) leases.set(`${branch.remote}/${branch.name}`, branch.seen === undefined ? await shaOf(folder, `refs/remotes/${branch.remote}/${branch.name}`) : branch.seen);
    return leases;
  }

  async function unpushedSubmodules(folder: string): Promise<string[]> {
    const staged = await read(folder, ['ls-files', '--stage', '-z']);
    if (staged === null) return [];
    const links = staged
      .split('\0')
      .filter((entry) => entry.startsWith('160000 '))
      .map((entry) => ({ sha: entry.split(' ')[1] ?? '', path: entry.split('\t')[1] ?? '' }))
      .filter((link) => link.path !== '')
      .slice(0, checkedSubmodules);
    const found: string[] = [];
    for (const link of links) {
      const inner = path.join(folder, link.path);
      if (!fs.existsSync(path.join(inner, '.git'))) continue;
      const left = await read(inner, ['rev-list', '-n', '1', link.sha, '--not', '--remotes']);
      if (left !== null && left.trim() !== '') found.push(link.path.replaceAll('\\', '/'));
    }
    return found;
  }

  async function openFolder(folder: string): Promise<string | null> {
    const opened = await git.repos.actions.openRepo({ path: folder, activate: true });
    return 'repo' in opened ? opened.repo : null;
  }

  return {
    data: {},
    actions: {
      fetch: ({ repo, remote, all, prune, tags, automatic }) =>
        run(repo, { kind: 'fetch', title: s3Titles.fetch, network: true, automatic, steps: [{ args: fetchArgs({ remote, all, prune, tags, verbose: verbose() }) }] }),

      pull: async ({ repo, remote, branch, rebase, stash, into }) => {
        const args = pullArgs({ remote, branch, rebase, stash, into, verbose: verbose() });
        if (into === null) {
          const fetched = await run(repo, { kind: 'fetch', title: s3Titles.fetch, network: true, steps: [{ args: [...fetchArgs({ remote, all: false, prune: false, tags: false, verbose: verbose() }), branch] }] });
          if (fetched.operation.state !== 'done') return fetched;
        }
        return run(repo, { kind: 'pull', title: s3Titles.pull, network: true, steps: [{ args }] });
      },

      push: async ({ repo, branches, tags, force, track, refspec, upTo }) => {
        const leases = force ? await leasesOf(folderOf(repo), branches) : new Map<string, string | null>();
        const steps = pushSteps(branches, { tags, force, track, refspec, upTo, verbose: verbose() }, leases).map((args) => ({ args }));
        return run(repo, { kind: 'push', title: s3Titles.push, network: true, steps });
      },

      pushPlan: async ({ repo, branches }) => {
        const folder = folderOf(repo);
        const rows = [];
        for (const branch of branches) {
          const tracking = `refs/remotes/${branch.remote}/${branch.name}`;
          const local = `refs/heads/${branch.local}`;
          const seen = await shaOf(folder, tracking);
          let ahead = 0;
          let behind = 0;
          let removes: Array<{ sha: string; subject: string }> = [];
          if (seen !== null) {
            const counts = (await read(folder, ['rev-list', '--left-right', '--count', `${local}...${seen}`], 'log'))?.trim().split(/\s+/) ?? [];
            ahead = Number(counts[0] ?? 0) || 0;
            behind = Number(counts[1] ?? 0) || 0;
            if (behind > 0) {
              const log = (await read(folder, ['log', `--format=%H${unitSeparator}%s`, '-n', String(shownRemoved), `${local}..${seen}`, '--'], 'log')) ?? '';
              removes = log
                .split(/\r?\n/)
                .filter((line) => line !== '')
                .map((line) => {
                  const [sha = '', subject = ''] = line.split(unitSeparator);
                  return { sha, subject };
                });
            }
          } else {
            ahead = Number((await read(folder, ['rev-list', '--count', local, '--not', '--remotes'], 'log'))?.trim() ?? 0) || 0;
          }
          rows.push({ ...branch, seen, ahead, behind, removes });
        }
        return { rows, submodules: await unpushedSubmodules(folder) };
      },

      pushTags: ({ repo, names, remote, delete: remove }) =>
        run(repo, { kind: 'pushTags', title: s3Titles.pushTags, network: true, steps: [{ args: ['push', '--progress', ...(verbose() ? ['--verbose'] : []), ...(remove ? ['--delete'] : []), '--end-of-options', remote, ...names.map((name) => `refs/tags/${name}`)] }] }),

      clone: async ({ url, folder }) => {
        const target = path.resolve(folder);
        const refused = saveTargetProblem(target);
        if (refused !== null) throw new Error(refused);
        const parent = path.dirname(target);
        if (parent === target) throw new Error('Pick a folder for the new repository, not a whole drive.');
        const key = target.toLowerCase();
        if (cloning.has(key)) throw new Error(`A clone into ${target} runs already.`);
        const existed = fs.existsSync(target);
        makeFolder(parent);
        cloning.add(key);
        let operation: GitOperationView;
        try {
          operation = await git.api.core.repos.run({ folder: parent, kind: 'clone', title: s3Titles.clone, network: true, steps: [{ args: ['clone', '--progress', ...(verbose() ? ['--verbose'] : []), '--', checked(RemoteUrl, url).trim(), target] }] });
        } finally {
          cloning.delete(key);
        }
        if (operation.state !== 'done') {
          if (!existed && !/already exists/i.test(operation.output)) {
            try {
              fs.rmSync(target, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
            } catch (error) {
              return { operation: { ...operation, output: `${operation.output}The half-made folder ${target} could not be removed: ${(error as Error).message}\n` }, repo: null };
            }
          }
          return { operation, repo: null };
        }
        return { operation, repo: await openFolder(target) };
      },

      init: async ({ folder }) => {
        const target = path.resolve(folder);
        const refused = saveTargetProblem(target);
        if (refused !== null) throw new Error(refused);
        if (path.dirname(target) === target) throw new Error('Pick a folder for the new repository, not a whole drive.');
        makeFolder(target);
        const operation = await git.api.core.repos.run({ folder: target, kind: 'init', title: s3Titles.init, network: false, steps: [{ args: ['init'] }] });
        return { operation, repo: operation.state === 'done' ? await openFolder(target) : null };
      },

      remoteSave: ({ repo, name, url, was }) => {
        const steps =
          was === null
            ? [{ args: ['remote', 'add', '--', name, checked(RemoteUrl, url).trim()] }]
            : [...(was === name ? [] : [{ args: ['remote', 'rename', '--', was, name] }]), { args: ['remote', 'set-url', '--', name, checked(RemoteUrl, url).trim()] }];
        return run(repo, { kind: 'remote', title: s3Titles.remoteSave, network: false, steps });
      },

      remoteRemove: ({ repo, name }) => run(repo, { kind: 'remote', title: s3Titles.remoteRemove, network: false, steps: [{ args: ['remote', 'remove', '--', name] }] }),

      remoteTest: async ({ url, repo }) => {
        const text = url.trim();
        if (text.startsWith('-')) return { ok: false, error: 'This is not a URL.' };
        const folder = (repo === null ? null : git.repos.pathOf(repo)) ?? os.tmpdir();
        const result = await git.api.core.repos.read({ folder, args: ['ls-remote', '--heads', '--end-of-options', text], kind: 'refs', wait: 'user' });
        if (result.ok) return { ok: true, error: null };
        if (result.reason === 'timeout') return { ok: false, error: 'The remote did not answer in 30 s.' };
        return { ok: false, error: lastLine(result.stderr) || 'git could not reach the remote.' };
      },

      trustFolder: async ({ path: folder }) => {
        const operation = await git.api.core.repos.run({ folder: os.tmpdir(), kind: 'trustFolder', title: s3Titles.trustFolder, network: false, steps: [{ args: ['config', '--global', '--add', 'safe.directory', safeDirectory(folder)] }] });
        return { error: operation.state === 'done' ? null : lastLine(operation.output) || 'git could not change your git config.' };
      },
    },
  };
}
