import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { keyMap } from '@harness/protocol/keys';
import type { TerminalView } from '@harness/protocol/terminals';
import { KeyMap, useKeyPart } from './keys.tsx';
import { createTerminalOutputs } from './terminalOutputs.ts';
import { CloseTerminalTab, CommandBox, shellStartMs, TerminalTab, type TerminalTabProps } from './TerminalTab.tsx';
import type { XtermProps } from './XtermView.tsx';

afterEach(cleanup);

function FakeView({ id, handlers }: XtermProps) {
  const part = useKeyPart('Terminal', handlers);
  return <textarea ref={part} aria-label={`Screen ${id}`} readOnly />;
}

const view = (extra: Partial<TerminalView> = {}): TerminalView => ({ id: 't1', sessionId: 'run:1', shell: 'powershell', folder: 'C:\\work\\motor', name: 'Windows PowerShell', code: null, asleep: false, ...extra });

function renderTab(extra: Partial<TerminalTabProps>, windowHandlers = {}) {
  const props: TerminalTabProps = { terminal: view({ line: 'worktree-01' }), command: 'worktree-01', outputs: createTerminalOutputs(), focus: 0, onOpen: vi.fn(), onRunAgain: vi.fn(), onClose: vi.fn(), onNewTab: vi.fn(), onInput: vi.fn(), onResize: vi.fn(), onWake: vi.fn(), View: FakeView, ...extra };
  render(
    <KeyMap rows={keyMap} runCommand={() => {}} handlers={windowHandlers}>
      <TerminalTab {...props} />
    </KeyMap>,
  );
  return props;
}

test('the command box runs its line on Enter and with Run, is busy until its Terminal Tab opens, and a recent command chip runs or goes away', () => {
  const onRun = vi.fn();
  const onRemove = vi.fn();
  const onCommand = vi.fn();
  render(<CommandBox command="echo hi" shell="powershell" recent={['worktree-01', 'npm test']} onCommand={onCommand} onRun={onRun} onRemove={onRemove} />);
  const box = screen.getByRole('textbox', { name: 'Command line' });
  expect(box.getAttribute('placeholder')).toBe('A command line. Leave it empty for a plain shell.');
  expect(screen.getByTestId('command-shell').textContent).toBe('Windows PowerShell');
  fireEvent.change(box, { target: { value: 'echo there' } });
  expect(onCommand).toHaveBeenLastCalledWith('echo there');
  fireEvent.keyDown(box, { key: 'Enter' });
  expect((screen.getByRole('button', { name: 'Starting…' }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'worktree-01' }));
  cleanup();
  const again = (): void => void render(<CommandBox command="echo hi" shell="powershell" recent={['worktree-01', 'npm test']} onCommand={onCommand} onRun={onRun} onRemove={onRemove} />);
  again();
  fireEvent.click(screen.getByRole('button', { name: 'Run' }));
  cleanup();
  again();
  fireEvent.click(screen.getByRole('button', { name: 'worktree-01' }));
  fireEvent.click(screen.getByRole('button', { name: 'Remove npm test' }));
  expect(onRun.mock.calls).toEqual([['echo hi'], ['echo hi'], ['worktree-01']]);
  expect(onRemove).toHaveBeenCalledWith('npm test');
});

test('a Terminal Tab shows its Terminal; Run again shows only when the shell did not get the command line, or when the program ended', () => {
  const first = renderTab({});
  expect(screen.getByRole('textbox', { name: 'Screen t1' })).toBeTruthy();
  expect(screen.queryByTestId('run-again')).toBeNull();
  expect(first.onOpen).not.toHaveBeenCalled();
  cleanup();

  const restarted = renderTab({ terminal: view({ asleep: true }) });
  expect(screen.getByTestId('run-again').textContent).toContain('worktree-01');
  fireEvent.click(screen.getByRole('button', { name: 'Run again' }));
  expect(restarted.onRunAgain).toHaveBeenCalled();
  cleanup();

  renderTab({ terminal: view({ line: 'worktree-01', code: 1 }) });
  expect(screen.getByTestId('run-again').textContent).toContain('The program ended with code 1.');
  cleanup();

  renderTab({ terminal: view(), command: '' });
  expect(screen.queryByTestId('run-again')).toBeNull();
  cleanup();

  const reopened = renderTab({ terminal: undefined });
  expect(reopened.onOpen).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: 'Run again' })).toBeTruthy();
});

test('in a Terminal Tab, Ctrl+F4 closes the Tab, Ctrl+Shift+T opens a new Tab, Ctrl+Tab keeps its window action, and Ctrl+W goes to the program', () => {
  const windowNext = vi.fn();
  const windowClose = vi.fn();
  const props = renderTab({}, { 'tab.next': windowNext, 'tab.close': windowClose });
  const screenBox = screen.getByRole('textbox', { name: 'Screen t1' });
  fireEvent.keyDown(screenBox, { code: 'F4', ctrlKey: true });
  fireEvent.keyDown(screenBox, { code: 'KeyT', ctrlKey: true, shiftKey: true });
  fireEvent.keyDown(screenBox, { code: 'Tab', ctrlKey: true });
  fireEvent.keyDown(screenBox, { code: 'KeyW', ctrlKey: true });
  expect([vi.mocked(props.onClose), vi.mocked(props.onNewTab), windowNext].map((handler) => handler.mock.calls.length)).toEqual([1, 1, 1]);
  expect(windowClose).not.toHaveBeenCalled();
});

test('the close question closes the Tab or cancels', () => {
  const onClose = vi.fn();
  const onCancel = vi.fn();
  render(<CloseTerminalTab onClose={onClose} onCancel={onCancel} />);
  expect(screen.getByRole('dialog', { name: 'Close the Terminal Tab' }).textContent).toContain('Programs with their own window keep running.');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  fireEvent.click(screen.getByRole('button', { name: 'Close the Tab' }));
  expect([onCancel.mock.calls.length, onClose.mock.calls.length]).toEqual([1, 1]);
});

test('with an old Session host, the Terminal Tab and the close question say that the programs that it starts end with it', () => {
  renderTab({ windowsEnd: true });
  expect(screen.getByTestId('windows-end').textContent).toBe('Programs that this Terminal starts end with it until the next Full restart of the Harness.');
  cleanup();
  render(<CloseTerminalTab windowsEnd onClose={() => {}} onCancel={() => {}} />);
  expect(screen.getByRole('dialog', { name: 'Close the Terminal Tab' }).textContent).toContain('end the shell and all programs that it started?');
});

test('a Terminal Tab waits for its shell, and a shell or a Run that does not start ends the wait after the time limit and says so', async () => {
  vi.useFakeTimers();
  try {
    renderTab({ terminal: undefined });
    act(() => vi.advanceTimersByTime(400));
    expect(screen.getByText('Starting the shell and the command…')).toBeTruthy();
    act(() => vi.advanceTimersByTime(shellStartMs));
    expect(screen.queryByText('Starting the shell and the command…')).toBeNull();
    expect(screen.getByRole('alert').textContent).toBe('The shell did not start. Click Run again to try again.');
    expect(screen.getByRole('button', { name: 'Run again' })).toBeTruthy();
    cleanup();
    render(<CommandBox command="npm test" shell="powershell" recent={[]} onCommand={vi.fn()} onRun={vi.fn()} onRemove={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    act(() => vi.advanceTimersByTime(shellStartMs));
    expect(screen.getByRole('alert').textContent).toBe('The Terminal Tab did not open. Try again.');
    expect((screen.getByRole('button', { name: 'Run' }) as HTMLButtonElement).disabled).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});
