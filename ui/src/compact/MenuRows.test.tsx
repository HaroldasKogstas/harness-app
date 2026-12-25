import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { ShownItem } from '../SessionMenu.tsx';
import { MenuRows } from './MenuRows.tsx';

afterEach(cleanup);

test('a row that works keeps its busy sign, and then the reason of the failure, while the page draws the menu again', async () => {
  let end = (_text: string | null): void => {};
  const groups = (): ShownItem[][] => [[{ id: 'file.save', label: 'Save file', run: () => new Promise((resolve) => (end = resolve)) }], [{ id: 'file.attach', label: 'Attach as context', run: () => null }]];
  const done = vi.fn();
  const view = render(<MenuRows groups={groups()} onDone={done} />);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Save file' }));
  await screen.findByTestId('spinner');
  view.rerender(<MenuRows groups={groups()} onDone={done} />);
  expect(screen.getByRole('menuitem', { name: 'Save file' }).contains(screen.getByTestId('spinner'))).toBe(true);
  await act(async () => end('The PC does not answer. The file is not saved.'));
  view.rerender(<MenuRows groups={groups()} onDone={done} />);
  expect(screen.getByRole('alert').textContent).toBe('The PC does not answer. The file is not saved.');
  expect(screen.queryByTestId('spinner')).toBeNull();
  expect(done).not.toHaveBeenCalled();
});
