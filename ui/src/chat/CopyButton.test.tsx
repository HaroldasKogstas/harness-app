import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { CopyTextButton } from './CopyButton.tsx';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('a button that copies a text says "Copied" for a moment, keeps its width, and then shows its words again', () => {
  const writeText = vi.fn(async () => {});
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  render(<CopyTextButton text="C:/work/demo/a.ts">Copy path</CopyTextButton>);

  fireEvent.click(screen.getByRole('button', { name: 'Copy path' }));
  expect(writeText).toHaveBeenCalledExactlyOnceWith('C:/work/demo/a.ts');
  expect(screen.getByText('Copied')).toBeDefined();
  expect(screen.getByText('Copy path').className).toContain('invisible');

  act(() => vi.advanceTimersByTime(1_300));
  expect(screen.queryByText('Copied')).toBeNull();
  expect(screen.getByText('Copy path').className).not.toContain('invisible');
});
