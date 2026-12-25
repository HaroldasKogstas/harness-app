import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { commands, page } from 'vitest/browser';
import type { ChatTask } from '@harness/protocol/chat';
import '../index.css';
import { TaskList } from './TaskList.tsx';

declare module 'vitest/browser' {
  interface BrowserCommands {
    reduceMotion: (reduce: boolean) => Promise<void>;
  }
}

beforeEach(() => page.viewport(1280, 900));
afterEach(async () => {
  cleanup();
  await commands.reduceMotion(false);
});

const tasks = (now: number): ChatTask[] => Array.from({ length: 20 }, (_, index) => ({ subject: `Made-up step ${index + 1}`, active: '', status: index < now ? 'completed' : index === now ? 'in_progress' : 'pending' }));

test('a long list shows about 8 rows and scrolls inside the card, and the task in progress stays in view', () => {
  const { rerender } = render(<TaskList sessionId="s1" tasks={tasks(2)} running />);
  const list = screen.getByTestId('task-rows');
  expect(list.clientHeight).toBeGreaterThan(7 * 24);
  expect(list.clientHeight).toBeLessThan(9 * 24);
  expect(list.scrollHeight).toBeGreaterThan(list.clientHeight);

  rerender(<TaskList sessionId="s1" tasks={tasks(15)} running />);
  const row = list.querySelector<HTMLElement>('[data-status="in_progress"]');
  const box = list.getBoundingClientRect();
  const place = row?.getBoundingClientRect();
  expect(place?.top).toBeGreaterThanOrEqual(box.top);
  expect(place?.bottom).toBeLessThanOrEqual(box.bottom);
});

test('in a short chat view the card shows folded, and it opens again when the chat view grows', async () => {
  const { rerender } = render(
    <div data-testid="chat-view" style={{ height: '300px' }}>
      <TaskList sessionId="s3" tasks={tasks(2)} running />
    </div>,
  );
  const header = screen.getByRole('button', { name: /Task list/ });
  await expect.poll(() => header.getAttribute('aria-expanded')).toBe('false');
  expect(screen.getByTestId('task-now').textContent).toBe('Made-up step 3');

  rerender(
    <div data-testid="chat-view" style={{ height: '600px' }}>
      <TaskList sessionId="s3" tasks={tasks(2)} running />
    </div>,
  );
  await expect.poll(() => header.getAttribute('aria-expanded')).toBe('true');
});

test('the task in progress shows the spinner, which breathes, and stands still with reduced motion', async () => {
  render(<TaskList sessionId="s2" tasks={tasks(1)} running />);
  const ring = document.querySelector('.live');
  expect(ring === null ? '' : getComputedStyle(ring, '::before').animationName).toBe('live-halo');

  await commands.reduceMotion(true);
  expect(ring === null ? '' : getComputedStyle(ring, '::before').animationName).toBe('none');
});
