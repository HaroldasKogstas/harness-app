import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { extraBounds, fitPlace, placeIcon, presetAppId, presetOf, shortcutAllowed, shortcutCheck, shortcutFolder, shortcutName, withShortcut } from './windows.ts';

test('a changed icon gets a new file in the data folder, so the icon cache of Windows never shows its old picture', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-icons-'));
  const shipped = path.join(root, 'build', 'git.ico');
  const folder = path.join(root, 'data', 'icons');
  fs.mkdirSync(path.dirname(shipped));
  fs.writeFileSync(shipped, 'one');
  const first = placeIcon(shipped, folder);
  expect(placeIcon(shipped, folder)).toBe(first);
  fs.writeFileSync(shipped, 'two');
  const second = placeIcon(shipped, folder);
  expect(second).not.toBe(first);
  expect(path.basename(second!)).toMatch(/^git-[0-9a-f]{8}\.ico$/);
  expect(fs.readFileSync(first!, 'utf8')).toBe('one');
  expect(fs.readFileSync(second!, 'utf8')).toBe('two');
  expect(placeIcon(path.join(root, 'missing.ico'), folder)).toBeNull();
  fs.rmSync(root, { recursive: true, force: true });
});

const left = { x: -2000, y: -200, width: 2000, height: 1200 };
const main = { x: 0, y: 0, width: 2400, height: 1300 };
const areas = [main, left];

test('a test instance writes its shortcuts into the data folder of the instance and never asks for the real Desktop', () => {
  const desktop = (): string => {
    throw new Error('The real Desktop is off limits in a test instance.');
  };
  expect(shortcutFolder({ HARNESS_DATA_DIR: 'C:\\tmp\\instance' }, 'C:\\tmp\\instance', desktop)).toBe(path.join('C:\\tmp\\instance', 'shortcuts'));
  expect(shortcutFolder({}, 'C:\\Users\\me\\AppData\\Local\\Harness', () => 'C:\\Users\\me\\Desktop')).toBe('C:\\Users\\me\\Desktop');
  const instance = { HARNESS_DATA_DIR: 'C:\\tmp\\instance' };
  expect(shortcutAllowed(instance, 'C:\\tmp\\instance', 'C:\\Users\\me\\Desktop')).toBe(false);
  expect(shortcutAllowed(instance, 'C:\\tmp\\instance', 'C:\\tmp\\instance-other')).toBe(false);
  expect(shortcutAllowed(instance, 'C:\\tmp\\instance', 'C:\\tmp\\instance\\shortcuts')).toBe(true);
  expect(shortcutAllowed({}, 'C:\\Users\\me\\AppData\\Local\\Harness', 'C:\\Users\\me\\Desktop')).toBe(true);
  expect(shortcutAllowed({}, 'C:\\Users\\me\\AppData\\Local\\Harness', 'shortcuts')).toBe(false);
});

test('the window argument names a preset, and a bad one is ignored', () => {
  expect(presetOf(['Harness.exe', '--window=git'])).toBe('git');
  expect(presetOf(['Harness.exe', '--hidden'])).toBeNull();
  expect(presetOf(['Harness.exe', '--window=..\\x'])).toBeNull();
  expect(presetAppId('a1b2c3d4')).toBe('HaroldasKogstas.Harness.Window.a1b2c3d4');
  expect(shortcutName('Harness - Git: a/b?')).toBe('Harness - Git a b');
});

test('a new window opens at its place inside the work area of the display under the place, at least at the minimum size', () => {
  expect(fitPlace(areas, { x: -900, y: 900, width: 600, height: 300 })).toEqual({ x: -1024, y: 360, width: 1024, height: 640 });
  expect(fitPlace(areas, { x: 2000, y: 100, width: 1200, height: 800 })).toEqual({ x: 1200, y: 100, width: 1200, height: 800 });
  expect(extraBounds(areas, null, undefined, { x: 100, y: 100, width: 2000, height: 1200 })).toEqual({ bounds: { x: 132, y: 132, width: 1600, height: 1000 }, maximized: false });
  const saved = { bounds: { x: -1800, y: -100, width: 1400, height: 900 }, maximized: true };
  expect(extraBounds(areas, saved, { x: 0, y: 0, width: 1100, height: 700 }, null)).toEqual(saved);
});

test('the icon of a recorded shortcut changes only while that shortcut is still the one that the Harness wrote, and a deleted shortcut is never made again', () => {
  const exe = 'C:/Users/me/AppData/Local/Harness/window/Harness.exe';
  const git = 'C:/Users/me/AppData/Local/Harness/icons/git.ico';
  expect(shortcutCheck({ target: exe, args: '--window=git', icon: 'C:/old/Harness.ico' }, exe, 'git', git)).toBe('update');
  expect(shortcutCheck({ target: exe.toUpperCase(), args: '--window=git', icon: git }, exe, 'git', git)).toBe('same');
  expect(shortcutCheck(null, exe, 'git', git)).toBe('gone');
  expect(shortcutCheck({ target: 'C:/Other/app.exe', args: '--window=git' }, exe, 'git', git)).toBe('gone');
  expect(shortcutCheck({ target: exe, args: '--window=gitx' }, exe, 'git', git)).toBe('gone');
  const once = withShortcut({}, 'git', 'C:/Desk/Harness - Git.lnk');
  expect(withShortcut(once, 'git', 'c:/desk/harness - git.lnk')).toBe(once);
  expect(withShortcut(once, 'git', 'D:/Two.lnk').shortcuts).toEqual({ git: ['C:/Desk/Harness - Git.lnk', 'D:/Two.lnk'] });
});
