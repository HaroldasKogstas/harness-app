import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { defineUi } from '@harness/extension-api';
import { keyConflicts, keyMap, type KeyRow } from '@harness/protocol/keys';
import { loadExtensions, noSettings, type ExtensionLink, type UiExtensionEntry } from './extensions.tsx';
import { commandRows, KeyHint, KeyMap, PagePart, useKeyPart, type KeyHandlers } from './keys.tsx';
import { usePopup } from './popups.ts';

afterEach(cleanup);

const sampleRow: KeyRow = { action: 'sample.open', title: 'Open the sample page', keys: ['Ctrl+Alt+K'], context: 'Whole window', terminal: 'program', extension: 'sample' };

function PromptBox({ handlers = {} }: { handlers?: KeyHandlers }) {
  return (
    <form ref={useKeyPart('Prompt box', handlers)}>
      <textarea aria-label="Prompt" />
    </form>
  );
}

function SidebarPart({ handlers = {} }: { handlers?: KeyHandlers }) {
  return (
    <nav ref={useKeyPart('Sidebar', handlers)}>
      <button type="button">Row</button>
    </nav>
  );
}

const ctrlAltK = { code: 'KeyK', key: 'k', ctrlKey: true, altKey: true };

test('a whole-window key works wherever the focus is, and the key row of an Extension runs its command', () => {
  const runCommand = vi.fn();
  render(
    <KeyMap rows={[...keyMap, sampleRow]} runCommand={runCommand}>
      <PromptBox />
      <SidebarPart />
    </KeyMap>,
  );

  expect(fireEvent.keyDown(screen.getByRole('textbox', { name: 'Prompt' }), ctrlAltK)).toBe(false);
  expect(fireEvent.keyDown(screen.getByRole('button', { name: 'Row' }), ctrlAltK)).toBe(false);
  expect(fireEvent.keyDown(document.body, ctrlAltK)).toBe(false);
  expect(runCommand.mock.calls).toEqual([['sample.open'], ['sample.open'], ['sample.open']]);
});

test('the handlers of the window run a whole-window action wherever the focus is, also in a Terminal for a Kept key', () => {
  const zoomIn = vi.fn();
  function Terminal() {
    return <div ref={useKeyPart('Terminal')} tabIndex={0} data-testid="terminal" />;
  }
  render(
    <KeyMap rows={keyMap} runCommand={() => {}} handlers={{ 'zoom.in': zoomIn }}>
      <SidebarPart />
      <Terminal />
    </KeyMap>,
  );
  const ctrlShiftPeriod = { code: 'Period', key: '>', ctrlKey: true, shiftKey: true };

  expect(fireEvent.keyDown(document.body, ctrlShiftPeriod)).toBe(false);
  expect(fireEvent.keyDown(screen.getByRole('button', { name: 'Row' }), ctrlShiftPeriod)).toBe(false);
  expect(fireEvent.keyDown(screen.getByTestId('terminal'), ctrlShiftPeriod)).toBe(false);
  expect(fireEvent.wheel(document.body, { deltaY: -100, ctrlKey: true })).toBe(false);
  expect(zoomIn).toHaveBeenCalledTimes(4);
});

test('the dispatcher finds the context from the focus: the row of the part with the focus runs, and the Prompt box comes first', () => {
  const send = vi.fn();
  const runCommand = vi.fn();
  const openRow: KeyRow = { action: 'sample.open-row', title: 'Open the row', keys: ['Enter'], context: 'Sidebar', extension: 'sample' };
  render(
    <KeyMap rows={[...keyMap, openRow]} runCommand={runCommand}>
      <PromptBox handlers={{ 'prompt.send': send }} />
      <SidebarPart />
    </KeyMap>,
  );

  expect(fireEvent.keyDown(screen.getByRole('textbox', { name: 'Prompt' }), { code: 'Enter', key: 'Enter' })).toBe(false);
  expect(fireEvent.keyDown(screen.getByRole('button', { name: 'Row' }), { code: 'Enter', key: 'Enter' })).toBe(false);
  expect(fireEvent.keyDown(document.body, { code: 'Enter', key: 'Enter' })).toBe(true);
  expect(fireEvent.keyDown(screen.getByRole('textbox', { name: 'Prompt' }), { code: 'Enter', key: 'Enter', shiftKey: true })).toBe(true);
  expect(send).toHaveBeenCalledTimes(1);
  expect(runCommand.mock.calls).toEqual([['sample.open-row']]);
});

test('a handler that returns false lets the key go on to its default', () => {
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <PromptBox handlers={{ 'prompt.send': () => false }} />
    </KeyMap>,
  );

  expect(fireEvent.keyDown(screen.getByRole('textbox', { name: 'Prompt' }), { code: 'Enter', key: 'Enter' })).toBe(true);
});

test('Shift+F10 and the Menu key open the menu of the part that has the focus', () => {
  const sidebarMenu = vi.fn();
  const viewMenu = vi.fn();
  function SessionViewPart() {
    return (
      <main ref={useKeyPart('Session view', { menu: viewMenu })}>
        <PromptBox />
      </main>
    );
  }
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <SessionViewPart />
      <SidebarPart handlers={{ menu: sidebarMenu }} />
    </KeyMap>,
  );

  expect(fireEvent.keyDown(screen.getByRole('button', { name: 'Row' }), { code: 'F10', key: 'F10', shiftKey: true })).toBe(false);
  expect(fireEvent.keyDown(screen.getByRole('textbox', { name: 'Prompt' }), { code: 'ContextMenu', key: 'ContextMenu' })).toBe(false);
  expect(fireEvent.keyDown(document.body, { code: 'ContextMenu', key: 'ContextMenu' })).toBe(true);
  expect(sidebarMenu).toHaveBeenCalledTimes(1);
  expect(viewMenu).toHaveBeenCalledTimes(1);
});

test('in a Terminal, a Kept key keeps its whole-window action, a Terminal action runs in the Terminal, and every other key goes to the program', () => {
  const runCommand = vi.fn();
  const terminalMenu = vi.fn();
  const diffRow: KeyRow = { action: 'diff.toggle', title: 'Open or close the Diff pane', keys: ['Ctrl+Shift+D'], context: 'Whole window', terminal: 'kept', extension: 'diff' };
  function Terminal() {
    return <div ref={useKeyPart('Terminal', { 'terminal.menu': terminalMenu })} tabIndex={0} data-testid="terminal" />;
  }
  render(
    <KeyMap rows={[...keyMap, sampleRow, diffRow]} runCommand={runCommand}>
      <PromptBox handlers={{ 'prompt.send': () => {} }} />
      <Terminal />
    </KeyMap>,
  );
  const terminal = screen.getByTestId('terminal');

  expect(fireEvent.keyDown(terminal, { code: 'KeyD', key: 'D', ctrlKey: true, shiftKey: true })).toBe(false);
  expect(fireEvent.keyDown(terminal, { code: 'F10', key: 'F10', shiftKey: true })).toBe(false);
  expect(fireEvent.keyDown(terminal, ctrlAltK)).toBe(true);
  expect(fireEvent.keyDown(terminal, { code: 'KeyQ', key: 'q', ctrlKey: true })).toBe(true);
  expect(fireEvent.keyDown(terminal, { code: 'Enter', key: 'Enter' })).toBe(true);
  expect(runCommand.mock.calls).toEqual([['diff.toggle']]);
  expect(terminalMenu).toHaveBeenCalledTimes(1);
});

test('a row can name mouse buttons 4 and 5, and Ctrl with the mouse wheel', () => {
  const runCommand = vi.fn();
  const mouseRows: KeyRow[] = [
    { action: 'nav.back', title: 'Back', keys: ['Mouse4'], context: 'Whole window', terminal: 'kept', extension: 'nav' },
    { action: 'nav.forward', title: 'Forward', keys: ['Mouse5'], context: 'Whole window', terminal: 'kept', extension: 'nav' },
    { action: 'zoom.in', title: 'Zoom in', keys: ['Ctrl+WheelUp'], context: 'Whole window', terminal: 'kept', extension: 'zoom' },
  ];
  render(
    <KeyMap rows={mouseRows} runCommand={runCommand}>
      <SidebarPart />
    </KeyMap>,
  );
  const row = screen.getByRole('button', { name: 'Row' });

  expect(fireEvent.mouseUp(row, { button: 3 })).toBe(false);
  expect(fireEvent.mouseUp(row, { button: 4 })).toBe(false);
  expect(fireEvent.mouseUp(row, { button: 0 })).toBe(true);
  expect(fireEvent.wheel(row, { deltaY: -100, ctrlKey: true })).toBe(false);
  expect(fireEvent.wheel(row, { deltaY: -100 })).toBe(true);
  expect(runCommand.mock.calls).toEqual([['nav.back'], ['nav.forward'], ['zoom.in']]);
});

test('Ctrl with the wheel adds up the wheel distance: one zoom step for each 100 units, at most one step in 50 ms, and a turn of the wheel steps at once', () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    const zoomIn = vi.fn();
    const zoomOut = vi.fn();
    render(
      <KeyMap rows={keyMap} runCommand={() => {}} handlers={{ 'zoom.in': zoomIn, 'zoom.out': zoomOut }}>
        <SidebarPart />
      </KeyMap>,
    );
    const pinch = (deltaY: number): boolean => fireEvent.wheel(document.body, { deltaY, ctrlKey: true });

    expect(Array.from({ length: 9 }, () => pinch(-10))).toEqual(Array(9).fill(false));
    expect(zoomIn).not.toHaveBeenCalled();
    pinch(-10);
    expect(zoomIn).toHaveBeenCalledTimes(1);
    for (let index = 0; index < 30; index++) pinch(-10);
    expect(zoomIn).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 60);
    pinch(-10);
    expect(zoomIn).toHaveBeenCalledTimes(2);
    pinch(100);
    expect(zoomOut).toHaveBeenCalledTimes(1);
    expect(fireEvent.wheel(document.body, { deltaY: 100 })).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});

test('a key hint shows the first key of an action from the table, and nothing when the action has no row', () => {
  const { rerender } = render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <KeyHint action="menu" />
    </KeyMap>,
  );
  expect(document.querySelector('kbd')?.textContent).toBe('Shift+F10');

  rerender(
    <KeyMap rows={[]} runCommand={() => {}}>
      <KeyHint action="menu" />
    </KeyMap>,
  );
  expect(document.querySelector('kbd')).toBeNull();
});

const noLink: ExtensionLink = { call: async () => undefined, watch: () => () => {}, receive() {}, fail() {}, resync() {} };

async function rowsOf(entries: UiExtensionEntry[]): Promise<KeyRow[]> {
  const report = (problem: string): void => {
    throw new Error(problem);
  };
  const extensions = await loadExtensions(entries, { off: [], link: noLink, openPage: () => {}, openSession: () => {}, openSessionMenu: () => {}, openNewSessionPage: () => {}, fork: () => {}, notice: () => {}, settings: noSettings, openSettings: () => {}, runDialog: () => {}, showRail: () => {}, openPath: () => {}, showInExplorer: () => {}, renameSession: async () => null, attachMention: () => {}, openPathMenu: () => {}, report });
  return [...keyMap, ...commandRows(extensions.commands)];
}

test('the check sees the key rows of Extensions: a row that takes Ctrl+Q fails it', async () => {
  const command = { name: 'grab', title: 'Grab Ctrl+Q', keys: { keys: ['Ctrl+Q'], context: 'Whole window' }, run: () => {} } as const;
  const greedy: UiExtensionEntry = { name: 'greedy', load: async () => ({ default: defineUi({}, () => ({ commands: [command] })) }) };

  expect(keyConflicts(await rowsOf([greedy]))).toEqual(['Ctrl+Q is in two rows of Whole window: palette and greedy.grab']);
});

test('the core rows and the key rows of each built-in Extension pass the check', async () => {
  const builtIn = Object.entries(import.meta.glob('../../extensions/*/ui.tsx')).map(([file, load]) => ({ name: file.split('/').at(-2) ?? file, load }));

  expect(keyConflicts(await rowsOf(builtIn))).toEqual([]);
});

test('the dispatcher skips an Extension row whose when gives false, so the key goes on to the next row or to the field', () => {
  const runCommand = vi.fn();
  let applies = false;
  const rows = commandRows([{ name: 'git.find', title: 'Search', extension: 'git', keys: { keys: ['Ctrl+F'], context: 'Git page' }, when: () => applies }]);
  const pageSearch = vi.fn();
  function GitPage() {
    return (
      <div ref={useKeyPart('Pages', { 'page.search': pageSearch })}>
        <div ref={useKeyPart('Git page')}>
          <input aria-label="Filter" />
        </div>
      </div>
    );
  }
  render(
    <KeyMap rows={[...keyMap, ...rows]} runCommand={runCommand}>
      <GitPage />
    </KeyMap>,
  );

  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Filter' }), { code: 'KeyF', key: 'f', ctrlKey: true });
  expect(runCommand).not.toHaveBeenCalled();
  expect(pageSearch).toHaveBeenCalledTimes(1);

  applies = true;
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Filter' }), { code: 'KeyF', key: 'f', ctrlKey: true });
  expect(runCommand.mock.calls).toEqual([['git.find']]);
  expect(pageSearch).toHaveBeenCalledTimes(1);
});

test('an Extension key row of the Terminal context runs its command in a Terminal, and the key does not go to the program', () => {
  const runCommand = vi.fn();
  function Terminal() {
    return <div ref={useKeyPart('Terminal')} tabIndex={0} data-testid="terminal" />;
  }
  const row: KeyRow = { action: 'sample.terminal', title: 'Send to the sample', keys: ['Ctrl+Shift+K'], context: 'Terminal', extension: 'sample' };
  const rows = commandRows([{ name: 'sample.terminal', title: 'Send to the sample', extension: 'sample', keys: { keys: ['Ctrl+Shift+K'], context: 'Terminal' } }]);
  expect(rows).toEqual([row]);
  render(
    <KeyMap rows={[...keyMap, ...rows]} runCommand={runCommand}>
      <Terminal />
    </KeyMap>,
  );

  expect(fireEvent.keyDown(screen.getByTestId('terminal'), { code: 'KeyK', key: 'K', ctrlKey: true, shiftKey: true })).toBe(false);
  expect(runCommand.mock.calls).toEqual([['sample.terminal']]);
});

function Popup({ onClose }: { onClose(): void }) {
  usePopup(onClose);
  return <div role="dialog" />;
}

test('while popups are open, Esc closes the last one opened and runs no key action; with none open, Esc reaches its key action', () => {
  const stop = vi.fn();
  const closed: string[] = [];
  const view = (popups: readonly string[]) => (
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <PromptBox handlers={{ 'prompt.stop': stop }} />
      {popups.map((name) => (
        <Popup key={name} onClose={() => closed.push(name)} />
      ))}
    </KeyMap>
  );
  const { rerender } = render(view(['first', 'second']));
  const box = screen.getByRole('textbox', { name: 'Prompt' });

  expect(fireEvent.keyDown(box, { code: 'Escape', key: 'Escape' })).toBe(false);
  rerender(view(['first']));
  fireEvent.keyDown(box, { code: 'Escape', key: 'Escape' });
  rerender(view([]));
  expect(stop).not.toHaveBeenCalled();
  fireEvent.keyDown(box, { code: 'Escape', key: 'Escape' });
  expect(closed).toEqual(['second', 'first']);
  expect(stop).toHaveBeenCalledTimes(1);
});

function Drawer({ onClose, clear }: { onClose(): void; clear(): boolean | void }) {
  const box = useRef<HTMLDivElement>(null);
  const part = useKeyPart('Sidebar filter', { 'filter.clear': clear });
  usePopup(onClose, undefined, onClose, () => box.current);
  return (
    <div ref={box}>
      <div ref={part}>
        <input aria-label="Filter" />
      </div>
      <input aria-label="Name" data-own-keys="" />
    </div>
  );
}

test('Esc in the Sidebar overlay goes to the part with the focus first, as when the Sidebar is in its place, and then closes the overlay', () => {
  const onClose = vi.fn();
  let text = 'fix';
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <PromptBox handlers={{}} />
      <Drawer onClose={onClose} clear={() => (text === '' ? false : void (text = ''))} />
    </KeyMap>,
  );
  const esc = (name: string): boolean => fireEvent.keyDown(screen.getByRole('textbox', { name }), { code: 'Escape', key: 'Escape' });

  expect(esc('Filter')).toBe(false);
  expect([text, onClose.mock.calls.length]).toEqual(['', 0]);
  expect(esc('Name')).toBe(true);
  expect(onClose).not.toHaveBeenCalled();
  expect(esc('Filter')).toBe(false);
  expect(esc('Prompt')).toBe(false);
  expect(onClose).toHaveBeenCalledTimes(2);
});

test('Esc in a part that keeps Esc, such as the Large view of the Git page, does not go Back', () => {
  const onBack = vi.fn();
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <PagePart onBack={onBack}>
        <div role="dialog" aria-label="Large view" data-keeps-esc="" tabIndex={-1} />
        <button type="button">Other</button>
      </PagePart>
    </KeyMap>,
  );
  fireEvent.keyDown(screen.getByRole('dialog', { name: 'Large view' }), { code: 'Escape', key: 'Escape' });
  expect(onBack).not.toHaveBeenCalled();
  fireEvent.keyDown(screen.getByRole('button', { name: 'Other' }), { code: 'Escape', key: 'Escape' });
  expect(onBack).toHaveBeenCalledTimes(1);
});

test('a key row for a window with only one page runs only while the only Tab shows that page, also with the focus outside the page, and its key hint shows only then', () => {
  const runCommand = vi.fn();
  const closeTab = vi.fn();
  const rows = [...keyMap, ...commandRows([{ name: 'git.close-repo', title: 'Close the Repo tab', extension: 'git', keys: { keys: ['Ctrl+W'], context: 'Git page', alone: true } }, { name: 'git.next-repo', title: 'Next Repo tab', extension: 'git', keys: [{ keys: ['Ctrl+PageDown'], context: 'Git page' }, { keys: ['Ctrl+Tab'], context: 'Git page', alone: true }] }])];
  function GitPart() {
    return (
      <section ref={useKeyPart('Git page')}>
        <button type="button">In the page</button>
        <KeyHint action="git.close-repo" />
        <KeyHint action="git.next-repo" />
      </section>
    );
  }
  const view = (alone: 'Git page' | null) => (
    <KeyMap rows={rows} runCommand={runCommand} handlers={{ 'tab.close': () => closeTab() }} alone={alone}>
      <GitPart />
      <button type="button">Outside</button>
    </KeyMap>
  );
  const ctrlW = { code: 'KeyW', key: 'w', ctrlKey: true };
  const { rerender, container } = render(view(null));
  fireEvent.keyDown(screen.getByRole('button', { name: 'In the page' }), ctrlW);
  expect(runCommand).not.toHaveBeenCalled();
  expect(closeTab).toHaveBeenCalledTimes(1);
  expect([...container.querySelectorAll('kbd')].map((kbd) => kbd.textContent)).toEqual(['Ctrl+PageDown']);

  rerender(view('Git page'));
  fireEvent.keyDown(screen.getByRole('button', { name: 'In the page' }), ctrlW);
  fireEvent.keyDown(screen.getByRole('button', { name: 'Outside' }), ctrlW);
  expect(runCommand.mock.calls).toEqual([['git.close-repo'], ['git.close-repo']]);
  expect(closeTab).toHaveBeenCalledTimes(1);
  expect([...container.querySelectorAll('kbd')].map((kbd) => kbd.textContent)).toEqual(['Ctrl+W', 'Ctrl+Tab']);
});
