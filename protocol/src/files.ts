import fs from 'node:fs';

export const parseJson = (text: string): unknown => JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);

const renameTries = 50;
const renameRetryMs = 20;

export function replaceFile(next: string, file: string): void {
  for (let tries = 1; ; tries++) {
    try {
      fs.renameSync(next, file);
      return;
    } catch (error) {
      if (tries >= renameTries || !['EPERM', 'EACCES', 'EBUSY'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, renameRetryMs);
    }
  }
}
