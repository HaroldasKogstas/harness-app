import type { GitServer } from '../../server.ts';
import type { GitPart } from '../../shared.ts';
import { nothingDeleted } from './restore.ts';

export type StashPart = GitPart<never, 'stashSave' | 'stashApply' | 'stashDrop' | 'stashRename'>;

export type StashEntry = { sha: string; message: string };

type Step = { args: string[]; input?: string };

const place = (sha: string): string => `{stash:${sha}}`;

export function parseStashList(output: string): StashEntry[] {
  return output
    .split('\n')
    .map((line) => line.replace(/\r$/, ''))
    .filter((line) => line !== '')
    .map((line) => {
      const space = line.indexOf(' ');
      return space < 0 ? { sha: line, message: '' } : { sha: line.slice(0, space), message: line.slice(space + 1) };
    });
}

function indexOf(entries: readonly StashEntry[], sha: string): number {
  const index = entries.findIndex((entry) => entry.sha === sha);
  if (index < 0) throw new Error('The stash is not in the stash list. Refresh and try again.');
  return index;
}

export function dropSteps(entries: readonly StashEntry[], shas: readonly string[]): Step[] {
  const indexes = [...new Set(shas.map((sha) => indexOf(entries, sha)))].sort((a, b) => b - a);
  return indexes.map((index) => ({ args: ['stash', 'drop', place(entries[index]?.sha ?? '')] }));
}

export function renameSteps(entries: readonly StashEntry[], sha: string, message: string): Step[] {
  const index = indexOf(entries, sha);
  const store = (entry: StashEntry, text: string): Step => ({ args: ['stash', 'store', '-m', text, entry.sha] });
  if (index === 0) return [{ args: ['stash', 'drop', place(sha)] }, store({ sha, message }, message)];
  const moved = entries.slice(0, index + 1);
  if (new Set(moved.map((entry) => entry.sha)).size !== moved.length) throw new Error('The stash list holds the same stash twice. The rename would change the order.');
  const stores = moved.map((entry, at) => store(entry, at === index ? message : entry.message)).reverse();
  const old = moved.map((entry) => `{old-stash:${entry.sha}}`).reverse();
  return [...stores, { args: ['reflog', 'delete', '--updateref', '--rewrite', ...old] }];
}

export function pathspecInput(paths: readonly string[]): string {
  return paths.map((file) => `:(literal)${file}`).join('\0');
}

export function createStash(git: GitServer): StashPart {
  const folderOf = (repo: string): string => {
    const folder = git.repos.pathOf(repo);
    if (folder === null) throw new Error('The Repo is not open.');
    return folder;
  };
  const read = async (repo: string, args: string[]): Promise<string | null> => {
    const result = await git.api.core.repos.read({ folder: folderOf(repo), args, kind: 'refs', wait: 'user' });
    return result.ok ? result.stdout : null;
  };
  const list = async (repo: string): Promise<StashEntry[]> => {
    const output = await read(repo, ['stash', 'list', '--format=%H %gs']);
    if (output === null) throw new Error('The stash list could not be read.');
    return parseStashList(output);
  };
  const top = async (repo: string): Promise<string | null> => (await read(repo, ['rev-parse', '-q', '--verify', 'refs/stash']))?.trim() || null;
  const run = (repo: string, title: string, steps: Step[]) => git.queue.runOperation(repo, { kind: 'stash', title, steps, network: false });

  return {
    data: {},
    actions: {
      stashSave: async ({ repo, message, untracked, keepIndex, paths, snapshot }) => {
        const title = snapshot ? 'Save snapshot' : 'Save stash';
        if (snapshot && !untracked && paths === null) {
          const created = await run(repo, title, [{ args: ['stash', 'create', ...(message === '' ? [] : [message])] }]);
          if (created.operation.state !== 'done') return created;
          const sha = /^([0-9a-f]{40,64})\s*$/m.exec(created.operation.output)?.[1];
          if (sha === undefined) return created;
          const subject = (await read(repo, ['log', '-1', '--format=%s', sha]))?.trim() || message || 'Snapshot';
          return run(repo, title, [{ args: ['stash', 'store', '-m', subject, sha] }]);
        }
        const push: Step = {
          args: ['stash', 'push', ...(message === '' ? [] : ['-m', message]), ...(untracked ? ['--include-untracked'] : []), ...(keepIndex && !snapshot ? ['--keep-index'] : []), ...(paths === null ? [] : ['--pathspec-from-file={input}', '--pathspec-file-nul'])],
          ...(paths === null ? {} : { input: pathspecInput(paths) }),
        };
        const before = snapshot ? await top(repo) : null;
        const pushed = await run(repo, title, [push]);
        if (!snapshot || pushed.operation.state !== 'done') return pushed;
        const after = await top(repo);
        if (after === null || after === before) return pushed;
        return run(repo, title, [{ args: ['stash', 'apply', '--index', after] }]);
      },
      stashApply: async ({ repo, sha, drop }) => {
        indexOf(await list(repo), sha);
        const title = drop ? 'Apply and delete stash' : 'Apply stash';
        const steps = (withIndex: boolean): Step[] => [{ args: ['stash', 'apply', ...(withIndex ? ['--index'] : []), '--end-of-options', sha] }, ...(drop ? [{ args: ['stash', 'drop', place(sha)] }] : [])];
        const first = await run(repo, title, steps(true));
        if (first.operation.state === 'done' || !/Try without --index/i.test(first.operation.output)) return first;
        return run(repo, title, steps(false));
      },
      stashDrop: async ({ repo, shas }) => {
        const entries = await list(repo);
        const { operation } = await run(repo, shas.length === 1 ? 'Delete stash' : 'Delete stashes', dropSteps(entries, shas));
        return { operation, deleted: { ...nothingDeleted, stashes: entries.filter(({ sha }) => shas.includes(sha)) } };
      },
      stashRename: async ({ repo, sha, message }) => {
        const text = message.trim();
        if (text === '') throw new Error('The message is empty.');
        return run(repo, 'Rename stash', renameSteps(await list(repo), sha, text));
      },
    },
  };
}
