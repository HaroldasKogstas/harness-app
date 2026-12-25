import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { AddButton } from './AddButton.tsx';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const rows = (): string[] => screen.getAllByRole('button').map((row) => row.textContent ?? '').filter((text) => /^(Camera|Photos|Files)$/.test(text));

test('the + of the Prompt box on a phone has one row each for the camera, the photos, and the files; a narrow window with a mouse has only the files', () => {
  vi.useFakeTimers();
  const touch = { on: true };
  vi.stubGlobal('matchMedia', () => ({ matches: touch.on, addEventListener: () => {}, removeEventListener: () => {} }));
  const onFiles = vi.fn();
  render(<AddButton onFiles={onFiles} onMark={() => {}} onHistory={() => {}} />);
  for (const name of ['Camera', 'Photos', 'Files']) {
    fireEvent.click(screen.getByLabelText('Add to the Prompt'));
    expect(rows()).toEqual(['Camera', 'Photos', 'Files']);
    fireEvent.click(screen.getByText(name));
    vi.runAllTimers();
  }
  expect(onFiles.mock.calls).toEqual([['camera'], ['photos'], ['files']]);
  touch.on = false;
  fireEvent.click(screen.getByLabelText('Add to the Prompt'));
  expect(rows()).toEqual(['Files']);
});
