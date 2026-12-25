import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { giveCaretBack, keepCaret } from './keptCaret.ts';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  sessionStorage.clear();
});

const Page = ({ text }: { text: string | null }) => (
  <div>
    <textarea aria-label="Prompt" defaultValue="" />
    {text !== null && <input aria-label="Commit subject" value={text} onChange={() => {}} />}
  </div>
);

const pass = (ms: number): void => act(() => void vi.advanceTimersByTime(ms));

function loadAgain(): ReturnType<typeof render> {
  const old = render(<Page text="Turn the lamp on" />);
  const field = screen.getByLabelText<HTMLInputElement>('Commit subject');
  field.focus();
  field.setSelectionRange(4, 8);
  keepCaret();
  old.unmount();
  const page = render(<Page text={null} />);
  screen.getByLabelText('Prompt').focus();
  giveCaretBack();
  return page;
}

test('after the page loads again for an update, the field that had the caret gets it back at the same place, also when the field and its text come later', () => {
  const page = loadAgain();
  pass(1500);
  expect(document.activeElement).toBe(screen.getByLabelText('Prompt'));
  page.rerender(<Page text="" />);
  pass(100);
  const field = screen.getByLabelText<HTMLInputElement>('Commit subject');
  expect(document.activeElement).toBe(field);
  page.rerender(<Page text="Turn the lamp on" />);
  pass(100);
  expect([field.selectionStart, field.selectionEnd]).toEqual([4, 8]);
  screen.getByLabelText('Prompt').focus();
  pass(10_000);
  expect(document.activeElement).toBe(screen.getByLabelText('Prompt'));
});

test('a key or a click after the load keeps the focus where you put it', () => {
  const page = loadAgain();
  fireEvent.keyDown(screen.getByLabelText('Prompt'), { key: 'a' });
  page.rerender(<Page text="Turn the lamp on" />);
  pass(10_000);
  expect(document.activeElement).toBe(screen.getByLabelText('Prompt'));
});
