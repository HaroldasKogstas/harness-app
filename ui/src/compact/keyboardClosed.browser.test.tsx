import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { leaveWithKeyboard } from './keyboardClosed.ts';

let stop = (): void => {};

beforeEach(async () => {
  await page.viewport(360, 760);
  stop = leaveWithKeyboard();
});

afterEach(() => {
  stop();
  cleanup();
});

const keyboard = async (open: boolean, width = 360): Promise<void> => {
  const height = open ? 440 : 760;
  await page.viewport(width, height);
  await vi.waitFor(() => expect(window.innerHeight).toBe(height));
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
};

const touch = (name: string): void => void fireEvent.pointerDown(screen.getByText(name), { pointerType: 'touch' });

test('after Back closed the keyboard, a tap beside the Prompt box leaves the box, so the keyboard stays closed', async () => {
  render(
    <>
      <div role="textbox" aria-label="Prompt" contentEditable="true" suppressContentEditableWarning>
        Fix the build
      </div>
      <div onMouseDown={(event) => event.preventDefault()}>Allow once</div>
    </>,
  );
  const box = screen.getByRole('textbox', { name: 'Prompt' });
  box.focus();
  await keyboard(true);
  touch('Allow once');
  expect(document.activeElement).toBe(box);

  await keyboard(false);
  expect(document.activeElement).toBe(box);
  touch('Fix the build');
  expect(document.activeElement).toBe(box);
  touch('Allow once');
  expect(document.activeElement).toBe(document.body);

  box.focus();
  touch('Allow once');
  expect(document.activeElement).toBe(box);

  await keyboard(true);
  await keyboard(true, 700);
  await keyboard(false, 700);
  await keyboard(true, 700);
  touch('Allow once');
  expect(document.activeElement).toBe(box);
});
