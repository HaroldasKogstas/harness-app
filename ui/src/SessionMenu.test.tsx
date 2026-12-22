import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { keyMap, type KeyRow } from '@harness/protocol/keys';
import { Dialog } from './Dialog.tsx';
import { KeyMap } from './keys.tsx';
import { SessionInfo, SessionMenu } from './SessionMenu.tsx';

afterEach(cleanup);

const withClose = (keys: KeyRow['keys']): KeyRow[] => keyMap.map((row) => (row.action === 'menu.close' ? { ...row, keys } : row));

test('a dialog that opens from a menu gives the focus back to the part that had it before the menu', () => {
  const Parts = () => {
    const [shown, setShown] = useState<'menu' | 'dialog' | null>(null);
    return (
      <KeyMap rows={keyMap} runCommand={() => {}}>
        <input aria-label="Opener" onContextMenu={() => setShown('menu')} />
        {shown === 'menu' && <SessionMenu groups={[[{ id: 'info', label: 'Info', run: () => (setShown('dialog'), null) }]]} at={{ x: 0, y: 0 }} onClose={() => setShown((now) => (now === 'menu' ? null : now))} />}
        {shown === 'dialog' && (
          <Dialog title="Facts" onClose={() => setShown(null)}>
            <button type="button">Fine</button>
          </Dialog>
        )}
      </KeyMap>
    );
  };
  render(<Parts />);
  const opener = screen.getByRole('textbox', { name: 'Opener' });
  opener.focus();
  fireEvent.contextMenu(opener);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Info' }));
  fireEvent.keyDown(screen.getByRole('button', { name: 'Fine' }), { key: 'Escape', code: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.activeElement).toBe(opener);
});

test('the menu.close row of the key map closes the Session menu, and a click outside closes it too', () => {
  const onClose = vi.fn();
  render(
    <KeyMap rows={withClose(['F9'])} runCommand={() => {}}>
      <button type="button">Outside</button>
      <SessionMenu groups={[[{ id: 'copy-id', label: 'Copy ID', run: () => null }]]} at={{ x: 0, y: 0 }} onClose={onClose} />
    </KeyMap>,
  );
  const item = screen.getByRole('menuitem', { name: 'Copy ID' });

  fireEvent.keyDown(item, { key: 'Escape', code: 'Escape' });
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.keyDown(item, { key: 'F9', code: 'F9' });
  expect(onClose).toHaveBeenCalledTimes(1);
  fireEvent.mouseDown(screen.getByRole('button', { name: 'Outside' }));
  expect(onClose).toHaveBeenCalledTimes(2);
});

const items = [[{ id: 'open', label: 'Open in new Tab', run: () => null }, { id: 'off', label: 'Rename', off: 'Not here', run: () => null }, { id: 'fork', label: 'Fork', run: () => null }, { id: 'copy-id', label: 'Copy ID', run: () => null }]];

const press = (code: string, key = code): void => void fireEvent.keyDown(document.activeElement as Element, { code, key });

test('the Session menu focuses its first item; Up, Down, Home, End, and a first letter move the focus over the items that are on; Enter runs one', () => {
  const run = vi.fn(() => null);
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <SessionMenu groups={[[...(items[0] ?? []), { id: 'delete', label: 'Delete', run }]]} at={{ x: 0, y: 0 }} onClose={() => {}} />
    </KeyMap>,
  );
  const focused = (): string | null | undefined => document.activeElement?.textContent;
  expect(focused()).toBe('Open in new Tab');
  press('ArrowDown');
  expect(focused()).toBe('Fork');
  press('ArrowUp');
  press('ArrowUp');
  expect(focused()).toBe('Delete');
  press('Home');
  expect(focused()).toBe('Open in new Tab');
  press('End');
  expect(focused()).toBe('Delete');
  press('KeyC', 'c');
  expect(focused()).toBe('Copy ID');
  press('KeyD', 'd');
  expect(focused()).toBe('Delete');
  fireEvent.click(document.activeElement as Element);
  expect(run).toHaveBeenCalledTimes(1);
});

test('the focus goes back to the opener when the menu closes, and a window blur, a resize, or a wheel outside closes the menu', () => {
  const onClose = vi.fn();
  const view = render(<button type="button">Opener</button>);
  const opener = screen.getByRole('button', { name: 'Opener' });
  opener.focus();
  view.rerender(
    <>
      <button type="button">Opener</button>
      <SessionMenu groups={items} at={{ x: 0, y: 0 }} onClose={onClose} />
    </>,
  );
  expect(document.activeElement?.textContent).toBe('Open in new Tab');
  fireEvent.wheel(screen.getByRole('menu'));
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.wheel(opener);
  fireEvent.blur(window);
  fireEvent(window, new Event('resize'));
  expect(onClose).toHaveBeenCalledTimes(3);
  view.rerender(<button type="button">Opener</button>);
  expect(document.activeElement).toBe(opener);
});

test('a menu that opens near the bottom right corner flips up and left, and a menu taller than the window stays inside it and scrolls', () => {
  const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const top = Number.parseFloat(this.style.top || '0');
    const left = Number.parseFloat(this.style.left || '0');
    const height = this.getAttribute('role') === 'menu' ? (this.querySelectorAll('[role="menuitem"]').length > 4 ? 2000 : 300) : 0;
    return { left, top, right: left + 260, bottom: top + height, width: 260, height, x: left, y: top, toJSON: () => ({}) };
  });
  try {
    render(<SessionMenu groups={items} at={{ x: 900, y: 700 }} onClose={() => {}} />);
    expect(screen.getByRole('menu').style.transform).toBe('translate(-260px, -300px)');
    cleanup();
    render(<SessionMenu groups={[[...(items[0] ?? []), ...(items[0] ?? []).map((item) => ({ ...item, id: `${item.id}-2` }))]]} at={{ x: 10, y: 100 }} onClose={() => {}} />);
    const menu = screen.getByRole('menu');
    expect(menu.style.maxHeight).toBe(`${window.innerHeight - 8}px`);
    expect(menu.style.transform).toBe('translate(0px, -96px)');
  } finally {
    rect.mockRestore();
  }
});

test('an item whose action takes time shows the spinner until its result, and the menu takes no other pick meanwhile', async () => {
  let finish: (error: string | null) => void = () => {};
  const other = vi.fn(() => null);
  const onClose = vi.fn();
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <SessionMenu groups={[[{ id: 'explorer', label: 'Show in Explorer', run: () => new Promise<string | null>((resolve) => (finish = resolve)) }, { id: 'copy', label: 'Copy ID', run: other }]]} at={{ x: 0, y: 0 }} onClose={onClose} />
    </KeyMap>,
  );
  fireEvent.click(screen.getByRole('menuitem', { name: 'Show in Explorer' }));
  const item = screen.getByRole('menuitem', { name: 'Show in Explorer' });
  expect(item.getAttribute('aria-busy')).toBe('true');
  expect(item.querySelector('[data-testid="spinner"]')).not.toBeNull();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Copy ID' }));
  expect(other).not.toHaveBeenCalled();
  await act(async () => finish(null));
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('Info shows a wait for the words and the size while they load', async () => {
  const session = { sessionId: 's1', name: 'One', origin: 'cli', device: null, project: null, folder: null, file: 'C:/x.jsonl', created: null, lastActivity: null, length: 3 } as never;
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <SessionInfo session={session} now={0} words={null} size={null} onClose={() => {}} />
    </KeyMap>,
  );
  expect(await screen.findByText('Counting the words…')).toBeTruthy();
  expect(await screen.findByText('Reading the size…')).toBeTruthy();
});

test('an entry that asks a question hides the menu, so that the menu does not cover the question', async () => {
  let answer: () => void = () => {};
  const asked = new Promise<null>((resolve) => (answer = () => resolve(null)));
  const onClose = vi.fn();
  const at = { x: 10, y: 10 };
  const menu = (dialog: boolean) => (
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <SessionMenu groups={[[{ id: 'ask', label: 'Ask', run: () => asked }]]} at={at} onClose={onClose} />
      {dialog && <Dialog title="Sure?" onClose={() => {}}>Text</Dialog>}
    </KeyMap>
  );
  const { rerender } = render(menu(false));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Ask' }));
  expect(screen.getByRole('menu')).toBeTruthy();
  rerender(menu(true));
  expect(screen.queryByRole('menu')).toBeNull();
  await act(async () => answer());
  expect(onClose).toHaveBeenCalled();
});
