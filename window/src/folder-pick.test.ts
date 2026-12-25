import { expect, test } from 'vitest';
import { startFolder } from './folder-pick.ts';

const on = (...folders: string[]) => async (folder: string) => folders.includes(folder);

test('a folder pick starts in the folder of its field, else in the last picked folder, else nowhere', async () => {
  const exists = on('C:\\', 'D:\\', 'D:\\work', 'D:\\work\\DemoApp', 'C:\\last');
  expect(await startFolder('D:\\work\\DemoApp', 'C:\\last', exists)).toBe('D:\\work\\DemoApp');
  expect(await startFolder(null, 'C:\\last', exists)).toBe('C:\\last');
  expect(await startFolder('  ', 'C:\\last', exists)).toBe('C:\\last');
  expect(await startFolder('DemoApp', 'C:\\last', exists)).toBe('C:\\last');
  expect(await startFolder(null, null, exists)).toBeUndefined();
});

test('a folder that is gone starts the pick in its nearest parent that exists', async () => {
  const exists = on('D:\\', 'D:\\work');
  expect(await startFolder('D:\\work\\gone\\deeper', null, exists)).toBe('D:\\work');
  expect(await startFolder(null, 'D:\\work\\gone', exists)).toBe('D:\\work');
  expect(await startFolder('Q:\\gone', 'D:\\work', exists)).toBe('D:\\work');
  expect(await startFolder('Q:\\gone', null, exists)).toBeUndefined();
});
