import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, test } from 'vitest';
import type { GitUi } from './Page.tsx';
import { FileList, useFileDiff, type Changed, type DiffOptions } from './FileList.tsx';
import { runRegistered } from './commands.ts';

afterEach(cleanup);

const file: Changed = { path: 'keep.txt', oldPath: null, status: 'M', submodule: false, mode: null };
const options = { layout: 'unified', context: 3, ignoreWhitespace: false, entire: false } as unknown as DiffOptions;
const diffOf = (stamp: string) => ({ kind: 'text' as const, hunks: [], added: 1, removed: 0, cut: false, old: null, new: null, mode: null, language: null, stamp });

test('a new status version keeps the shown diff of the same file until the new diff arrives, so the diff and its line selection stay', async () => {
  const answers: Array<(value: unknown) => void> = [];
  const api = { call: () => new Promise((resolve) => answers.push(resolve)) } as unknown as GitUi;
  function Shown({ version }: { version: number }) {
    const { diff } = useFileDiff(api, 'repo-keep', { kind: 'worktree' }, file, options, version);
    return <p>{diff === null ? 'loading' : diff.stamp}</p>;
  }
  const view = render(<Shown version={1} />);
  await act(async () => answers[0]?.(diffOf('first')));
  expect(screen.getByText('first')).toBeTruthy();
  view.rerender(<Shown version={2} />);
  expect(screen.getByText('first')).toBeTruthy();
  await act(async () => answers[1]?.(diffOf('second')));
  expect(screen.getByText('second')).toBeTruthy();
});

test('Ctrl+C in a file list copies the full path of the selected file, as in the Fork app', async () => {
  const copied: string[] = [];
  const api = { useData: () => ({ path: 'C:\\work\\repo' }), copy: (text: string) => copied.push(text) } as unknown as GitUi;
  const nested: Changed = { ...file, path: 'Assets/keep.txt' };
  render(<FileList api={api} label="Files" files={[nested]} mode="list" selected={nested.path} onSelect={() => {}} repo="c:\\repo" />);
  act(() => screen.getByRole('list', { name: 'Files' }).focus());
  await runRegistered('copy');
  expect(copied).toEqual(['C:\\work\\repo\\Assets\\keep.txt']);
});

test('Down in the tree mode moves over a folder row to the file under it, so the keys do not stop at the folder', () => {
  const api = { useData: () => ({ path: 'C:\\work\\repo' }), copy: () => {} } as unknown as GitUi;
  const files: Changed[] = [
    { ...file, path: 'src/a.ts' },
    { ...file, path: 'test/b.ts' },
  ];
  function Tree() {
    const [selected, setSelected] = useState('src/a.ts');
    return <FileList api={api} label="Files" files={files} mode="tree" selected={selected} onSelect={(next) => setSelected(next.path)} repo="c:\\repo" />;
  }
  render(<Tree />);
  const list = screen.getByRole('list', { name: 'Files' });
  act(() => list.focus());
  fireEvent.keyDown(list, { key: 'ArrowDown' });
  fireEvent.keyDown(list, { key: 'ArrowDown' });
  expect(list.querySelector('[aria-selected="true"]')?.getAttribute('aria-label')).toBe('test/b.ts');
});
