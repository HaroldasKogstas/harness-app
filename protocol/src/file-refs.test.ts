import { expect, test } from 'vitest';
import { picturePathsOf } from './file-refs.ts';

const found = (text: string): string[] => picturePathsOf(text).map((item) => item.text);

test('a picture path keeps its spaces, ends at its picture type, and two paths in one line stay apart', () => {
  expect(found('See C:\\work\\demo\\Screen shot 2026-01-02 101010.png and D:/art/b.JPG, then fix it.')).toEqual(['C:\\work\\demo\\Screen shot 2026-01-02 101010.png', 'D:/art/b.JPG']);
  expect(found('"C:\\work\\demo\\a b.webp"')).toEqual(['C:\\work\\demo\\a b.webp']);
  expect(found('(C:\\work\\x.png).')).toEqual(['C:\\work\\x.png']);
  expect(found('C:\\work\\a.png.bak and C:\\work\\b.pngs')).toEqual([]);
  expect(found('C:\\work\\notes.txt and C:\\work\\b.gif')).toEqual(['C:\\work\\b.gif']);
});

test('the env, home, and Git Bash forms count, and a UNC path, a web address, and a relative path do not', () => {
  expect(found('%TEMP%\\shot.png $env:TEMP\\b.jpeg ~/c.bmp /c/work/d.avif /tmp/e.png')).toEqual(['%TEMP%\\shot.png', '$env:TEMP\\b.jpeg', '~/c.bmp', '/c/work/d.avif', '/tmp/e.png']);
  expect(found('\\\\server\\share\\x.png //server/share/y.png https://example.com/c/z.png work\\w.png')).toEqual([]);
  expect(found('C:\\work\\a.svg C:\\work\\b.pdf')).toEqual([]);
});
