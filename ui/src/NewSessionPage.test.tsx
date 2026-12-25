import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { keyMap } from '@harness/protocol/keys';
import { KeyMap } from './keys.tsx';
import { NewSessionActions, NewSessionPage } from './NewSessionPage.tsx';
import { PromptBox } from './PromptBox.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test('a Prompt that waits for its new Session shows in place of the form, and the form comes back with what you set when the Prompt does not go out', () => {
  const page = (sent?: string) => <NewSessionPage options={<input aria-label="Name" defaultValue="" />} sent={sent === undefined ? undefined : <p>{sent}</p>} />;
  const { rerender } = render(page());
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Clock' } });

  rerender(page('Fix the build'));
  expect(screen.getByText('Fix the build')).toBeDefined();
  expect(screen.getByTestId('new-session-page').hidden).toBe(true);
  rerender(page());
  expect(screen.getByTestId('new-session-page').hidden).toBe(false);
  expect(screen.getByLabelText<HTMLInputElement>('Name').value).toBe('Clock');
});

test('the New Session form shows the actions of the Extensions, off for another PC, and a dropped file goes to the action that takes its extension, with its path from the window shell', () => {
  const run = vi.fn();
  const dropped = vi.fn();
  vi.stubGlobal('harness', { pathOf: (file: File) => `C:/in/${file.name}` });
  const actions = [{ id: 'export-import.import', title: 'Import Session', run, drop: { extensions: ['.zip', '.jsonl'], run: dropped } }];
  const { rerender } = render(<NewSessionPage actions={actions} options={<NewSessionActions actions={actions} off="This works on desk-pc only" />} />);
  expect([screen.getByRole<HTMLButtonElement>('button', { name: 'Import Session' }).disabled, screen.getByRole('button', { name: 'Import Session' }).title]).toEqual([true, 'This works on desk-pc only']);
  rerender(<NewSessionPage actions={actions} options={<NewSessionActions actions={actions} />} />);
  fireEvent.click(screen.getByRole('button', { name: 'Import Session' }));
  expect(run).toHaveBeenCalled();
  const page = screen.getByTestId('new-session').parentElement as HTMLElement;
  fireEvent.drop(page, { dataTransfer: { files: [new File(['x'], 'notes.txt')], types: ['Files'] } });
  expect(dropped).not.toHaveBeenCalled();
  fireEvent.drop(page, { dataTransfer: { files: [new File(['x'], 'talk.ZIP')], types: ['Files'] } });
  expect(dropped).toHaveBeenCalledWith('C:/in/talk.ZIP');
});

test('a file that you drop beside the Prompt box of the New Session page goes into the Draft, and a bundle that you drop on the box goes there too and imports nothing', async () => {
  const imported = vi.fn();
  vi.stubGlobal('harness', { pathOf: (file: File) => `C:/in/${file.name}` });
  const onAttach = vi.fn(async (files: File[]) => files.map((file) => ({ kind: 'file' as const, text: '' as const, path: `C:/copies/${file.name}`, name: file.name, mime: file.type, size: file.size })));
  const actions = [{ id: 'export-import.import', title: 'Import Session', run: vi.fn(), drop: { extensions: ['.zip', '.jsonl'], run: imported } }];
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <NewSessionPage actions={actions} box={<PromptBox draft={{ parts: [], cursor: 0 }} onSend={vi.fn()} onSave={vi.fn()} onAttach={onAttach} />} />
    </KeyMap>,
  );
  const drop = async (on: HTMLElement, name: string): Promise<void> => {
    await act(async () => void fireEvent.drop(on, { dataTransfer: { types: ['Files'], files: [new File(['x'], name)] } }));
  };

  fireEvent.dragOver(screen.getByTestId('summary-area'), { dataTransfer: { types: ['Files'], files: [] } });
  expect(screen.getByTestId('drop-hint')).toBeDefined();
  await drop(screen.getByTestId('summary-area'), 'notes.txt');
  expect(screen.queryByTestId('drop-hint')).toBeNull();
  await drop(screen.getByRole('textbox', { name: 'Prompt' }), 'logs.zip');
  expect(onAttach.mock.calls.map(([files]) => files.map((file) => file.name))).toEqual([['notes.txt'], ['logs.zip']]);
  expect(imported).not.toHaveBeenCalled();
});
