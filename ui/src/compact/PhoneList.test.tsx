import { Activity } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ListedSession, SessionState } from '@harness/protocol/sessions';
import { PhoneList } from './PhoneList.tsx';

beforeEach(() => void vi.useFakeTimers({ now: 10_000_000 }));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const project = { path: 'C:\\work\\demo', name: 'demo', folderGone: false };

const session = (id: string, lastActivity: number): ListedSession => ({ sessionId: id, file: `${id}.jsonl`, name: id, project, folder: null, worktree: null, origin: 'cli', device: null, created: null, lastActivity, length: 0, link: null });

const running: SessionState = { state: 'running', needs: null, tasks: false, busy: true, turnEnd: null, unread: false };

const list = (shown: boolean, states: Record<string, SessionState>) => (
  <Activity mode={shown ? 'visible' : 'hidden'}>
    <PhoneList
      sessions={[session('Fix the build', 2_000), session('Write the tests', 1_000)]}
      states={states}
      held={new Map()}
      activeSessionId={null}
      projectViews={{}}
      now={10_000_000}
      onOpen={() => {}}
      onProjectView={() => {}}
      onLeave={() => {}}
      onMenu={() => {}}
    />
  </Activity>
);

const order = (): string[] => [...document.querySelectorAll<HTMLElement>('[data-session]')].map((row) => row.dataset['session'] ?? '');

test('a tap on a row holds the order only while the list shows: after Back, the Session that works stands first', () => {
  const view = render(list(true, {}));
  expect(order()).toEqual(['Fix the build', 'Write the tests']);
  fireEvent.pointerDown(screen.getByRole('listbox', { name: 'Sessions' }), { pointerType: 'touch' });
  view.rerender(list(false, {}));
  view.rerender(list(false, { 'Write the tests': running }));
  view.rerender(list(true, { 'Write the tests': running }));
  expect(order()).toEqual(['Write the tests', 'Fix the build']);
});

test('the order of the list stays for three seconds after the last touch', () => {
  const view = render(list(true, {}));
  fireEvent.pointerDown(screen.getByRole('listbox', { name: 'Sessions' }), { pointerType: 'touch' });
  view.rerender(list(true, { 'Write the tests': running }));
  act(() => void vi.advanceTimersByTime(2_900));
  expect(order()).toEqual(['Fix the build', 'Write the tests']);
  act(() => void vi.advanceTimersByTime(200));
  expect(order()).toEqual(['Write the tests', 'Fix the build']);
});
