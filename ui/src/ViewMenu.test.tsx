import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { keyMap } from '@harness/protocol/keys';
import { defaultSettings, pageSettings } from '@harness/protocol/settings';
import { KeyMap } from './keys.tsx';
import { ViewMenu } from './ViewMenu.tsx';

afterEach(cleanup);

test('the view menu takes the focus, Esc closes it, and its button closes it too', () => {
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <ViewMenu settings={pageSettings(defaultSettings)} change={() => {}} />
    </KeyMap>,
  );
  const button = screen.getByRole('button', { name: 'View menu' });
  fireEvent.click(button);
  const panel = screen.getByRole('dialog', { name: 'View menu' });
  expect(panel.contains(document.activeElement)).toBe(true);
  fireEvent.keyDown(document.activeElement as Element, { key: 'Escape', code: 'Escape' });
  expect(screen.queryByRole('dialog', { name: 'View menu' })).toBeNull();
  fireEvent.click(button);
  fireEvent.mouseDown(button);
  fireEvent.click(button);
  expect(screen.queryByRole('dialog', { name: 'View menu' })).toBeNull();
});
