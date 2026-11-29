import { expect, test } from 'vitest';
import { startFolder } from './folder-pick.ts';

const on = (...folders: string[]) => (folder: string) => folders.includes(folder);

test('a folder pick starts in the folder of its field, else in the last picked folder, else nowhere', () => {
  const exists = on('C:\\', 'D:\\', 'D:\\work', 'D:\\work\\DemoApp', 'C:\\last');
  expect(startFolder('D:\\work\\DemoApp', 'C:\\last', exists)).toBe('D:\\work\\DemoApp');
  expect(startFolder(null, 'C:\\last', exists)).toBe('C:\\last');
  expect(startFolder('  ', 'C:\\last', exists)).toBe('C:\\last');
  expect(startFolder('DemoApp', 'C:\\last', exists)).toBe('C:\\last');
  expect(startFolder(null, null, exists)).toBeUndefined();
});

test('a folder that is gone starts the pick in its nearest parent that exists', () => {
  const exists = on('D:\\', 'D:\\work');
  expect(startFolder('D:\\work\\gone\\deeper', null, exists)).toBe('D:\\work');
  expect(startFolder(null, 'D:\\work\\gone', exists)).toBe('D:\\work');
  expect(startFolder('Q:\\gone', 'D:\\work', exists)).toBe('D:\\work');
  expect(startFolder('Q:\\gone', null, exists)).toBeUndefined();
});
