import { expect, test } from 'vitest';
import { webLinksOf } from './web.ts';

test('the web links of the five hosts come from the https and the ssh forms of the remote URL', () => {
  expect(webLinksOf('https://github.com/owner/repo.git')).toEqual({
    host: 'github',
    home: 'https://github.com/owner/repo',
    commit: 'https://github.com/owner/repo/commit/{sha}',
    branch: 'https://github.com/owner/repo/tree/{branch}',
    pullRequest: 'https://github.com/owner/repo/compare/{base}...{branch}?expand=1',
  });
  expect(webLinksOf('git@github.com:owner/repo.git').home).toBe('https://github.com/owner/repo');
  expect(webLinksOf('ssh://git@gitlab.com:2222/group/sub/repo.git')).toMatchObject({ host: 'gitlab', home: 'https://gitlab.com/group/sub/repo', commit: 'https://gitlab.com/group/sub/repo/-/commit/{sha}' });
  expect(webLinksOf('git@bitbucket.org:team/repo.git')).toMatchObject({ host: 'bitbucket', branch: 'https://bitbucket.org/team/repo/src/{branch}', pullRequest: 'https://bitbucket.org/team/repo/pull-requests/new?source={branch}&dest={base}' });
  expect(webLinksOf('https://codeberg.org/owner/repo')).toMatchObject({ host: 'gitea', branch: 'https://codeberg.org/owner/repo/src/branch/{branch}' });
  const azure = 'https://dev.azure.com/org/project/_git/repo';
  expect(webLinksOf('https://org@dev.azure.com/org/project/_git/repo')).toMatchObject({ host: 'azure', home: azure, pullRequest: `${azure}/pullrequestcreate?sourceRef={branch}&targetRef={base}` });
  expect(webLinksOf('git@ssh.dev.azure.com:v3/org/project/repo').home).toBe(azure);
  expect(webLinksOf('https://org.visualstudio.com/project/_git/repo').home).toBe(azure);
});

test('a remote of an unknown site gives only its home page, and a folder remote gives no link', () => {
  expect(webLinksOf('https://git.example.com/team/repo.git')).toEqual({ host: null, home: 'https://git.example.com/team/repo', commit: null, branch: null, pullRequest: null });
  expect(webLinksOf('C:\\remotes\\repo.git').home).toBeNull();
  expect(webLinksOf('D:/remotes/repo.git').home).toBeNull();
  expect(webLinksOf('\\\\server\\share\\repo.git').home).toBeNull();
});
