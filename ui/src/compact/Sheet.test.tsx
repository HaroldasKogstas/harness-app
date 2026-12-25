import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { Sheet } from './Sheet.tsx';

afterEach(() => {
  cleanup();
  document.documentElement.removeAttribute('data-keyboard');
});

test('while the phone keyboard is open, a tap outside a sheet closes only the keyboard, so the typed text stays', () => {
  const close = vi.fn();
  render(
    <Sheet label="Rename" onClose={close}>
      <input aria-label="Session name" />
    </Sheet>,
  );
  const field = screen.getByLabelText('Session name');
  field.focus();
  document.documentElement.setAttribute('data-keyboard', '');
  fireEvent.click(screen.getByTestId('sheet-scrim'));
  expect(close).not.toHaveBeenCalled();
  expect(document.activeElement).not.toBe(field);
  document.documentElement.removeAttribute('data-keyboard');
  fireEvent.click(screen.getByTestId('sheet-scrim'));
  expect(close).toHaveBeenCalledOnce();
});
