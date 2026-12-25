import { expect, test } from 'vitest';
import { asSnippet, fileText, linesOf } from './FileView.tsx';

test('a file view reads UTF-8 and UTF-16 text, and a file with a zero byte at its start is no text', () => {
  expect(fileText(new TextEncoder().encode('const a = "ū";'))).toBe('const a = "ū";');
  expect(fileText(new Uint8Array([0xff, 0xfe, 0x61, 0, 0x62, 0]))).toBe('ab');
  expect(fileText(new Uint8Array([0x4d, 0x5a, 0, 3]))).toBeNull();
  expect(fileText(new TextEncoder().encode('%PDF-1.7\n1 0 obj'))).toBeNull();
});

test('a file view cuts a long file at a line and counts the lines that are left', () => {
  expect(linesOf('a\nb\nc\nd\n', 2)).toEqual({ text: 'a\nb', left: 2 });
  expect(linesOf('a\nb\nc', 2)).toEqual({ text: 'a\nb', left: 1 });
  expect(linesOf('a\nb\n', 2)).toEqual({ text: 'a\nb\n', left: 0 });
  expect(linesOf('a\nb', 5)).toEqual({ text: 'a\nb', left: 0 });
  expect(linesOf('', 5)).toEqual({ text: '', left: 0 });
});

test('the text of a file stands in a fence that is longer than each fence in it, with the language of its name, and a Markdown file shows as Markdown', () => {
  expect(asSnippet('one\r\ntwo\r\n', 'C:\\work\\demo\\clock.ts')).toBe('```ts\none\ntwo\n```');
  expect(asSnippet('a\n````js\nb', 'C:\\work\\demo\\note.txt')).toBe('`````txt\na\n````js\nb\n`````');
  expect(asSnippet('x', 'C:\\work\\demo\\LICENSE')).toBe('```text\nx\n```');
  expect(asSnippet('# Demo', 'C:\\work\\demo\\readme.md')).toBe('# Demo');
});
