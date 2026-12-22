import { expect, test } from 'vitest';
import { findOptions } from './optionSearch.ts';

const projects = [
  { label: 'game-assets', detail: 'C:\\work\\demo\\game-assets' },
  { label: 'AssetBoard', detail: 'C:\\work\\AssetBoard' },
  { label: 'RoomAssets', detail: 'C:\\work\\RoomAssets' },
  { label: 'glassette', detail: 'C:\\work\\glassette' },
  { label: 'notes', detail: 'C:\\assets\\notes' },
  { label: 'Café plans', detail: 'C:\\work\\Café plans' },
];

const names = (text: string): string[] => findOptions(projects, text).map((found) => projects[found.index]?.label ?? '');

test('the start of the name comes first, then the start of a word, any part of the name, and the path; equal matches keep the order of the list', () => {
  expect(names('asset')).toEqual(['AssetBoard', 'game-assets', 'RoomAssets', 'glassette', 'notes']);
  expect(names('')).toEqual(projects.map((project) => project.label));
  expect(names('nothing')).toEqual([]);
});

test('each word must match, in any order and any case, and a letter matches with no accent', () => {
  expect(names('BOARD asset')).toEqual(['AssetBoard']);
  expect(names('demo game')).toEqual(['game-assets']);
  expect(names('cafe')).toEqual(['Café plans']);
  expect(findOptions([{ label: 'other', detail: 'C:\\work\\demo' }, { label: 'demo', detail: 'C:\\work\\demo' }], 'demo work').map((found) => found.index)).toEqual([1, 0]);
});

test('the marks cover the match in the name, else in the path', () => {
  expect(findOptions(projects, 'asset demo')[0]).toEqual({ index: 0, label: [[5, 10]], detail: [[8, 12]] });
  expect(findOptions(projects, 'assets\\n')[0]).toEqual({ index: 4, label: [], detail: [[3, 11]] });
});
