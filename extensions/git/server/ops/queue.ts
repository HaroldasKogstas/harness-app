import path from 'node:path';
import type { GitOperationStart, GitOperationView } from '@harness/extension-api';
import type { GitServer } from '../../server.ts';
import { linksAt, withoutLinks, type Link } from './links.ts';
import { ignoredInTheWay, linksInTheWay } from './losses.ts';
import { parseMergeTree, readerOf, type Reader } from './merge.ts';

export type OperationStart = Omit<GitOperationStart, 'folder'>;

export type Queue = { runOperation(repo: string, start: OperationStart): Promise<{ operation: GitOperationView }> };

const writers = new Set(['checkout', 'cherry-pick', 'merge', 'pull', 'rebase', 'reset', 'restore', 'revert', 'stash']);

function comingOf(args: string[]): Array<{ to: string; merge?: string }> {
  const [command, step] = args;
  const after = (flag: string): string[] => (args.includes(flag) ? args.slice(args.indexOf(flag) + 1) : []);
  const refs = after('--end-of-options');
  const [to] = refs;
  const [parent = '1'] = after('-m');
  const last = args.at(-1) ?? '';
  if (command === 'cherry-pick') return refs.map((sha) => ({ to: sha, merge: `${sha}^${parent} -- HEAD ${sha}` }));
  if (command === 'rebase') return refs.map((ref) => ({ to: ref }));
  if (command === 'revert') return refs.map((sha) => ({ to: `${sha}^${parent}`, merge: `${sha} -- HEAD ${sha}^${parent}` }));
  if (command === 'stash') return step === 'apply' ? [{ to: last, merge: `${last}^1 -- HEAD ${last}` }] : step === 'branch' ? [{ to: `${last}^1` }, { to: last }] : [];
  if (command === 'pull') {
    const upstream = `refs/remotes/${args.at(-2)}/${last}`;
    return [{ to: upstream, ...(args.includes('--rebase') ? {} : { merge: `HEAD ${upstream}` }) }];
  }
  if (to === undefined || (command === 'reset' && !args.includes('--hard') && !args.includes('--keep'))) return [];
  return [{ to, ...(command === 'merge' ? { merge: `HEAD ${to}` } : {}) }];
}

async function linksOf(reader: Reader, { args: all, input }: OperationStart['steps'][number]): Promise<{ hard: Link[]; plain: Link[]; ignored: string[] }> {
  const args = all[0] === '--literal-pathspecs' ? all.slice(1) : all;
  const [command = '', step = ''] = args;
  const has = (flag: string): boolean => args.includes(flag);
  const none = { hard: [], plain: [], ignored: [] };
  if (!writers.has(command) && !has('--autostash')) return none;
  const listed = has('--pathspec-file-nul') ? (input ?? '').split('\0') : has('--') ? args.slice(args.indexOf('--') + 1) : [];
  if (listed.length > 0) return command === 'reset' ? none : { ...none, hard: await linksAt(reader.folder, listed.map((file) => file.replace(/^:\(literal\)/, ''))) };
  const own = has('--autostash') || (command === 'stash' && step === 'push') || step === '--abort' || step === '--skip';
  const hard = own ? await linksInTheWay(reader, 'HEAD', true) : [];
  const force = has('--force') || has('--hard');
  const coming = await Promise.all(
    comingOf(args).map(async ({ to, merge }) => {
      const look = async (tree: string) => ({ links: await linksInTheWay(reader, tree, force), ignored: force ? [] : await ignoredInTheWay(reader, tree) });
      const near = await look(to);
      if (near.links.length + near.ignored.length === 0 || merge === undefined) return near;
      const merged = await reader.read(['merge-tree', '--stdin', '--write-tree', '--name-only', '--no-messages', '-z'], 'diff', `${merge}\n`);
      return look((merged.ok ? parseMergeTree(merged.stdout)?.tree : undefined) ?? to);
    }),
  );
  const links = coming.flatMap((step) => step.links);
  return { hard: force ? [...hard, ...links] : hard, plain: force ? [] : links, ignored: coming.flatMap(({ ignored }) => ignored) };
}

export function createQueue(git: GitServer): Queue {
  return {
    async runOperation(repo, start) {
      const folder = git.repos.pathOf(repo);
      if (folder === null) throw new Error('The Repo is not open.');
      const before = git.refresh.versionsOf(repo).refs;
      const found = await Promise.all(start.steps.map((step) => linksOf(readerOf(git, repo), step)));
      const [kept] = found.flatMap(({ plain }) => plain);
      if (kept !== undefined) throw new Error(`${path.relative(folder, kept.path)} is a link to ${kept.target ?? 'another drive'}. git would write there and empty the folder behind the link. Take the link away first, then do it again.`);
      const lost = [...new Set(found.flatMap(({ ignored }) => ignored))];
      const [them, names] = lost.length === 1 ? ['it', lost[0]] : ['them', lost.length > 3 ? `${lost.slice(0, 3).join(', ')}, and ${lost.length - 3} more` : lost.join(', ')];
      if (lost.length > 0) throw new Error(`git ignores ${names} here, and this would write over ${them} with no way back. Move ${them} away first, then do it again.`);
      const links = new Map(found.flatMap(({ hard }) => hard).map((link) => [link.path, link]));
      const operation = await withoutLinks([...links.values()], () => git.api.core.repos.run({ ...start, folder }), ({ state }) => state === 'done');
      await Promise.resolve(git.refresh.actions.refresh({ repo })).catch(() => null);
      if (git.refresh.versionsOf(repo).refs !== before) await git.refs.load(repo).catch(() => false);
      return { operation };
    },
  };
}
