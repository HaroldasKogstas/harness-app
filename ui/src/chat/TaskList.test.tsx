import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import type { ChatTask } from '@harness/protocol/chat';
import { TaskList } from './TaskList.tsx';

afterEach(cleanup);

const task = (subject: string, status: string): ChatTask => ({ subject, active: `${subject}ing`, status });

const tasks = [task('Read the code', 'completed'), task('Write the test', 'completed'), task('Fix the clock', 'in_progress'), task('Run the suite', 'pending')];

test('the card shows each task with its state, the done count in the header, and the task in progress stands out', () => {
  render(<TaskList sessionId="s1" tasks={tasks} running />);

  const card = screen.getByRole('region', { name: 'Task list' });
  expect(screen.getByRole('button', { name: /Task list/ }).getAttribute('aria-expanded')).toBe('true');
  expect(screen.getByTestId('task-count').textContent).toBe('2 / 4');
  const rows = [...card.querySelectorAll('li')];
  expect(rows.map((row) => [row.textContent, row.dataset.status])).toEqual([
    ['Read the code', 'completed'],
    ['Write the test', 'completed'],
    ['Fix the clock', 'in_progress'],
    ['Run the suite', 'pending'],
  ]);
  expect(rows[0]?.className).toContain('text-faint');
  expect(rows[2]?.className).toContain('bg-tint');
  expect(rows[2]?.querySelector('.live')).not.toBeNull();
  expect(rows[3]?.querySelector('.border-dashed')).not.toBeNull();
  expect(rows[2]?.getAttribute('title')).toBe('In progress: Fix the clock');
});

test('a click on the header folds the card to one line with the task in progress, a second click opens it, and the fold stays for the Session', () => {
  const { unmount } = render(<TaskList sessionId="s2" tasks={tasks} running />);
  fireEvent.click(screen.getByRole('button', { name: /Task list/ }));

  expect(screen.queryByTestId('task-rows')).toBeNull();
  expect(screen.getByTestId('task-now').textContent).toBe('Fix the clock');
  unmount();

  render(<TaskList sessionId="s2" tasks={tasks} running />);
  expect(screen.getByRole('button', { name: /Task list/ }).getAttribute('aria-expanded')).toBe('false');
  cleanup();

  render(<TaskList sessionId="s3" tasks={tasks} running />);
  expect(screen.getByRole('button', { name: /Task list/ }).getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: /Task list/ }));
  fireEvent.click(screen.getByRole('button', { name: /Task list/ }));
  expect(screen.getByTestId('task-rows')).toBeDefined();
  expect(screen.queryByTestId('task-now')).toBeNull();
});

test('while a docked card is open the card shows folded, a click opens it for a moment, and the fold of the Session comes back after', () => {
  const { rerender } = render(<TaskList sessionId="s5" tasks={tasks} running docked />);
  const header = screen.getByRole('button', { name: /Task list/ });
  expect(header.getAttribute('aria-expanded')).toBe('false');
  expect(screen.getByTestId('task-now').textContent).toBe('Fix the clock');

  fireEvent.click(header);
  expect(screen.getByTestId('task-rows')).toBeDefined();

  rerender(<TaskList sessionId="s5" tasks={tasks} running />);
  expect(header.getAttribute('aria-expanded')).toBe('true');
  rerender(<TaskList sessionId="s5" tasks={tasks} running docked />);
  expect(header.getAttribute('aria-expanded')).toBe('false');
});

test('the card shows while a task is not completed or while a Turn runs, and goes away when every task is completed and no Turn runs', () => {
  const finished = tasks.map((item) => ({ ...item, status: 'completed' }));
  const { rerender } = render(<TaskList sessionId="s4" tasks={tasks} running={false} />);
  expect(screen.queryByTestId('task-card')).not.toBeNull();

  rerender(<TaskList sessionId="s4" tasks={finished} running />);
  expect(screen.getByTestId('task-count').textContent).toBe('4 / 4');

  rerender(<TaskList sessionId="s4" tasks={finished} running={false} />);
  expect(screen.queryByTestId('task-card')).toBeNull();

  rerender(<TaskList sessionId="s4" tasks={[]} running />);
  expect(screen.queryByTestId('task-card')).toBeNull();
});
