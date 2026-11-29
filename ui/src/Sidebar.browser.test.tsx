import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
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
