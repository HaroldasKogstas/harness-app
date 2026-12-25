import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { BusyButtonProps, ImportPlan, UiApi, CheckProps } from '@harness/extension-api';
import { ImportPage } from './import-ui.tsx';
import type { shared } from './shared.ts';
import definition from './ui.tsx';

afterEach(cleanup);

const fakeCheck = (type: 'checkbox' | 'radio') =>
  function FakeCheck({ checked, onChange, label, name, children }: CheckProps) {
    return (
      <label>
        <input type={type} name={name} aria-label={label} checked={checked} onChange={(event) => onChange(event.target.checked)} />
        {children}
      </label>
    );
  };

const controls = { Checkbox: fakeCheck('checkbox') };

const plan = (fields: Partial<ImportPlan> = {}): ImportPlan => ({ kind: 'bundle', sessionId: 's-1', name: 'Motor talk', origin: 'cli', device: 'OLD-PC', link: null, engineVersion: '2.1.316', cwd: 'C:\\gone\\motor', size: 10, file: 'C:\\in\\talk.zip', folder: null, taken: false, ...fields });

const parts = {
  Wait: ({ text }: { text: string }) => <p role="status">{text}</p>,
  BusyButton: ({ type = 'button', busy, busyText, children, onClick, disabled, className }: BusyButtonProps) => (
    <button type={type} className={className} disabled={disabled === true || busy === true} onClick={(event) => void onClick?.(event)}>
      {busy === true ? busyText : children}
    </button>
  ),
};

function fakeApi(found: ImportPlan, call = vi.fn(async (action: string) => (action === 'inspect' ? found : { sessionId: 'new-id' }))) {
  return { ...parts, call, openSession: vi.fn(), pickFolder: vi.fn(async () => 'D:\\picked'), usePhone: () => false, canCall: () => true, openDialog: vi.fn(async () => 'C:\\in\\talk.zip'), openPage: vi.fn(), name: 'export-import', ...controls } as unknown as UiApi<typeof shared> & { call: typeof call };
}

test('the target folder shows first: a folder that is not here asks for a pick, and Import writes to the picked folder and opens the Session', async () => {
  const api = fakeApi(plan());
  render(<ImportPage api={api} file="C:\in\talk.zip" onFile={() => {}} />);
  await screen.findByText(/The folder where it ran is not on this PC: C:\\gone\\motor/);
  const importButton = screen.getByRole('button', { name: 'Import' }) as HTMLButtonElement;
  expect(importButton.disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Pick folder' }));
  await vi.waitFor(() => expect((screen.getByRole('textbox', { name: 'Target folder' }) as HTMLInputElement).value).toBe('D:\\picked'));
  fireEvent.click(importButton);
  await vi.waitFor(() => expect(api.openSession).toHaveBeenCalledWith('new-id'));
  expect(api.call).toHaveBeenCalledWith('run', { file: 'C:\\in\\talk.zip', folder: 'D:\\picked', copy: false });
});

test('an ID that is already here offers to open that Session or to import a copy', async () => {
  const api = fakeApi(plan({ taken: true, folder: 'C:\\work\\motor' }));
  render(<ImportPage api={api} file="C:\in\talk.zip" onFile={() => {}} />);
  await screen.findByText('This Session is already on this PC.');
  expect((screen.getByRole('textbox', { name: 'Target folder' }) as HTMLInputElement).value).toBe('C:\\work\\motor');
  expect((screen.getByRole('button', { name: 'Import' }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Open the existing Session' }));
  expect(api.openSession).toHaveBeenCalledWith('s-1');
  fireEvent.click(screen.getByRole('checkbox', { name: 'Import a copy with a new ID' }));
  fireEvent.click(screen.getByRole('button', { name: 'Import' }));
  await vi.waitFor(() => expect(api.call).toHaveBeenCalledWith('run', { file: 'C:\\in\\talk.zip', folder: 'C:\\work\\motor', copy: true }));
});

test('Import Session is a New Session page action that opens the open dialog, and it takes a dropped bundle or transcript', async () => {
  const api = fakeApi(plan());
  const half = definition.setup(api);
  const action = half.newSessionActions?.[0];
  expect(action?.title).toBe('Import Session');
  expect(action?.drop?.extensions).toEqual(['.zip', '.jsonl']);
  action?.run();
  await vi.waitFor(() => expect(api.openPage).toHaveBeenCalledWith('export-import.import', { state: { file: 'C:\\in\\talk.zip' } }));
  expect(api.openDialog).toHaveBeenCalledWith({ filters: [{ name: 'Session bundle or transcript', extensions: ['zip', 'jsonl'] }] });
});

test('the page shows a wait while it reads the file, and Import is busy while the import runs', async () => {
  let inspected: (found: ImportPlan) => void = () => {};
  let imported: (result: { sessionId: string }) => void = () => {};
  const api = fakeApi(plan(), vi.fn((action: string) => (action === 'inspect' ? new Promise((resolve) => (inspected = resolve)) : new Promise((resolve) => (imported = resolve)))) as never);
  render(<ImportPage api={api} file="C:\in\talk.zip" onFile={() => {}} />);
  expect(screen.getByRole('status').textContent).toBe('Reading the file…');
  await act(async () => inspected(plan({ folder: 'D:\\work' })));
  expect(screen.queryByRole('status')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Import' }));
  expect((screen.getByRole('button', { name: 'Importing…' }) as HTMLButtonElement).disabled).toBe(true);
  await act(async () => imported({ sessionId: 'new-id' }));
  expect(screen.getByRole('button', { name: 'Import' })).toBeTruthy();
});

test('with no file the page offers one, and a file that you choose goes to the page', async () => {
  const api = fakeApi(plan());
  const onFile = vi.fn();
  render(<ImportPage api={api} file={null} onFile={onFile} />);
  fireEvent.click(screen.getByRole('button', { name: 'Choose a file…' }));
  await vi.waitFor(() => expect(onFile).toHaveBeenCalledWith('C:\\in\\talk.zip'));
});

test('a window that cannot use the files of the PC has no Import page, no Import action, and no Export entries', () => {
  const half = definition.setup({ ...fakeApi(plan()), canCall: () => false } as unknown as UiApi<typeof shared>);
  expect([half.pages, half.newSessionActions, half.commands?.filter((command) => command.sessionMenu === true)]).toEqual([[], [], []]);
});
