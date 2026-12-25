import fs from 'node:fs';
import path from 'node:path';
import { isRemotePath } from '@harness/protocol/executables';

const imageTypes = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.avif']);

type Image = { isEmpty(): boolean; toPNG(): Buffer };

export type ImageDeps = {
  fromPath(file: string): Image;
  fromPng(url: string): Image;
  writeImage(image: Image): void;
  devClipboardFile: string | null;
  saveDialog(defaultPath: string, extension: string): Promise<string | null>;
};

export function localImage(file: unknown): file is string {
  if (typeof file !== 'string' || isRemotePath(file) || !/^[A-Za-z]:[\\/]/.test(file) || !imageTypes.has(path.extname(file).toLowerCase())) return false;
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

export function createImageJobs(deps: ImageDeps) {
  return {
    copyImage(file: unknown, png?: unknown): boolean {
      const given = typeof png === 'string' && png.startsWith('data:image/png;base64,');
      if (typeof file !== 'string' || (!localImage(file) && !(given && isRemotePath(file)))) return false;
      if (deps.devClipboardFile !== null) {
        fs.writeFileSync(deps.devClipboardFile, `[image] ${file}`);
        return true;
      }
      const image = given ? deps.fromPng(png) : deps.fromPath(file);
      if (image.isEmpty()) return false;
      deps.writeImage(image);
      return true;
    },
    async saveImage(file: unknown): Promise<string | null> {
      if (!localImage(file)) return null;
      const target = await deps.saveDialog(path.basename(file), path.extname(file).slice(1).toLowerCase());
      if (target === null) return null;
      fs.copyFileSync(file, target);
      return target;
    },
  };
}
