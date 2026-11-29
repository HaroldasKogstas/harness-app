import { expect, test } from 'vitest';
import { refsOf, targetsOf } from './file-refs.ts';

const keysOf = (text: string): string[] => refsOf(text).map((ref) => `${ref.via} ${ref.key}`);

test('a reply names a file in a code span, a Markdown link, a bare drive path, or a bare file name, and a fenced block, a URL, or a plain word names none', () => {
  const cases: Array<[string, string[]]> = [
    ['I saved it as `D:\\Shots24\\Junk\\shot.png`.', ['code D:\\Shots24\\Junk\\shot.png']],
    ['See `C:/work/demo/a.ts:42` and `src/utils/foo.ts:42:7`.', ['code C:/work/demo/a.ts:42', 'code src/utils/foo.ts:42:7']],
    ['The folder `.playwright-mcp` holds it, and `~/notes/a.md` too.', ['code .playwright-mcp', 'code ~/notes/a.md']],
    ['A quoted one: `"C:\\My Files\\a b.png"`.', ['code "C:\\My Files\\a b.png"']],
    ['A code span with spaces: `My Folder/a.png`.', ['code My Folder/a.png']],
    ['Run `npm run build` and set `true`, `foo.bar()`, `.`, and `...`.', []],
    ['Open https://example.com/a.png and `https://example.com/b.png`.', []],
    ['```\nC:\\in\\a\\fence.png\n```\nAfter it.', []],
    ['[foo.ts](src/utils/foo.ts:42) and [shot](./start-page.png)', ['link src/utils/foo.ts:42', 'link ./start-page.png', 'name foo.ts']],
    ['Files:\n- REPORT.md\n- TEAMMATES.md, e.g. v1.2 and node.js/x.',['name REPORT.md', 'name TEAMMATES.md', 'name e.g']],
    ['Saved to D:\\Shots24\\Junk\\shot.png, then C:/work/b.png. Done (see C:\\work\\c.png).', ['text D:\\Shots24\\Junk\\shot.png', 'text C:/work/b.png', 'text C:\\work\\c.png']],
    ['Not a path: file:///C:/x.png, xC:\\a.png, C:, or C:\\.', []],
    ['Twice: `a.png` and `a.png`.', ['code a.png']],
  ];
  for (const [text, keys] of cases) expect([text, keysOf(text)]).toEqual([text, keys]);
});

test('a reference resolves against a drive, the home folder, the Session folder, or the extra folders, with an optional line', () => {
  const folders = ['C:\\work\\demo', 'D:\\extra'];
  const cases: Array<[string, Array<{ path: string; line: number | null }>]> = [
    ['D:\\Shots24\\Junk\\shot.png', [{ path: 'D:\\Shots24\\Junk\\shot.png', line: null }]],
    ['C:/work/demo/a.ts:42', [{ path: 'C:\\work\\demo\\a.ts', line: 42 }]],
    ['src/utils/foo.ts:42:7', [{ path: 'C:\\work\\demo\\src\\utils\\foo.ts', line: 42 }, { path: 'D:\\extra\\src\\utils\\foo.ts', line: 42 }]],
    ['.playwright-mcp', [{ path: 'C:\\work\\demo\\.playwright-mcp', line: null }, { path: 'D:\\extra\\.playwright-mcp', line: null }]],
    ['~/notes/a.md', [{ path: 'C:\\Users\\made-up\\notes\\a.md', line: null }]],
    ['~', [{ path: 'C:\\Users\\made-up', line: null }]],
    ['"C:\\My Files\\a b.png"', [{ path: 'C:\\My Files\\a b.png', line: null }]],
    ['file:///C:/work/x.png', [{ path: 'C:\\work\\x.png', line: null }]],
    ['\\\\server\\share\\a.png', []],
    ['https://example.com/a.png', []],
  ];
  for (const [key, targets] of cases) expect([key, targetsOf(key, folders, 'C:\\Users\\made-up')]).toEqual([key, targets]);
  expect(targetsOf('a.png', [null])).toEqual([]);
});
