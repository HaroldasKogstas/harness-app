import fs from 'node:fs';
import path from 'node:path';
import { isRemotePath } from '@harness/protocol/executables';

export const thumbnailMax = 2048;

const imageTypes = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp']);

type Image = { isEmpty(): boolean; toDataURL(): string; toPNG(): Buffer };

export type ImageDeps = {
  thumbnail(file: string, width: number): Promise<Image>;
  fromPath(file: string): Image;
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
    async thumbnail(file: unknown, width: unknown): Promise<string | null> {
      if (!localImage(file) || typeof width !== 'number' || !Number.isFinite(width) || width < 1) return null;
      try {
        const image = await deps.thumbnail(file, Math.min(Math.round(width), thumbnailMax));
        return image.isEmpty() ? null : image.toDataURL();
      } catch {
        return null;
      }
    },
    copyImage(file: unknown): boolean {
      if (!localImage(file)) return false;
      if (deps.devClipboardFile !== null) {
        fs.writeFileSync(deps.devClipboardFile, `[image] ${file}`);
        return true;
      }
      const image = deps.fromPath(file);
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
