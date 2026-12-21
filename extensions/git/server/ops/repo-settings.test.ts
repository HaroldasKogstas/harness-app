import { expect, test, vi } from 'vitest';
import type { GitServer } from '../../server.ts';
import { createRepoSettings } from './repo-settings.ts';

test('the settings of a Repo whose folder is gone read as no data, so the Git page can show the folder as gone', async () => {
  const read = vi.fn(async () => ({ ok: false, reason: 'not-a-repo', code: 128, stderr: '' }));
  const git = {
    api: { store: { run: async () => {}, all: async () => [] }, core: { repos: { read } }, changed: vi.fn() },
    repos: { pathOf: () => 'C:\\work\\demo', openIds: () => ['c:\\work\\demo'] },
    state: { meta: async () => ({ error: 'The folder is gone.' }) },
    lfs: { data: { lfsState: async () => null } },
  } as unknown as GitServer;
  expect(await createRepoSettings(git).data.repoSettings('c:\\work\\demo')).toBeNull();
});
