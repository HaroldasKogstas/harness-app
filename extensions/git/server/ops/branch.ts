import type { GitRead } from '@harness/extension-api';
import type { GitServer } from '../../server.ts';
import { s3Titles, type GitPart } from '../../shared.ts';
import { nameClash, refNameProblem } from '../../ref-names.ts';
import { nothingDeleted } from './restore.ts';
import { submoduleUpdateArgs } from './submodule.ts';

export type BranchPart = GitPart<never, 'checkout' | 'branchCreate' | 'branchFromStash' | 'refNameCheck' | 'branchRename' | 'branchDelete' | 'branchDeletePlan' | 'branchTrack' | 'fastForward' | 'staleBranches'>;

type Step = { args: string[]; input?: string; stash?: 'save' | 'restore' };

type RemoteRef = { ref: string; tracking: string; sha: string };

export type RefEntry = { ref: string; sha: string; upstream: string; upstreamShort: string; remote: string; remoteRef: string; gone: boolean; head: boolean; worktree: string };

const infoFormat = ['%(refname)', '%(objectname)', '%(upstream)', '%(upstream:short)', '%(upstream:remotename)', '%(upstream:remoteref)', '%(upstream:track,nobracket)', '%(HEAD)', '%(worktreepath)'].join('%00');

export function parseRefEntries(output: string): Map<string, RefEntry> {
  const entries = new Map<string, RefEntry>();
  for (const line of output.split('\n')) {
    if (line === '') continue;
    const [ref = '', sha = '', upstream = '', upstreamShort = '', remote = '', remoteRef = '', track = '', head = '', worktree = ''] = line.split('\0');
    entries.set(ref, { ref, sha, upstream, upstreamShort, remote, remoteRef, gone: track === 'gone', head: head === '*', worktree });
  }
  return entries;
}

export function splitRemote(name: string, remotes: readonly string[]): { remote: string; branch: string } | null {
  const remote = [...remotes].sort((a, b) => b.length - a.length).find((item) => name.startsWith(`${item}/`));
  return remote === undefined ? null : { remote, branch: name.slice(remote.length + 1) };
}

const shortName = (ref: string, prefix: string): string => (ref.startsWith(prefix) ? ref.slice(prefix.length) : ref);
const syncArgs = { 'fast-forward': ['merge', '--ff-only'], merge: ['merge', '--no-edit'], rebase: ['rebase'], reset: ['reset', '--keep'] } as const;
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
  const withStash = (steps: Step[], label: string): Step[] => [{ args: ['stash', 'push', '-m', `Harness: ${label}`], stash: 'save' }, ...steps, { args: ['stash', 'pop'], stash: 'restore' }];
  const onRemote = async <T extends { ref: string; sha: string }>(repo: string, remote: string, refs: readonly T[]): Promise<T[]> => {
    const listed = await tryRead(repo, ['ls-remote', '--end-of-options', remote, ...refs.map(({ ref }) => ref)]);
    if (listed === null) return [...refs];
    const now = new Map(listed.split('\n').map((line) => [line.split('\t')[1] ?? '', line.split('\t')[0] ?? '']));
    const moved = refs.find(({ ref, sha }) => sha !== '' && now.has(ref) && now.get(ref) !== sha);
    if (moved !== undefined) throw new Error(`${remote}/${shortName(moved.ref, 'refs/heads/')} has commits that you have not seen. Fetch and look at them, then try again.`);
    return refs.filter(({ ref }) => now.has(ref));
  };
  const mergedRefs = async (repo: string): Promise<Set<string>> => new Set((await read(repo, ['for-each-ref', '--merged', 'HEAD', '--format=%(refname)', 'refs/heads', 'refs/remotes'])).split('\n').filter((line) => line !== ''));

  return {
    data: {},
    actions: {
      checkout: async ({ repo, ref, changes, track, detach, sync, submodules, expect }) => {
        const force = changes === 'discard' ? ['--force'] : [];
        const steps: Step[] = [];
        if (detach) steps.push({ args: ['checkout', ...force, '--detach', '--end-of-options', ref, '--'] });
        else if (track !== null) {
          const remote = shortName(ref, 'refs/remotes/');
          const known = await entries(repo);
          if (known.has(`refs/heads/${track}`)) {
            steps.push({ args: ['checkout', ...force, '--end-of-options', track, '--'] });
            if (sync !== 'none') steps.push({ args: [...syncArgs[sync], '--end-of-options', remote] });
          } else steps.push({ args: ['checkout', ...force, '-b', track, '--track', '--end-of-options', remote, '--'] });
        } else {
          const local = shortName(ref, 'refs/heads/');
          steps.push({ args: ['checkout', ...force, '--end-of-options', local, '--'] });
          if (sync !== 'none') {
            const upstream = (await entries(repo)).get(`refs/heads/${local}`)?.upstream ?? '';
            if (upstream === '') throw new Error(`${local} has no upstream branch.`);
            steps.push({ args: [...syncArgs[sync], '--end-of-options', upstream] });
          }
        }
        if (submodules && (await hasSubmodules(repo))) steps.push({ args: [...submoduleUpdateArgs] });
        const stash = changes === 'stash' && (await hasChanges(repo));
        return run(repo, 'checkout', stash ? withStash(steps, `checkout ${ref}`) : steps, false, expect);
      },

      branchCreate: async ({ repo, name, from, checkout, changes }) => {
        if (!checkout) return run(repo, 'branchCreate', [{ args: ['branch', '--end-of-options', name, from] }]);
        const steps: Step[] = [{ args: ['checkout', ...(changes === 'discard' ? ['--force'] : []), '-b', name, '--end-of-options', from, '--'] }];
        const stash = changes === 'stash' && (await hasChanges(repo));
        return run(repo, 'branchCreate', stash ? withStash(steps, `new branch ${name}`) : steps);
      },

      branchFromStash: async ({ repo, name, sha }) => {
        const index = (await read(repo, ['stash', 'list', '--format=%H'])).split('\n').indexOf(sha);
        if (index < 0) throw new Error('The stash is gone.');
        return run(repo, 'branchFromStash', [{ args: ['stash', 'branch', '--end-of-options', name, `stash@{${index}}`] }]);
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
        if (!remote) return run(repo, 'branchRename', [{ args: ['branch', '-m', '--end-of-options', shortName(from, 'refs/heads/'), to] }]);
        const name = shortName(from, 'refs/remotes/');
        const split = splitRemote(name, await remoteNames(repo));
        if (split === null) throw new Error(`No remote for ${name}.`);
        const target = to.startsWith(`${split.remote}/`) ? to.slice(split.remote.length + 1) : to;
        const sha = (await entries(repo)).get(`refs/remotes/${name}`)?.sha ?? '';
        if ((await onRemote(repo, split.remote, [{ ref: `refs/heads/${split.branch}`, sha }])).length === 0) throw new Error(`${name} is gone on the remote. Fetch first.`);
        return run(
          repo,
          'branchRename',
          [
            { args: ['push', ...verbose(), '--progress', `--force-with-lease=refs/heads/${target}:`, '--end-of-options', split.remote, `${sha}:refs/heads/${target}`] },
            { args: ['push', ...verbose(), '--progress', '--delete', `--force-with-lease=refs/heads/${split.branch}:${sha}`, '--end-of-options', split.remote, `refs/heads/${split.branch}`] },
          ],
          true,
        );
      },

      branchDelete: async ({ repo, names, remotes, force, seen }) => {
        const known = await entries(repo);
        const remoteList = await remoteNames(repo);
        const locals: RefEntry[] = [];
        const pushes = new Map<string, RemoteRef[]>();
        const push = (remote: string, ref: string, tracking: string): void => {
          pushes.set(remote, [...(pushes.get(remote) ?? []), { ref, tracking, sha: seen[tracking] ?? known.get(tracking)?.sha ?? '' }]);
        };
        for (const raw of names) {
          const local = known.get(`refs/heads/${shortName(raw, 'refs/heads/')}`);
          if (local !== undefined) {
            if ((seen[local.ref] ?? local.sha) !== local.sha) throw new Error(`${shortName(local.ref, 'refs/heads/')} has other commits now than when the question opened. Look at them, then delete it again.`);
            locals.push(local);
            if (remotes && local.remote !== '' && local.remote !== '.' && !local.gone && local.remoteRef !== '') push(local.remote, local.remoteRef, local.upstream);
            continue;
          }
          const name = shortName(raw, 'refs/remotes/');
          const split = known.has(`refs/remotes/${name}`) ? splitRemote(name, remoteList) : null;
          if (split === null) throw new Error(`No branch ${raw}.`);
          push(split.remote, `refs/heads/${split.branch}`, `refs/remotes/${name}`);
        }
        const steps: Step[] = [];
        const removed: Array<{ remote: string; ref: string; sha: string }> = [];
        for (const [remote, refs] of pushes) {
          const here = await onRemote(repo, remote, refs);
          const old = refs.filter((item) => !here.includes(item) && known.has(item.tracking)).map((item) => shortName(item.tracking, 'refs/remotes/'));
          if (here.length > 0) steps.push({ args: ['push', ...verbose(), '--progress', '--delete', ...here.filter(({ sha }) => sha !== '').map(({ ref, sha }) => `--force-with-lease=${ref}:${sha}`), '--end-of-options', remote, ...here.map(({ ref }) => ref)] });
          if (old.length > 0) steps.push({ args: ['branch', '-d', '-r', '--end-of-options', ...old] });
          removed.push(...here.filter(({ sha }) => sha !== '').map(({ ref, sha }) => ({ remote, ref, sha })));
        }
        if (locals.length > 0) steps.push({ args: ['branch', force ? '-D' : '-d', '--end-of-options', ...locals.map(({ ref }) => shortName(ref, 'refs/heads/'))] });
        const { operation } = await run(repo, 'branchDelete', steps, pushes.size > 0);
        const branches = locals.map(({ ref, sha, remote, remoteRef }) => ({ name: shortName(ref, 'refs/heads/'), sha, remote: remote === '' ? null : remote, merge: remoteRef === '' ? null : remoteRef }));
        return { operation, deleted: { ...nothingDeleted, branches, remotes: removed } };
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
        const refs = fulls.flatMap((full) => [full, known.get(full)?.upstream ?? '']);
        return {
          seen: Object.fromEntries(refs.flatMap((ref) => (known.has(ref) ? [[ref, known.get(ref)?.sha ?? '']] : []))),
          rows: names.map((name, index) => {
            const full = fulls[index] ?? name;
            const entry = known.get(full);
            return { name, merged: merged.has(full), only: counts.get(full) ?? 0, upstream: entry === undefined || entry.upstreamShort === '' || entry.gone ? null : entry.upstreamShort };
          }),
        };
      },

      branchTrack: ({ repo, name, upstream }) => run(repo, 'branchTrack', [{ args: upstream === null ? ['branch', '--unset-upstream', '--end-of-options', name] : ['branch', `--set-upstream-to=${upstream}`, '--end-of-options', name] }]),

      fastForward: async ({ repo, names }) => {
        const known = await entries(repo);
        const steps: Step[] = [];
        const others: string[] = [];
        for (const name of names) {
          const entry = known.get(`refs/heads/${name}`);
          if (entry === undefined || entry.upstream === '' || entry.gone) throw new Error(`${name} has no upstream branch.`);
          if (entry.head) steps.push({ args: ['merge', '--ff-only', '--end-of-options', entry.upstream] });
          else others.push(`${entry.upstream}:refs/heads/${name}`);
        }
        if (others.length > 0) steps.unshift({ args: ['fetch', '--end-of-options', '.', ...others] });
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
