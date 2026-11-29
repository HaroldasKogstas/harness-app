import type { GitRead } from '@harness/extension-api';
import type { GitServer } from '../../server.ts';
import { s3Titles, type GitPart } from '../../shared.ts';
import { submoduleUpdateArgs } from './submodule.ts';

export type BranchPart = GitPart<never, 'checkout' | 'branchCreate' | 'branchFromStash' | 'refNameCheck' | 'branchRename' | 'branchDelete' | 'branchDeletePlan' | 'branchTrack' | 'fastForward' | 'staleBranches'>;

type Step = { args: string[]; input?: string };

export type RefEntry = { ref: string; upstream: string; upstreamShort: string; remote: string; remoteRef: string; gone: boolean; head: boolean; worktree: string };

const infoFormat = ['%(refname)', '%(upstream)', '%(upstream:short)', '%(upstream:remotename)', '%(upstream:remoteref)', '%(upstream:track,nobracket)', '%(HEAD)', '%(worktreepath)'].join('%00');

export function parseRefEntries(output: string): Map<string, RefEntry> {
  const entries = new Map<string, RefEntry>();
  for (const line of output.split('\n')) {
    if (line === '') continue;
    const [ref = '', upstream = '', upstreamShort = '', remote = '', remoteRef = '', track = '', head = '', worktree = ''] = line.split('\0');
    entries.set(ref, { ref, upstream, upstreamShort, remote, remoteRef, gone: track === 'gone', head: head === '*', worktree });
  }
  return entries;
}

export function splitRemote(name: string, remotes: readonly string[]): { remote: string; branch: string } | null {
  const remote = [...remotes].sort((a, b) => b.length - a.length).find((item) => name.startsWith(`${item}/`));
  return remote === undefined ? null : { remote, branch: name.slice(remote.length + 1) };
}

const badParts: ReadonlyArray<[RegExp, string]> = [
  [/\s/, 'A name cannot have a space.'],
  [/\.\./, 'A name cannot have "..".'],
  [/[~^:?*[\\\x00-\x1f\x7f]/, 'A name cannot have ~ ^ : ? * [ or \\.'],
  [/@\{/, 'A name cannot have "@{".'],
  [/^@$/, 'A name cannot be "@".'],
  [/^-/, 'A name cannot start with "-".'],
  [/(^|\/)\./, 'A part of a name cannot start with ".".'],
  [/\.lock(\/|$)/, 'A part of a name cannot end with ".lock".'],
  [/\/\/|^\/|\/$/, 'A name cannot start or end with "/", or have "//".'],
  [/\.$/, 'A name cannot end with ".".'],
];

export function refNameProblem(name: string): string | null {
  for (const [pattern, text] of badParts) if (pattern.test(name)) return text;
  return null;
}

export function nameClash(name: string, existing: readonly string[], noun: 'branch' | 'tag'): string | null {
  const lower = name.toLowerCase();
  for (const item of existing) {
    const other = item.toLowerCase();
    if (other === lower) return `A ${noun} with this name exists: ${item}`;
    if (lower.startsWith(`${other}/`)) return `The ${noun} ${item} exists, so ${name} cannot be in a folder of that name.`;
    if (other.startsWith(`${lower}/`)) return `The folder ${name} has the ${noun} ${item}, so a ${noun} cannot have this name.`;
  }
  return null;
}

const shortName = (ref: string, prefix: string): string => (ref.startsWith(prefix) ? ref.slice(prefix.length) : ref);
const syncArgs = { 'fast-forward': ['merge', '--ff-only'], merge: ['merge', '--no-edit'], rebase: ['rebase'], reset: ['reset', '--hard'] } as const;
const protectedNames = new Set(['main', 'master', 'develop', 'dev', 'trunk']);

export function createBranch(git: GitServer): BranchPart {
  const folderOf = (repo: string): string => {
    const folder = git.repos.pathOf(repo);
    if (folder === null) throw new Error('The Repo is not open.');
    return folder;
  };
  const tryRead = async (repo: string, args: string[], kind: GitRead['kind'] = 'refs'): Promise<string | null> => {
    const result = await git.api.core.repos.read({ folder: folderOf(repo), args, kind, wait: 'user' });
    return result.ok ? result.stdout : null;
  };
  const read = async (repo: string, args: string[], kind: GitRead['kind'] = 'refs'): Promise<string> => {
    const result = await git.api.core.repos.read({ folder: folderOf(repo), args, kind, wait: 'user' });
    if (!result.ok) throw new Error(result.stderr.trim() === '' ? `git ${args[0]} failed.` : result.stderr.trim());
    return result.stdout;
  };
  const entries = async (repo: string): Promise<Map<string, RefEntry>> => parseRefEntries(await read(repo, ['for-each-ref', `--format=${infoFormat}`, 'refs/heads', 'refs/remotes']));
  const remoteNames = async (repo: string): Promise<string[]> => (await read(repo, ['remote'], 'meta')).split('\n').map((line) => line.trim()).filter((line) => line !== '');
  const hasChanges = async (repo: string): Promise<boolean> => ((await read(repo, ['status', '--porcelain', '-uno'], 'status')).trim() !== '');
  const hasSubmodules = async (repo: string): Promise<boolean> => ((await tryRead(repo, ['ls-files', '--', '.gitmodules'], 'meta')) ?? '').trim() !== '';
  const verbose = (): string[] => (git.api.settings.get('verboseGitOutput') === true ? ['--verbose'] : []);
  const run = (repo: string, kind: keyof typeof s3Titles, steps: Step[], network = false, expect?: { head?: string | null; branch?: string | null }) =>
    git.queue.runOperation(repo, { kind, title: s3Titles[kind], steps, network, ...(expect === undefined ? {} : { expect }) });
  const withStash = (steps: Step[], label: string): Step[] => [{ args: ['stash', 'push', '-m', `Harness: ${label}`] }, ...steps, { args: ['stash', 'pop'] }];
  const mergedRefs = async (repo: string): Promise<Set<string>> => new Set((await read(repo, ['for-each-ref', '--merged', 'HEAD', '--format=%(refname)', 'refs/heads', 'refs/remotes'])).split('\n').filter((line) => line !== ''));

  return {
    data: {},
    actions: {
      checkout: async ({ repo, ref, changes, track, detach, sync, submodules, expect }) => {
        const force = changes === 'discard' ? ['--force'] : [];
        const steps: Step[] = [];
        if (detach) steps.push({ args: ['checkout', ...force, '--detach', ref, '--'] });
        else if (track !== null) {
          const remote = shortName(ref, 'refs/remotes/');
          const known = await entries(repo);
          if (known.has(`refs/heads/${track}`)) {
            steps.push({ args: ['checkout', ...force, track, '--'] });
            if (sync !== 'none') steps.push({ args: [...syncArgs[sync], remote] });
          } else steps.push({ args: ['checkout', ...force, '-b', track, '--track', remote, '--'] });
        } else {
          const local = shortName(ref, 'refs/heads/');
          steps.push({ args: ['checkout', ...force, local, '--'] });
          if (sync !== 'none') {
            const upstream = (await entries(repo)).get(`refs/heads/${local}`)?.upstream ?? '';
            if (upstream === '') throw new Error(`${local} has no upstream branch.`);
            steps.push({ args: [...syncArgs[sync], upstream] });
          }
        }
        if (submodules && (await hasSubmodules(repo))) steps.push({ args: [...submoduleUpdateArgs] });
        const stash = changes === 'stash' && (await hasChanges(repo));
        return run(repo, 'checkout', stash ? withStash(steps, `checkout ${ref}`) : steps, false, expect);
      },

      branchCreate: async ({ repo, name, from, checkout, changes }) => {
        if (!checkout) return run(repo, 'branchCreate', [{ args: ['branch', name, from] }]);
        const steps: Step[] = [{ args: ['checkout', ...(changes === 'discard' ? ['--force'] : []), '-b', name, from, '--'] }];
        const stash = changes === 'stash' && (await hasChanges(repo));
        return run(repo, 'branchCreate', stash ? withStash(steps, `new branch ${name}`) : steps);
      },

      branchFromStash: async ({ repo, name, sha }) => {
        const index = (await read(repo, ['stash', 'list', '--format=%H'])).split('\n').indexOf(sha);
        if (index < 0) throw new Error('The stash is gone.');
        return run(repo, 'branchFromStash', [{ args: ['stash', 'branch', name, `stash@{${index}}`] }]);
      },

      refNameCheck: async ({ repo, name, kind }) => {
        if (name === '') return { error: null };
        const problem = refNameProblem(name);
        if (problem !== null) return { error: problem };
        const valid = await git.api.core.repos.read({ folder: folderOf(repo), args: kind === 'branch' ? ['check-ref-format', '--branch', name] : ['check-ref-format', `refs/tags/${name}`], kind: 'meta', wait: 'user' });
        if (!valid.ok) return { error: 'git refuses this name.' };
        const prefix = kind === 'branch' ? 'refs/heads/' : 'refs/tags/';
        const existing = ((await tryRead(repo, ['for-each-ref', '--format=%(refname)', prefix])) ?? '').split('\n').filter((line) => line !== '').map((line) => line.slice(prefix.length));
        return { error: nameClash(name, existing, kind) };
      },

      branchRename: async ({ repo, from, to, remote }) => {
        if (!remote) return run(repo, 'branchRename', [{ args: ['branch', '-m', shortName(from, 'refs/heads/'), to] }]);
        const name = shortName(from, 'refs/remotes/');
        const split = splitRemote(name, await remoteNames(repo));
        if (split === null) throw new Error(`No remote for ${name}.`);
        const target = to.startsWith(`${split.remote}/`) ? to.slice(split.remote.length + 1) : to;
        return run(
          repo,
          'branchRename',
          [
            { args: ['push', ...verbose(), '--progress', split.remote, `refs/remotes/${name}:refs/heads/${target}`] },
            { args: ['push', ...verbose(), '--progress', split.remote, '--delete', `refs/heads/${split.branch}`] },
          ],
          true,
        );
      },

      branchDelete: async ({ repo, names, remotes, force }) => {
        const known = await entries(repo);
        const remoteList = await remoteNames(repo);
        const locals: string[] = [];
        const pushes = new Map<string, string[]>();
        const push = (remote: string, ref: string): void => {
          pushes.set(remote, [...(pushes.get(remote) ?? []), ref]);
        };
        for (const raw of names) {
          const local = known.get(`refs/heads/${shortName(raw, 'refs/heads/')}`);
          if (local !== undefined) {
            locals.push(shortName(raw, 'refs/heads/'));
            if (remotes && local.remote !== '' && local.remote !== '.' && !local.gone && local.remoteRef !== '') push(local.remote, local.remoteRef);
            continue;
          }
          const name = shortName(raw, 'refs/remotes/');
          const split = known.has(`refs/remotes/${name}`) ? splitRemote(name, remoteList) : null;
          if (split === null) throw new Error(`No branch ${raw}.`);
          push(split.remote, `refs/heads/${split.branch}`);
        }
        const steps: Step[] = [...pushes].map(([remote, refs]) => ({ args: ['push', ...verbose(), '--progress', remote, '--delete', ...refs] }));
        if (locals.length > 0) steps.push({ args: ['branch', force ? '-D' : '-d', ...locals] });
        return run(repo, 'branchDelete', steps, pushes.size > 0);
      },

      branchDeletePlan: async ({ repo, names }) => {
        const known = await entries(repo);
        const merged = await mergedRefs(repo);
        const fulls = names.map((name) => (known.has(`refs/heads/${shortName(name, 'refs/heads/')}`) ? `refs/heads/${shortName(name, 'refs/heads/')}` : `refs/remotes/${shortName(name, 'refs/remotes/')}`));
        const excludes = (prefix: string): string[] => fulls.filter((full) => full.startsWith(prefix)).map((full) => `--exclude=${full.slice(prefix.length)}`);
        const counts = new Map<string, number>();
        const todo = fulls.filter((full) => !merged.has(full) && known.has(full));
        const worker = async (): Promise<void> => {
          for (let full = todo.shift(); full !== undefined; full = todo.shift()) {
            const out = await tryRead(repo, ['rev-list', '--count', full, '--not', 'HEAD', ...excludes('refs/heads/'), '--branches', ...excludes('refs/remotes/'), '--remotes', '--tags'], 'log');
            counts.set(full, Number((out ?? '0').trim()) || 0);
          }
        };
        await Promise.all([worker(), worker(), worker()]);
        return {
          rows: names.map((name, index) => {
            const full = fulls[index] ?? name;
            const entry = known.get(full);
            return { name, merged: merged.has(full), only: counts.get(full) ?? 0, upstream: entry === undefined || entry.upstreamShort === '' || entry.gone ? null : entry.upstreamShort };
          }),
        };
      },

      branchTrack: ({ repo, name, upstream }) => run(repo, 'branchTrack', [{ args: upstream === null ? ['branch', '--unset-upstream', name] : ['branch', `--set-upstream-to=${upstream}`, name] }]),

      fastForward: async ({ repo, names }) => {
        const known = await entries(repo);
        const steps: Step[] = [];
        const others: string[] = [];
        for (const name of names) {
          const entry = known.get(`refs/heads/${name}`);
          if (entry === undefined || entry.upstream === '' || entry.gone) throw new Error(`${name} has no upstream branch.`);
          if (entry.head) steps.push({ args: ['merge', '--ff-only', entry.upstream] });
          else others.push(`${entry.upstream}:refs/heads/${name}`);
        }
        if (others.length > 0) steps.unshift({ args: ['fetch', '.', ...others] });
        return run(repo, 'fastForward', steps);
      },

      staleBranches: async ({ repo }) => {
        const known = await entries(repo);
        const merged = await mergedRefs(repo);
        const remoteHeads = ((await tryRead(repo, ['for-each-ref', '--format=%(symref)', 'refs/remotes'])) ?? '')
          .split('\n')
          .filter((line) => line.startsWith('refs/remotes/'))
          .map((line) => line.split('/').pop() ?? '');
        const kept = new Set([...protectedNames, ...remoteHeads]);
        const names = [...known.values()]
          .filter((entry) => entry.ref.startsWith('refs/heads/') && !entry.head && entry.worktree === '' && (entry.gone || merged.has(entry.ref)))
          .map((entry) => entry.ref.slice(11))
          .filter((name) => !kept.has(name));
        return { names };
      },
    },
  };
}
