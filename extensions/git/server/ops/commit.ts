import fs from 'node:fs';
import path from 'node:path';
import type { GitReadResult, z } from '@harness/extension-api';
import { compareText } from '@harness/extension-api';
import type { GitServer } from '../../server.ts';
import type { CommitBox, GitPart } from '../../shared.ts';

export type CommitBoxPart = GitPart<'commitBox', 'setDraft' | 'commit'> & { giveBack(repo: string, text: string): Promise<void> };

type Box = z.infer<typeof CommitBox>;
type Message = { subject: string; description: string };
type Facts = Pick<Box, 'template' | 'last' | 'authors' | 'prepareHook'> & { logMessages: string[] };

const recentCount = 20;
const authorCommits = 2000;
const templateLimit = 64 * 1024;

export function splitMessage(text: string): Message {
  const lines = text.replace(/\r\n/g, '\n').trimEnd().split('\n');
  const rest = lines.slice(1);
  while (rest.length > 0 && rest[0]?.trim() === '') rest.shift();
  return { subject: (lines[0] ?? '').trim(), description: rest.join('\n') };
}

export function joinMessage(subject: string, description: string): string {
  const body = description.replace(/\r\n/g, '\n').trimEnd();
  return body.trim() === '' ? subject.trim() : `${subject.trim()}\n\n${body}`;
}

export const mergeMessageText = (subject: string, description: string): string => `${subject}\n\n${description}\n`;

export function messageFileOf(gitDir: string): string | null {
  if (fs.existsSync(path.join(gitDir, 'MERGE_HEAD'))) return path.join(gitDir, 'MERGE_MSG');
  const squash = path.join(gitDir, 'SQUASH_MSG');
  return fs.existsSync(squash) ? squash : null;
}

export function readMergeMessage(text: string): Message {
  const lines = text.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n');
  return { subject: lines[0] ?? '', description: lines.slice(lines[1] === '' ? 2 : 1).join('\n') };
}

export function templateText(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((line) => !line.startsWith('#'))
    .join('\n')
    .trim();
}

export function authorList(output: string): string[] {
  const counts = new Map<string, number>();
  for (const line of output.split(/\r?\n/)) {
    const name = line.trim();
    if (name !== '' && name !== '<>') counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || compareText(a[0], b[0])).map(([name]) => name);
}

const textOf = (result: GitReadResult): string | null => (result.ok ? result.stdout : null);

export function createCommitBox(git: GitServer): CommitBoxPart {
  const store = () => git.api.store;
  const facts = new Map<string, { stamp: string; value: Promise<Facts> }>();

  const folderOf = (repo: string): string => {
    const folder = git.repos.pathOf(repo);
    if (folder === null) throw new Error('The Repo is not open.');
    return folder;
  };

  async function readFacts(folder: string): Promise<Facts> {
    const read = (args: string[], kind: 'meta' | 'log' | 'refs') => git.api.core.repos.read({ folder, args, kind, wait: 'background' });
    const [templatePath, last, contains, authors, log, hookPath] = await Promise.all([
      read(['config', '--path', '--get', 'commit.template'], 'meta'),
      read(['log', '-1', '--format=%H %P%n%B', 'HEAD'], 'log'),
      read(['for-each-ref', '--count=1', '--contains=HEAD', '--format=%(refname)', 'refs/remotes'], 'refs'),
      read(['log', '-n', String(authorCommits), '--format=%aN <%aE>', 'HEAD'], 'log'),
      read(['log', '-n', String(recentCount), '-z', '--format=%B', 'HEAD'], 'log'),
      read(['rev-parse', '--git-path', 'hooks/prepare-commit-msg'], 'meta'),
    ]);
    let template: string | null = null;
    const file = textOf(templatePath)?.trim() ?? '';
    if (file !== '') {
      try {
        const full = path.resolve(folder, file);
        if (fs.statSync(full).size <= templateLimit) template = templateText(fs.readFileSync(full, 'utf8')) || null;
      } catch {
        template = null;
      }
    }
    const lastText = textOf(last);
    const ids = lastText?.split('\n', 1)[0] ?? '';
    const [sha = '', parent = ''] = ids.trim().split(' ');
    const hook = textOf(hookPath)?.trim() ?? '';
    return {
      template,
      last: lastText === null || sha === '' ? null : { sha, ...splitMessage(lastText.slice(ids.length + 1)), pushed: (textOf(contains)?.trim() ?? '') !== '', first: parent === '' },
      authors: authorList(textOf(authors) ?? ''),
      prepareHook: hook !== '' && fs.existsSync(path.resolve(folder, hook)),
      logMessages: (textOf(log) ?? '').split('\0').map((message) => message.trim()).filter((message) => message !== ''),
    };
  }

  function factsOf(repo: string, folder: string): Promise<Facts> {
    const stamp = `${git.state.versions(repo).refs}:${folder}`;
    const cached = facts.get(repo);
    if (cached !== undefined && cached.stamp === stamp) return cached.value;
    const value = readFacts(folder);
    facts.set(repo, { stamp, value });
    value.catch(() => facts.delete(repo));
    return value;
  }

  async function commonOf(repo: string): Promise<string> {
    const data = await git.state.data.repo(repo);
    return path.resolve(data?.commonDir || repo).toLowerCase();
  }

  async function saveDraft(repo: string, subject: string, description: string, amend: boolean): Promise<void> {
    await store().run(
      'INSERT INTO ext_git_drafts (repo, subject, description, amend) VALUES (?, ?, ?, ?) ON CONFLICT (repo) DO UPDATE SET subject = excluded.subject, description = excluded.description, amend = excluded.amend',
      [repo, subject, description, amend ? 1 : 0],
    );
  }

  async function keepMessage(repo: string, message: string): Promise<void> {
    await store().run('INSERT INTO ext_git_messages (common, message, used_at) VALUES (?, ?, ?) ON CONFLICT (common, message) DO UPDATE SET used_at = excluded.used_at', [await commonOf(repo), message, Date.now()]);
  }

  async function mergeMessageFile(folder: string): Promise<string | null> {
    const meta = await git.state.meta(folder);
    return 'error' in meta ? null : messageFileOf(meta.gitDir);
  }

  async function keepDraft(repo: string, subject: string, description: string, amend: boolean): Promise<boolean> {
    const merging = await mergeMessageFile(folderOf(repo));
    if (merging === null) await saveDraft(repo, subject, description, amend);
    else await fs.promises.writeFile(merging, mergeMessageText(subject, description), 'utf8');
    return merging !== null;
  }

  return {
    giveBack: async (repo, text) => {
      const { subject, description } = splitMessage(text);
      const [draft] = await store().all<Message>('SELECT subject, description FROM ext_git_drafts WHERE repo = ?', [repo]);
      if (draft === undefined || `${draft.subject}${draft.description}`.trim() === '') await saveDraft(repo, subject, description, false);
      await keepMessage(repo, joinMessage(subject, description));
      git.api.changed('commitBox', repo);
    },
    data: {
      commitBox: async (repo) => {
        await git.repos.ready();
        const folder = git.repos.pathOf(repo);
        if (folder === null) return null;
        const [found, common, merging] = await Promise.all([factsOf(repo, folder), commonOf(repo), mergeMessageFile(folder)]);
        const [draft] = await store().all<{ subject: string; description: string; amend: number }>('SELECT subject, description, amend FROM ext_git_drafts WHERE repo = ?', [repo]);
        const stored = await store().all<{ message: string }>('SELECT message FROM ext_git_messages WHERE common = ? ORDER BY used_at DESC LIMIT ?', [common, recentCount]);
        const seen = new Set<string>();
        const recent: Message[] = [];
        for (const message of [...stored.map((row) => row.message), ...found.logMessages]) {
          const key = message.trim();
          if (key === '' || seen.has(key) || recent.length >= recentCount) continue;
          seen.add(key);
          recent.push(splitMessage(key));
        }
        const mergeText = merging === null ? null : await fs.promises.readFile(merging, 'utf8').catch(() => '');
        const start = mergeText !== null ? readMergeMessage(mergeText) : draft === undefined ? splitMessage(found.template ?? '') : { subject: draft.subject, description: draft.description };
        return { ...start, amend: mergeText === null && draft?.amend === 1 && found.last !== null, template: found.template, last: found.last, authors: found.authors, recent, prepareHook: found.prepareHook };
      },
    },
    actions: {
      setDraft: async ({ repo, subject, description, amend }) => {
        await keepDraft(repo, subject, description, amend);
        git.api.changed('commitBox', repo);
        return null;
      },
      commit: async ({ repo, subject, description, amend, noVerify, fixup, expect }) => {
        folderOf(repo);
        const merging = fixup === null && (await keepDraft(repo, subject, description, amend));
        const message = joinMessage(subject, description);
        if (fixup === null && message === '') throw new Error('Write a commit subject first.');
        const args = ['commit', '--no-edit', ...(amend ? ['--amend'] : []), ...(noVerify ? ['--no-verify'] : []), ...(fixup === null ? ['--file={input}'] : [`--fixup=${fixup}`])];
        const result = await git.queue.runOperation(repo, {
          kind: 'commit',
          title: fixup !== null ? 'Fixup commit' : amend ? 'Amend' : 'Commit',
          steps: [fixup === null ? { args, input: `${message}\n` } : { args }],
          network: false,
          expect,
        });
        if (result.operation.state === 'done') {
          if (fixup === null) {
            if (!merging) await store().run('DELETE FROM ext_git_drafts WHERE repo = ?', [repo]);
            await keepMessage(repo, message);
          }
          facts.delete(repo);
        }
        git.api.changed('commitBox', repo);
        return result;
      },
    },
  };
}
