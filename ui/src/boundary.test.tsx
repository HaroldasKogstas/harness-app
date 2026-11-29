import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { Window } from './Window.tsx';

afterEach(cleanup);

test('an error in one region shows its text with Try again and Reload window there, the other regions keep working, and Try again mounts the region again', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  let broken = true;
  function Rows() {
    if (broken) throw new Error('The rows broke.');
    return <p>Rows</p>;
  }
  render(
    <Window tabStrip={<p>Tabs</p>} sidebar={<Rows />} statusLine={<p>Status</p>}>
      <p>Chat</p>
    </Window>,
  );
  const sidebar = screen.getByTestId('sidebar');
  expect(within(sidebar).getByRole('alert').textContent).toContain('The Sidebar has an error: The rows broke.');
  expect(within(sidebar).getByRole('button', { name: 'Reload window' })).toBeTruthy();
  expect(within(screen.getByTestId('main-area')).getByText('Chat')).toBeTruthy();
  expect(screen.getByText('Tabs')).toBeTruthy();
  expect(screen.getByText('Status')).toBeTruthy();
  broken = false;
  fireEvent.click(within(sidebar).getByRole('button', { name: 'Try again' }));
  expect(within(sidebar).getByText('Rows')).toBeTruthy();
  vi.restoreAllMocks();
});
