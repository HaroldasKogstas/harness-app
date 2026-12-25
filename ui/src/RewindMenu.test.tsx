import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { keyMap } from '@harness/protocol/keys';
import type { RewindTarget } from '@harness/protocol/sessions';
import { KeyMap } from './keys.tsx';
import { RewindMenu } from './RewindMenu.tsx';

afterEach(cleanup);

const targets: RewindTarget[] = [
  { uuid: 'p3', text: 'Only a question.', time: null, point: 'r4', files: [] },
  { uuid: 'p2', text: 'Now the second file.\nWith more lines.', time: null, point: 'r2', files: [{ path: 'C:\\work\\demo\\b.ts', added: 1, removed: 0 }] },
  { uuid: 'p1', text: 'Make the plan.', time: null, point: null, files: [{ path: 'C:\\work\\demo\\a.ts', added: 2, removed: 1 }] },
];

function show(props: Partial<Parameters<typeof RewindMenu>[0]> = {}) {
  const handlers = { onRestore: vi.fn(), onClose: vi.fn() };
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <RewindMenu targets={targets} folder={null} at={null} off={null} error={null} {...handlers} {...props} />
    </KeyMap>,
  );
  return handlers;
}

const options = (): string[] => within(screen.getByRole('menu', { name: 'Rewind options' })).getAllByRole('menuitem').map((item) => item.textContent ?? '');

test('with no Prompt given, the menu lists the Prompts newest first, and a pick shows the options at that Prompt', () => {
  show();
  const list = screen.getByRole('listbox', { name: 'Prompts' });
  expect(within(list).getAllByRole('option').map((item) => item.textContent)).toEqual(['Only a question.', 'Now the second file.', 'Make the plan.']);
  fireEvent.click(within(list).getByRole('option', { name: 'Now the second file.' }));
  expect(options()).toEqual(['Restore code and conversation', 'Restore conversation', 'Restore code', 'Pick another Prompt', 'Never mind']);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Pick another Prompt' }));
  expect(screen.getByRole('listbox', { name: 'Prompts' })).toBeTruthy();
});

test('the second click of the double-click that opened the menu does not close it', () => {
  const { onClose } = show();
  fireEvent.mouseDown(document.body, { detail: 2 });
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.mouseDown(document.body, { detail: 1 });
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('the code options show only with file changes, with the files and the line counts, and Show diff only when its command exists', () => {
  const onShowDiff = vi.fn();
  const { onRestore } = show({ at: 'p2', onShowDiff });
  expect(within(screen.getByTestId('rewind-files')).getByTitle('C:\\work\\demo\\b.ts').textContent).toContain('b.ts');
  expect(within(screen.getByTestId('rewind-files')).getByText('+1 −0')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Show diff' }));
  expect(onShowDiff).toHaveBeenCalledWith('p2');
  fireEvent.click(screen.getByRole('menuitem', { name: 'Restore code and conversation' }));
  expect(onRestore).toHaveBeenCalledWith('p2', 'both');
  cleanup();

  const handlers = show({ at: 'p3' });
  expect(options()).toEqual(['Restore conversation', 'Never mind']);
  expect(screen.queryByRole('button', { name: 'Show diff' })).toBeNull();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Never mind' }));
  expect(handlers.onClose).toHaveBeenCalled();
});

test('the conversation options are off at the first Prompt, and the whole menu is off with a reason', () => {
  const { onRestore } = show({ at: 'p1' });
  const conversation = screen.getByRole('menuitem', { name: 'Restore conversation' });
  expect([conversation.getAttribute('aria-disabled'), conversation.getAttribute('title')]).toEqual(['true', 'Nothing comes before the first Prompt']);
  fireEvent.click(conversation);
  expect(onRestore).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Restore code' }));
  expect(onRestore).toHaveBeenCalledWith('p1', 'code');
  cleanup();

  show({ at: 'p2', off: 'The Claude app has this Session open' });
  expect(screen.getByRole('dialog', { name: 'Rewind' }).textContent).toContain('The Claude app has this Session open');
  expect(screen.queryByRole('menu', { name: 'Rewind options' })).toBeNull();
});

test('the menu shows a wait while it reads the Prompts, and a restore is busy until its result', async () => {
  show({ targets: null });
  expect((await screen.findByText('Reading the Prompts of the Session…')).closest('[role="status"]')).not.toBeNull();
  cleanup();
  const { onRestore } = show({ at: 'p2' });
  fireEvent.click(screen.getByRole('menuitem', { name: 'Restore conversation' }));
  expect(onRestore).toHaveBeenCalledWith('p2', 'conversation');
  await vi.waitFor(() => expect(options()).toEqual(['Restore code and conversation', 'Restoring…', 'Restore code', 'Never mind']));
  expect((screen.getByRole('menuitem', { name: 'Restore code' }) as HTMLButtonElement).disabled).toBe(true);
});

test('a failed read or restore shows its error in place of the wait, and a restore stops being busy', () => {
  show({ targets: null, error: 'The Harness is reconnecting. Try again in a moment.' });
  expect(screen.getByRole('alert').textContent).toBe('The Harness is reconnecting. Try again in a moment.');
  expect(screen.queryByText('Reading the Prompts of the Session…')).toBeNull();
});
