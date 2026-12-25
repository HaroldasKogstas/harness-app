import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, test, vi } from 'vitest';
import { canGrab, lookOf, readWindowFile, readWindowState, recenterWindow, relaunchArgs, restoreWindow, saveLater, startsHidden, updateWindowFile } from './placement.ts';

const left = { x: -2000, y: -200, width: 2000, height: 1200 };
const main = { x: 0, y: 0, width: 2400, height: 1300 };
const areas = [main, left];

describe('restoreWindow', () => {
  test('with no saved state, the window gets no bounds, so it opens as it always did', () => {
    expect(restoreWindow(areas, null)).toBeNull();
  });

  test('saved bounds on a display come back, with the maximized state', () => {
    const saved = { bounds: { x: -1800, y: -100, width: 1400, height: 900 }, maximized: true };
    expect(restoreWindow(areas, saved)).toEqual(saved);
    const onMain = { bounds: { x: 100, y: 100, width: 1400, height: 900 }, maximized: false };
    expect(restoreWindow(areas, onMain)).toEqual(onMain);
  });

  test('saved bounds that stick out of their display move back inside it, and a size larger than the work area shrinks', () => {
    const saved = { bounds: { x: -1000, y: -200, width: 1400, height: 2000 }, maximized: false };
    expect(restoreWindow(areas, saved)).toEqual({ bounds: { x: -1400, y: -200, width: 1400, height: 1200 }, maximized: false });
  });

  test('saved bounds that are off every display give no bounds', () => {
    expect(restoreWindow(areas, { bounds: { x: -9000, y: 5000, width: 1400, height: 900 }, maximized: false })).toBeNull();
  });
});

test('a window of a display that is gone comes to the middle of the main display with its size and its maximized state', () => {
  expect(recenterWindow(main, { bounds: { x: 5000, y: 300, width: 1400, height: 900 }, maximized: true })).toEqual({ bounds: { x: 500, y: 200, width: 1400, height: 900 }, maximized: true });
  expect(recenterWindow(main, { bounds: { x: 5000, y: 300, width: 3000, height: 2000 }, maximized: false }).bounds).toEqual(main);
});

test('a window counts as lost only when no display shows a part of its top edge that you can drag', () => {
  expect(canGrab(areas, { x: 100, y: 100, width: 1400, height: 900 })).toBe(true);
  expect(canGrab(areas, { x: 2300, y: 100, width: 1400, height: 900 })).toBe(true);
  expect(canGrab(areas, { x: 2390, y: 100, width: 1400, height: 900 })).toBe(false);
  expect(canGrab(areas, { x: 100, y: -300, width: 1400, height: 900 })).toBe(false);
  expect(canGrab(areas, { x: -8, y: -8, width: 2416, height: 1316 })).toBe(true);
  expect(canGrab(areas, { x: 5000, y: 100, width: 1400, height: 900 })).toBe(false);
});

test('a window file that cannot be written throws nothing, so Close still hides the window', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-window-file-'));
  try {
    const file = path.join(dir, 'gone', 'window-state.json');
    expect(() => updateWindowFile(file, { autostartSet: true })).not.toThrow();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the window file keeps the two first-start flags when the bounds change, and a file with only the flags gives no place', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-window-file-'));
  try {
    const file = path.join(dir, 'window-state.json');
    expect(readWindowFile(file)).toEqual({});
    updateWindowFile(file, { autostartSet: true });
    expect(readWindowState(file)).toBeNull();
    updateWindowFile(file, { bounds: { x: 1, y: 2, width: 1100, height: 700 }, maximized: false });
    updateWindowFile(file, { closeNoticeShown: true });
    expect(readWindowFile(file)).toEqual({ autostartSet: true, closeNoticeShown: true, bounds: { x: 1, y: 2, width: 1100, height: 700 }, maximized: false });
    expect(readWindowState(file)).toEqual({ bounds: { x: 1, y: 2, width: 1100, height: 700 }, maximized: false });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a window that was hidden when a restart or a window build stopped it starts hidden, and a normal start shows it', () => {
  expect(startsHidden([], { restartHidden: true })).toBe(true);
  expect(startsHidden(['--hidden'], {})).toBe(true);
  expect(startsHidden([], { restartHidden: false })).toBe(false);
  expect(startsHidden([], {})).toBe(false);
});

test('a restart brings each window back as it was: a minimized window is not hidden, and a window behind your work does not come to the front', () => {
  const window = (minimized: boolean, visible: boolean, focused: boolean) => ({ isMinimized: () => minimized, isVisible: () => visible, isFocused: () => focused });
  expect(lookOf(window(true, false, false))).toBe('minimized');
  expect(lookOf(window(true, true, false))).toBe('minimized');
  expect(lookOf(window(false, false, false))).toBe('hidden');
  expect(lookOf(window(false, true, false))).toBe('behind');
  expect(lookOf(window(false, true, true))).toBe('front');
});

test('a restart of a window shell that the autostart or a window shortcut opened does not hide the main window again, and keeps the other arguments', () => {
  expect(relaunchArgs(['C:\\Harness\\window\\Harness.exe', '--hidden'])).toEqual([]);
  expect(relaunchArgs(['C:\\Harness\\window\\Harness.exe', '--hidden', '--window=git', '--inspect=0'])).toEqual(['--inspect=0']);
  expect(startsHidden(relaunchArgs(['C:\\Harness\\window\\Harness.exe', '--hidden']), {})).toBe(false);
});

test('a move or a resize saves the bounds once after a short wait, and an exit saves them at once', () => {
  vi.useFakeTimers();
  try {
    const save = vi.fn();
    const bounds = saveLater(save, 500);
    bounds.soon();
    vi.advanceTimersByTime(300);
    bounds.soon();
    vi.advanceTimersByTime(300);
    expect(save).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(save).toHaveBeenCalledTimes(1);
    bounds.soon();
    bounds.now();
    expect(save).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(1000);
    expect(save).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});
