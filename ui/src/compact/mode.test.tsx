import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, onTestFinished, test, vi } from 'vitest';
import { usePhone } from './mode.ts';

afterEach(cleanup);

test('in split screen the window is low with no keyboard, so it counts as closed when no field has the focus any more', () => {
  vi.useFakeTimers();
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal('innerWidth', 360);
  onTestFinished(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  function Field() {
    usePhone();
    return <input aria-label="Prompt" />;
  }
  const height = (px: number): void => {
    vi.stubGlobal('innerHeight', px);
    act(() => void window.dispatchEvent(new Event('resize')));
  };
  const open = (): boolean => document.documentElement.hasAttribute('data-keyboard');
  height(840);
  render(<Field />);
  const field = screen.getByLabelText('Prompt');
  act(() => field.focus());
  height(407);
  act(() => void vi.advanceTimersByTime(5000));
  expect(open()).toBe(true);
  act(() => field.blur());
  act(() => void vi.advanceTimersByTime(2000));
  expect(open()).toBe(false);
});
