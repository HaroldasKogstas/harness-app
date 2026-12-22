import fs from 'node:fs';
import type { BrowserWindow } from 'electron';
import { areaOf, type Rect, type WindowState } from './placement.ts';

export const devWindows = process.env.HARNESS_DEV_WINDOWS_OFF_PRIMARY === '1';

export const devClipboardFile = process.env.HARNESS_DEV_CLIPBOARD_FILE || null;

export const devSoundFile = process.env.HARNESS_DEV_SOUND_FILE || null;

export const devNotifyFile = process.env.HARNESS_DEV_NOTIFY_FILE || null;

export const devDialogFile = process.env.HARNESS_DEV_DIALOG_FILE || null;

export function copyText(text: string, board: { writeText(text: string): void }, file: string | null): void {
  if (file === null) board.writeText(text);
  else fs.writeFileSync(file, text);
}

export type Screen = { id: number; workArea: Rect };

export function devPlace(screens: readonly Screen[], primary: number, place: WindowState | null): WindowState | null {
  const others = screens.filter((screen) => screen.id !== primary).map((screen) => screen.workArea);
  const area = [...others].sort((a, b) => a.x - b.x)[0];
  if (area === undefined || (place !== null && areaOf(others, place.bounds) !== undefined)) return place;
  return { bounds: area, maximized: false };
}

export function devExtra(screens: readonly Screen[], primary: number, bounds: Rect): Rect {
  const others = screens.filter((screen) => screen.id !== primary).map((screen) => screen.workArea);
  const own = areaOf(others, bounds);
  const area = own ?? [...others].sort((a, b) => a.x - b.x)[0];
  if (area === undefined) return bounds;
  return devFit(own === undefined ? { ...bounds, x: area.x, y: area.y } : bounds, area);
}

export function devArea(screens: readonly Screen[], primary: number, bounds: Rect): Rect | undefined {
  return areaOf(
    screens.filter((screen) => screen.id !== primary).map((screen) => screen.workArea),
    bounds,
  );
}

export function devFit(bounds: Rect, area: Rect): Rect {
  const width = Math.min(bounds.width, area.width);
  const height = Math.min(bounds.height, area.height);
  return {
    x: Math.min(Math.max(bounds.x, area.x), area.x + area.width - width),
    y: Math.min(Math.max(bounds.y, area.y), area.y + area.height - height),
    width,
    height,
  };
}

export function devKeepInside(window: BrowserWindow, area: Rect): void {
  let fitting = false;
  const fit = (): void => {
    if (fitting || window.isDestroyed() || window.isMinimized() || window.isMaximized()) return;
    const bounds = window.getBounds();
    const next = devFit(bounds, area);
    const same = (['x', 'y', 'width', 'height'] as const).every((key) => Math.abs(next[key] - bounds[key]) <= 8);
    if (same) return;
    fitting = true;
    window.setBounds(next);
    fitting = false;
  };
  window.setMaximumSize(area.width, area.height);
  window.on('resize', fit);
  window.on('move', fit);
  fit();
}

let tools: BrowserWindow | null = null;

export function devToggleDevTools(window: BrowserWindow, Window: typeof BrowserWindow, area: Rect): void {
  const contents = window.webContents;
  if (tools !== null && !tools.isDestroyed()) {
    contents.closeDevTools();
    tools.destroy();
    tools = null;
    return;
  }
  tools = new Window({ show: false, x: area.x, y: area.y, width: Math.min(1100, area.width), height: Math.min(800, area.height) });
  contents.setDevToolsWebContents(tools.webContents);
  contents.openDevTools({ mode: 'detach', activate: false });
  tools.showInactive();
}
