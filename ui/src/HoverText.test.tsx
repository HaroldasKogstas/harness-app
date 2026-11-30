import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { HoverText, hoverDelay } from './HoverText.tsx';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function Live() {
  const [use, setUse] = useState(1);
  return (
    <>
      <span data-testid="disk" data-hover={`Disk 0 (F:): ${use}%`}>
        Disk
      </span>
      <button type="button" onClick={() => setUse((now) => now + 1)}>
        Sample
      </button>
      <span data-testid="plain">Other</span>
      <HoverText />
    </>
  );
}

test('a live hover text stays shown while its numbers change, and its text changes in place', async () => {
  vi.useFakeTimers();
  render(<Live />);
  fireEvent.pointerOver(screen.getByTestId('disk'), { clientX: 20, clientY: 30 });
  expect(screen.queryByRole('tooltip')).toBeNull();
  act(() => void vi.advanceTimersByTime(hoverDelay));
  const card = screen.getByRole('tooltip');
  expect(card.textContent).toBe('Disk 0 (F:): 1%');

  act(() => screen.getByRole('button', { name: 'Sample' }).click());
  await act(async () => {});
  expect(screen.getByRole('tooltip')).toBe(card);
  expect(card.textContent).toBe('Disk 0 (F:): 2%');

  fireEvent.pointerOver(screen.getByTestId('plain'));
  expect(screen.queryByRole('tooltip')).toBeNull();
});
