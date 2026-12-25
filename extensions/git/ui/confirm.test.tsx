import type { ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import type { GitUi } from './Page.tsx';
import { confirmLosses, ConfirmHost, plans, sessionsText } from './confirm.tsx';
import { plans3, type LossList } from './dialog/plans.ts';

afterEach(cleanup);

const Dialog = ({ title, footer, children }: { title: string; footer?: ReactNode; children: ReactNode }) => (
  <div role="dialog" aria-label={title}>
    {children}
    {footer}
  </div>
);

test('a question about changes that go asks again when another program changed more files while it was open, and a yes never covers a file that it did not name', async () => {
  render(<ConfirmHost api={{ Dialog } as unknown as GitUi} />);
  const first: LossList = { files: [{ path: 'src/a.ts', what: 'changed' }], total: 1 };
  const second: LossList = { files: [...first.files, { path: 'src/new.ts', what: 'new' }], total: 2 };
  const reads = [first, second, second, first];
  let answer: LossList | null | undefined;
  void confirmLosses({ load: async () => reads.shift() ?? first, lost: (lost) => lost, plan: (lost) => plans3.abort('rebase', 1, lost) }).then((value) => (answer = value));

  const items = async (): Promise<Array<string | null>> => (await screen.findAllByTestId('confirm-item')).map((item) => item.textContent);
  expect(await items()).toEqual(['1 step done', 'src/a.tschanged']);
  expect(screen.queryByText(/while this question was open/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Abort' }));
  await screen.findByText('More files changed while this question was open.');
  expect(await items()).toEqual(['1 step done', 'src/a.tschanged', 'src/new.tsnew file']);
  expect(answer).toBeUndefined();
  fireEvent.click(screen.getByRole('button', { name: 'Abort' }));
  await waitFor(() => expect(answer).toEqual(first));
});

test('the question of an abort of a rebase names the commits that somebody made in it, and asks again when another one comes while it is open', async () => {
  render(<ConfirmHost api={{ Dialog } as unknown as GitUi} />);
  const report = { sha: 'a1b2c3d4e5f6', subject: 'Add the report of the agent' };
  const later = { sha: 'b2c3d4e5f6a1', subject: 'Fix the report' };
  const one = { files: [], total: 0, made: { commits: [report], more: 0 } };
  const two = { files: [], total: 0, made: { commits: [later, report], more: 0 } };
  const reads = [one, two, two, two];
  let answer: typeof one | null | undefined;
  void confirmLosses({ load: async () => reads.shift() ?? two, lost: (lost) => lost, plan: (lost) => plans3.abort('rebase', 2, lost) }).then((value) => (answer = value));

  const items = async (): Promise<Array<string | null>> => (await screen.findAllByTestId('confirm-item')).map((item) => item.textContent);
  expect(await items()).toEqual(['2 steps done', 'Add the report of the agenta1b2c3d']);
  expect(screen.getByText('The work of this rebase is lost. 1 commit made in this rebase leaves the branch. "Show Lost Commits (Reflog)" in the Appearance menu shows it again.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Abort' }));
  await screen.findByText('Another commit was made while this question was open.');
  expect(await items()).toEqual(['2 steps done', 'Fix the reportb2c3d4e', 'Add the report of the agenta1b2c3d']);
  expect(answer).toBeUndefined();
  fireEvent.click(screen.getByRole('button', { name: 'Abort' }));
  await waitFor(() => expect(answer).toEqual(two));
});

test('the question before a rewrite of pushed commits speaks of one commit or of more', () => {
  const commit = { sha: 'a1b2c3d4e5f6', subject: 'Add the report' };
  expect(plans.rewritePushed('origin', [commit], 'Undo').note).toBe('This commit is on origin. The branch then needs a force push.');
  expect(plans.rewritePushed('origin', [commit, commit], 'Amend').note).toBe('These commits are on origin. The branch then needs a force push.');
});

test('the Sessions of a folder stand in one line: one with its name, more with their count, and at most three names', () => {
  expect(sessionsText(['Fix the tests'])).toBe('A Session runs in this folder: Fix the tests');
  expect(sessionsText(['Fix the tests', 'Write the docs'])).toBe('2 Sessions run in this folder: Fix the tests, Write the docs');
  expect(sessionsText(['a', 'b', 'c', 'd', 'e'])).toBe('5 Sessions run in this folder: a, b, c, and 2 more');
});
