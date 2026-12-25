import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { CommitList, foldList, isFolded, showCommit, shownColumns, subjectParts } from './CommitList.tsx';
import { noteRepo } from './merge/facts.ts';
import type { RegionProps } from './Page.tsx';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('a commit list with no connection asks for its rows again after a pause, and not without end in one task', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  let asked = 0;
  const log = { snapshot: 's-1', count: 3, done: true, headRow: 0, more: false, error: null };
  const api = {
    useData: (name: string) => (name === 'log' ? log : undefined),
    useSetting: () => undefined,
    call: (action: string) => {
      if (action === 'logRows') asked += 1;
      return asked > 200 ? new Promise(() => {}) : Promise.reject(new Error('The Harness is reconnecting. Try again in a moment.'));
    },
    Wait: () => null,
    BusyButton: () => null,
    ResizeEdge: () => null,
  } as unknown as RegionProps['api'];
  const region: RegionProps = { api, page: { repo: 'repo', view: 'commits', commit: null, commits: [] } as unknown as RegionProps['page'], setPage: () => {} };
  render(<CommitList {...region} />);
  await act(async () => vi.advanceTimersByTimeAsync(3000));
  expect(asked).toBeGreaterThan(1);
  expect(asked).toBeLessThan(20);
});

test('the subject shows a muted prefix and a link for each issue ID of the tracker rules', () => {
  const trackers = [
    { pattern: '#(\\d+)', url: 'https://example.com/issues/$1' },
    { pattern: 'JIRA-\\d+', url: 'https://jira.example.com/browse/$0' },
    { pattern: '(', url: 'broken' },
  ];
  expect(subjectParts('feat(ui): close #12 and JIRA-7', trackers)).toEqual([
    { text: 'feat(ui):', kind: 'prefix' },
    { text: ' close ', kind: 'text' },
    { text: '#12', kind: 'link', url: 'https://example.com/issues/12' },
    { text: ' and ', kind: 'text' },
    { text: 'JIRA-7', kind: 'link', url: 'https://jira.example.com/browse/JIRA-7' },
  ]);
  expect(subjectParts('Fix: no prefix for a capital word', [])).toEqual([{ text: 'Fix: no prefix for a capital word', kind: 'text' }]);
});

test('Collapse all merges folds each merge, and a merge that you open again stays open', () => {
  expect(isFolded(foldList([], 'm', true), 'm')).toBe(true);
  expect(foldList(['m'], 'm', false)).toEqual([]);
  const all = foldList(['*'], 'm', false);
  expect(all).toEqual(['*', '!m']);
  expect(isFolded(all, 'm')).toBe(false);
  expect(isFolded(all, 'n')).toBe(true);
  expect(foldList(all, 'm', true)).toEqual(['*']);
});

test('a narrow commit list drops the Date, then the ID, then the Author column, so the Subject column keeps its least width, also next to a column that was made wide by hand', () => {
  const widths = { author: 170, sha: 72, date: 132 };
  expect(shownColumns(1200, widths)).toEqual(['author', 'sha', 'date']);
  expect(shownColumns(934, widths)).toEqual(['author', 'sha', 'date']);
  expect(shownColumns(933, widths)).toEqual(['author', 'sha']);
  expect(shownColumns(800, widths)).toEqual(['author']);
  expect(shownColumns(700, widths)).toEqual([]);
  expect(shownColumns(1000, { author: 480, sha: 72, date: 132 })).toEqual([]);
  expect(shownColumns(0, widths)).toEqual([]);
});

test('a commit that is asked for again while it is selected does not take the highlight back at the next pick', async () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  const log = { snapshot: 's-1', count: 3, done: true, headRow: 0, more: false, error: null };
  const rows = ['a', 'b', 'c'].map((letter) => ({ kind: 'commit', sha: letter.repeat(40), parents: [], author: 'Ada Demo', email: 'ada@example.com', time: 0, subject: `Commit ${letter}`, body: false, refs: [], node: 0, color: 0, edges: [], onHead: true, ahead: false, behind: false, folded: 0 }));
  const api = {
    name: 'git',
    useData: (name: string) => (name === 'log' ? log : undefined),
    useSetting: () => undefined,
    call: (action: string, input: { from: number; count: number; sha: string }) => {
      if (action === 'logRows') return Promise.resolve({ rows: rows.slice(input.from, input.from + input.count) });
      if (action === 'logFind') return Promise.resolve({ row: rows.findIndex((row) => row.sha === input.sha) });
      return Promise.resolve({});
    },
    Wait: () => null,
    BusyButton: () => null,
    ResizeEdge: () => null,
  } as unknown as RegionProps['api'];
  let region = {} as RegionProps;
  const Host = () => {
    const [page, setPage] = useState({ repo: 'repo-again', view: 'commits', commit: null, commits: [] } as unknown as RegionProps['page']);
    region = { api, page, setPage: (patch) => setPage((before) => ({ ...before, ...patch })) };
    return <CommitList {...region} />;
  };
  render(<Host />);
  const row = (letter: string): HTMLElement => screen.getByText(`Commit ${letter}`).closest('[data-testid="commit-row"]') as HTMLElement;
  const marked = (): string[] => screen.getAllByTestId('commit-row').flatMap((item) => (item.getAttribute('aria-selected') === 'true' ? [item.dataset.sha?.[0] ?? ''] : []));
  await screen.findByText('Commit c');
  await act(async () => void fireEvent.click(row('a')));
  await act(async () => showCommit(region, 'a'.repeat(40)));
  await act(async () => void fireEvent.click(row('c')));
  expect(marked()).toEqual(['c']);
});

test('a commit that a collapsed merge hides opens the merge and is selected when you ask for it', async () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  const all = ['a', 'b', 'c'].map((letter) => ({ kind: 'commit', sha: letter.repeat(40), parents: letter === 'a' ? ['c'.repeat(40), 'b'.repeat(40)] : [], author: 'Ada Demo', email: 'ada@example.com', time: 0, subject: `Commit ${letter}`, body: false, refs: [], node: 0, color: 0, edges: [], onHead: true, ahead: false, behind: false, folded: 0 }));
  const shown = (collapsed: readonly string[]): typeof all => all.filter((row) => row.subject !== 'Commit b' || collapsed.length === 0);
  let region = {} as RegionProps;
  const Host = () => {
    const [page, setPage] = useState({ repo: 'repo-merge', view: 'commits', commit: null, commits: [] } as unknown as RegionProps['page']);
    const [collapsed, setCollapsed] = useState<string[]>(['a'.repeat(40)]);
    const rows = shown(collapsed);
    const log = { snapshot: `s-${rows.length}`, count: rows.length, done: true, headRow: 0, more: false, error: null };
    const view = { log: { order: 'date', activeBranch: false, remotes: true, tags: true, stashes: true, reflog: false, collapsed } };
    const api = {
      name: 'git',
      useData: (name: string) => (name === 'log' ? log : name === 'view' ? view : undefined),
      useSetting: () => undefined,
      call: (action: string, input: { from: number; count: number; sha: string; patch: { log: { collapsed: string[] } } }) => {
        if (action === 'logRows') return Promise.resolve({ rows: rows.slice(input.from, input.from + input.count) });
        if (action === 'logFind') {
          const row = rows.findIndex((item) => item.sha === input.sha);
          return Promise.resolve(row === -1 ? { row: null, merge: 'a'.repeat(40) } : { row, merge: null });
        }
        if (action === 'setView') setCollapsed(input.patch.log.collapsed);
        return Promise.resolve({});
      },
      Wait: () => null,
      BusyButton: () => null,
      ResizeEdge: () => null,
    } as unknown as RegionProps['api'];
    region = { api, page, setPage: (patch) => setPage((before) => ({ ...before, ...patch })) };
    return <CommitList {...region} />;
  };
  render(<Host />);
  await screen.findByText('Commit c');
  expect(screen.queryByText('Commit b')).toBeNull();
  await act(async () => showCommit(region, 'b'.repeat(40)));
  await screen.findByText('Commit b');
  await vi.waitFor(() => expect(screen.getAllByTestId('commit-row').flatMap((item) => (item.getAttribute('aria-selected') === 'true' ? [item.dataset.sha?.[0] ?? ''] : []))).toEqual(['b']));
});

test('a right-click before the facts of the Repo are there waits for them, so that the menu has all its entries', async () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  const log = { snapshot: 's-1', count: 1, done: true, headRow: 0, more: false, error: null };
  const row = { kind: 'commit', sha: 'a'.repeat(40), parents: [], author: 'Ada Demo', email: 'ada@example.com', time: 0, subject: 'Commit a', body: false, refs: [], node: 0, color: 0, edges: [], onHead: true, ahead: false, behind: false, folded: 0 };
  const facts = { path: 'C:/work/demo', head: { branch: 'main', sha: row.sha, detached: false, unborn: false }, versions: { status: 1, refs: 1 } };
  let known = false;
  const openMenu = vi.fn();
  const data = (name: string): unknown => (name === 'log' ? log : !known ? undefined : name === 'repo' ? facts : name === 'refs' ? { branches: [], worktrees: [], stashes: [], tags: [], remotes: [] } : undefined);
  const api = {
    name: 'git',
    useData: data,
    useSetting: () => undefined,
    openMenu,
    call: (action: string) => Promise.resolve(action === 'logRows' ? { rows: [row] } : action === 'logFind' ? { row: 0 } : {}),
    Wait: () => null,
    BusyButton: () => null,
    ResizeEdge: () => null,
  } as unknown as RegionProps['api'];
  const region = (): RegionProps => ({ api, page: { repo: 'repo-late', view: 'commits', commit: row.sha, commits: [] } as unknown as RegionProps['page'], setPage: () => {} });
  const { rerender } = render(<CommitList {...region()} />);
  const item = (await screen.findByText('Commit a')).closest('[data-testid="commit-row"]') as HTMLElement;
  await act(async () => void fireEvent.contextMenu(item));
  expect(openMenu).not.toHaveBeenCalled();
  known = true;
  noteRepo('repo-late', facts as never, null);
  await act(async () => rerender(<CommitList {...region()} />));
  expect(openMenu).toHaveBeenCalledTimes(1);
  expect((openMenu.mock.calls[0]?.[0] as { groups: Array<Array<{ id: string }>> }).groups.flat().map((entry) => entry.id)).toContain('interactive-rebase');
});
