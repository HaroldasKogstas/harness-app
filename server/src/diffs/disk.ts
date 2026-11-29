import fs from 'node:fs';
import type { DiskFile } from './changes.ts';

export function diskFile(file: string): DiskFile {
  let data: Buffer;
  try {
    data = fs.readFileSync(file);
  } catch {
    return null;
  }
  return data.includes(0) ? { binary: data.length } : { text: data.toString('utf8') };
}
