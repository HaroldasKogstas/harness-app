import type { ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { GitUi, RegionProps } from '../Page.tsx';
import { ConfirmHost } from '../confirm.tsx';
import { shownLines, useLineActions, type LineTarget } from './lines.tsx';

afterEach(cleanup);

const diff = { kind: 'text' as const, hunks: [{ oldStart: 1, oldLines: 3, newStart: 1, newLines: 3, lines: [' a', '-b', '+B', ' c'] }], added: 1, removed: 1, cut: false, old: null, new: null, mode: null, language: null, stamp: 'one..two' };

const target: LineTarget = { path: 'notes.txt', side: 'unstaged', untracked: false, diff, file: { path: 'notes.txt', hunks: diff.hunks, binary: false } };

function Dialog({ title, footer, children }: { title: string; footer?: ReactNode; children: ReactNode }) {
  return (
    <div role="dialog" aria-label={title}>
      {children}
      {footer}
    </div>
  );
}

let actions: ReturnType<typeof useLineActions> = {};

function Probe({ api }: { api: GitUi }) {
  actions = useLineActions({ api, page: { repo: 'repo', name: null, view: 'changes', commit: null, commits: [] }, setPage: () => {} } as RegionProps, target);
  return <ConfirmHost api={api} />;
}

test('a discard of a hunk asks first, names the file with its lines, and runs only after the confirm', async () => {
  const call = vi.fn(async (action: string): Promise<unknown> => (action === 'sessionsHere' ? { names: ['Fix the tests'] } : { operation: { state: 'done' } }));
  const api = { call, useSetting: () => false, notice: vi.fn(), Dialog } as unknown as GitUi;
  render(<Probe api={api} />);
  const discard = () => actions.hunkActions?.find((action) => action.id === 'discard');
  expect(discard()?.label(false)).toBe('Discard…');

  act(() => discard()?.run(0, null));
  const dialog = await screen.findByRole('dialog', { name: 'Discard the changes of this hunk?' });
  expect(dialog.textContent).toContain('notes.txt');
  expect(dialog.textContent).toContain('+1 −1');
  expect(dialog.textContent).toContain('A Session runs in this folder: Fix the tests');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(call.mock.calls.map(([action]) => action)).toEqual(['sessionsHere']);

  act(() => discard()?.run(0, null));
  fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
  await waitFor(() => expect(call).toHaveBeenCalledWith('applyLines', expect.anything()));
  expect(call.mock.calls.at(-1)).toEqual([
    'applyLines',
    { repo: 'repo', path: 'notes.txt', from: 'worktree', to: 'worktree', reverse: true, stamp: 'one..two', lines: [{ old: 2, now: null, text: 'b' }, { old: null, now: 2, text: 'B' }] },
  ]);
});

test('the menu of a line that is not picked acts on that line and not on the picked lines', async () => {
  const call = vi.fn(async (): Promise<unknown> => ({ operation: { state: 'done' } }));
  const api = { call, name: 'git', useSetting: () => false, notice: vi.fn(), Dialog } as unknown as GitUi;
  render(<Probe api={api} />);
  const [context, , added] = shownLines(diff.hunks);
  act(() => actions.selection?.onChange(new Set([1])));
  const stage = (pressed: typeof added): void => void actions.patchMenu?.(pressed).flat().find((entry) => entry.id === 'stage-lines')?.run?.();
  await act(async () => stage(added));
  expect(call.mock.calls.at(-1)).toEqual(['applyLines', expect.objectContaining({ lines: [{ old: null, now: 2, text: 'B' }] })]);
  expect(actions.patchMenu?.(context)).toEqual([]);
});
