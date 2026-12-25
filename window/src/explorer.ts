import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { isDrivePath, isRemotePath } from '@harness/protocol/executables';
import { createLineSplitter } from '@harness/protocol/lines';
import { ExplorerRequest } from '@harness/protocol/programs';

export type Rect = { x: number; y: number; width: number; height: number };
export type Point = { x: number; y: number };
export type ExplorerDisplay = { workArea: Rect; physical: Rect; scaleFactor: number };
export type Found = { width: number; height: number; dpi: number };
export type Target = { folder: string; tail: string };

export const defaultSize = { width: 1100, height: 750 };
const smallest = { width: 400, height: 300 };
const helperMs = 15_000;
const notCopied = 'Windows did not take the file on the clipboard.';

const inside = (point: Point, area: Rect): boolean => point.x >= area.x && point.x < area.x + area.width && point.y >= area.y && point.y < area.y + area.height;

const gap = (point: Point, area: Rect): number => Math.hypot(Math.max(area.x - point.x, 0, point.x - (area.x + area.width - 1)), Math.max(area.y - point.y, 0, point.y - (area.y + area.height - 1)));

export function explorerPlace(displays: readonly ExplorerDisplay[], pointer: Point, found: Found): Rect | null {
  const display = displays.find((item) => inside(pointer, item.workArea)) ?? [...displays].sort((a, b) => gap(pointer, a.workArea) - gap(pointer, b.workArea))[0];
  if (display === undefined) return null;
  const area = display.workArea;
  const own = found.dpi > 0 ? found.dpi / 96 : 1;
  const size = { width: found.width / own, height: found.height / own };
  const wanted = size.width >= smallest.width && size.height >= smallest.height ? size : defaultSize;
  const width = Math.min(wanted.width, area.width);
  const height = Math.min(wanted.height, area.height);
  const x = Math.min(Math.max(pointer.x - width / 2, area.x), area.x + area.width - width);
  const y = Math.min(Math.max(pointer.y - height / 2, area.y), area.y + area.height - height);
  const scale = display.physical.width / area.width;
  const physical = {
    x: Math.round(display.physical.x + (x - area.x) * scale),
    y: Math.round(display.physical.y + (y - area.y) * scale),
    width: Math.round(width * scale),
    height: Math.round(height * scale),
  };
  return {
    ...physical,
    x: Math.min(physical.x, display.physical.x + display.physical.width - physical.width),
    y: Math.min(physical.y, display.physical.y + display.physical.height - physical.height),
  };
}

const plainFolder = (folder: string): string => path.win32.normalize(folder).replace(/(?<=[^:\\])\\+$/, '');

export function explorerTarget(request: unknown): Target | string {
  const parsed = ExplorerRequest.safeParse(request);
  if (!parsed.success) return 'The request is not valid.';
  const { mode, path: target } = parsed.data;
  if (isRemotePath(target) || !isDrivePath(target) || /["\u0000-\u001f]/.test(target)) return `The Harness opens only a full local path with no quote: ${target}`;
  let stat: fs.Stats;
  try {
    stat = fs.statSync(target);
  } catch {
    return `This path is not there: ${target}`;
  }
  if (mode === 'select') return { folder: path.win32.dirname(path.win32.normalize(target)), tail: `/select,"${target}"` };
  if (!stat.isDirectory()) return `This path is not a folder: ${target}`;
  const folder = plainFolder(target);
  return { folder, tail: /\s/.test(folder) ? `"${folder}"` : folder };
}

export function copyFile(file: unknown, helper: string | null, devClipboardFile: string | null): Promise<string | null> {
  if (typeof file !== 'string' || isRemotePath(file) || !isDrivePath(file) || /["\u0000-\u001f]/.test(file)) return Promise.resolve('The Harness copies only a full local path with no quote.');
  if (!fs.existsSync(file)) return Promise.resolve(`This path is not there: ${file}`);
  if (devClipboardFile !== null) {
    fs.writeFileSync(devClipboardFile, `file: ${file}`);
    return Promise.resolve(null);
  }
  if (helper === null || !fs.existsSync(helper)) return Promise.resolve('Copy needs the Explorer window helper of the current build.');
  return new Promise<string | null>((resolve) => {
    execFile(helper, ['copy', file], { windowsHide: true, timeout: helperMs }, (error) => resolve(error === null ? null : notCopied));
  }).catch(() => notCopied);
}

export type ShowOptions = {
  request: unknown;
  helper: string | null;
  explorer: string;
  front: boolean;
  place(found: Found): Rect | null;
  log(event: string, data?: Record<string, unknown>): void;
};

const opening = new Set<string>();

const openPlain = (explorer: string, tail: string): void => void spawn(explorer, [tail], { detached: true, stdio: 'ignore', windowsVerbatimArguments: true }).on('error', () => {}).unref();

export function showInExplorer(options: ShowOptions): void {
  const target = explorerTarget(options.request);
  if (typeof target === 'string') {
    options.log('explorer-refused', { problem: target });
    return;
  }
  if (options.helper === null || !fs.existsSync(options.helper)) {
    options.log('explorer-no-helper', { folder: target.folder });
    openPlain(options.explorer, target.tail);
    return;
  }
  const key = target.tail.toLowerCase();
  if (opening.has(key)) {
    options.log('explorer-repeated', { folder: target.folder });
    return;
  }
  opening.add(key);
  const failed = (error: unknown): void => {
    opening.delete(key);
    options.log('explorer-failed', { error: error instanceof Error ? error.message : String(error) });
    openPlain(options.explorer, target.tail);
  };
  const start = (file: string) => spawn(file, [target.folder, target.tail, options.front ? 'front' : 'back'], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  let child: ReturnType<typeof start>;
  try {
    child = start(options.helper);
  } catch (error) {
    failed(error);
    return;
  }
  const timer = setTimeout(() => child.kill(), helperMs);
  child.on('error', failed);
  child.on('exit', (code, signal) => {
    clearTimeout(timer);
    opening.delete(key);
    if (code !== 0) options.log('explorer-helper-ended', { code, signal });
  });
  child.stdin.on('error', () => {});
  child.stdout.setEncoding('utf8').on(
    'data',
    createLineSplitter((line) => {
      let message: Record<string, unknown>;
      try {
        message = JSON.parse(line) as Record<string, unknown>;
      } catch {
        return;
      }
      if (message.found === true) {
        const place = options.place({ width: Number(message.width), height: Number(message.height), dpi: Number(message.dpi) });
        options.log('explorer-found', { how: message.how, ms: message.ms, place });
        if (place === null) child.stdin.end();
        else child.stdin.end(`${place.x} ${place.y} ${place.width} ${place.height}\n`);
      } else if (message.found === false) options.log('explorer-not-found', { folder: target.folder });
      else if (message.done === true) options.log(message.ok === false ? 'explorer-not-placed' : 'explorer-placed', message);
    }),
  );
}
