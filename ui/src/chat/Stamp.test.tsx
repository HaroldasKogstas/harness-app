import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { Stamp } from './Stamp.tsx';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

test('a time label of today changes to the day form at midnight, with no new render of its row', () => {
  vi.useFakeTimers({ now: new Date(2026, 10, 7, 23, 59) });
  render(<Stamp iso={new Date(2026, 10, 7, 14, 5).toISOString()} testId="stamp" />);
  expect(screen.getByTestId('stamp').textContent).toBe('14:05');

  act(() => vi.advanceTimersByTime(2 * 60 * 1000));

  expect(screen.getByTestId('stamp').textContent).toBe('Nov 7 14:05');
});
