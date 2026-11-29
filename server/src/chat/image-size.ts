import fs from 'node:fs';

export type ImageSize = { width: number; height: number };

const headBytes = 65536;

function headOf(file: string): Buffer | null {
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const head = Buffer.alloc(headBytes);
      return head.subarray(0, fs.readSync(fd, head, 0, headBytes, 0));
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return null;
  }
}

function jpegSize(head: Buffer): ImageSize | null {
  let at = 2;
  while (at + 9 < head.length && head[at] === 0xff) {
    const marker = head[at + 1] ?? 0;
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { width: head.readUInt16BE(at + 7), height: head.readUInt16BE(at + 5) };
    at += 2 + head.readUInt16BE(at + 2);
  }
  return null;
}

function sizeOf(head: Buffer): ImageSize | null {
  const text = (from: number, to: number): string => head.toString('latin1', from, to);
  if (head.length >= 24 && head.readUInt32BE(0) === 0x89504e47) return { width: head.readUInt32BE(16), height: head.readUInt32BE(20) };
  if (head.length >= 10 && text(0, 3) === 'GIF') return { width: head.readUInt16LE(6), height: head.readUInt16LE(8) };
  if (head.length >= 26 && text(0, 2) === 'BM') return { width: head.readInt32LE(18), height: Math.abs(head.readInt32LE(22)) };
  if (head.length >= 30 && text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') {
    const kind = text(12, 16);
    if (kind === 'VP8X') return { width: 1 + head.readUIntLE(24, 3), height: 1 + head.readUIntLE(27, 3) };
    if (kind === 'VP8L') {
      const bits = head.readUInt32LE(21);
      return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) };
    }
    if (kind === 'VP8 ') return { width: head.readUInt16LE(26) & 0x3fff, height: head.readUInt16LE(28) & 0x3fff };
  }
  if (head.length >= 4 && head[0] === 0xff && head[1] === 0xd8) return jpegSize(head);
  return null;
}

export function imageSizeOf(file: string): ImageSize | null {
  const head = headOf(file);
  const size = head === null ? null : sizeOf(head);
  return size !== null && size.width > 0 && size.height > 0 ? size : null;
}
