import type { z } from '@harness/extension-api';
import type { GitServer } from '../../server.ts';
import type { GitPart, WebLinks } from '../../shared.ts';

export type WebPart = GitPart<never, 'webLinks'>;

type Links = z.infer<typeof WebLinks>;

const none: Links = { host: null, home: null, commit: null, branch: null, pullRequest: null };

function parts(url: string): { host: string; path: string } | null {
  const text = url.trim();
  const scp = /^(?:[^@/\s]+@)?([\w.-]+):(?!\/\/)(.+)$/.exec(text);
  if (scp !== null && !/^[a-zA-Z]$/.test(scp[1] ?? '')) return { host: (scp[1] ?? '').toLowerCase(), path: scp[2] ?? '' };
  const full = /^(?:ssh|git|https?):\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/(.+)$/i.exec(text);
  return full === null ? null : { host: (full[1] ?? '').toLowerCase(), path: full[2] ?? '' };
}

const trimmed = (path: string): string => path.replace(/\/+$/, '').replace(/\.git$/i, '');

export function webLinksOf(url: string): Links {
  const found = parts(url);
  if (found === null) return none;
  const { host } = found;
  const path = trimmed(found.path);
  if (host === 'ssh.dev.azure.com' || host.endsWith('.visualstudio.com') || host === 'dev.azure.com') {
    let org: string | undefined;
    let project: string | undefined;
    let name: string | undefined;
    const pieces = path.split('/').filter(Boolean);
    if (host === 'ssh.dev.azure.com') [, org, project, name] = pieces;
    else if (host === 'dev.azure.com') [org, project, , name] = pieces;
    else {
      org = host.split('.')[0];
      const at = pieces.indexOf('_git');
      project = pieces[at - 1];
      name = pieces[at + 1];
    }
    if (org === undefined || project === undefined || name === undefined) return none;
    const home = `https://dev.azure.com/${org}/${project}/_git/${name}`;
    return { host: 'azure', home, commit: `${home}/commit/{sha}`, branch: `${home}?version=GB{branch}`, pullRequest: `${home}/pullrequestcreate?sourceRef={branch}&targetRef={base}` };
  }
  const home = `https://${host}/${path}`;
  if (host.includes('github')) return { host: 'github', home, commit: `${home}/commit/{sha}`, branch: `${home}/tree/{branch}`, pullRequest: `${home}/compare/{base}...{branch}?expand=1` };
  if (host.includes('gitlab')) return { host: 'gitlab', home, commit: `${home}/-/commit/{sha}`, branch: `${home}/-/tree/{branch}`, pullRequest: `${home}/-/merge_requests/new?merge_request[source_branch]={branch}&merge_request[target_branch]={base}` };
  if (host.includes('bitbucket')) return { host: 'bitbucket', home, commit: `${home}/commits/{sha}`, branch: `${home}/src/{branch}`, pullRequest: `${home}/pull-requests/new?source={branch}&dest={base}` };
  if (host.includes('gitea') || host === 'codeberg.org') return { host: 'gitea', home, commit: `${home}/commit/{sha}`, branch: `${home}/src/branch/{branch}`, pullRequest: `${home}/compare/{base}...{branch}` };
  return { ...none, home };
}

export function createWeb(git: GitServer): WebPart {
  return {
    data: {},
    actions: {
      webLinks: async ({ repo, remote }) => {
        const folder = git.repos.pathOf(repo);
        if (folder === null) return none;
        const urls = await remoteUrls(git, folder);
        const name = remote ?? (await defaultRemote(git, folder, urls));
        const url = name === null ? undefined : urls.get(name);
        return url === undefined ? none : webLinksOf(url);
      },
    },
  };
}

export async function remoteUrls(git: GitServer, folder: string): Promise<Map<string, string>> {
  const result = await git.api.core.repos.read({ folder, args: ['config', '--get-regexp', '^remote\\..*\\.url$'], kind: 'meta', wait: 'user' });
  const urls = new Map<string, string>();
  if (!result.ok) return urls;
  for (const line of result.stdout.split(/\r?\n/)) {
    const match = /^remote\.(.+)\.url (.*)$/.exec(line.trim());
    if (match?.[1] !== undefined && match[2] !== undefined && !urls.has(match[1])) urls.set(match[1], match[2]);
  }
  return urls;
}

export async function defaultRemote(git: GitServer, folder: string, urls?: Map<string, string>): Promise<string | null> {
  const known = urls ?? (await remoteUrls(git, folder));
  const upstream = await git.api.core.repos.read({ folder, args: ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}'], kind: 'meta', wait: 'user' });
  if (upstream.ok) {
    const name = [...known.keys()].sort((a, b) => b.length - a.length).find((item) => upstream.stdout.trim().startsWith(`${item}/`));
    if (name !== undefined) return name;
  }
  if (known.has('origin')) return 'origin';
  return known.keys().next().value ?? null;
}
