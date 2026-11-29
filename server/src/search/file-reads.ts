import crypto from 'node:crypto';
import fs from 'node:fs';
import { createReading, readBuffer } from '../transcript/lines.ts';
import type { LinesRead } from './rows.ts';
import { wholeLinesAt } from '../transcript/chunks.ts';

export type FilePoint = { size: number; mtime: number; readTo: number; tail: string };

const tailBytes = 4096;

const hash = (bytes: Buffer): string => crypto.hash('sha1', bytes);

function windowBefore(fd: number, at: number): Buffer {
  const start = Math.max(0, at - tailBytes);
  const buffer = Buffer.alloc(at - start);
  return buffer.subarray(0, fs.readSync(fd, buffer, 0, buffer.length, start));
}

const missing = (error: unknown): boolean => ['ENOENT', 'ENOTDIR'].includes(String((error as NodeJS.ErrnoException | undefined)?.code));

export function startOf(file: string, point: FilePoint): number | 'same' | 'gone' {
  let fd: number;
  try {
    fd = fs.openSync(file, 'r');
  } catch (error) {
    if (missing(error)) return 'gone';
    throw error;
  }
  try {
    const { size, mtimeMs } = fs.fstatSync(fd);
    if (size === point.size && mtimeMs === point.mtime) return 'same';
    if (size < point.readTo) return 0;
    return hash(windowBefore(fd, point.readTo)) === point.tail ? point.readTo : 0;
  } finally {
    fs.closeSync(fd);
  }
}

export function readLines(file: string, from: number, take: (read: LinesRead) => void, sentPrompts?: ReadonlySet<string>): FilePoint {
  const fd = fs.openSync(file, 'r');
  try {
    const { size, mtimeMs } = fs.fstatSync(fd);
    const reading = createReading();
    let window = windowBefore(fd, from);
    let at = from;
    while (at < size) {
      const buffer = wholeLinesAt(fd, at, size);
      if (buffer.length === 0) break;
      readBuffer(buffer, reading, sentPrompts);
      take({ lines: reading.lines.splice(0), customTitles: reading.customTitles.splice(0), aiTitles: reading.aiTitles.splice(0) });
      window = Buffer.concat([window, buffer.subarray(-tailBytes)]).subarray(-tailBytes);
      at += buffer.length;
    }
    return { size, mtime: mtimeMs, readTo: at, tail: hash(window) };
  } finally {
    fs.closeSync(fd);
  }
}
