import type { z } from '@harness/extension-api';
import type { GitServer } from '../server.ts';
import type { ClaudeText, DiffSpec, GitPart } from '../shared.ts';

export type ClaudePart = GitPart<'claudeText', 'messageFromClaude' | 'explainWithClaude' | 'reviewPrompt'> & { cancel(job: string): boolean };

type Text = z.infer<typeof ClaudeText>;
type Spec = z.infer<typeof DiffSpec>;

export const claudeDiffLimit = 200 * 1024;
const keptJobs = 20;

export const claudePrompts = {
  message:
    'Write a git commit message for the staged diff below. The first line is the subject: at most 72 characters, in the imperative mood, with no period at the end. When the change needs more words, add a blank line and a short description. Give only the message.',
  explain: 'Explain the git change below to a developer of this repository: what it changes, why it probably changes it, and what to look at with care. Keep it short.',
  cut: 'The diff is cut at 200 KB, so the end of it is missing.',
};

export function diffArgs(spec: Spec, path?: string): string[] {
  const only = path === undefined ? [] : ['--', `:(literal)${path}`];
  const flags = ['--no-color', '--no-ext-diff'];
  switch (spec.kind) {
    case 'commit':
      return ['show', ...flags, '--format=medium', '--end-of-options', spec.sha, ...only];
    case 'stash':
      return ['diff', ...flags, '--end-of-options', `${spec.sha}^`, spec.sha, ...only];
    case 'range':
      return ['diff', ...flags, '--end-of-options', spec.from, spec.to, ...only];
    case 'index':
      return ['diff', ...flags, '--cached', ...only];
    case 'worktree':
      return ['diff', ...flags, ...only];
    case 'commit-to-worktree':
      return ['diff', ...flags, '--end-of-options', spec.sha, ...only];
  }
}

export function reviewText(target: { sha: string; subject: string } | { branch: string; base: string | null }): string {
  if ('sha' in target) return `Review the commit ${target.sha.slice(0, 12)} ("${target.subject}") of this repository. Read it with \`git show ${target.sha}\`. Look for bugs, risks, and unclear code, and list what you find by file. Do not change files.`;
  if (target.base === null) return `Review the branch ${target.branch} of this repository against the branch that it started from. Find the base with \`git merge-base\`, then read the commits and the diff. Look for bugs, risks, and unclear code, and list what you find by file. Do not change files.`;
  return `Review the branch ${target.branch} of this repository against its base ${target.base}. Read the commits with \`git log ${target.base}..${target.branch}\` and the diff with \`git diff ${target.base}...${target.branch}\`. Look for bugs, risks, and unclear code, and list what you find by file. Do not change files.`;
}

export function createClaude(git: GitServer): ClaudePart {
  const { api } = git;
  const jobs = new Map<string, Text & { cancel(): void }>();
  let serial = 0;
  const folderOf = (repo: string): string => git.repos.pathOf(repo) ?? repo;

  const set = (job: string, text: Partial<Text>): void => {
    const now = jobs.get(job);
    if (now === undefined) return;
    jobs.set(job, { ...now, ...text });
    api.changed('claudeText', job);
  };

  function start(repo: string, prompt: string, args: string[], empty: string): { job: string } {
    const job = `claude-${Date.now().toString(36)}-${++serial}`;
    let canceled = false;
    let stopRun = (): void => {};
    jobs.set(job, {
      text: '',
      done: false,
      error: null,
      cancel: () => {
        canceled = true;
        stopRun();
      },
    });
    while (jobs.size > keptJobs) {
      const oldest = jobs.keys().next().value as string;
      jobs.get(oldest)?.cancel();
      jobs.delete(oldest);
    }
    void (async () => {
      const read = await api.core.repos.read({ folder: folderOf(repo), args: ['-c', 'core.quotePath=false', ...args], kind: 'diff', cutAt: claudeDiffLimit, wait: 'user' });
      if (canceled) return set(job, { done: true, error: 'Canceled.' });
      if (!read.ok) return set(job, { done: true, error: read.stderr.trim() || `git ${read.reason}` });
      if (read.stdout.trim() === '') return set(job, { done: true, error: empty });
      const run = api.core.claude.ask({ folder: folderOf(repo), prompt: read.cut ? `${prompt} ${claudePrompts.cut}` : prompt, input: read.stdout });
      stopRun = run.cancel;
      const answer = await run.done;
      set(job, 'text' in answer ? { done: true, text: answer.text } : { done: true, error: answer.error });
    })();
    return { job };
  }

  return {
    data: {
      claudeText: (job) => {
        const found = jobs.get(job);
        return found === undefined ? null : { text: found.text, done: found.done, error: found.error };
      },
    },
    actions: {
      messageFromClaude: ({ repo }) => start(repo, claudePrompts.message, diffArgs({ kind: 'index' }), 'No staged changes. Stage the changes first.'),
      explainWithClaude: ({ repo, spec, path }) => start(repo, claudePrompts.explain, diffArgs(spec, path), 'This diff is empty.'),
      reviewPrompt: async ({ repo, sha, branch }) => {
        const folder = folderOf(repo);
        if (sha !== undefined) {
          const read = await api.core.repos.read({ folder, args: ['log', '-1', '--format=%s', '--end-of-options', sha], kind: 'meta', wait: 'user' });
          return { folder, text: reviewText({ sha, subject: read.ok ? read.stdout.trim() : '' }) };
        }
        const name = branch ?? 'HEAD';
        const read = await api.core.repos.read({ folder, args: ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'], kind: 'meta', wait: 'user' });
        let base: string | null = read.ok && read.stdout.trim() !== '' ? read.stdout.trim() : null;
        if (base === null) {
          for (const guess of ['main', 'master']) {
            const found = await api.core.repos.read({ folder, args: ['rev-parse', '--verify', '--quiet', `refs/heads/${guess}`], kind: 'meta', wait: 'user' });
            if (found.ok && found.stdout.trim() !== '') {
              base = guess;
              break;
            }
          }
        }
        if (base === name || base?.endsWith(`/${name}`)) base = null;
        return { folder, text: reviewText({ branch: name, base }) };
      },
    },
    cancel(job) {
      const found = jobs.get(job);
      if (found === undefined) return false;
      found.cancel();
      if (!found.done) set(job, { done: true, error: 'Canceled.' });
      return true;
    },
  };
}
