import fs from 'node:fs';
import { z } from 'zod';
import { replaceFile } from '@harness/protocol/files';

const Rect = z.object({ x: z.number().int(), y: z.number().int(), width: z.number().int().positive(), height: z.number().int().positive() });

export type Rect = z.infer<typeof Rect>;

export const WindowState = z.object({ bounds: Rect, maximized: z.boolean() });

export type WindowState = z.infer<typeof WindowState>;

const contains = (area: Rect, x: number, y: number): boolean => x >= area.x && x < area.x + area.width && y >= area.y && y < area.y + area.height;

const clamp = (value: number, low: number, high: number): number => Math.min(Math.max(value, low), high);

export const areaOf = (areas: readonly Rect[], bounds: Rect): Rect | undefined => areas.find((area) => contains(area, bounds.x + bounds.width / 2, bounds.y + bounds.height / 2));

export function restoreWindow(areas: readonly Rect[], saved: WindowState | null): WindowState | null {
  const area = saved === null ? undefined : areaOf(areas, saved.bounds);
  if (saved === null || area === undefined) return null;
  const width = Math.min(saved.bounds.width, area.width);
  const height = Math.min(saved.bounds.height, area.height);
  const x = clamp(saved.bounds.x, area.x, area.x + area.width - width);
  const y = clamp(saved.bounds.y, area.y, area.y + area.height - height);
  return { bounds: { x, y, width, height }, maximized: saved.maximized };
}

export function recenterWindow(area: Rect, saved: WindowState): WindowState {
  const width = Math.min(saved.bounds.width, area.width);
  const height = Math.min(saved.bounds.height, area.height);
  return { bounds: { x: area.x + Math.round((area.width - width) / 2), y: area.y + Math.round((area.height - height) / 2), width, height }, maximized: saved.maximized };
}

const grip = { width: 80, height: 40 };

export function canGrab(areas: readonly Rect[], bounds: Rect): boolean {
  return areas.some((area) => {
    const width = Math.min(bounds.x + bounds.width, area.x + area.width) - Math.max(bounds.x, area.x);
    const height = Math.min(bounds.y + grip.height, area.y + area.height) - Math.max(bounds.y, area.y);
    return width >= grip.width && height >= grip.height / 2;
  });
}

export function writeJson(file: string, value: unknown): void {
  const next = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(next, JSON.stringify(value));
    replaceFile(next, file);
  } catch {
    fs.rmSync(next, { force: true });
  }
}

const WindowLook = z.enum(['front', 'behind', 'minimized', 'hidden']);

export type WindowLook = z.infer<typeof WindowLook>;

export const PageValues = z.record(z.string(), z.string());

export type PageValues = z.infer<typeof PageValues>;

const WindowFile = WindowState.partial().extend({ autostartSet: z.boolean().optional(), closeNoticeShown: z.boolean().optional(), restartHidden: z.boolean().optional(), restart: z.record(z.string(), WindowLook).optional(), pages: z.record(z.string(), PageValues).optional().catch(undefined) });

export type WindowFile = z.infer<typeof WindowFile>;

export function readWindowFile(file: string): WindowFile {
  try {
    return WindowFile.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch {
    return {};
  }
}

export function readWindowState(file: string): WindowState | null {
  const parsed = WindowState.safeParse(readWindowFile(file));
  return parsed.success ? { bounds: parsed.data.bounds, maximized: parsed.data.maximized } : null;
}

export function updateWindowFile(file: string, change: WindowFile): void {
  writeJson(file, { ...readWindowFile(file), ...change });
}

export const startsHidden = (argv: readonly string[], file: WindowFile): boolean => argv.includes('--hidden') || file.restartHidden === true;

export const lookOf = (window: { isMinimized(): boolean; isVisible(): boolean; isFocused(): boolean }): WindowLook => (window.isMinimized() ? 'minimized' : !window.isVisible() ? 'hidden' : window.isFocused() ? 'front' : 'behind');

export const relaunchArgs = (argv: readonly string[]): string[] => argv.slice(1).filter((arg) => arg !== '--hidden' && !arg.startsWith('--window='));

export function saveLater(save: () => void, ms: number): { soon(): void; now(): void } {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const now = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    save();
  };
  return {
    soon() {
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(now, ms);
    },
    now,
  };
}
