import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { PageState } from '../shared.ts';
import type { RegionProps } from './Page.tsx';
import { RepoTabs } from './RepoTabs.tsx';

afterEach(cleanup);

test('the × of the last Repo tab shows the list of the repositories at once, also while the engine server did not answer yet', () => {
  const tab = { id: 'c:\\work\\demo', name: 'demo', path: 'C:\\work\\demo', dirty: false, state: null, signIn: false, color: null, missing: false };
  const call = vi.fn(async () => ({}));
  const data = { tabs: [tab], active: tab.id, closed: [] };
  const api = { name: 'git', call, useKeys: () => () => [], usePopup: () => {}, useData: (name: string) => (name === 'tabs' ? data : undefined) } as unknown as RegionProps['api'];
  let shown: PageState | null = null;
  function Frame() {
    const [page, setPage] = useState<PageState>({ repo: tab.id, name: tab.name, view: 'commits', commit: null, commits: [] });
    shown = page;
    return <RepoTabs api={api} page={page} setPage={(patch) => setPage((was) => ({ ...was, ...patch }))} />;
  }
  render(<Frame />);

  fireEvent.click(screen.getByRole('button', { name: 'Close demo' }));

  expect(shown).toMatchObject({ repo: null, name: null, view: 'open' });
  expect(call).toHaveBeenCalledWith('closeRepos', { repos: [tab.id] });
  expect(call).not.toHaveBeenCalledWith('activateRepo', expect.anything());
});
