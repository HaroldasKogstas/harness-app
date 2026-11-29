import { createHash } from 'node:crypto';
import type { GitReadResult, z } from '@harness/extension-api';
import type { GitServer } from '../server.ts';
import type { GitHub, GitHubNotice, GitPart, Issue, PullRequest } from '../shared.ts';

export type GitHubPart = GitPart<'github' | 'githubNotices', 'githubRepos' | 'avatar'>;

type Value = z.infer<typeof GitHub>;
type Notices = { on: boolean; off: string | null; rows: Array<z.infer<typeof GitHubNotice>> };
type Cached<T> = { value: T | null; at: number; loading: boolean; failed: boolean };

const freshMs = 2 * 60_000;
const failedFreshMs = 10 * 60_000;
const tickMs = 60_000;
const pictureMs = 10_000;
const pictureBytes = 256 * 1024;

const record = (value: unknown): Record<string, unknown> => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');
const loginOf = (value: unknown): string => textOf(record(value)['login']);

export function ghOff(result: Extract<GitReadResult, { ok: false }>): string {
  if (result.reason === 'timeout') return 'GitHub: gh did not answer in 30 s.';
  const text = result.stderr.trim();
  if (result.code === null && /ENOENT|not found|cannot find|not recognized|is not a program/i.test(text)) return 'GitHub: the gh program is not installed. Install GitHub CLI to see the GitHub parts.';
  if (/auth login|not logged|logged in to no|authentication|HTTP 401|GH_TOKEN/i.test(text)) return 'GitHub: gh is not signed in. Run "gh auth login" in a terminal.';
  return `GitHub: ${text.split(/\r?\n/).find((line) => line.trim() !== '') ?? 'gh failed.'}`;
}

export function githubSlug(remotes: string): string | null {
  const urls = remotes
    .split(/\r?\n/)
    .map((line) => /^remote\.(.+)\.url\s+(\S+)$/.exec(line.trim()))
    .filter((match): match is RegExpExecArray => match !== null)
    .map((match) => ({ name: match[1] ?? '', url: match[2] ?? '' }));
  const slugs = urls.flatMap((item) => {
    const match = /github\.com[:/]+([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(item.url);
    return match === null ? [] : [{ name: item.name, slug: `${match[1]}/${match[2]}` }];
  });
  return (slugs.find((item) => item.name === 'origin') ?? slugs[0])?.slug ?? null;
}

export function parsePulls(text: string): Array<z.infer<typeof PullRequest>> {
  const rows: unknown = JSON.parse(text);
  if (!Array.isArray(rows)) return [];
  return rows.map((item) => {
    const row = record(item);
    const state = textOf(row['state']).toLowerCase();
    const assignees = Array.isArray(row['assignees']) ? row['assignees'] : [];
    return {
      number: Number(row['number']) || 0,
      title: textOf(row['title']),
      author: loginOf(row['author']),
      assignee: assignees.length === 0 ? null : loginOf(assignees[0]) || null,
      branch: textOf(row['headRefName']),
      url: textOf(row['url']),
      state: state === 'merged' ? 'merged' : state === 'closed' ? 'closed' : row['isDraft'] === true ? 'draft' : 'open',
    };
  });
}

export function parseIssues(text: string): Array<z.infer<typeof Issue>> {
  const rows: unknown = JSON.parse(text);
  if (!Array.isArray(rows)) return [];
  return rows.map((item) => {
    const row = record(item);
    const assignees = Array.isArray(row['assignees']) ? row['assignees'] : [];
    return { number: Number(row['number']) || 0, title: textOf(row['title']), author: loginOf(row['author']), assignee: assignees.length === 0 ? null : loginOf(assignees[0]) || null, url: textOf(row['url']) };
  });
}

const webUrl = (api: string, repo: Record<string, unknown>): string | null => {
  const match = /^https:\/\/api\.github\.com\/repos\/([^/]+\/[^/]+)\/(pulls|issues|commits|releases)\/([^/]+)$/.exec(api);
  if (match !== null) return `https://github.com/${match[1]}/${match[2] === 'pulls' ? 'pull' : match[2] === 'commits' ? 'commit' : match[2]}/${match[3]}`;
  const home = textOf(repo['html_url']);
  return home === '' ? null : home;
};

export function parseNotices(text: string): Notices['rows'] {
  const rows: unknown = JSON.parse(text);
  if (!Array.isArray(rows)) return [];
  return rows.map((item) => {
    const row = record(item);
    const subject = record(row['subject']);
    const repo = record(row['repository']);
    return { id: textOf(row['id']), title: textOf(subject['title']), repo: textOf(repo['full_name']), kind: textOf(subject['type']), url: webUrl(textOf(subject['url']), repo), time: Date.parse(textOf(row['updated_at'])) || 0, unread: row['unread'] === true };
  });
}

export function avatarUrl(email: string, fromWeb: boolean): string | null {
  if (!fromWeb) return null;
  const address = email.trim().toLowerCase();
  if (address === '' || !address.includes('@')) return null;
  const noreply = /^(?:(\d+)\+)?([^@]+)@users\.noreply\.github\.com$/.exec(address);
  if (noreply !== null) return noreply[1] !== undefined ? `https://avatars.githubusercontent.com/u/${noreply[1]}?s=64&v=4` : `https://github.com/${encodeURIComponent(noreply[2] ?? '')}.png?size=64`;
  return `https://www.gravatar.com/avatar/${createHash('md5').update(address).digest('hex')}?s=64&d=404`;
}

async function fetchPicture(url: string): Promise<string | null> {
  try {
    const answer = await fetch(url, { signal: AbortSignal.timeout(pictureMs), redirect: 'follow' });
    const type = answer.headers.get('content-type') ?? '';
    if (!answer.ok || !type.startsWith('image/')) return null;
    const bytes = Buffer.from(await answer.arrayBuffer());
    return bytes.length > pictureBytes ? null : `data:${type.split(';')[0]};base64,${bytes.toString('base64')}`;
  } catch {
    return null;
  }
}

export function createGitHub(git: GitServer): GitHubPart {
  const repos = new Map<string, Cached<Value>>();
  const notices: Cached<Notices> = { value: null, at: 0, loading: false, failed: false };
  const hidden: Value = { on: false, off: null, pulls: [], issues: [] };
  const pictures = new Map<string, Promise<string | null>>();

  const gh = (args: string[]): Promise<GitReadResult> => {
    const programs = git.api.core.programs as typeof git.api.core.programs | undefined;
    if (programs === undefined) return Promise.resolve({ ok: false, reason: 'failed', code: null, stderr: 'gh is not a program that the Harness reads.' });
    if (process.env['HARNESS_DATA_DIR'] !== undefined && process.env['HARNESS_DEV_GH'] === undefined) return Promise.resolve({ ok: false, reason: 'failed', code: null, stderr: 'gh does not run in a test instance.' });
    return programs.read({ program: 'gh', args, folder: null });
  };

  const stale = (entry: Cached<unknown>): boolean => !entry.loading && Date.now() - entry.at > (entry.failed ? failedFreshMs : freshMs);

  async function slugOf(folder: string): Promise<string | null> {
    const read = await git.api.core.repos.read({ folder, args: ['config', '--get-regexp', '^remote\\..*\\.url$'], kind: 'meta', wait: 'background' });
    return read.ok ? githubSlug(read.stdout) : null;
  }

  async function loadRepo(repo: string, folder: string, entry: Cached<Value>): Promise<void> {
    entry.loading = true;
    try {
      const slug = await slugOf(folder);
      if (slug === null) {
        entry.value = hidden;
        entry.failed = false;
        return;
      }
      const [pulls, issues] = await Promise.all([
        gh(['pr', 'list', '-R', slug, '--state', 'all', '--limit', '40', '--json', 'number,title,author,assignees,headRefName,url,state,isDraft']),
        gh(['issue', 'list', '-R', slug, '--state', 'open', '--limit', '50', '--json', 'number,title,author,assignees,url']),
      ]);
      if (!pulls.ok) {
        entry.value = { ...hidden, off: ghOff(pulls) };
        entry.failed = true;
        return;
      }
      entry.value = { on: true, off: null, pulls: parsePulls(pulls.stdout), issues: issues.ok ? parseIssues(issues.stdout) : [] };
      entry.failed = false;
    } catch (error) {
      entry.value = { ...hidden, off: `GitHub: ${error instanceof Error ? error.message : String(error)}` };
      entry.failed = true;
    } finally {
      entry.at = Date.now();
      entry.loading = false;
      git.api.changed('github', repo);
    }
  }

  async function loadNotices(): Promise<void> {
    notices.loading = true;
    try {
      const read = await gh(['api', 'notifications', '-X', 'GET', '-f', 'per_page=50']);
      notices.value = read.ok ? { on: true, off: null, rows: parseNotices(read.stdout) } : { on: false, off: ghOff(read), rows: [] };
      notices.failed = !read.ok;
    } catch (error) {
      notices.value = { on: false, off: `GitHub: ${error instanceof Error ? error.message : String(error)}`, rows: [] };
      notices.failed = true;
    } finally {
      notices.at = Date.now();
      notices.loading = false;
      git.api.changed('githubNotices');
    }
  }

  setInterval(() => {
    git.api.changed('github');
    git.api.changed('githubNotices');
  }, tickMs).unref();

  return {
    data: {
      github: (key) => {
        const folder = git.repos.pathOf(key);
        if (folder === null) return hidden;
        let entry = repos.get(key);
        if (entry === undefined) {
          entry = { value: null, at: 0, loading: false, failed: false };
          repos.set(key, entry);
        }
        if (stale(entry)) void loadRepo(key, folder, entry);
        return entry.value;
      },
      githubNotices: () => {
        if (stale(notices)) void loadNotices();
        return notices.value ?? { on: false, off: null, rows: [] };
      },
    },
    actions: {
      githubRepos: async () => {
        const read = await gh(['repo', 'list', '--limit', '200', '--json', 'nameWithOwner,url,description']);
        if (!read.ok) return { off: ghOff(read), rows: [] };
        const rows: unknown = JSON.parse(read.stdout);
        return { off: null, rows: (Array.isArray(rows) ? rows : []).map((item) => ({ name: textOf(record(item)['nameWithOwner']), url: textOf(record(item)['url']), description: textOf(record(item)['description']) || null })) };
      },
      avatar: async ({ email }) => {
        const url = avatarUrl(email, git.api.settings.get('avatarsFromWeb') === true);
        if (url === null) return { url: null };
        let picture = pictures.get(url);
        if (picture === undefined) {
          picture = fetchPicture(url);
          pictures.set(url, picture);
        }
        return { url: await picture };
      },
    },
  };
}
