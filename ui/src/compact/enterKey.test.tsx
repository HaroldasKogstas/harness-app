import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { useEnterKey } from './enterKey.ts';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Fields() {
  useEnterKey();
  return (
    <>
      <input aria-label="Name box" />
      <input aria-label="Own Enter" onKeyDown={(event) => event.key === 'Enter' && event.preventDefault()} />
      <textarea aria-label="Text" />
    </>
  );
}

const enterIn = (label: string): boolean => {
  const field = screen.getByLabelText(label);
  field.focus();
  fireEvent.keyDown(field, { key: 'Enter' });
  return document.activeElement === field;
};

test('on a touch screen, Enter leaves a field with one line, so the keyboard closes; a field that uses Enter itself and a text area keep the focus', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
  render(<Fields />);
  expect(['Name box', 'Own Enter', 'Text'].map(enterIn)).toEqual([false, true, true]);
});

test('with a mouse, Enter keeps the focus in the field', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  render(<Fields />);
  expect(enterIn('Name box')).toBe(true);
});
