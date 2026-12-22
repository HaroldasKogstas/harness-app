import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { childOf, claimFile, claimFolder, cleanName, partFile, removeParts } from './names.ts';

let folder: string;

beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-names-'));
});

afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

test('a name of the phone becomes a plain Windows name that never holds a path, a device, a stream, or hidden direction marks', () => {
  const names: Array<[string, string]> = [
    ['IMG_0001.jpg', 'IMG_0001.jpg'],
    ['Fotos é 日本.txt', 'Fotos é 日本.txt'],
    ['a:b "c" <d>|e?*.txt', 'a_b _c_ _d__e__.txt'],
    ['..\\..\\Windows\\x.dll', '.._.._Windows_x.dll'],
    ['../x', '.._x'],
    ['C:\\work\\demo', 'C__work_demo'],
    ['file.txt:hidden', 'file.txt_hidden'],
    ['\\\\server\\share', '__server_share'],
    ['trailing. . ', 'trailing'],
    ['...', '_'],
    ['   ', '_'],
    ['', '_'],
    ['NUL', '_NUL'],
    ['con.txt', '_con.txt'],
    ['Com1.tar.gz', '_Com1.tar.gz'],
    ['LPT\u00b9', '_LPT\u00b9'],
    ['aux .txt', '_aux .txt'],
    ['CONIN$', '_CONIN$'],
    ['console.txt', 'console.txt'],
    ['photo\u202egpj.exe', 'photogpj.exe'],
    ['a\u0000b\nc\u007f', 'a_b_c_'],
    ['.nomedia', '.nomedia'],
  ];
  expect(names.map(([given]) => [given, cleanName(given)])).toEqual(names);
});

test('a long name keeps its ending, fits the folder, and never cuts a letter in two', () => {
  const long = cleanName(`${'x'.repeat(300)}.jpeg`);
  expect([long.length, long.endsWith('.jpeg')]).toEqual([200, true]);
  expect(cleanName('y'.repeat(255), 'C'.repeat(150))).toHaveLength(100);
  expect(cleanName('y'.repeat(255), 'C'.repeat(240))).toHaveLength(40);
  expect(cleanName(`a${'\u{1f600}'.repeat(150)}`).isWellFormed()).toBe(true);
});

test('a child never leaves its folder', () => {
  expect(childOf(folder, 'a.txt')).toBe(path.join(folder, 'a.txt'));
  for (const name of ['..', '.', '../x', 'a/b', 'a\\b', '', 'C:\\x']) expect(() => childOf(folder, name), name).toThrow();
});

test('a file or a folder never takes the place of another one: it gets the next free name', async () => {
  fs.writeFileSync(path.join(folder, 'a.txt'), 'old');
  fs.mkdirSync(path.join(folder, 'a (2).txt'));
  expect(path.basename(await claimFile(folder, 'A.txt'))).toBe('A (3).txt');
  expect(fs.readFileSync(path.join(folder, 'a.txt'), 'utf8')).toBe('old');
  fs.mkdirSync(path.join(folder, 'photos.old'));
  expect(path.basename(await claimFolder(folder, 'photos.old'))).toBe('photos.old (2)');
  const both = await Promise.all([claimFile(folder, 'b.txt'), claimFile(folder, 'b.txt')]);
  expect(both.map((file) => path.basename(file)).sort()).toEqual(['b (2).txt', 'b.txt']);
});

test('only the part files of one transfer go, and no other file', async () => {
  const [mine, other] = ['a'.repeat(32), 'b'.repeat(32)];
  const files = [partFile(folder, mine), partFile(folder, mine), partFile(folder, other), path.join(folder, `~harness-${mine}.part`), path.join(folder, 'note.txt')];
  for (const file of files) fs.writeFileSync(file, '');
  await removeParts(folder, mine);
  expect(fs.readdirSync(folder).sort()).toEqual(files.slice(2).map((file) => path.basename(file)).sort());
  await removeParts(path.join(folder, 'gone'), mine);
});
