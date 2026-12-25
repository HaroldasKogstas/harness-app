import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { keyMap } from '@harness/protocol/keys';
import { KeyMap } from './keys.tsx';
import { closeAllPopups } from './popups.ts';
import { PromptBox } from './PromptBox.tsx';
import { nextMode, PromptRow, type RowMenu } from './PromptRow.tsx';

afterEach(cleanup);

const values = { permissionMode: 'default', model: 'opus', effort: 'high' };
const draft = { parts: [], cursor: 0 };

function Harness() {
  const [open, setOpen] = useState<RowMenu | null>(null);
  return (
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <button type="button">Elsewhere</button>
      <PromptBox draft={draft} onSend={vi.fn()} onSave={vi.fn()} row={<PromptRow values={values} defaults={values} open={open} onOpen={setOpen} onChange={vi.fn()} />} />
    </KeyMap>
  );
}

const chips = [
  ['Permission mode: manual', 'Permission modes'],
  ['Model: opus', 'Models'],
  ['Effort: high', 'Effort levels'],
] as const;

const openMenu = (chip: string): void => {
  fireEvent.pointerDown(screen.getByRole('button', { name: chip }));
  fireEvent.click(screen.getByRole('button', { name: chip }));
};

test.each(chips)('the %s menu closes on a pointer down in the Prompt box editor or anywhere outside it, and its own chip still toggles it', (chip, menu) => {
  render(<Harness />);
  const box = screen.getByRole('textbox', { name: 'Prompt' });

  openMenu(chip);
  expect(screen.getByRole('listbox', { name: menu })).toBeTruthy();
  fireEvent.pointerDown(box);
  expect(screen.queryByRole('listbox', { name: menu })).toBeNull();

  openMenu(chip);
  fireEvent.pointerDown(screen.getByRole('button', { name: 'Elsewhere' }));
  expect(screen.queryByRole('listbox', { name: menu })).toBeNull();

  openMenu(chip);
  fireEvent.pointerDown(screen.getByRole('listbox', { name: menu }));
  expect(screen.getByRole('listbox', { name: menu })).toBeTruthy();
  openMenu(chip);
  expect(screen.queryByRole('listbox', { name: menu })).toBeNull();
});

test('the next mode key goes through the modes and leaves out bypass permissions, which only a pick in a menu sets', () => {
  expect([null, 'default', 'acceptEdits', 'plan', 'dontAsk', 'auto', 'bypassPermissions'].map((mode) => nextMode(mode))).toEqual(['acceptEdits', 'acceptEdits', 'plan', 'dontAsk', 'auto', 'default', 'plan']);
});

test('a pointer down on another chip opens its menu in place of the open one', () => {
  render(<Harness />);

  openMenu('Model: opus');
  openMenu('Effort: high');

  expect(screen.queryByRole('listbox', { name: 'Models' })).toBeNull();
  expect(screen.getByRole('listbox', { name: 'Effort levels' })).toBeTruthy();
});

test('a menu of the Prompt row closes when the focus moves to another element, and when the window shell reports a press on the title bar', () => {
  render(<Harness />);

  openMenu('Effort: high');
  act(() => screen.getByRole('button', { name: 'Elsewhere' }).focus());
  expect(screen.queryByRole('listbox', { name: 'Effort levels' })).toBeNull();

  openMenu('Model: opus');
  act(closeAllPopups);
  expect(screen.queryByRole('listbox', { name: 'Models' })).toBeNull();
});

test('Esc closes a menu of the Prompt row, and the focus stays where it was: in the Prompt box, or on the chip that opened it', () => {
  render(<Harness />);
  const box = screen.getByRole('textbox', { name: 'Prompt' });

  openMenu('Effort: high');
  fireEvent.keyDown(box, { key: 'Escape', code: 'Escape' });
  expect(screen.queryByRole('listbox', { name: 'Effort levels' })).toBeNull();
  expect(document.activeElement).toBe(box);

  const chip = screen.getByRole('button', { name: 'Model: opus' });
  chip.focus();
  fireEvent.click(chip);
  expect(screen.getByRole('listbox', { name: 'Models' })).toBeTruthy();
  fireEvent.keyDown(chip, { key: 'Escape', code: 'Escape' });
  expect(screen.queryByRole('listbox', { name: 'Models' })).toBeNull();
  expect(document.activeElement).toBe(chip);
});

test('while the launch options of the Session load, the row keeps its room and shows a wait', async () => {
  render(<PromptRow values={values} defaults={values} waiting open={null} onOpen={vi.fn()} onChange={vi.fn()} />);
  expect(await screen.findByText('Reading the model and the mode…')).toBeTruthy();
});
