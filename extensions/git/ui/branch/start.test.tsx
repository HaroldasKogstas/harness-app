import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { CheckProps, UiApi } from '@harness/extension-api';
import { s1Settings, s2Settings, s3Settings, s4Settings, type PageState, type shared } from '../../shared.ts';
import { DialogHost } from '../dialog/host.tsx';
import { openNewBranch, openNewTag } from './actions.tsx';
import { useBranchState } from './state.ts';

afterEach(cleanup);

const head = 'a'.repeat(40);
const old = 'b'.repeat(40);
const subjects: Record<string, string> = { [head]: 'Fix the build', [old]: 'Draft the menu' };

function fakeApi() {
  const call = vi.fn(async (name: string, input?: { sha?: string }): Promise<unknown> => {
    if (name === 'sessionsHere') return { names: [] };
    if (name !== 'commitDetails') return null;
    const sha = input?.sha === 'feature/demo^{commit}' ? head : (input?.sha ?? '');
    return { sha, subject: subjects[sha] ?? '' };
  });
  const repo = { head: { branch: 'feature/demo', sha: head, detached: false, unborn: false }, counts: { staged: 0, unstaged: 0, untracked: 0, conflicted: 0 } };
  const refs = { branches: [{ name: 'feature/demo', sha: head, upstream: null }], remotes: [], tags: [], stashes: [], worktrees: [] };
  const defaults: Record<string, { parse(value: unknown): unknown }> = { ...s1Settings, ...s2Settings, ...s3Settings, ...s4Settings };
  const api = {
    name: 'git',
    call,
    usePhone: () => false,
    useData: (name: string) => (name === 'repo' ? repo : name === 'refs' ? refs : name === 'dialogMemory' ? {} : undefined),
    useSetting: (name: string) => defaults[name]?.parse(undefined),
    usePopup: () => {},
    Checkbox: ({ checked, onChange, children }: CheckProps) => (
      <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}>
        {children}
      </button>
    ),
    BusyButton: ({ busy: _busy, busyText: _busyText, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean; busyText?: string }) => <button {...props} />,
    Wait: () => null,
    Dialog: ({ title, children }: { title: string; children: ReactNode }) => (
      <div role="dialog" aria-label={title}>
        {children}
      </div>
    ),
  } as unknown as UiApi<typeof shared>;
  return api;
}

function Known({ api }: { api: UiApi<typeof shared> }) {
  useBranchState(api, page.repo);
  return null;
}

const page: PageState = { repo: 'c:\\work\\demo', name: 'demo', view: 'commits', commit: old, commits: [] };

test('the Branch button and New Tag start at HEAD, not at the selected commit, as in the Fork app; the menu of a commit starts at that commit and says that it is not HEAD', async () => {
  const api = fakeApi();
  const region = { api, page, setPage: () => {} };
  render(
    <>
      <Known api={api} />
      <DialogHost />
    </>,
  );
  await act(async () => openNewBranch(region));
  expect((screen.getByLabelText('Start point') as HTMLInputElement).value).toBe('feature/demo (HEAD)');
  expect((await screen.findByTestId('git-start-commit')).textContent).toBe('HEAD: aaaaaaa Fix the build');
  cleanup();
  render(<DialogHost />);
  await act(async () => openNewTag(region));
  expect((screen.getByLabelText('Commit') as HTMLInputElement).value).toBe('feature/demo (HEAD)');
  cleanup();
  render(<DialogHost />);
  await act(async () => openNewBranch(region, old));
  expect((screen.getByLabelText('Start point') as HTMLInputElement).value).toBe('commit bbbbbbb');
  expect((await screen.findByTestId('git-start-commit')).textContent).toBe('Not HEAD: bbbbbbb Draft the menu');
});
