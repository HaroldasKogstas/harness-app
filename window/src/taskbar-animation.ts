import fs from 'node:fs';
import path from 'node:path';
import { nativeImage, type BrowserWindow } from 'electron';
import type { AppIcon } from '@harness/protocol/app-icons';
import { frameCount, type IconLook } from '@harness/protocol/taskbar-icon';
import { icoFile, taskbarIconPixels } from './tray-icon.ts';

type TaskbarIcons = { resting(icon: AppIcon): Electron.NativeImage; still(icon: AppIcon): Electron.NativeImage; frames(icon: AppIcon, look: IconLook): Electron.NativeImage[] };

function taskbarIcons(folder: string, restingFile: (icon: AppIcon) => string): TaskbarIcons {
  fs.mkdirSync(folder, { recursive: true });
  const made = new Map<string, Electron.NativeImage>();
  const once = (key: string, make: () => Electron.NativeImage): Electron.NativeImage => {
    const image = made.get(key) ?? make();
    made.set(key, image);
    return image;
  };
  const write = (name: string, icon: AppIcon, frame: number | null, look: IconLook = 'breath'): Electron.NativeImage =>
    once(name, () => {
      const file = path.join(folder, `${name}.ico`);
      fs.writeFileSync(file, icoFile((size) => taskbarIconPixels(size, frame, look, icon)));
      return nativeImage.createFromPath(file);
    });
  const looks = new Map<string, Electron.NativeImage[]>();
  return {
    resting: (icon) => once(`resting-${icon}`, () => nativeImage.createFromPath(restingFile(icon))),
    still: (icon) => write(`${icon}-running`, icon, null),
    frames(icon, look) {
      const key = `${icon}-${look}`;
      const frames = looks.get(key) ?? Array.from({ length: frameCount(look) }, (_, frame) => write(`${key}-${frame}`, icon, frame, look));
      looks.set(key, frames);
      return frames;
    },
  };
}

export type TaskbarAnimation = { show(running: boolean, look: IconLook | null): boolean; frame(tick: number): void; refresh(window: BrowserWindow): void };

export function taskbarAnimation(folder: string, restingFile: (icon: AppIcon) => string, windows: () => BrowserWindow[], iconOf: (window: BrowserWindow) => AppIcon): TaskbarAnimation {
  const icons = taskbarIcons(folder, restingFile);
  let running = false;
  let look: IconLook | null = null;
  let tick = 0;
  const shown = new WeakMap<BrowserWindow, Electron.NativeImage>();
  const imageOf = (icon: AppIcon): Electron.NativeImage => {
    if (!running) return icons.resting(icon);
    if (look === null) return icons.still(icon);
    const frames = icons.frames(icon, look);
    return frames[tick % frames.length]!;
  };
  const paint = (window: BrowserWindow): void => {
    if (window.isDestroyed()) return;
    const image = imageOf(iconOf(window));
    if (shown.get(window) === image) return;
    shown.set(window, image);
    window.setIcon(image);
  };
  const paintAll = (): void => {
    for (const window of windows()) paint(window);
  };
  return {
    refresh: paint,
    show(nextRunning, nextLook) {
      const animated = nextRunning && nextLook !== null;
      if (!animated || !running || look !== nextLook) tick = 0;
      running = nextRunning;
      look = nextRunning ? nextLook : null;
      paintAll();
      return animated;
    },
    frame(next) {
      if (!running || look === null) return;
      tick = next;
      paintAll();
    },
  };
}
