import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { PageState } from '../shared.ts';
import { openFolder, OpenPage } from './OpenPage.tsx';
import type { RegionProps } from './Page.tsx';
import { RepoTabs } from './RepoTabs.tsx';

afterEach(cleanup);

const unsafe = `fatal: detected dubious ownership in repository at 'C:/work/demo'
'C:/work/demo' is owned by:
	Other-User
but the current user is:
	Demo-User
To add an exception for this directory, call:

	git config --global --add safe.directory C:/work/demo`;

test('a folder of another Windows account shows the text of git, which has many lines, and "Trust this folder"', async () => {
  const call = vi.fn(async (name: string) => (name === 'openRepo' ? { error: unsafe } : {}));
  const Plain = ({ children, onClick }: { children?: React.ReactNode; onClick?(): void }) => <button type="button" onClick={onClick}>{children}</button>;
  const api = { name: 'git', call, useData: (name: string) => (name === 'offers' ? { rows: [] } : name === 'tabs' ? { tabs: [], active: null, closed: [] } : undefined), usePcs: () => [], usePeerDevices: () => [], usePeerData: () => [], useKeys: () => () => [], usePopup: () => {}, KeyHint: () => null, Wait: () => null, BusyButton: Plain } as unknown as RegionProps['api'];
  render(<OpenPage api={api} page={{ repo: null, name: null, view: 'open', commit: null, commits: [] }} setPage={() => {}} />);
  const box = screen.getByRole('textbox', { name: 'Filter the repositories, or type the path of a folder' });

  fireEvent.change(box, { target: { value: 'C:\\work\\demo' } });
  fireEvent.keyDown(box, { key: 'Enter' });

  expect((await screen.findByRole('alert')).textContent).toContain('is owned by');
  expect(screen.getByRole('button', { name: 'Trust this folder' })).toBeTruthy();
});

test('a Repo that you ask for shows, also when the page is there before its answer and the last Repo is another one', async () => {
  const last = { id: 'c:\\work\\demo', name: 'demo', path: 'C:\\work\\demo', dirty: false, state: null, signIn: false, color: null, missing: false };
  let found: (answer: { repo: string }) => void = () => {};
  const call = vi.fn(async (name: string) => (name === 'openRepo' ? new Promise<{ repo: string }>((resolve) => (found = resolve)) : {}));
  const states: PageState[] = [];
  let setState: (state: PageState) => void = () => {};
  const api = {
    name: 'git',
    call,
    useKeys: () => () => [],
    usePopup: () => {},
    usePcs: () => [],
    usePeerDevices: () => [],
    usePeerData: () => [],
    KeyHint: () => null,
    Wait: () => null,
    openPage: (_id: string, { state }: { state: PageState }) => setState(state),
    useData: (name: string) => (name === 'tabs' ? { tabs: [last], active: last.id, closed: [] } : name === 'offers' ? { rows: [] } : undefined),
  } as unknown as RegionProps['api'];
  function Frame() {
    const [page, setPage] = useState<PageState>({ repo: null, name: null, view: 'commits', commit: null, commits: [] });
    setState = setPage;
    states.push(page);
    const props = { api, page, setPage: (patch: Partial<PageState>) => setPage((was) => ({ ...was, ...patch })) };
    return (
      <>
        <RepoTabs {...props} />
        {page.repo === null && <OpenPage {...props} />}
      </>
    );
  }

  const opened = openFolder(api, 'C:\\work\\lamp', 'commits');
  render(<Frame />);
  await act(async () => {
    found({ repo: 'c:\\work\\lamp' });
    await opened;
  });

  expect(states.at(-1)).toMatchObject({ repo: 'c:\\work\\lamp', name: 'lamp' });
  expect(states.some((state) => state.repo === last.id)).toBe(false);
  expect(call).not.toHaveBeenCalledWith('activateRepo', expect.anything());
});
