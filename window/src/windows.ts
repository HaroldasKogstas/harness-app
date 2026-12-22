import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { appUserModelId } from './identity.ts';
import { areaOf, recenterWindow, restoreWindow, WindowState, writeJson, type Rect } from './placement.ts';

export const windowMin = { width: 1024, height: 640 };

const WindowsFile = z.object({ bounds: z.record(z.string(), WindowState).catch({}).optional(), gitShortcut: z.boolean().optional(), harnessShortcut: z.boolean().optional(), shortcuts: z.record(z.string(), z.array(z.string())).catch({}).optional() });

export type WindowsFile = z.infer<typeof WindowsFile>;

export function readWindowsFile(file: string): WindowsFile {
  try {
    return WindowsFile.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch {
    return {};
  }
}

export function updateWindowsFile(file: string, change: (current: WindowsFile) => WindowsFile): void {
  writeJson(file, change(readWindowsFile(file)));
}

export const boundsKey = (window: { id: string; preset: string | null }): string => (window.preset === null ? window.id : `preset:${window.preset}`);

export function presetOf(argv: readonly string[]): string | null {
  const id = argv.find((arg) => arg.startsWith('--window='))?.slice('--window='.length) ?? '';
  return /^[\w-]{1,64}$/.test(id) ? id : null;
}

export const presetAppId = (preset: string): string => `${appUserModelId}.Window.${preset.replace(/[^A-Za-z0-9]/g, '')}`;

export const shortcutFolder = (env: Record<string, string | undefined>, dataDir: string, desktop: () => string): string => (env.HARNESS_DATA_DIR === undefined ? desktop() : path.join(dataDir, 'shortcuts'));

export function shortcutAllowed(env: Record<string, string | undefined>, dataDir: string, folder: string): boolean {
  if (!path.isAbsolute(folder)) return false;
  if (env.HARNESS_DATA_DIR === undefined) return true;
  const inside = path.relative(path.resolve(dataDir), path.resolve(folder));
  return !inside.startsWith('..') && !path.isAbsolute(inside);
}

export const shortcutName = (name: string): string => name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '') || 'Harness window';

const clamp = (value: number, low: number, high: number): number => Math.min(Math.max(value, low), high);

export function fitPlace(areas: readonly Rect[], place: Rect): Rect {
  const area = areaOf(areas, { x: place.x, y: place.y, width: 1, height: 1 }) ?? areaOf(areas, place) ?? areas[0];
  if (area === undefined) return place;
  const width = Math.min(Math.max(place.width, windowMin.width), area.width);
  const height = Math.min(Math.max(place.height, windowMin.height), area.height);
  return { x: clamp(place.x, area.x, area.x + area.width - width), y: clamp(place.y, area.y, area.y + area.height - height), width, height };
}

export function extraBounds(areas: readonly Rect[], saved: WindowState | null, place: Rect | undefined, from: Rect | null): WindowState {
  const restored = restoreWindow(areas, saved);
  if (restored !== null) return restored;
  if (place !== undefined) return { bounds: fitPlace(areas, place), maximized: false };
  const own = from === null ? areas[0] : (areaOf(areas, from) ?? areas[0]);
  if (saved !== null && own !== undefined) return recenterWindow(own, saved);
  const base = from ?? areas[0] ?? { x: 0, y: 0, width: 1100, height: 800 };
  return { bounds: fitPlace(areas, { x: base.x + 32, y: base.y + 32, width: 1600, height: 1000 }), maximized: false };
}

export function placeIcon(shipped: string, folder: string): string | null {
  try {
    const bytes = fs.readFileSync(shipped);
    const hash = crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 8);
    const placed = path.join(folder, `${path.basename(shipped, '.ico')}-${hash}.ico`);
    fs.mkdirSync(folder, { recursive: true });
    if (!fs.existsSync(placed) || !fs.readFileSync(placed).equals(bytes)) fs.writeFileSync(placed, bytes);
    return placed;
  } catch {
    return null;
  }
}

export const withShortcut = (current: WindowsFile, preset: string, file: string): WindowsFile => {
  const files = current.shortcuts?.[preset] ?? [];
  return files.some((known) => known.toLowerCase() === file.toLowerCase()) ? current : { ...current, shortcuts: { ...current.shortcuts, [preset]: [...files, file] } };
};

export type ShortcutLink = { target: string; args?: string; icon?: string };

export function shortcutCheck(link: ShortcutLink | null, exe: string, preset: string, icon: string): 'gone' | 'same' | 'update' {
  if (link === null || link.target.toLowerCase() !== exe.toLowerCase() || !(link.args ?? '').split(/\s+/).includes(`--window=${preset}`)) return 'gone';
  return (link.icon ?? '').toLowerCase() === icon.toLowerCase() ? 'same' : 'update';
}
