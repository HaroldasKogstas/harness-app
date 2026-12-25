import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { keyMap } from '@harness/protocol/keys';
import type { TerminalView } from '@harness/protocol/terminals';
import { KeyMap, useKeyPart } from './keys.tsx';
import { programOf, TerminalPane, terminalStartMs, type TerminalPaneProps } from './TerminalPane.tsx';
import { createTerminalOutputs } from './terminalOutputs.ts';
import type { XtermProps } from './XtermView.tsx';

afterEach(cleanup);

function FakeView({ id, shown, handlers }: XtermProps) {
  const part = useKeyPart('Terminal', handlers);
  return <textarea ref={part} aria-label={`Screen ${id}`} hidden={!shown} readOnly />;
}

const terminal = (id: string, name: string, code: number | null = null): TerminalView => ({ id, sessionId: 's1', shell: 'powershell', folder: 'C:\\work', name, code, asleep: false });

function renderPane(terminals: TerminalView[], extra: Partial<TerminalPaneProps> = {}, windowHandlers = {}) {
  const props: TerminalPaneProps = {
    terminals,
    height: null,
    fill: false,
    outputs: createTerminalOutputs(),
    focus: 0,
    onNew: vi.fn(),
    onClose: vi.fn(),
    onInput: vi.fn(),
    onResize: vi.fn(),
    onTitle: vi.fn(),
    onWake: vi.fn(),
    onAddToPrompt: vi.fn(),
    onHeight: vi.fn(),
    onFill: vi.fn(),
    onHide: vi.fn(),
    View: FakeView,
    ...extra,
  };
  const view = render(
    <KeyMap rows={keyMap} runCommand={() => {}} handlers={windowHandlers}>
      <TerminalPane {...props} />
    </KeyMap>,
  );
  const again = (next: TerminalView[]) =>
    view.rerender(
      <KeyMap rows={keyMap} runCommand={() => {}} handlers={windowHandlers}>
        <TerminalPane {...props} terminals={next} />
      </KeyMap>,
    );
  return { props, again };
}

test('the strip shows the name of each Terminal, a click shows it, a new Terminal shows at once, and × closes one', () => {
  const { props, again } = renderPane([terminal('t1', 'Windows PowerShell'), terminal('t2', 'npm run dev')]);

  expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Windows PowerShell', 'npm run dev']);
  expect(screen.getByRole('tab', { selected: true }).textContent).toBe('npm run dev');
  fireEvent.click(screen.getByRole('tab', { name: 'Windows PowerShell' }));
  expect(screen.getByLabelText('Screen t1').hidden).toBe(false);
  expect(screen.getByLabelText('Screen t2').hidden).toBe(true);

  again([terminal('t1', 'Windows PowerShell'), terminal('t2', 'npm run dev'), terminal('t3', 'Git Bash')]);
  expect(screen.getByRole('tab', { selected: true }).textContent).toBe('Git Bash');

  fireEvent.click(screen.getByRole('button', { name: 'Close npm run dev' }));
  expect(props.onClose).toHaveBeenCalledWith('t2');
});

test('+ starts the default shell, and its menu offers Windows PowerShell, Git Bash, and Command Prompt', () => {
  const { props } = renderPane([]);

  fireEvent.click(screen.getByRole('button', { name: 'New Terminal' }));
  fireEvent.click(screen.getByRole('button', { name: 'New Terminal with a shell' }));
  expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Windows PowerShell', 'Git Bash', 'Command Prompt']);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Git Bash' }));

  expect(props.onNew).toHaveBeenNthCalledWith(1);
  expect(props.onNew).toHaveBeenNthCalledWith(2, 'git-bash');
});

test('the shell menu takes the focus, Down moves it, Esc and a click outside close the menu, and its button closes it too', () => {
  renderPane([]);
  const button = screen.getByRole('button', { name: 'New Terminal with a shell' });
  fireEvent.click(button);
  expect(document.activeElement?.textContent).toBe('Windows PowerShell');
  fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowDown', code: 'ArrowDown' });
  expect(document.activeElement?.textContent).toBe('Git Bash');
  fireEvent.keyDown(document.activeElement as Element, { key: 'Escape', code: 'Escape' });
  expect(screen.queryByRole('menu')).toBeNull();
  fireEvent.click(button);
  fireEvent.mouseDown(screen.getByRole('button', { name: 'New Terminal' }));
  expect(screen.queryByRole('menu')).toBeNull();
  fireEvent.click(button);
  fireEvent.mouseDown(button);
  fireEvent.click(button);
  expect(screen.queryByRole('menu')).toBeNull();
});

test('in a Terminal, Ctrl+F4 closes it, Ctrl+` hides the pane, Ctrl+Tab keeps its window action, and Ctrl+W goes to the program', () => {
  const tabNext = vi.fn(() => true);
  const tabClose = vi.fn(() => true);
  const { props } = renderPane([terminal('t1', 'Windows PowerShell')], {}, { 'tab.next': tabNext, 'tab.close': tabClose });
  const screenOf = screen.getByLabelText('Screen t1');

  fireEvent.keyDown(screenOf, { code: 'F4', ctrlKey: true });
  fireEvent.keyDown(screenOf, { code: 'Backquote', ctrlKey: true });
  fireEvent.keyDown(screenOf, { code: 'Tab', ctrlKey: true });
  const toProgram = fireEvent.keyDown(screenOf, { code: 'KeyW', ctrlKey: true });

  expect(props.onClose).toHaveBeenCalledWith('t1');
  expect(props.onHide).toHaveBeenCalledTimes(1);
  expect(tabNext).toHaveBeenCalledTimes(1);
  expect(tabClose).not.toHaveBeenCalled();
  expect(toProgram).toBe(true);
});

test('a Terminal whose program ended with another code than 0 shows the code, and "Start again" starts the same shell in its place and waits only until the new Terminal comes', async () => {
  const { props, again } = renderPane([{ ...terminal('t1', 'cmd', 3), shell: 'cmd' }]);

  expect(screen.getByRole('status').textContent).toBe('The program ended with code 3.');
  fireEvent.click(screen.getByRole('button', { name: 'Start again' }));
  expect(props.onNew).toHaveBeenCalledWith('cmd');
  expect(props.onClose).toHaveBeenCalledWith('t1');
  expect(await screen.findByText('Starting the Terminal…')).toBeTruthy();
  again([terminal('t2', 'cmd')]);
  expect(screen.queryByText('Starting the Terminal…')).toBeNull();
});

test('the fill button and the drag of the top edge set the shared fill state and height', () => {
  const { props } = renderPane([terminal('t1', 'Windows PowerShell')], { height: 300 });
  const edge = screen.getByRole('separator', { name: 'Terminal pane height' });
  edge.setPointerCapture = () => {};

  fireEvent.pointerDown(edge, { clientY: 500, pointerId: 1 });
  fireEvent.pointerMove(edge, { clientY: 420, pointerId: 1 });
  fireEvent.pointerUp(edge, { clientY: 420, pointerId: 1 });
  fireEvent.click(screen.getByRole('button', { name: 'Fill the chat column' }));

  expect(props.onHeight).toHaveBeenCalledWith(380);
  expect(props.onFill).toHaveBeenCalledWith(true);
});

test('a drag of the top edge stops at the smallest height, and a double-click sets the default height again', () => {
  const { props } = renderPane([terminal('t1', 'Windows PowerShell')], { height: 300 });
  const edge = screen.getByRole('separator', { name: 'Terminal pane height' });

  fireEvent.pointerDown(edge, { clientY: 500, pointerId: 1 });
  fireEvent.pointerMove(edge, { clientY: 900, pointerId: 1 });
  fireEvent.pointerUp(edge, { clientY: 900, pointerId: 1 });
  fireEvent.doubleClick(edge);

  expect(vi.mocked(props.onHeight).mock.calls).toEqual([[120], [null]]);
});

test('the pane shows a wait while its first Terminal starts, and while a new Terminal starts until its tab comes', async () => {
  const { again } = renderPane([]);
  expect(await screen.findByText('Starting the Terminal…')).toBeTruthy();
  again([terminal('t1', 'PowerShell')]);
  expect(screen.queryByText('Starting the Terminal…')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'New Terminal' }));
  expect(await screen.findByText('Starting the Terminal…')).toBeTruthy();
  again([terminal('t1', 'PowerShell'), terminal('t2', 'PowerShell')]);
  expect(screen.queryByText('Starting the Terminal…')).toBeNull();
});

test('a Terminal that does not start ends the wait after the time limit and tells to try again', () => {
  vi.useFakeTimers();
  try {
    renderPane([]);
    act(() => vi.advanceTimersByTime(terminalStartMs));
    expect(screen.queryByText('Starting the Terminal…')).toBeNull();
    expect(screen.getByRole('alert').textContent).toBe('The Terminal did not start. Click + to try again.');
    fireEvent.click(screen.getByRole('button', { name: 'New Terminal' }));
    expect(screen.queryByRole('alert')).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

test('a show request selects its Terminal, and a Terminal with a sign-in link shows "Open the sign-in page", which opens the link', () => {
  const open = vi.spyOn(window, 'open').mockReturnValue(null);
  const signIn = { ...terminal('t1', 'Sign in'), shell: 'cli' as const, link: 'https://claude.example.test/oauth/authorize?state=s1' };
  renderPane([signIn, terminal('t2', 'Windows PowerShell')]);
  expect(screen.getByRole('tab', { selected: true }).textContent).toBe('Windows PowerShell');
  expect(screen.queryByRole('button', { name: 'Open the sign-in page' })).toBeNull();
  cleanup();

  renderPane([signIn, terminal('t2', 'Windows PowerShell')], { show: { id: 't1', n: 1 } });
  expect(screen.getByRole('tab', { selected: true }).textContent).toBe('Sign in');
  fireEvent.click(screen.getByRole('button', { name: 'Open the sign-in page' }));

  expect(open).toHaveBeenCalledWith('https://claude.example.test/oauth/authorize?state=s1', '_blank');
  open.mockRestore();
});

test('a new Terminal is the shown one in the first render that lists it, so no frame shows the old Terminal with two tabs and typed keys go to the new Terminal', () => {
  const renders: string[] = [];
  function RecordingView(props: XtermProps) {
    renders.push(`${props.id}:${props.shown ? 'shown' : 'hidden'}`);
    return <FakeView {...props} />;
  }
  const { again } = renderPane([terminal('t1', 'Windows PowerShell')], { View: RecordingView });
  renders.length = 0;

  again([terminal('t1', 'Windows PowerShell'), terminal('t2', 'Windows PowerShell')]);

  expect(renders[0]).toBe('t1:hidden');
  expect(renders.filter((entry) => entry.startsWith('t2'))[0]).toBe('t2:shown');
  expect(renders).not.toContain('t1:shown');
});

test('the name of a Terminal is short: the program, the command that it runs, or the folder of a Git Bash, and a second one with the same name gets a number', () => {
  const names: Array<[string, string]> = [
    ['C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', 'powershell'],
    ['C:\\WINDOWS\\System32\\cmd.exe - ping  localhost -t', 'cmd · ping localhost -t'],
    ['MINGW64:/c/work/demo-game', 'bash · demo-game'],
    ['MINGW64:/', 'bash · /'],
    ['npm run dev', 'npm run dev'],
  ];
  for (const [title, name] of names) expect(programOf(title)).toBe(name);

  renderPane([terminal('t1', 'MINGW64:/c/work/demo-game'), terminal('t2', 'MINGW64:/c/work/demo-game')]);
  expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['bash · demo-game', 'bash · demo-game 2']);
});

test('the keyboard goes back to the Terminal after a click on Fill or on × of another Terminal, and a double-click on + starts one Terminal', () => {
  const focus: number[] = [];
  function RecordingView(props: XtermProps) {
    if (props.shown) focus.push(props.focus);
    return <FakeView {...props} />;
  }
  const { props } = renderPane([terminal('t1', 'Windows PowerShell'), terminal('t2', 'Git Bash')], { View: RecordingView });
  const first = focus.at(-1) ?? 0;

  fireEvent.click(screen.getByRole('button', { name: 'Fill the chat column' }));
  expect(focus.at(-1)).toBe(first + 1);
  fireEvent.click(screen.getByRole('button', { name: 'Close Windows PowerShell' }));
  expect(focus.at(-1)).toBe(first + 2);

  const plus = screen.getByRole('button', { name: 'New Terminal' });
  fireEvent.click(plus, { detail: 1 });
  fireEvent.click(plus, { detail: 2 });
  expect(props.onNew).toHaveBeenCalledTimes(1);
});
