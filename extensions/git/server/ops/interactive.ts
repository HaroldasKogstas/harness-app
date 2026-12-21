import fs from 'node:fs';
import path from 'node:path';
import type { z } from '@harness/extension-api';
import type { GitServer } from '../../server.ts';
import { Revision, checked, s4Titles, type GitPart, type RebaseRow, type RebaseStep } from '../../shared.ts';

type Step = z.infer<typeof RebaseStep>;
type Row = z.infer<typeof RebaseRow>;

type ContinuePlan = { bySha: Record<string, string>; doneFile: string; keep: true };

export type InteractivePart = GitPart<never, 'rebasePlan' | 'rebaseRun'> & { continuePlan(repo: string, gitDir: string): Promise<ContinuePlan | undefined> };

export type Todo = { todo: string; bySha: Record<string, string> };

export const planLimit = 5000;

const folds = new Set<Step['action']>(['squash', 'fixup']);

export function writeTodo(steps: readonly Step[], refsAt: ReadonlyMap<string, readonly string[]> = new Map()): Todo {
  if (steps.length === 0) throw new Error('The plan has no commits.');
  if (new Set(steps.map((step) => step.sha)).size !== steps.length) throw new Error('The plan has a commit two times.');
  const drops: string[] = [];
  const lines: string[] = [];
  const bySha: Record<string, string> = {};
  let chain: Step[] = [];
  let refs: string[] = [];
  const flush = (): void => {
    const [head, ...rest] = chain;
    if (head !== undefined) {
      const squash = rest.some((step) => step.action === 'squash');
      if ((squash || head.action === 'reword') && head.message === null) throw new Error(`The commit ${head.sha.slice(0, 7)} needs its new message.`);
      lines.push(`${head.action === 'reword' && squash ? 'pick' : head.action} ${head.sha}`);
      if (head.action === 'reword' && !squash) bySha[head.sha] = head.message ?? '';
      for (const step of rest) lines.push(`${step.action} ${step.sha}`);
      const last = rest.at(-1);
      if (squash && last !== undefined) bySha[last.sha] = head.message ?? '';
    }
    for (const ref of refs) lines.push(`update-ref ${ref}`);
    chain = [];
    refs = [];
  };
  for (const step of steps) {
    const here = refsAt.get(step.sha) ?? [];
    if (step.action === 'drop') {
      drops.push(`drop ${step.sha}`);
      refs.push(...here);
    } else if (folds.has(step.action)) {
      if (chain.length === 0) throw new Error(`The commit ${step.sha.slice(0, 7)} has no commit before it to join.`);
      chain.push(step);
      refs.push(...here);
    } else {
      flush();
      chain = [step];
      refs = [...here];
    }
  }
  flush();
  return { todo: `${[...drops, ...lines].join('\n')}\n`, bySha };
}

export function parsePlan(output: string): Row[] {
  return output
    .split('\x1e')
    .map((record) => record.replace(/^\r?\n/, ''))
    .filter((record) => record !== '')
    .map((record) => {
      const [sha = '', author = '', time = '0', subject = '', body = ''] = record.split('\0');
      return { sha, author, time: Number(time) * 1000, subject, body: body.trimEnd(), pushed: false };
    });
}

export function backupName(branch: string | null, at: Date): string {
  const two = (value: number): string => String(value).padStart(2, '0');
  return `backup/${branch ?? 'HEAD'}-${at.getFullYear()}${two(at.getMonth() + 1)}${two(at.getDate())}-${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}`;
}

export function createInteractive(git: GitServer): InteractivePart {
  const pending = new Map<string, Record<string, string>>();

  const folderOf = (repo: string): string => {
    const folder = git.repos.pathOf(repo);
    if (folder === null) throw new Error('The Repo is not open.');
    return folder;
  };

  async function read(repo: string, args: string[], kind: 'meta' | 'log' | 'refs' = 'meta'): Promise<string | null> {
    const result = await git.api.core.repos.read({ folder: folderOf(repo), args, kind, wait: 'user' });
    return result.ok ? result.stdout : null;
  }

  async function must(repo: string, args: string[], kind: 'meta' | 'log' | 'refs' = 'meta'): Promise<string> {
    const result = await git.api.core.repos.read({ folder: folderOf(repo), args, kind, wait: 'user' });
    if (!result.ok) throw new Error(result.stderr.trim() === '' ? `git ${args[0]} failed: ${result.reason}.` : result.stderr.trim());
    return result.stdout;
  }

  async function resolveBase(repo: string, from: string | null, tip: string): Promise<string | null> {
    if (from === null) return null;
    const sha = (await read(repo, ['rev-parse', '--verify', '--quiet', '--end-of-options', `${from}^{commit}`]))?.trim();
    if (sha === undefined || sha === '') {
      if (/[~^]\d*$/.test(from)) return null;
      throw new Error(`git does not know ${from}.`);
    }
    const base = (await read(repo, ['merge-base', '--end-of-options', sha, tip]))?.trim();
    if (base === undefined || base === '') throw new Error(`${from} has no commit in common with ${tip}.`);
    return base;
  }

  async function commitsOf(repo: string, onto: string | null, tip: string): Promise<Row[]> {
    const range = onto === null ? [tip] : [`${onto}..${tip}`];
    const rows = parsePlan(await must(repo, ['log', '--no-merges', '--topo-order', '--reverse', `--max-count=${planLimit + 1}`, '--format=%H%x00%aN%x00%at%x00%s%x00%b%x1e', '--end-of-options', ...range, '--'], 'log'));
    if (rows.length > planLimit) throw new Error(`The plan has more than ${planLimit.toLocaleString('en-US')} commits. Pick a later commit.`);
    return rows;
  }

  async function currentBranch(repo: string): Promise<string | null> {
    return (await read(repo, ['symbolic-ref', '--short', '-q', 'HEAD']))?.trim() || null;
  }

  async function refsAt(repo: string, skip: string | null): Promise<Map<string, string[]>> {
    const map = new Map<string, string[]>();
    const output = (await read(repo, ['for-each-ref', '--format=%(objectname)%00%(refname)%00%(worktreepath)', 'refs/heads'], 'refs')) ?? '';
    for (const line of output.split('\n')) {
      const [sha, ref, worktree] = line.split('\0');
      if (sha === undefined || ref === undefined || ref === '' || (worktree ?? '') !== '' || ref === `refs/heads/${skip}`) continue;
      map.set(sha, [...(map.get(sha) ?? []), ref]);
    }
    return map;
  }

  async function doneFile(repo: string): Promise<string> {
    const meta = await git.state.meta(folderOf(repo));
    if ('error' in meta) throw new Error(meta.error);
    return path.join(meta.gitDir, 'rebase-merge', 'done');
  }

  return {
    data: {},
    actions: {
      rebasePlan: async ({ repo, from, branch }) => {
        const tip = checked(Revision, branch ?? 'HEAD');
        const onto = await resolveBase(repo, from, tip);
        const rows = await commitsOf(repo, onto, tip);
        const range = onto === null ? [tip] : [`${onto}..${tip}`];
        const local = new Set((await read(repo, ['rev-list', ...range, '--not', '--remotes'], 'log'))?.split('\n').map((line) => line.trim()) ?? []);
        const merges = (await read(repo, ['rev-list', '--count', '--merges', '--end-of-options', ...range], 'log'))?.trim();
        return { rows: rows.map((row) => ({ ...row, pushed: !local.has(row.sha) })), onto, merges: Number(merges ?? 0) || 0 };
      },
      rebaseRun: async ({ repo, onto, branch, rows, backup, updateRefs, autostash, expect }) => {
        const current = await currentBranch(repo);
        const target = branch === null || branch === current ? null : branch;
        const tip = target ?? 'HEAD';
        const now = await commitsOf(repo, onto, tip);
        const planned = new Set(rows.map((row) => row.sha));
        if (now.length !== planned.size || now.some((row) => !planned.has(row.sha))) throw new Error('The commits of the branch changed. Open the interactive rebase again.');
        const plan = writeTodo(rows, updateRefs ? await refsAt(repo, target ?? current) : new Map());
        const steps = [
          ...(backup ? [{ args: ['branch', '--end-of-options', backupName(target ?? current, new Date()), tip] }] : []),
          { args: ['rebase', '--interactive', ...(updateRefs ? ['--update-refs'] : []), ...(autostash ? ['--autostash'] : []), ...(onto === null ? ['--root', '--end-of-options'] : ['--end-of-options', onto]), ...(target === null ? [] : [target])] },
        ];
        pending.set(repo, plan.bySha);
        return git.queue.runOperation(repo, { kind: 'interactive-rebase', title: s4Titles.rebaseRun, steps, network: false, expect, plan: { todo: plan.todo, bySha: plan.bySha, doneFile: await doneFile(repo), keep: true } });
      },
    },
    async continuePlan(repo, gitDir) {
      const dir = path.join(gitDir, 'rebase-merge');
      if (!fs.existsSync(dir)) {
        pending.delete(repo);
        return undefined;
      }
      return { bySha: pending.get(repo) ?? {}, doneFile: path.join(dir, 'done'), keep: true };
    },
  };
}
