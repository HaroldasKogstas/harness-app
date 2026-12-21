import type { GitRead, GitReadResult, z } from '@harness/extension-api';
import type { GitServer } from '../../server.ts';
import { s3Titles, type Forecast, type MergeType, type GitPart } from '../../shared.ts';

export type MergePart = GitPart<never, 'merge' | 'forecast'>;

export type Reader = { folder: string; read(args: string[], kind?: GitRead['kind'], input?: string): Promise<GitReadResult> };

export function readerOf(git: GitServer, repo: string): Reader {
  const folder = git.repos.pathOf(repo);
  if (folder === null) throw new Error('The Repo is not open.');
  return { folder, read: (args, kind = 'meta', input) => git.api.core.repos.read({ folder, args, kind, wait: 'user', ...(input === undefined ? {} : { input }) }) };
}

export const textOf = (result: GitReadResult): string => (result.ok ? result.stdout.trim() : '');

export type MergeTreeResult = { clean: boolean; tree: string; files: string[] };

export function parseMergeTree(output: string): MergeTreeResult | null {
  const parts = output.split('\0');
  const [status, tree] = parts;
  if ((status !== '0' && status !== '1') || tree === undefined || !/^[0-9a-f]{40,64}$/.test(tree)) return null;
  const files: string[] = [];
  for (const part of parts.slice(2)) {
    if (part === '') break;
    files.push(part);
  }
  return { clean: status === '1', tree, files: [...new Set(files)] };
}

export function mergeArgs(ref: string, type: z.infer<typeof MergeType>, noCommit: boolean, unrelated: boolean): string[] {
  const flags = type === 'squash' ? ['--squash'] : type === 'ff-only' ? ['--ff-only'] : type === 'no-ff' || noCommit ? ['--no-ff'] : [];
  return ['merge', ...flags, ...(noCommit && type !== 'squash' ? ['--no-commit'] : []), ...(unrelated ? ['--allow-unrelated-histories'] : []), '--no-edit', '--end-of-options', ref];
}

const forecastLimit = 100;
type ForecastValue = z.infer<typeof Forecast>;

const noForecast: ForecastValue = { conflicts: null, upToDate: false, fastForward: false };

export function createMerge(git: GitServer): MergePart {
  async function forecast(repo: string, kind: 'merge' | 'rebase' | 'cherry-pick' | 'revert', refs: readonly string[]): Promise<ForecastValue> {
    const { read } = readerOf(git, repo);
    const sha = async (rev: string): Promise<string | null> => {
      const result = await read(['rev-parse', '--verify', '--quiet', '--end-of-options', `${rev}^{commit}`]);
      return result.ok ? result.stdout.trim() : null;
    };
    const ancestor = async (a: string, b: string): Promise<boolean> => (await read(['merge-base', '--is-ancestor', a, b])).ok;
    const mergeTree = async (line: string): Promise<MergeTreeResult | null> => {
      const result = await read(['merge-tree', '--stdin', '--write-tree', '--name-only', '--no-messages', '-z'], 'diff', `${line}\n`);
      return result.ok ? parseMergeTree(result.stdout) : null;
    };
    const replay = async (start: string, picks: ReadonlyArray<{ base: string; commit: string }>): Promise<ForecastValue> => {
      let current = start;
      for (const pick of picks) {
        const result = await mergeTree(`${pick.base} -- ${current} ${pick.commit}`);
        if (result === null) return noForecast;
        if (!result.clean) return { conflicts: result.files, upToDate: false, fastForward: false };
        current = result.tree;
      }
      return { conflicts: [], upToDate: false, fastForward: false };
    };
    const parentOf = async (commit: string, parent: number): Promise<string | null> => sha(`${commit}^${parent}`);

    if (kind === 'merge') {
      const [ref = '', target = 'HEAD'] = refs;
      const [from, into] = await Promise.all([sha(ref), sha(target)]);
      if (from === null || into === null) return noForecast;
      if (await ancestor(from, into)) return { conflicts: [], upToDate: true, fastForward: false };
      if (await ancestor(into, from)) return { conflicts: [], upToDate: false, fastForward: true };
      const result = await mergeTree(`${into} ${from}`);
      return result === null ? noForecast : { conflicts: result.files, upToDate: false, fastForward: false };
    }
    if (kind === 'rebase') {
      const [ontoRef = '', branchRef = 'HEAD'] = refs;
      const [onto, branch] = await Promise.all([sha(ontoRef), sha(branchRef)]);
      if (onto === null || branch === null) return noForecast;
      if (await ancestor(onto, branch)) return { conflicts: [], upToDate: true, fastForward: false };
      if (await ancestor(branch, onto)) return { conflicts: [], upToDate: false, fastForward: true };
      const list = await read(['rev-list', '--reverse', '--no-merges', '--right-only', '--cherry-pick', `${onto}...${branch}`], 'log');
      if (!list.ok) return noForecast;
      const commits = list.stdout.split('\n').filter((line) => line.trim() !== '');
      if (commits.length > forecastLimit) return noForecast;
      return replay(onto, commits.map((commit) => ({ base: `${commit}^`, commit })));
    }
    const head = await sha('HEAD');
    if (head === null) return noForecast;
    const picks: Array<{ base: string; commit: string }> = [];
    for (const ref of refs.slice(0, forecastLimit)) {
      const commit = await sha(ref);
      const parent = commit === null ? null : await parentOf(commit, 1);
      if (commit === null || parent === null) return noForecast;
      picks.push(kind === 'revert' ? { base: commit, commit: parent } : { base: parent, commit });
    }
    return replay(head, picks);
  }

  return {
    data: {},
    actions: {
      merge: ({ repo, ref, type, noCommit, unrelated, expect, into }) =>
        git.queue.runOperation(repo, {
          kind: 'merge',
          title: s3Titles.merge,
          network: false,
          expect,
          steps: [...(into == null ? [] : [{ args: ['checkout', '--end-of-options', into] }]), { args: mergeArgs(ref, type, noCommit, unrelated) }],
        }),
      forecast: ({ repo, kind, refs }) => forecast(repo, kind, refs),
    },
  };
}
