import fs from 'node:fs';
import path from 'node:path';
import type { GitServer } from '../../server.ts';
import { s3Titles, type GitPart } from '../../shared.ts';
import { readInProgress, type InProgress } from '../state.ts';
import { madeInRebase, stepLossesOf } from './losses.ts';
import { readerOf, textOf, type Reader } from './merge.ts';

export type ProgressPart = GitPart<never, 'progress' | 'stateNames' | 'stepLosses' | 'resolveWith' | 'markResolved'>;

type Step = 'continue' | 'skip' | 'abort';
type Facts = { gitDir: string; state: InProgress; staged: boolean; sequencer: boolean; message?: string | null };
type ProgressStep = { args: string[]; input?: string };

const fileText = (file: string): string | null => {
  try {
    return fs.readFileSync(file, 'utf8').trim();
  } catch {
    return null;
  }
};

export function withoutConflicts(message: string): string {
  const lines = message.split(/\r?\n/);
  const at = lines.findIndex((line, index) => /^\S+ Conflicts:$/.test(line) && lines.slice(index + 1).every((rest) => rest === '' || rest.startsWith(`${line.split(' ')[0] ?? ''}\t`)));
  return (at === -1 ? lines : lines.slice(0, at)).join('\n').trimEnd();
}

export function progressSteps(step: Step, facts: Facts): ProgressStep[] {
  const { state, staged, sequencer, gitDir } = facts;
  const command = state.kind === 'am' ? 'am' : state.kind;
  const commit: ProgressStep = facts.message === undefined || facts.message === null ? { args: ['commit', '--no-edit'] } : { args: ['commit', '--cleanup=whitespace', '--file=-'], input: state.kind === 'merge' ? facts.message : withoutConflicts(facts.message) };
  if (state.kind === 'bisect') throw new Error('A bisect has its own bar: Good, Bad, Skip, and End bisect.');
  if (state.kind === 'merge') {
    if (step === 'skip') throw new Error('A merge has no Skip. Commit the merge or abort it.');
    return step === 'abort' ? [{ args: ['merge', '--abort'] }] : [commit];
  }
  if (step !== 'continue') return [{ args: [command, `--${step}`] }];
  if (!staged || state.kind === 'am') return [{ args: [command, '--continue'] }];
  if (state.kind === 'rebase') {
    const merge = fs.existsSync(path.join(gitDir, 'rebase-merge'));
    const stopped = (fileText(path.join(gitDir, 'rebase-merge', 'done')) ?? '').split('\n').at(-1)?.trim().split(/\s+/)[0] ?? '';
    if (!merge || fs.existsSync(path.join(gitDir, 'rebase-merge', 'amend')) || ['reword', 'r', 'squash', 's', 'fixup', 'f'].includes(stopped)) return [{ args: ['rebase', '--continue'] }];
    return [{ args: ['commit', '--no-edit', '-C', state.commit ?? 'REBASE_HEAD'] }, { args: ['rebase', '--continue'] }];
  }
  return [commit, ...(sequencer ? [{ args: [command, '--continue'] }] : [])];
}

export function mergeSource(message: string | null): string | null {
  const match = /^Merge (?:remote-tracking branch|branch|tag|commit) '([^']+)'(?! of )/.exec(message ?? '');
  return match?.[1] ?? null;
}

export function createProgress(git: GitServer): ProgressPart {
  async function stateOf(repo: string): Promise<{ reader: Reader; gitDir: string; state: InProgress } | null> {
    const reader = readerOf(git, repo);
    const meta = await git.state.meta(reader.folder);
    if ('error' in meta) throw new Error(meta.error);
    const state = readInProgress(meta.gitDir);
    return state === null ? null : { reader, gitDir: meta.gitDir, state };
  }

  type Open = ReadonlyMap<string, ReadonlyMap<string, { mode: string; sha: string }>>;

  async function openConflicts(repo: string): Promise<Open> {
    const files = new Map<string, Map<string, { mode: string; sha: string }>>();
    for (const entry of textOf(await readerOf(git, repo).read(['ls-files', '-u', '-z'], 'status')).split('\0')) {
      const match = /^(\d+) ([0-9a-f]+) (\d)\t(.+)$/s.exec(entry);
      if (match === null) continue;
      const [, mode = '', sha = '', stage = '', file = ''] = match;
      files.set(file, (files.get(file) ?? new Map()).set(stage, { mode, sha }));
    }
    return files;
  }

  const inConflict = (open: Open, paths: readonly string[]): string[] => {
    const files = paths.filter((file) => open.has(file));
    if (files.length === 0) throw new Error(paths.length === 1 ? `${paths[0]} is not in conflict.` : 'These files are not in conflict.');
    return files;
  };

  const onPaths = (args: string[], paths: readonly string[]): ProgressStep[] => (paths.length === 0 ? [] : [{ args: ['--literal-pathspecs', ...args, '--pathspec-from-file=-', '--pathspec-file-nul'], input: paths.join('\0') }]);

  return {
    data: {},
    actions: {
      progress: async ({ repo, step }) => {
        const found = await stateOf(repo);
        if (found === null) throw new Error('No merge, rebase, cherry-pick, revert, or patch series is in progress.');
        const { reader, gitDir, state } = found;
        if (step === 'continue') {
          const conflicts = await reader.read(['diff', '--name-only', '--diff-filter=U'], 'status');
          if (textOf(conflicts) !== '') throw new Error('Resolve the conflicts first.');
        }
        const staged = step === 'continue' && !(await reader.read(['diff', '--cached', '--quiet'], 'status')).ok;
        const steps = progressSteps(step, { gitDir, state, staged, sequencer: fs.existsSync(path.join(gitDir, 'sequencer')), message: fileText(path.join(gitDir, 'MERGE_MSG')) });
        const plan = step === 'continue' && state.kind === 'rebase' ? await git.interactive.continuePlan(repo, gitDir) : undefined;
        return git.queue.runOperation(repo, { kind: step, title: s3Titles[step], network: false, steps, ...(plan === undefined ? {} : { plan }) });
      },
      stateNames: async ({ repo }) => {
        const found = await stateOf(repo);
        if (found === null) {
          const { folder, read } = readerOf(git, repo);
          const file = textOf(await read(['diff', '--name-only', '--diff-filter=U', '-z'], 'status')).split('\0')[0] ?? '';
          const mark = file === '' ? undefined : /^>{7} (.+?)\r?$/m.exec(fileText(path.join(folder, file)) ?? '')?.[1];
          return { ours: file === '' ? null : textOf(await read(['symbolic-ref', '--short', '-q', 'HEAD'])) || null, theirs: mark ?? null, commit: null, done: 0 };
        }
        const { reader, gitDir, state } = found;
        const { read } = reader;
        const branch = textOf(await read(['symbolic-ref', '--short', '-q', 'HEAD'])) || null;
        const nameAt = async (sha: string): Promise<string> => textOf(await read(['for-each-ref', `--points-at=${sha}`, '--format=%(refname:short)', 'refs/heads', 'refs/remotes', 'refs/tags'], 'refs')).split('\n')[0] || sha.slice(0, 7);
        const commitOf = async (sha: string | null): Promise<{ sha: string; subject: string } | null> => {
          if (sha === null) return null;
          const result = await read(['log', '-1', '--format=%H%x1f%s', sha], 'log');
          const [full = sha, subject = ''] = textOf(result).split('\x1f');
          return result.ok ? { sha: full, subject } : { sha, subject: '' };
        };
        const commit = await commitOf(state.commit);
        if (state.kind === 'merge') return { ours: branch ?? 'HEAD', theirs: mergeSource(fileText(path.join(gitDir, 'MERGE_MSG'))) ?? (state.commit === null ? null : await nameAt(state.commit)), commit, done: 0 };
        if (state.kind === 'rebase') {
          const head = fileText(path.join(gitDir, 'rebase-merge', 'head-name')) ?? fileText(path.join(gitDir, 'rebase-apply', 'head-name'));
          return { ours: state.onto === null ? null : await nameAt(state.onto), theirs: head === null || head === 'detached HEAD' ? 'HEAD' : head.replace(/^refs\/heads\//, ''), commit, done: Math.max(0, (state.step ?? 1) - 1) };
        }
        if (state.kind === 'am') return { ours: branch ?? 'HEAD', theirs: 'the patch', commit: null, done: Math.max(0, (state.step ?? 1) - 1) };
        if (state.kind === 'bisect') return { ours: null, theirs: null, commit: null, done: 0 };
        const start = fileText(path.join(gitDir, 'sequencer', 'head'));
        const done = start === null ? 0 : Number(textOf(await read(['rev-list', '--count', `${start}..HEAD`], 'log'))) || 0;
        return { ours: branch ?? 'HEAD', theirs: commit === null ? null : commit.sha.slice(0, 7), commit, done };
      },
      stepLosses: async ({ repo, step }) => {
        const found = await stateOf(repo);
        if (found === null) return { files: [], total: 0, made: { commits: [], more: 0 } };
        const { reader, gitDir, state } = found;
        const [lost, made] = await Promise.all([
          stepLossesOf(reader, gitDir, state, step, async (paths) => (await git.conflict.actions.conflictEdits({ repo, paths })).edited),
          step === 'abort' ? madeInRebase(reader, gitDir, state) : { commits: [], more: 0 },
        ]);
        return { ...lost, made };
      },
      resolveWith: async ({ repo, paths, side }) => {
        const open = await openConflicts(repo);
        const files = inConflict(open, paths).map((file) => ({ file, taken: open.get(file)?.get(side === 'ours' ? '2' : '3') }));
        const keep = files.flatMap(({ file, taken }) => (taken === undefined || taken.mode === '160000' ? [] : [file]));
        const gone = files.flatMap(({ file, taken }) => (taken === undefined ? [file] : []));
        const steps = [
          ...onPaths(['checkout', `--${side}`], keep),
          ...onPaths(['add'], keep),
          ...onPaths(['rm', '--quiet'], gone),
          ...files.flatMap(({ file, taken }) => (taken?.mode === '160000' ? [{ args: ['update-index', '--cacheinfo', `160000,${taken.sha},${file}`] }] : [])),
        ];
        return git.queue.runOperation(repo, { kind: 'resolveWith', title: s3Titles.resolveWith, network: false, steps });
      },
      markResolved: async ({ repo, paths }) => git.queue.runOperation(repo, { kind: 'markResolved', title: s3Titles.markResolved, network: false, steps: onPaths(['add', '-A'], inConflict(await openConflicts(repo), paths)) }),
    },
  };
}
