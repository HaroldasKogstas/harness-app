import os from 'node:os';
import path from 'node:path';
import { isRemotePath } from '@harness/protocol/executables';
import { targetsOf, type Env } from './chat/file-refs.ts';

export const pictureTypes = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.avif']);

export const previewMax = 50 * 1024 * 1024;

export const isPicturePath = (file: string): boolean => pictureTypes.has(path.win32.extname(file).toLowerCase());

export function picturePathOf(key: string, home = os.homedir(), env: Env = process.env): string | null {
  if (key === '' || key.length > 400 || isRemotePath(key)) return null;
  const [target] = targetsOf(key, [], home, env);
  const file = target?.path;
  if (file === undefined || target?.line !== null || isRemotePath(file) || !/^[A-Za-z]:\\/.test(file) || file.indexOf(':', 2) >= 0) return null;
  return isPicturePath(file) ? file : null;
}
