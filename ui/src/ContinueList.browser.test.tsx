import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { userEvent } from 'vitest/browser';
import { keyMap } from '@harness/protocol/keys';
import type { ListedSession } from '@harness/protocol/sessions';
import './index.css';
import { ContinueList } from './ContinueList.tsx';
import { KeyMap } from './keys.tsx';

afterEach(cleanup);

const now = Date.UTC(2026, 10, 9, 12, 0, 0);

const session = (row: number): ListedSession => ({
  sessionId: `s${row}`,
  file: `s${row}.jsonl`,
  name: `Fix the build ${row}`,
  project: { path: 'C:/work/demo', name: 'demo', folderGone: false },
  folder: 'C:/work/demo',
  worktree: null,
  origin: 'cli',
  device: null,
  created: now - row * 60_000,
  lastActivity: now - row * 60_000,
  length: 2,
  link: null,
});

test('Up and Down still move the selection after a click on Show more', async () => {
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <ContinueList sessions={Array.from({ length: 20 }, (_, row) => session(row))} states={{}} now={now} onOpen={() => {}} />
    </KeyMap>,
  );
  const selected = (): number => screen.getAllByRole('option').findIndex((option) => option.getAttribute('aria-selected') === 'true');
  screen.getByRole('button', { name: 'Show 5 more' }).focus();
  await userEvent.keyboard('{Enter}');
  expect(screen.getAllByRole('option')).toHaveLength(20);
  await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
  const start = selected();
  expect(start).toBeGreaterThanOrEqual(2);
  await userEvent.keyboard('{ArrowUp}{ArrowUp}');
  expect(selected()).toBe(start - 2);
  await userEvent.keyboard('{ArrowDown}');
  expect(selected()).toBe(start - 1);
});

test('the search field finds a Session that the list does not show yet, and Enter opens it, also when a new row comes under a resting mouse', async () => {
  const opened: string[] = [];
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <ContinueList sessions={Array.from({ length: 40 }, (_, row) => session(row))} states={{}} now={now} onOpen={(id) => opened.push(id)} />
    </KeyMap>,
  );
  expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Find a Session' }));
  await userEvent.keyboard('build 3');
  expect(screen.getAllByRole('option').map((option) => option.dataset.session)).toEqual(['s3', 's30', 's31', 's32', 's33', 's34', 's35', 's36', 's37', 's38', 's39', 's13', 's23']);
  fireEvent.mouseOver(screen.getAllByRole('option')[3] as HTMLElement);
  await userEvent.keyboard('{ArrowDown}{Enter}');
  expect(opened).toEqual(['s30']);
});
