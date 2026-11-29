import { expect, test } from 'vitest';
import { keyConflicts, keyMap, keyOf, routeInTerminal, type Key, type KeyContext, type KeyRow } from './keys.ts';

const up = { ctrlKey: false, altKey: false, shiftKey: false, metaKey: false };
const press = (key: string, code: string, held: Partial<typeof up> = {}) => ({ ...up, key, code, ...held });

const row = (action: string, context: KeyContext, ...keys: Key[]): KeyRow =>
  context === 'Whole window' ? { action, title: action, keys, context, terminal: 'program' } : { action, title: action, keys, context };

test('the check finds two rows of one context with the same key, and allows the same key in two contexts', () => {
  expect(keyConflicts([row('open', 'Sidebar', 'F2', 'Enter'), row('rename', 'Sidebar', 'Enter'), row('rename-tab', 'Whole window', 'F2')])).toEqual([
    'Enter is in two rows of Sidebar: open and rename',
  ]);
});

test('the check finds a whole-window key that takes a key of the Prompt box', () => {
  expect(keyConflicts([row('stash', 'Prompt box', 'Enter', 'Ctrl+S'), row('save', 'Whole window', 'Ctrl+S')])).toEqual([
    'Ctrl+S of save takes a key of the Prompt box (stash)',
  ]);
});

test.each<Key>(['Ctrl+Alt+E', 'Ctrl+Alt+7', 'Ctrl+Alt+8', 'Ctrl+Alt+9', 'Ctrl+Alt+0', 'Ctrl+Alt+Shift+E'])(
  'the check refuses %s, because AltGr types a character with it on the Lithuanian layout',
  (key) => {
    expect(keyConflicts([row('jump', 'Diff pane', key)])).toEqual([`${key} of jump: AltGr types a character with this key on the Lithuanian layout`]);
  },
);

const terminalRows: KeyRow[] = [
  { action: 'tab.next', title: 'Next Tab', keys: ['Ctrl+Tab'], context: 'Whole window', terminal: 'kept' },
  { action: 'search.names', title: 'Search names', keys: ['Ctrl+T'], context: 'Whole window', terminal: 'program' },
  { action: 'tab.new', title: 'New Tab', keys: ['Ctrl+Shift+T'], context: 'Whole window', terminal: { action: 'terminal.new', title: 'New Terminal' } },
  { action: 'terminal.find', title: 'Find in the output', keys: ['Ctrl+F'], context: 'Terminal' },
  { action: 'chat.find', title: 'The Find bar of the chat', keys: ['Ctrl+F', 'F3'], context: 'Session view' },
];

test('in a Terminal, a whole-window key is Kept, runs a Terminal action, or goes to the program, as its row says', () => {
  expect(routeInTerminal(terminalRows, 'Ctrl+Tab')).toEqual({ to: 'kept', row: terminalRows[0] });
  expect(routeInTerminal(terminalRows, 'Ctrl+T')).toEqual({ to: 'program' });
  expect(routeInTerminal(terminalRows, 'Ctrl+Shift+T')).toEqual({ to: 'terminal', action: 'terminal.new' });
});

test('in a Terminal, a row of the Terminal runs its Terminal action, and every other key goes to the program', () => {
  expect(routeInTerminal(terminalRows, 'Ctrl+F')).toEqual({ to: 'terminal', action: 'terminal.find' });
  expect(routeInTerminal(terminalRows, 'F3')).toEqual({ to: 'program' });
  expect(routeInTerminal(terminalRows, 'Ctrl+W')).toEqual({ to: 'program' });
  expect(routeInTerminal(terminalRows, null)).toEqual({ to: 'program' });
});

test('the check allows Ctrl+Alt with other keys, and E, 7, 8, 9, and 0 without Ctrl+Alt', () => {
  expect(keyConflicts([row('a', 'Whole window', 'Ctrl+Alt+S', 'Ctrl+Alt+6', 'Ctrl+E', 'Alt+7', 'Ctrl+Shift+0')])).toEqual([]);
});

test.each([
  ['Ctrl+1', press('1', 'Digit1', { ctrlKey: true }), press('ą', 'Digit1', { ctrlKey: true })],
  ['Ctrl+9', press('9', 'Digit9', { ctrlKey: true }), press('(', 'Digit9', { ctrlKey: true })],
  ['Ctrl+Shift+T', press('T', 'KeyT', { ctrlKey: true, shiftKey: true }), press('T', 'KeyT', { ctrlKey: true, shiftKey: true })],
  ['Ctrl+Shift+.', press('>', 'Period', { ctrlKey: true, shiftKey: true }), press('Ė', 'Period', { ctrlKey: true, shiftKey: true })],
])('%s is the same physical key with the US and the Lithuanian layouts', (key, us, lithuanian) => {
  expect(keyOf(us)).toBe(key);
  expect(keyOf(lithuanian)).toBe(key);
});

test.each([
  ['Ctrl+Alt+S', press('s', 'KeyS', { ctrlKey: true, altKey: true })],
  ['Alt+Shift+PageDown', press('PageDown', 'PageDown', { altKey: true, shiftKey: true })],
  ['Ctrl+Alt+Shift+Left', press('ArrowLeft', 'ArrowLeft', { ctrlKey: true, altKey: true, shiftKey: true })],
  ['Shift+F10', press('F10', 'F10', { shiftKey: true })],
  ['Menu', press('ContextMenu', 'ContextMenu')],
  ['Ctrl+`', press('`', 'Backquote', { ctrlKey: true })],
  ['Ctrl+Shift+-', press('_', 'Minus', { ctrlKey: true, shiftKey: true })],
  ['Ctrl+Shift+]', press('}', 'BracketRight', { ctrlKey: true, shiftKey: true })],
  ['Ctrl+Shift+[', press('{', 'BracketLeft', { ctrlKey: true, shiftKey: true })],
  ['Esc', press('Escape', 'Escape')],
  ['Enter', press('Enter', 'NumpadEnter')],
])('names the modifiers in the order Ctrl, Alt, Shift: %s', (key, event) => {
  expect(keyOf(event)).toBe(key);
});

test('a modifier alone, a key with the Windows key, and a key with no name in the map give no key', () => {
  expect(keyOf(press('Control', 'ControlLeft', { ctrlKey: true }))).toBeNull();
  expect(keyOf(press('e', 'KeyE', { metaKey: true }))).toBeNull();
  expect(keyOf(press('5', 'Numpad5'))).toBeNull();
});

test('a key can be mouse button 4 or 5, or the mouse wheel with Ctrl', () => {
  expect(keyOf({ ...up, button: 3 })).toBe('Mouse4');
  expect(keyOf({ ...up, button: 4 })).toBe('Mouse5');
  expect(keyOf({ ...up, button: 0 })).toBeNull();
  expect(keyOf({ ...up, ctrlKey: true, deltaY: -100 })).toBe('Ctrl+WheelUp');
  expect(keyOf({ ...up, ctrlKey: true, deltaY: 100 })).toBe('Ctrl+WheelDown');
  expect(keyOf({ ...up, ctrlKey: true, deltaY: 0 })).toBeNull();
});

test('the core table holds the global rows: the window shell runs DevTools and Alt+F4, Ctrl+Q stays free, and the menu key opens the Terminal menu in a Terminal', () => {
  const rowOf = (key: Key) => keyMap.find((item) => item.context === 'Whole window' && item.keys.includes(key));

  expect(rowOf('Ctrl+Alt+I')).toMatchObject({ action: 'devtools', terminal: 'kept', windowShell: true });
  expect(rowOf('Alt+F4')).toMatchObject({ action: 'window.hide', terminal: 'kept', windowShell: true });
  expect(rowOf('Ctrl+Q')).toMatchObject({ action: 'palette', terminal: 'program' });
  expect(rowOf('Shift+F10')).toBe(rowOf('Menu'));
  expect(routeInTerminal(keyMap, 'Shift+F10')).toEqual({ to: 'terminal', action: 'terminal.menu' });
  expect(routeInTerminal(keyMap, 'Ctrl+Q')).toEqual({ to: 'program' });
  expect(keyMap.find((item) => item.context === 'Pages' && item.keys.includes('Ctrl+F'))?.action).toBe('page.search');
  expect(keyMap.find((item) => item.context === 'Prompt box' && item.keys.includes('Enter'))?.action).toBe('prompt.send');
});
