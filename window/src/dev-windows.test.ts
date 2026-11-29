import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { copyText, devArea, devExtra, devFit, devPlace, type Screen } from './dev-windows.ts';

const left: Screen = { id: 3, workArea: { x: -2000, y: -200, width: 2000, height: 1200 } };
const main: Screen = { id: 1, workArea: { x: 0, y: 0, width: 2400, height: 1300 } };
const right: Screen = { id: 2, workArea: { x: 2400, y: -150, width: 1000, height: 1800 } };
const screens = [right, main, left];

test('with no place, the window fills the work area of the leftmost display that is not the primary display', () => {
  expect(devPlace(screens, 1, null)).toEqual({ bounds: left.workArea, maximized: false });
  expect(devPlace([main, right], 1, null)).toEqual({ bounds: right.workArea, maximized: false });
});

test('a place on the primary display moves to that display, and a place on another display stays', () => {
  expect(devPlace(screens, 1, { bounds: { x: 100, y: 100, width: 1100, height: 700 }, maximized: true })).toEqual({ bounds: left.workArea, maximized: false });
  const onRight = { bounds: { x: 2410, y: 0, width: 900, height: 700 }, maximized: false };
  expect(devPlace(screens, 1, onRight)).toEqual(onRight);
});

test('with only the primary display, the place stays as it is', () => {
  expect(devPlace([main], 1, null)).toBeNull();
});

test('a test window that is larger than its display, or that leaves it, comes back inside the work area of that display', () => {
  expect(devArea(screens, 1, left.workArea)).toEqual(left.workArea);
  expect(devArea(screens, 1, { x: 100, y: 100, width: 1100, height: 700 })).toBeUndefined();
  expect(devFit({ x: -2000, y: -200, width: 3400, height: 1100 }, left.workArea)).toEqual({ x: -2000, y: -200, width: 2000, height: 1100 });
  expect(devFit({ x: -600, y: 500, width: 1200, height: 1000 }, left.workArea)).toEqual({ x: -1200, y: 0, width: 1200, height: 1000 });
  expect(devFit({ x: -1800, y: 0, width: 1100, height: 700 }, left.workArea)).toEqual({ x: -1800, y: 0, width: 1100, height: 700 });
});

test('each extra window of a test instance opens inside the work area of a display that is not the primary display, never larger than that display', () => {
  expect(devExtra(screens, 1, { x: 600, y: 300, width: 1100, height: 800 })).toEqual({ x: -2000, y: -200, width: 1100, height: 800 });
  expect(devExtra(screens, 1, { x: 100, y: 0, width: 3400, height: 1300 })).toEqual({ x: -2000, y: -200, width: 2000, height: 1200 });
  expect(devExtra(screens, 1, { x: -1300, y: 400, width: 1100, height: 800 })).toEqual({ x: -1300, y: 200, width: 1100, height: 800 });
  expect(devExtra(screens, 1, { x: 2500, y: 100, width: 1100, height: 800 })).toEqual({ x: 2400, y: 100, width: 1000, height: 800 });
  expect(devExtra([main], 1, { x: 600, y: 300, width: 1100, height: 800 })).toEqual({ x: 600, y: 300, width: 1100, height: 800 });
});

test('with the dev-only clipboard file, a copy goes to that file and never to the system clipboard; with none, it goes to the system clipboard', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-clipboard-'));
  try {
    const file = path.join(dir, 'clipboard.txt');
    const system: string[] = [];
    const board = { writeText: (text: string) => void system.push(text) };
    copyText('made-up text', board, file);
    expect(fs.readFileSync(file, 'utf8')).toBe('made-up text');
    expect(system).toEqual([]);
    copyText('more text', board, null);
    expect(system).toEqual(['more text']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
