import type { GitServer } from '../../server.ts';
import { s3Titles, type GitPart } from '../../shared.ts';
import { nothingDeleted } from './restore.ts';

export type TagPart = GitPart<never, 'tagCreate' | 'tagDelete' | 'tagDetails'>;

const detailsFormat = ['%(refname)', '%(objecttype)', '%(objectname)', '%(*objectname)', '%(taggername)', '%(taggeremail)', '%(taggerdate:unix)', '%(contents)'].join('%00');

export function parseTagDetails(output: string, name: string): { name: string; sha: string; tagger: string | null; time: number | null; message: string | null } | null {
  const record = output.split('\0\n').find((part) => part.startsWith(`refs/tags/${name}\0`));
  if (record === undefined) return null;
  const [, type = '', sha = '', peeled = '', tagger = '', email = '', time = '', ...rest] = record.split('\0');
  const message = rest.join('\0').trimEnd();
  if (type !== 'tag') return { name, sha, tagger: null, time: null, message: null };
  return { name, sha: peeled === '' ? sha : peeled, tagger: tagger === '' ? null : `${tagger}${email === '' ? '' : ` ${email}`}`, time: Number(time) * 1000 || null, message: message === '' ? null : message };
}

export function createTag(git: GitServer): TagPart {
  const folderOf = (repo: string): string => {
    const folder = git.repos.pathOf(repo);
    if (folder === null) throw new Error('The Repo is not open.');
    return folder;
  };
  const verbose = (): string[] => (git.api.settings.get('verboseGitOutput') === true ? ['--verbose'] : []);
  return {
    data: {},
    actions: {
      tagCreate: ({ repo, name, at, message, push, remote }) => {
        const text = message?.trim() ?? '';
        const steps: Array<{ args: string[]; input?: string }> = [text === '' ? { args: ['tag', '--end-of-options', name, at] } : { args: ['tag', '-a', '--cleanup=whitespace', '-F', '{input}', '--end-of-options', name, at], input: `${text}\n` }];
        if (push) {
          if (remote === null) throw new Error('Pick a remote for the push.');
          steps.push({ args: ['push', ...verbose(), '--progress', '--end-of-options', remote, `refs/tags/${name}`] });
        }
        return git.queue.runOperation(repo, { kind: 'tagCreate', title: s3Titles.tagCreate, steps, network: push });
      },

      tagDelete: async ({ repo, names, remote }) => {
        const found = await git.api.core.repos.read({ folder: folderOf(repo), args: ['for-each-ref', '--format=%(objectname) %(refname)', ...names.map((name) => `refs/tags/${name}`)], kind: 'refs', wait: 'user' });
        const tags = found.ok ? found.stdout.split('\n').flatMap((line) => (line === '' ? [] : [{ name: line.slice(line.indexOf(' ') + 11), sha: line.slice(0, line.indexOf(' ')) }])) : [];
        const steps = [...(remote === null ? [] : [{ args: ['push', ...verbose(), '--progress', '--delete', '--end-of-options', remote, ...names.map((name) => `refs/tags/${name}`)] }]), { args: ['tag', '-d', '--end-of-options', ...names] }];
        const { operation } = await git.queue.runOperation(repo, { kind: 'tagDelete', title: s3Titles.tagDelete, steps, network: remote !== null });
        return { operation, deleted: { ...nothingDeleted, tags, remotes: remote === null ? [] : tags.map(({ name, sha }) => ({ remote, ref: `refs/tags/${name}`, sha })) } };
      },

      tagDetails: async ({ repo, name }) => {
        const result = await git.api.core.repos.read({ folder: folderOf(repo), args: ['for-each-ref', `--format=${detailsFormat}%00`, `refs/tags/${name}`], kind: 'refs', wait: 'user' });
        if (!result.ok) throw new Error(result.stderr.trim() === '' ? 'The tag could not be read.' : result.stderr.trim());
        const details = parseTagDetails(result.stdout, name);
        if (details === null) throw new Error(`No tag ${name}.`);
        return details;
      },
    },
  };
}
