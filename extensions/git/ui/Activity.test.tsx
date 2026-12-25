import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { GitOperationView, UiApi } from '@harness/extension-api';
import type { PageState, shared } from '../shared.ts';
import { ActivityLog } from './Activity.tsx';
import { DialogHost } from './dialog/host.tsx';
import { OperationFailure } from './dialog/parts.tsx';
import { noteRepo, type RepoData } from './merge/facts.ts';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const failed = (id: string, failure: GitOperationView['failure']): GitOperationView => ({
  id,
  folder: 'C:\\work\\motor',
  kind: 'push',
  title: 'Push',
  command: 'git push origin main',
  state: 'failed',
  waitsFor: null,
  failure,
  startedAt: Date.now() + 1000,
  endedAt: Date.now() + 2000,
  code: 1,
  progress: null,
  output: 'To C:/remote.git\n ! [rejected] main -> main (fetch first)\nerror: failed to push some refs',
  automatic: false,
  survives: true,
});

function fakeApi(operations: GitOperationView[]) {
  const notice = vi.fn();
  const api = {
    name: 'git',
    call: vi.fn(async () => ({ lock: null })),
    notice,
    copy: vi.fn(),
    useData: (name: string) => (name === 'operations' ? operations : undefined),
    useSetting: () => false,
    usePopup: () => {},
    usePhone: () => false,
    CopyButton: ({ text: _text, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { text: string }) => <button {...props} />,
    Dialog: ({ title, children, footer }: { title: string; children: ReactNode; footer?: ReactNode }) => (
      <div role="dialog" aria-label={title}>
        {children}
        {footer}
      </div>
    ),
  } as unknown as UiApi<typeof shared>;
  return { api, notice };
}

const page: PageState = { repo: 'c:\\work\\motor', name: 'motor', view: 'commits', commit: null, commits: [] };

test('a failed operation opens a dialog with the output of git in place of a notice that goes away, and a failure that its own dialog shows opens no second dialog', () => {
  vi.useFakeTimers();
  const { api, notice } = fakeApi([failed('one', 'rejected'), failed('two', 'auth')]);
  render(
    <>
      <OperationFailure view={failed('two', 'auth')} />
      <ActivityLog api={api} page={page} setPage={() => {}} />
      <DialogHost />
    </>,
  );
  act(() => vi.advanceTimersByTime(600));
  const dialog = screen.getByRole('dialog', { name: 'Push failed' });
  expect(dialog.textContent).toContain('The remote has commits that you do not have. Pull first, then push again.');
  expect(screen.getAllByTestId('git-failure-output').at(-1)?.textContent).toContain('error: failed to push some refs');
  expect(document.activeElement?.textContent).toBe('Close');
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  expect(notice).not.toHaveBeenCalled();
});

test('a merge that stops on a conflict shows only the In-progress banner: no notice that stays after the abort, and no dialog', () => {
  vi.useFakeTimers();
  noteRepo(page.repo, { state: { kind: 'merge', step: null, total: null, onto: null, commit: null } } as unknown as RepoData, null);
  const { api, notice } = fakeApi([{ ...failed('merge-1', 'conflict'), kind: 'merge', title: 'Merge' }]);
  render(
    <>
      <ActivityLog api={api} page={page} setPage={() => {}} />
      <DialogHost />
    </>,
  );
  act(() => vi.advanceTimersByTime(600));
  expect(screen.queryByRole('dialog', { name: 'Merge failed' })).toBeNull();
  expect(notice).not.toHaveBeenCalled();
});
