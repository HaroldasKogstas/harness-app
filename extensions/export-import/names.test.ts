import path from 'node:path';
import { expect, test } from 'vitest';
import { cliName, exportPath, fileName } from './names.ts';

test('the CLI name holds the local time and the first Prompt cut to 50 characters, in lowercase, with only a-z, 0-9, and -', () => {
  const now = new Date(2026, 10, 8, 7, 5, 9);
  expect(cliName('Fix the Motor: add 2 knobs, then TEST it all again and again and again!', now)).toBe('2026-11-08-070509-fix-the-motor-add-2-knobs-then-test-it-all-again.md');
  expect(cliName('!!!', now)).toBe('2026-11-08-070509.md');
});

test('a relative name goes to the Session folder, a name with no extension gets .md, and absolute paths and ~ work', () => {
  const folder = path.join('C:', 'work', 'motor');
  const home = path.join('C:', 'Users', 'me');
  expect(exportPath('notes', folder, home)).toBe(path.join(folder, 'notes.md'));
  expect(exportPath('out/notes.txt', folder, home)).toBe(path.join(folder, 'out', 'notes.txt'));
  expect(exportPath('D:\\exports\\talk', folder, home)).toBe(path.join('D:\\exports', 'talk.md'));
  expect(exportPath('~/exports/talk.md', folder, home)).toBe(path.join(home, 'exports', 'talk.md'));
});

test('a name that is not .md or .txt after the default extension, or a relative name that leaves the Session folder, is refused', () => {
  const folder = path.join('C:', 'work', 'motor');
  const home = path.join('C:', 'Users', 'me');
  expect(exportPath('README', folder, home)).toBe(path.join(folder, 'README.md'));
  expect(() => exportPath('package.json', folder, home)).toThrow('only a .md or .txt file, not package.json');
  expect(() => exportPath('D:\\x\\run.bat', folder, home)).toThrow('only a .md or .txt file');
  expect(() => exportPath('../other/notes.md', folder, home)).toThrow('leaves the Session folder');
  expect(() => exportPath('..', folder, home)).toThrow('leaves the Session folder');
});

test('the menu file name drops the characters that Windows refuses', () => {
  expect(fileName('Fix: a/b <c>?')).toBe('Fix a b c');
  expect(fileName('...')).toBe('Session');
});
