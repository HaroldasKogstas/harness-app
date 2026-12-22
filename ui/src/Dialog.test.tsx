import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { keyMap } from '@harness/protocol/keys';
import { KeyMap } from './keys.tsx';
import { Dialog } from './Dialog.tsx';
import { ProjectSettingsDialog } from './ProjectSettings.tsx';

afterEach(cleanup);

test('a dialog has its title, its body, and its footer, takes the focus, keeps Tab inside, and Esc closes it', () => {
  const onClose = vi.fn();
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <button type="button">Behind</button>
      <Dialog
        title="Delete the branch"
        onClose={onClose}
        footer={
          <>
            <button type="button">Cancel</button>
            <button type="button">Delete</button>
          </>
        }
      >
        <p>The branch topic has 3 commits.</p>
      </Dialog>
    </KeyMap>,
  );
  const dialog = screen.getByRole('dialog', { name: 'Delete the branch' });
  expect(dialog.getAttribute('aria-modal')).toBe('true');
  expect(within(dialog).getByRole('heading', { name: 'Delete the branch' })).toBeTruthy();
  expect(within(dialog).getByText('The branch topic has 3 commits.')).toBeTruthy();
  expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Cancel' }));

  fireEvent.keyDown(within(dialog).getByRole('button', { name: 'Delete' }), { key: 'Tab', code: 'Tab' });
  expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Cancel' }));

  fireEvent.keyDown(document.activeElement as Element, { key: 'Escape', code: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('a wide dialog is wider, and the Project settings dialog uses the one dialog frame', () => {
  const { rerender } = render(
    <Dialog title="Wide" wide onClose={() => {}}>
      <p>Body</p>
    </Dialog>,
  );
  expect(screen.getByRole('dialog', { name: 'Wide' }).className).toContain('w-[960px]');

  rerender(<ProjectSettingsDialog name="motor" path="C:/work/motor" settings={null} onSave={() => {}} onClose={() => {}} />);
  const dialog = screen.getByRole('dialog', { name: 'Project settings' });
  expect(within(dialog).getByRole('heading', { name: 'Project settings: motor' })).toBeTruthy();
  expect(dialog.className).toContain('w-[640px]');
});

test('a click outside closes a dialog, but not after the user typed in it', () => {
  const onClose = vi.fn();
  const { container } = render(
    <Dialog title="New branch" onClose={onClose}>
      <input aria-label="Name" />
    </Dialog>,
  );
  const outside = container.firstElementChild as Element;
  fireEvent.mouseDown(outside);
  expect(onClose).toHaveBeenCalledTimes(1);
  fireEvent.input(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'fix-the-build' } });
  fireEvent.mouseDown(outside);
  expect(onClose).toHaveBeenCalledTimes(1);
});
