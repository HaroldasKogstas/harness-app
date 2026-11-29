import type { MenuItemConstructorOptions } from 'electron';
import { expect, test, vi } from 'vitest';
import { contextMenuItems, type MenuActions, type MenuParams } from './context-menu.ts';

const noFlags = { canUndo: false, canRedo: false, canCut: false, canCopy: false, canPaste: false, canSelectAll: false };

const params = (change: Partial<MenuParams>): MenuParams => ({ isEditable: false, selectionText: '', linkURL: '', mediaType: 'none', misspelledWord: '', dictionarySuggestions: [], editFlags: noFlags, ...change });

const actions = (): MenuActions => ({ copy: vi.fn(), cut: vi.fn(), copyText: vi.fn(), openLink: vi.fn(), copyImage: vi.fn(), saveImage: vi.fn(), replace: vi.fn(), learn: vi.fn() });

const names = (items: MenuItemConstructorOptions[]): string[] => items.map((item) => item.label ?? item.role ?? item.type ?? '');

const click = (items: MenuItemConstructorOptions[], label: string): void => (items.find((item) => item.label === label)?.click as () => void)();

test('a right-click where no item applies shows no menu', () => {
  expect(contextMenuItems(params({}), actions())).toEqual([]);
  expect(contextMenuItems(params({ selectionText: '  ' }), actions())).toEqual([]);
});

test('a right-click on selected text gives Copy, which copies the selection', () => {
  const act = actions();
  const items = contextMenuItems(params({ selectionText: 'chat text' }), act);
  expect(names(items)).toEqual(['Copy']);
  click(items, 'Copy');
  expect(act.copy).toHaveBeenCalledWith('chat text');
});

test('a right-click on a web link gives Open link and Copy link address, and a link of another kind gives nothing', () => {
  const act = actions();
  const items = contextMenuItems(params({ linkURL: 'https://example.com/a', selectionText: 'a' }), act);
  expect(names(items)).toEqual(['Copy', 'separator', 'Open link', 'Copy link address']);
  click(items, 'Open link');
  click(items, 'Copy link address');
  expect(act.openLink).toHaveBeenCalledWith('https://example.com/a');
  expect(act.copyText).toHaveBeenCalledWith('https://example.com/a');
  expect(contextMenuItems(params({ linkURL: 'file:///C:/work/a.txt' }), act)).toEqual([]);
});

test('a right-click on an image gives Copy image and Save image as', () => {
  const act = actions();
  const items = contextMenuItems(params({ mediaType: 'image' }), act);
  expect(names(items)).toEqual(['Copy image', 'Save image as…']);
  click(items, 'Copy image');
  click(items, 'Save image as…');
  expect(act.copyImage).toHaveBeenCalled();
  expect(act.saveImage).toHaveBeenCalled();
});

test('a right-click in an editable field gives the edit items with their state, and a misspelled word adds its suggestions and Add to dictionary', () => {
  const act = actions();
  const plain = contextMenuItems(params({ isEditable: true, editFlags: { ...noFlags, canPaste: true, canSelectAll: true } }), act);
  expect(names(plain)).toEqual(['undo', 'redo', 'separator', 'Cut', 'Copy', 'paste', 'separator', 'selectAll']);
  expect(plain.map((item) => item.enabled)).toEqual([false, false, undefined, false, false, true, undefined, true]);
  const misspelled = contextMenuItems(params({ isEditable: true, selectionText: 'teh', misspelledWord: 'teh', dictionarySuggestions: ['the', 'ten'], editFlags: { ...noFlags, canCut: true } }), act);
  expect(names(misspelled).slice(0, 4)).toEqual(['the', 'ten', 'Add to dictionary', 'separator']);
  click(misspelled, 'the');
  click(misspelled, 'Add to dictionary');
  click(misspelled, 'Cut');
  expect(act.replace).toHaveBeenCalledWith('the');
  expect(act.learn).toHaveBeenCalledWith('teh');
  expect(act.cut).toHaveBeenCalledWith('teh');
});
