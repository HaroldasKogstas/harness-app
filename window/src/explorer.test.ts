import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { copyFile, defaultSize, explorerPlace, explorerTarget, type ExplorerDisplay, showInExplorer } from './explorer.ts';

const main: ExplorerDisplay = { workArea: { x: 0, y: 0, width: 2400, height: 1300 }, physical: { x: 0, y: 0, width: 2400, height: 1300 }, scaleFactor: 1 };
const left: ExplorerDisplay = { workArea: { x: -2000, y: -200, width: 2000, height: 1200 }, physical: { x: -3000, y: -300, width: 3000, height: 1800 }, scaleFactor: 1.5 };
const portrait: ExplorerDisplay = { workArea: { x: 2400, y: -150, width: 1000, height: 1800 }, physical: { x: 2400, y: -150, width: 1000, height: 1800 }, scaleFactor: 1 };
const displays = [main, left, portrait];
const found = { width: 1200, height: 800, dpi: 96 };

test('the Explorer window centers on the pointer, in physical pixels of the screen under the pointer', () => {
  expect(explorerPlace(displays, { x: 1200, y: 650 }, found)).toEqual({ x: 600, y: 250, width: 1200, height: 800 });
});

test('at an edge of a screen, the whole window stays inside the work area of that screen', () => {
  expect(explorerPlace(displays, { x: 2390, y: 1290 }, found)).toEqual({ x: 1200, y: 500, width: 1200, height: 800 });
  expect(explorerPlace(displays, { x: 5, y: 5 }, found)).toEqual({ x: 0, y: 0, width: 1200, height: 800 });
});

test('on a narrow portrait screen, a wide window shrinks to the width of the work area', () => {
  expect(explorerPlace(displays, { x: 2900, y: 600 }, { width: 1500, height: 900, dpi: 96 })).toEqual({ x: 2400, y: 150, width: 1000, height: 900 });
});

test('a window moves between two screens of a different scale with the same size in DIP', () => {
  expect(explorerPlace(displays, { x: -1000, y: 400 }, found)).toEqual({ x: -2400, y: 0, width: 1800, height: 1200 });
  expect(explorerPlace(displays, { x: 1200, y: 650 }, { width: 1800, height: 1200, dpi: 144 })).toEqual({ x: 600, y: 250, width: 1200, height: 800 });
  expect(explorerPlace(displays, { x: -10, y: 950 }, found)).toEqual({ x: -1800, y: 300, width: 1800, height: 1200 });
});

test('a pointer outside all screens uses the nearest screen, and a window with no real size gets the default size', () => {
  expect(explorerPlace(displays, { x: 600, y: 5000 }, { width: 160, height: 28, dpi: 144 })).toEqual({ x: 50, y: 550, width: defaultSize.width, height: defaultSize.height });
  expect(explorerPlace([], { x: 0, y: 0 }, found)).toBeNull();
});

test('the window shell opens only an existing local path: a file to select, or a folder to open', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-explorer-'));
  const file = path.join(folder, 'a b.txt');
  fs.writeFileSync(file, 'x');
  try {
    expect(explorerTarget({ mode: 'select', path: file })).toEqual({ folder, tail: `/select,"${file}"` });
    expect(explorerTarget({ mode: 'folder', path: `${folder}\\` })).toEqual({ folder, tail: /\s/.test(folder) ? `"${folder}"` : folder });
    expect(explorerTarget({ mode: 'folder', path: file })).toMatch(/not a folder/);
    expect(explorerTarget({ mode: 'select', path: path.join(folder, 'gone.txt') })).toMatch(/not there/);
    expect(explorerTarget({ mode: 'select', path: '\\\\server\\share\\a.txt' })).toMatch(/full local path/);
    expect(explorerTarget({ mode: 'select', path: 'C:\\a"b.txt' })).toMatch(/full local path/);
    expect(explorerTarget({ mode: 'run', path: file })).toBe('The request is not valid.');
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('a second click on Show in Explorer while the window opens starts no second helper, which would move the same window', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-explorer-'));
  const events: string[] = [];
  const show = (): void => showInExplorer({ request: { mode: 'folder', path: folder }, helper: process.execPath, explorer: 'none', front: false, place: () => null, log: (event) => void events.push(event) });
  try {
    show();
    show();
    expect(events).toEqual(['explorer-repeated']);
    await expect.poll(() => events).toContain('explorer-helper-ended');
    show();
    expect(events.filter((event) => event === 'explorer-repeated')).toHaveLength(1);
    await expect.poll(() => events.filter((event) => event === 'explorer-helper-ended')).toHaveLength(2);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('when Windows does not start the helper, for example because Windows Security blocks it, Show in Explorer opens the plain Explorer', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-explorer-'));
  const helper = path.join(folder, 'blocked.exe');
  const events: string[] = [];
  fs.writeFileSync(helper, 'no program');
  try {
    showInExplorer({ request: { mode: 'folder', path: folder }, helper, explorer: process.execPath, front: false, place: () => null, log: (event) => void events.push(event) });
    expect(events).toEqual(['explorer-failed']);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('a file copy in a test writes one line to the dev clipboard file and never starts the helper, and a missing or remote path gives a notice', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-copy-file-'));
  const file = path.join(folder, 'a b.txt');
  const board = path.join(folder, 'dev-clipboard.txt');
  fs.writeFileSync(file, 'x');
  try {
    expect(await copyFile(file, path.join(folder, 'no-helper.exe'), board)).toBeNull();
    expect(fs.readFileSync(board, 'utf8')).toBe(`file: ${file}`);
    expect(await copyFile(path.join(folder, 'gone.txt'), null, board)).toBe(`This path is not there: ${path.join(folder, 'gone.txt')}`);
    expect(await copyFile('\\\\server\\share\\a.txt', null, board)).toMatch(/full local path/);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});
