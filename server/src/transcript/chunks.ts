import fs from 'node:fs';

export const chunkBytes = 4 * 1024 * 1024;

export function entries(folder: string): fs.Dirent[] {
  try {
    return fs.readdirSync(folder, { withFileTypes: true });
  } catch {
    return [];
  }
}

export function wholeLinesAt(fd: number, from: number, end: number): Buffer {
  let length = Math.min(chunkBytes, end - from);
  for (;;) {
    const buffer = Buffer.alloc(length);
    const read = fs.readSync(fd, buffer, 0, length, from);
    const last = buffer.lastIndexOf(10, read - 1);
    if (last >= 0) return buffer.subarray(0, last + 1);
    if (read < length || from + length >= end) return buffer.subarray(0, 0);
    length = Math.min(length * 2, end - from);
  }
}
