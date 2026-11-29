import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { LocalNotices } from './LocalNotices.tsx';

afterEach(cleanup);

test('a notice with actions shows a button for each, and a click runs it and reports the notice', () => {
  const copy = vi.fn();
  const onAction = vi.fn();
  render(<LocalNotices notices={[{ id: 7, text: 'Clipboard or file?', actions: [{ label: 'Copy to the clipboard', run: copy }, { label: 'Save to a file', run: () => {} }] }]} onAction={onAction} />);
  fireEvent.click(screen.getByRole('button', { name: 'Copy to the clipboard' }));
  expect(copy).toHaveBeenCalled();
  expect(onAction).toHaveBeenCalledWith(7);
  expect(screen.getAllByRole('button')).toHaveLength(2);
});

test('a busy notice shows the spinner, and an action whose run gives a promise shows it until the promise ends', async () => {
  let done: () => void = () => {};
  const { rerender } = render(<LocalNotices notices={[{ id: 1, text: 'Writing the Markdown export…', busy: true }]} />);
  expect(screen.getByRole('note').querySelector('[data-testid="spinner"]')).not.toBeNull();
  rerender(<LocalNotices notices={[{ id: 1, text: 'Writing the Markdown export…', busy: false }]} />);
  expect(screen.getByRole('note').querySelector('[data-testid="spinner"]')).toBeNull();
  rerender(<LocalNotices notices={[{ id: 2, text: 'Clipboard or file?', actions: [{ label: 'Copy to the clipboard', run: () => new Promise<void>((resolve) => (done = resolve)) }] }]} />);
  fireEvent.click(screen.getByRole('button', { name: 'Copy to the clipboard' }));
  expect(screen.getByRole('note').querySelector('[data-testid="spinner"]')).not.toBeNull();
  await act(async () => done());
  expect(screen.getByRole('note').querySelector('[data-testid="spinner"]')).toBeNull();
});
