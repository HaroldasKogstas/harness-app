import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { keyMap } from '@harness/protocol/keys';
import type { ListedSession } from '@harness/protocol/sessions';
import './index.css';
import { KeyMap } from './keys.tsx';
import { nestKey, Sidebar } from './Sidebar.tsx';

afterEach(cleanup);

const now = Date.UTC(2026, 10, 9, 12, 0, 0);

const session = (sessionId: string, name: string, extra: Partial<ListedSession> = {}): ListedSession => ({
  sessionId,
  file: `${sessionId}.jsonl`,
  name,
  project: { path: 'C:/work/Harness', name: 'Harness', folderGone: false },
  folder: null,
  worktree: null,
  origin: 'app',
  device: null,
  created: now - 60_000,
  lastActivity: now - 60_000,
  length: 2,
  link: null,
  ...extra,
});

test.each([260, 292, 320, 480])('a nested row in a %i px Sidebar shows its name, then the Worktree Flair, then the whole Origin Flair, and the Worktree Flair gives up its width before the name does', (width) => {
  const worktree = 'C:\\work\\Harness\\.claude\\worktrees\\confident-lamarr-35c52c-with-a-long-made-up-tail';
  const sessions = [session('p1', 'Build manager: Example v1'), session('c1', 'Worker A of the made-up build with a long made-up name', { worktree, link: { kind: 'child', parent: 'p1' } })];
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <div style={{ width }}>
        <Sidebar sessions={sessions} states={{}} held={new Map()} activeSessionId={null} projectViews={{ [nestKey('p1')]: { collapsed: false, more: false, fold: true } }} now={now} onOpen={() => {}} onProjectView={() => {}} onLeave={() => {}} onMenu={() => {}} />
      </div>
    </KeyMap>,
  );

  const row = screen.getAllByRole('option').find((item) => within(item).queryByTestId('row-name')?.textContent?.startsWith('Worker A') === true) as HTMLElement;
  const name = within(row).getByTestId('row-name');
  const flair = within(row).getByTestId('flair-worktree');
  const origin = within(row).getByTestId('flair-origin');

  expect(name.getBoundingClientRect().right).toBeLessThanOrEqual(flair.getBoundingClientRect().left);
  expect(flair.getBoundingClientRect().right).toBeLessThanOrEqual(origin.getBoundingClientRect().left);
  expect(origin.scrollWidth).toBeLessThanOrEqual(origin.clientWidth + 1);
  expect(flair.scrollWidth).toBeGreaterThan(flair.clientWidth);
  if (name.scrollWidth > name.clientWidth + 1) expect(flair.getBoundingClientRect().width).toBeLessThanOrEqual(parseFloat(getComputedStyle(flair).minWidth) + 1);
  expect(flair.getAttribute('title')).toBe('confident-lamarr-35c52c-with-a-long-made-up-tail');
  expect(row.getBoundingClientRect().right).toBeLessThanOrEqual(width + 1);
});

test('Page Down and Page Up move the selection by one screen of the list, also when Project headers sit between the rows', () => {
  const sessions = ['alpha', 'beta', 'gamma', 'delta'].flatMap((name, project) =>
    Array.from({ length: 7 }, (_, row) => session(`${name}-${row}`, `Task ${row} of ${name}`, { project: { path: `C:/work/${name}`, name, folderGone: false }, lastActivity: now - (project * 10 + row) * 60_000 })),
  );
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <div data-testid="sidebar-modules" style={{ width: 292, height: 300, overflowY: 'auto' }}>
        <Sidebar sessions={sessions} states={{}} held={new Map()} activeSessionId={null} projectViews={{}} now={now} onOpen={() => {}} onProjectView={() => {}} onLeave={() => {}} onMenu={() => {}} />
      </div>
    </KeyMap>,
  );
  const list = screen.getByTestId('sidebar-list');
  const selected = (): HTMLElement => screen.getAllByRole('option').find((row) => row.getAttribute('aria-selected') === 'true') as HTMLElement;
  const top = (row: HTMLElement): number => row.getBoundingClientRect().top + screen.getByTestId('sidebar-modules').scrollTop;
  list.focus();
  fireEvent.keyDown(list, { code: 'Home' });
  const first = top(selected());
  fireEvent.keyDown(list, { code: 'PageDown' });
  const down = top(selected()) - first;
  expect(down).toBeGreaterThan(150);
  expect(down).toBeLessThanOrEqual(300 - 30);
  fireEvent.keyDown(list, { code: 'PageUp' });
  expect(top(selected())).toBe(first);
});

test('a middle-click on a row opens its Session in a new Tab also while the list scrolls, where a middle press starts the autoscroll of the browser', async () => {
  const onOpen = vi.fn();
  const sessions = Array.from({ length: 30 }, (_, row) => session(`s${row}`, `Fix the build ${row}`, { lastActivity: now - row * 60_000 }));
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <div data-testid="sidebar-modules" style={{ width: 292, height: 300, overflowY: 'auto' }}>
        <Sidebar sessions={sessions} states={{}} held={new Map()} activeSessionId={null} projectViews={{ 'C:/work/Harness': { collapsed: false, more: true, fold: true } }} now={now} onOpen={onOpen} onProjectView={() => {}} onLeave={() => {}} onMenu={() => {}} />
      </div>
    </KeyMap>,
  );
  const modules = screen.getByTestId('sidebar-modules');
  await expect.poll(() => modules.scrollHeight > modules.clientHeight).toBe(true);
  await userEvent.click(screen.getAllByRole('option')[1] as HTMLElement, { button: 'middle' });
  expect(onOpen).toHaveBeenCalledWith('s1', true);
});
