import { expect, test } from 'vitest';
import type { RegionProps } from '../Page.tsx';
import { dropStashes } from './actions.tsx';

test('a drop of stashes asks first, and with no answer it drops nothing', async () => {
  const calls: string[] = [];
  const api = {
    call: async (action: string) => {
      calls.push(action);
      return action === 'changedFiles' ? { files: [], total: 3 } : { operation: { state: 'done' } };
    },
    notice: () => {},
  };
  await dropStashes({ api, page: { repo: 'c:\\repo', name: null, view: 'commits', commit: null, commits: [] }, setPage: () => {} } as unknown as RegionProps, ['a'.repeat(40)]);
  expect(calls).toEqual(['changedFiles']);
});
