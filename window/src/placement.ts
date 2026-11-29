import fs from 'node:fs';
import { z } from 'zod';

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

const WindowFile = WindowState.partial().extend({ autostartSet: z.boolean().optional(), closeNoticeShown: z.boolean().optional(), restartHidden: z.boolean().optional() });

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
  fs.writeFileSync(file, JSON.stringify({ ...readWindowFile(file), ...change }));
}

export const startsHidden = (argv: readonly string[], file: WindowFile): boolean => argv.includes('--hidden') || file.restartHidden === true;

export const relaunchArgs = (argv: readonly string[]): string[] => argv.slice(1).filter((arg) => arg !== '--hidden');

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
