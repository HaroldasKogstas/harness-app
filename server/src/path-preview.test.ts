import { expect, test } from 'vitest';
import { picturePathOf } from './path-preview.ts';

const env = { TEMP: 'C:\\work\\temp', SHARE: '\\\\server\\share', HOME: 'C:\\work\\home' };
const of = (key: string): string | null => picturePathOf(key, 'C:\\work\\home', env);

test('a picture path on a drive letter resolves, also through the env, home, and Git Bash forms', () => {
  expect(of('C:\\work\\demo\\Screen shot 1.png')).toBe('C:\\work\\demo\\Screen shot 1.png');
  expect(of('D:/art/b.JPG')).toBe('D:\\art\\b.JPG');
  expect(of('%TEMP%\\a.webp')).toBe('C:\\work\\temp\\a.webp');
  expect(of('~/c.gif')).toBe('C:\\work\\home\\c.gif');
  expect(of('/d/art/e.bmp')).toBe('D:\\art\\e.bmp');
});

test('a UNC path, a device path, a share in an env value, a path off a drive letter, and a file that is not a picture never resolve', () => {
  for (const key of ['\\\\server\\share\\x.png', '//server/share/x.png', '\\\\?\\C:\\work\\x.png', '\\\\.\\C:\\x.png', '%SHARE%\\x.png', 'work\\x.png', 'x.png', 'C:x.png', 'C:\\work\\x.png:hidden.png', 'C:\\work\\x.svg', 'C:\\work\\x.txt', 'C:\\work\\x.png:10', '']) expect(of(key)).toBeNull();
});
