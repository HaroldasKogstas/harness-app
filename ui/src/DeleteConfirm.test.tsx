import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { keyMap } from '@harness/protocol/keys';
import { KeyMap } from './keys.tsx';
import { DeleteConfirm } from './DeleteConfirm.tsx';

afterEach(cleanup);

test('the confirm shows the count, the size, the list, and each warning, and a plan with nothing to take turns Delete off', async () => {
  const onConfirm = vi.fn();
  const plan = {
    count: 1,
    size: 2048,
    sessions: [
      { sessionId: 's1', name: 'Tune the motor', refused: null, warnings: ['Stays in the list of the Claude app.', 'The Forks stay: they get their own copy of the files first.'], files: [{ path: 'a', size: 2048 }], size: 2048 },
      { sessionId: 's2', name: 'Busy one', refused: 'The Session is busy', warnings: [], files: [], size: 0 },
    ],
  };
  const { rerender } = render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <DeleteConfirm plan={plan} onConfirm={onConfirm} onClose={() => {}} />
    </KeyMap>,
  );
  expect(screen.getByRole('heading').textContent).toBe('Delete 1 Session?');
  expect(screen.getByRole('dialog').textContent).toContain('The files (2.0 KB) go to the Recycle Bin.');
  const rows = screen.getAllByTestId('delete-row').map((row) => row.textContent);
  expect(rows[0]).toContain('Left out: The Session is busy');
  expect(rows[1]).toContain('Stays in the list of the Claude app.');
  expect(rows[1]).toContain('The Forks stay');
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
  expect(onConfirm).toHaveBeenCalledTimes(1);
  expect(((await screen.findByRole('button', { name: 'Moving…' })) as HTMLButtonElement).disabled).toBe(true);
  rerender(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <DeleteConfirm key="empty" plan={{ ...plan, count: 0, size: 0 }} onConfirm={onConfirm} onClose={() => {}} />
    </KeyMap>,
  );
  expect((screen.getByRole('button', { name: 'Delete' }) as HTMLButtonElement).disabled).toBe(true);
});

test('the confirm takes the focus, keeps Tab inside, Esc closes it, the window keys do nothing behind it, and a double click on Delete sends one Delete', () => {
  const onConfirm = vi.fn();
  const onClose = vi.fn();
  const closeTab = vi.fn();
  const plan = { count: 1, size: 10, sessions: [{ sessionId: 's1', name: 'One', refused: null, warnings: [], files: [{ path: 'a', size: 10 }], size: 10 }] };
  render(
    <KeyMap rows={keyMap} runCommand={() => {}} handlers={{ 'tab.close': closeTab }}>
      <DeleteConfirm plan={plan} onConfirm={onConfirm} onClose={onClose} />
    </KeyMap>,
  );
  const cancel = screen.getByRole('button', { name: 'Cancel' });
  const remove = screen.getByRole('button', { name: 'Delete' });
  expect(document.activeElement).toBe(cancel);
  remove.focus();
  fireEvent.keyDown(remove, { key: 'Tab', code: 'Tab' });
  expect(document.activeElement).toBe(cancel);
  fireEvent.keyDown(cancel, { key: 'Tab', code: 'Tab', shiftKey: true });
  expect(document.activeElement).toBe(remove);
  fireEvent.keyDown(remove, { key: 'w', code: 'KeyW', ctrlKey: true });
  fireEvent.keyDown(document.body, { key: 'w', code: 'KeyW', ctrlKey: true });
  expect(closeTab).not.toHaveBeenCalled();
  fireEvent.click(remove);
  fireEvent.click(remove);
  expect(onConfirm).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(cancel, { key: 'Escape', code: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('the confirm of many Sessions has its title and its height before the plan is there, and what concerns all of them stands above the list', () => {
  const session = (at: number) => ({ sessionId: `s${at}`, name: `Session ${at}`, refused: null, warnings: ['Stays in the list of the Claude app.'], files: [], size: 1024 });
  const plan = { count: 1200, size: 4096, sessions: Array.from({ length: 1200 }, (_, at) => session(at)) };
  const confirm = (known: typeof plan | null) => (
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <DeleteConfirm plan={known} count={1200} onConfirm={() => {}} onClose={() => {}} />
    </KeyMap>
  );
  const { rerender } = render(confirm(null));
  expect(screen.getByRole('heading').textContent).toBe('Delete 1,200 Sessions?');
  expect(document.querySelectorAll('ul[aria-hidden] li')).toHaveLength(60);
  rerender(confirm(plan));
  expect(screen.getByRole('heading').textContent).toBe('Delete 1,200 Sessions?');
  const text = screen.getByRole('dialog').textContent ?? '';
  expect(text.indexOf('The files (4.0 KB) go to the Recycle Bin.')).toBeLessThan(text.indexOf('Session 0'));
  expect(text.indexOf('1200 Sessions: Stays in the list of the Claude app.')).toBeLessThan(text.indexOf('Session 0'));
});

test('the confirm shows a wait while it reads the Session files', async () => {
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <DeleteConfirm plan={null} onConfirm={() => {}} onClose={() => {}} />
    </KeyMap>,
  );
  expect((await screen.findByText('Reading the Session files…')).closest('[role="status"]')).not.toBeNull();
  expect((screen.getByRole('button', { name: 'Delete' }) as HTMLButtonElement).disabled).toBe(true);
});
