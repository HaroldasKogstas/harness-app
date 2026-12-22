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

test.each([260, 292, 320, 480, 640])('in a row of a %i px Sidebar, a Flair shows only while the whole name fits: the Origin Flair goes first, and no Flair is cut to a stub', (width) => {
  const worktree = 'C:\\work\\Harness\\.claude\\worktrees\\quiet-otter-1a2b3c-with-a-long-made-up-tail';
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
  const room = (flair.parentElement as HTMLElement).getBoundingClientRect();
  const shown = (item: HTMLElement): boolean => item.getBoundingClientRect().top < room.bottom && item.getBoundingClientRect().right <= room.right + 1;

  if (name.scrollWidth > name.clientWidth + 1) expect([shown(flair), shown(origin)]).toEqual([false, false]);
  if (shown(flair)) {
    expect(flair.getBoundingClientRect().width).toBeGreaterThanOrEqual(35);
    expect(name.getBoundingClientRect().right).toBeLessThanOrEqual(flair.getBoundingClientRect().left);
  }
  if (shown(origin)) expect(shown(flair)).toBe(true);
  if (width === 260) expect(shown(flair)).toBe(false);
  if (width === 640) expect([shown(flair), shown(origin), origin.scrollWidth <= origin.clientWidth + 1]).toEqual([true, true, true]);
  expect(name.getAttribute('title')).toBe('Worker A of the made-up build with a long made-up name\nquiet-otter-1a2b3c-with-a-long-made-up-tail · App');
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

test('the row of the active Session comes into view with room around it when the list grows after it, stays while the pointer is over the list, and a scroll of the user holds', async () => {
  const sessions = Array.from({ length: 60 }, (_, row) => session(`s${row}`, `Fix the build ${row}`, { lastActivity: now - row * 60_000 }));
  const tree = (active: string, list: readonly ListedSession[]) => (
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <div data-testid="sidebar-modules" style={{ width: 292, height: 300, marginTop: 100, overflowY: 'auto' }}>
        <Sidebar sessions={list} states={{}} held={new Map()} activeSessionId={active} projectViews={{ 'C:/work/Harness': { collapsed: false, more: true } }} now={now} onOpen={() => {}} onProjectView={() => {}} onLeave={() => {}} onMenu={() => {}} />
      </div>
    </KeyMap>
  );
  const { rerender } = render(tree('s55', sessions.slice(50)));
  const frame = screen.getByTestId('sidebar-modules');
  const place = (id: string): [number, number] => {
    const row = frame.querySelector(`[data-session="${id}"]`)?.getBoundingClientRect() as DOMRect;
    const box = frame.getBoundingClientRect();
    return [row.top - box.top, box.bottom - row.bottom];
  };
  rerender(tree('s55', sessions));
  await expect.poll(() => Math.min(...place('s55'))).toBeGreaterThan(40);
  await userEvent.hover(frame);
  const held = frame.scrollTop;
  rerender(tree('s2', sessions));
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(frame.scrollTop).toBe(held);
  await userEvent.unhover(frame);
  await expect.poll(() => Math.min(...place('s2'))).toBeGreaterThan(20);
  fireEvent.wheel(frame);
  frame.scrollTop = 900;
  rerender(tree('s2', sessions.slice(0, 58)));
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(place('s2')[0]).toBeLessThan(0);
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
