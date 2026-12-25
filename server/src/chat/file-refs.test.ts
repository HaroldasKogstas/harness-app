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
    ['src/main.ts#L12', [{ path: 'C:\\work\\demo\\src\\main.ts', line: 12 }, { path: 'D:\\extra\\src\\main.ts', line: 12 }]],
    ['C:/work/demo/a.ts#L12-L20', [{ path: 'C:\\work\\demo\\a.ts', line: 12 }]],
    ['C:/work/demo/a.ts#L12-20', [{ path: 'C:\\work\\demo\\a.ts', line: 12 }]],
    ['C:/work/demo/a.md#the-start', [{ path: 'C:\\work\\demo\\a.md#the-start', line: null }]],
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

test('a reply names a file with an environment variable, a Git Bash path, or a line range, and a price or a slash command names none', () => {
  const cases: Array<[string, string[]]> = [
    ['Saved to `%TEMP%\\review.md`, `$env:TEMP\\b.md`, `${HOME}/c.md`, and `$HOME/d.md`.', ['code %TEMP%\\review.md', 'code $env:TEMP\\b.md', 'code ${HOME}/c.md', 'code $HOME/d.md']],
    ['Git Bash: `/c/work/demo/a.ts` and `/tmp/out.log`; lines `a.ts:10-20`.', ['code /c/work/demo/a.ts', 'code /tmp/out.log', 'code a.ts:10-20']],
    ['Plain: %TEMP%\\review.md, $Env:LOCALAPPDATA\\x\\y.log. And %TEMP%.', ['text %TEMP%\\review.md', 'text $Env:LOCALAPPDATA\\x\\y.log', 'text %TEMP%']],
    ['Not paths: 50%, 10%/20%, $20/mo, $HOME/x, /c/work/a.ts, %1%, %TEMP%x.', []],
  ];
  for (const [text, keys] of cases) expect([text, keysOf(text)]).toEqual([text, keys]);
});

test('an environment variable, a Git Bash path, or /tmp resolves with the given environment, and a name that is not set gives no target', () => {
  const env = { temp: 'C:\\Users\\made-up\\AppData\\Local\\Temp', LOCALAPPDATA: 'C:\\Users\\made-up\\AppData\\Local', REL: 'relative\\x', SHARE: '\\\\server\\share' };
  const home = 'C:\\Users\\made-up';
  const cases: Array<[string, Array<{ path: string; line: number | null }>]> = [
    ['%TEMP%\\review.md', [{ path: 'C:\\Users\\made-up\\AppData\\Local\\Temp\\review.md', line: null }]],
    ['%TEMP%', [{ path: 'C:\\Users\\made-up\\AppData\\Local\\Temp', line: null }]],
    ['$env:LOCALAPPDATA/x/y.log:12', [{ path: 'C:\\Users\\made-up\\AppData\\Local\\x\\y.log', line: 12 }]],
    ['${TEMP}/a.md', [{ path: 'C:\\Users\\made-up\\AppData\\Local\\Temp\\a.md', line: null }]],
    ['$HOME/notes/a.md', [{ path: 'C:\\Users\\made-up\\notes\\a.md', line: null }]],
    ['/c/work/demo/a.ts:10-20', [{ path: 'C:\\work\\demo\\a.ts', line: 10 }]],
    ['/D/', [{ path: 'D:\\', line: null }]],
    ['/tmp/out.log', [{ path: 'C:\\Users\\made-up\\AppData\\Local\\Temp\\out.log', line: null }]],
    ['"%TEMP%\\a b.md"', [{ path: 'C:\\Users\\made-up\\AppData\\Local\\Temp\\a b.md', line: null }]],
    ['%MISSING%\\a.md', []],
    ['%HOME%\\a.md', []],
    ['%REL%\\a.md', []],
    ['%SHARE%\\a.md', []],
    ['/c', []],
    ['/mnt/c/work/a.ts', []],
    ['/usr/bin/env', []],
  ];
  for (const [key, targets] of cases) expect([key, targetsOf(key, ['C:\\work\\demo'], home, env)]).toEqual([key, targets]);
});
