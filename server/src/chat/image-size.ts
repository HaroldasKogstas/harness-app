import fs from 'node:fs';

export type ImageSize = { width: number; height: number };

const headBytes = 64;
const jpegSegments = 200;

type Read = (at: number, count: number) => Buffer;

function turned(segment: Buffer): boolean {
  if (segment.length < 14 || segment.toString('latin1', 0, 6) !== 'Exif\0\0') return false;
  const little = segment.toString('latin1', 6, 8) === 'II';
  const short = (at: number): number => (at + 2 > segment.length ? 0 : little ? segment.readUInt16LE(at) : segment.readUInt16BE(at));
  const table = 6 + (little ? segment.readUInt32LE(10) : segment.readUInt32BE(10));
  for (let at = table + 2; at < table + 2 + short(table) * 12; at += 12) if (short(at) === 0x0112) return short(at + 8) >= 5 && short(at + 8) <= 8;
  return false;
}

function jpegSize(read: Read): ImageSize | null {
  let turn = false;
  for (let at = 2, step = 0; step < jpegSegments; step++) {
    const head = read(at, 9);
    if (head.length < 9 || head[0] !== 0xff) return null;
    const marker = head[1] ?? 0;
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const [height, width] = [head.readUInt16BE(5), head.readUInt16BE(7)];
      return turn ? { width: height, height: width } : { width, height };
    }
    const length = head.readUInt16BE(2);
    if (marker === 0xe1 && !turn) turn = turned(read(at + 4, length - 2));
    at += 2 + length;
  }
  return null;
}

function sizeOf(read: Read): ImageSize | null {
  const head = read(0, headBytes);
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
  if (head.length >= 4 && head[0] === 0xff && head[1] === 0xd8) return jpegSize(read);
  return null;
}

export function imageSizeOf(file: string): ImageSize | null {
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const size = sizeOf((at, count) => {
        const part = Buffer.alloc(count);
        return part.subarray(0, fs.readSync(fd, part, 0, count, at));
      });
      return size !== null && size.width > 0 && size.height > 0 ? size : null;
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return null;
  }
}
