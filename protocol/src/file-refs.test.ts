import { expect, test } from 'vitest';
import { barePathsOf, keepSlashes, pathSpansOf, picturePathsOf } from './file-refs.ts';

const found = (text: string): string[] => picturePathsOf(text).map((item) => item.text);

test('a picture path keeps its spaces, ends at its picture type, and two paths in one line stay apart', () => {
  expect(found('See C:\\work\\demo\\Screen shot 2026-01-02 101010.png and D:/art/b.JPG, then fix it.')).toEqual(['C:\\work\\demo\\Screen shot 2026-01-02 101010.png', 'D:/art/b.JPG']);
  expect(found('"C:\\work\\demo\\a b.webp"')).toEqual(['C:\\work\\demo\\a b.webp']);
  expect(found('(C:\\work\\x.png).')).toEqual(['C:\\work\\x.png']);
  expect(found('C:\\work\\a.png.bak and C:\\work\\b.pngs')).toEqual([]);
  expect(found('C:\\work\\notes.txt and C:\\work\\b.gif')).toEqual(['C:\\work\\b.gif']);
});

test('the env, home, Git Bash, and network forms count, and a web address and a relative path do not', () => {
  expect(found('%TEMP%\\shot.png $env:TEMP\\b.jpeg ~/c.bmp /c/work/d.avif /tmp/e.png')).toEqual(['%TEMP%\\shot.png', '$env:TEMP\\b.jpeg', '~/c.bmp', '/c/work/d.avif', '/tmp/e.png']);
  expect(found('\\\\desk-pc\\work\\a b.png and \\\\desk-pc\\work\\c.png')).toEqual(['\\\\desk-pc\\work\\a b.png', '\\\\desk-pc\\work\\c.png']);
  expect(found('//server/share/y.png https://example.com/c/z.png work\\w.png \\\\?\\C:\\x.png')).toEqual([]);
  expect(found('C:\\work\\a.svg C:\\work\\b.pdf')).toEqual([]);
});

const spans = (text: string): Array<[number, string[], string | null]> => pathSpansOf(text).map((span) => [span.index, span.options, span.sure]);

test('a path with spaces and no quote gives each place where it can end, longest first, and a quoted path or a picture has one sure end', () => {
  expect(spans('Read C:\\work\\My notes\\a.txt, then stop')).toEqual([[5, ['C:\\work\\My notes\\a.txt, then stop', 'C:\\work\\My notes\\a.txt, then', 'C:\\work\\My notes\\a.txt', 'C:\\work\\My'], null]]);
  expect(spans('see "C:\\work\\My notes" and `C:\\work\\b c.txt`:12')).toEqual([
    [5, ['C:\\work\\My notes', 'C:\\work\\My'], 'C:\\work\\My notes'],
    [28, ['C:\\work\\b c.txt', 'C:\\work\\b'], 'C:\\work\\b c.txt'],
  ]);
  expect(spans('C:\\work\\a b.png and more')[0]?.[2]).toBe('C:\\work\\a b.png');
});

test('a line number, a mention, and a sentence end stay outside a path, and two paths stay apart', () => {
  expect(spans('@C:\\work\\a.ts#L12-20, C:\\work\\b.ts:7.')).toEqual([
    [1, ['C:\\work\\a.ts#L12-20', 'C:\\work\\a.ts'], 'C:\\work\\a.ts'],
    [22, ['C:\\work\\b.ts'], 'C:\\work\\b.ts'],
  ]);
  expect(spans('(see C:\\work\\copy(1)).')[0]?.[1]).toEqual(['C:\\work\\copy(1)']);
  expect(spans('\\\\desk-pc\\work\\a.ts C:\\work\\b.ts').map(([at, , sure]) => [at, sure])).toEqual([[0, '\\\\desk-pc\\work\\a.ts'], [20, 'C:\\work\\b.ts']]);
  expect(spans('C:\\ https://example.com/c/z and/or work\\w.txt')).toEqual([]);
});

test('a network path with no space is a bare path, and a regular expression is not', () => {
  expect(barePathsOf('Open \\\\desk-pc\\work\\a.ts:12, or \\\\d+\\\\w and \\\\n\\\\t').map((item) => item.text)).toEqual(['\\\\desk-pc\\work\\a.ts:12']);
});

test('a backslash of a bare path stays when Markdown reads it, and code and each other escape stay as they are', () => {
  expect(keepSlashes('See C:\\work\\.demo\\_old\\notes.md, and \\*this\\*.')).toBe('See C:\\work\\\\.demo\\\\_old\\notes.md, and \\*this\\*.');
  expect(keepSlashes('[notes](C:\\work\\.demo\\notes.md) on \\\\desk-pc\\.share\\a.ts')).toBe('[notes](C:\\work\\\\.demo\\notes.md) on \\\\\\desk-pc\\\\.share\\a.ts');
  for (const code of ['`C:\\work\\.demo`', '``a ` C:\\work\\.demo``', '```\ncd C:\\work\\.demo\n```', '~~~sh\ncd C:\\work\\.demo']) expect(keepSlashes(code)).toBe(code);
  expect(keepSlashes('```\ncd C:\\work\\.demo\n```\nC:\\work\\.demo')).toBe('```\ncd C:\\work\\.demo\n```\nC:\\work\\\\.demo');
});
