import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { solidPng } from '../../../test/helpers/png.ts';
import { imageSizeOf } from './image-size.ts';

let tmp: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-image-size-'));
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('the size of an image comes from its header, and a file that is no image or not there has none', () => {
  const write = (name: string, body: Buffer): string => {
    const file = path.join(tmp, name);
    fs.writeFileSync(file, body);
    return file;
  };
  const gif = Buffer.from('GIF89a\x40\x01\xc8\x00', 'latin1');
  const bmp = Buffer.alloc(30);
  bmp.write('BM', 0, 'latin1');
  bmp.writeInt32LE(320, 18);
  bmp.writeInt32LE(-200, 22);
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0xc8, 0x01, 0x40, 0x03, 0, 0, 0, 0]);
  const webp = Buffer.alloc(30);
  webp.write('RIFF', 0, 'latin1');
  webp.write('WEBPVP8X', 8, 'latin1');
  webp.writeUIntLE(319, 24, 3);
  webp.writeUIntLE(199, 27, 3);

  expect(imageSizeOf(write('a.png', solidPng(640, 360, [1, 2, 3])))).toEqual({ width: 640, height: 360 });
  expect(imageSizeOf(write('b.gif', gif))).toEqual({ width: 320, height: 200 });
  expect(imageSizeOf(write('c.bmp', bmp))).toEqual({ width: 320, height: 200 });
  expect(imageSizeOf(write('d.jpg', jpeg))).toEqual({ width: 320, height: 200 });
  expect(imageSizeOf(write('e.webp', webp))).toEqual({ width: 320, height: 200 });
  expect(imageSizeOf(write('f.png', Buffer.from('made-up')))).toBeNull();
  expect(imageSizeOf(path.join(tmp, 'gone.png'))).toBeNull();
});

test('a photo that a phone turned has the size as it shows, also when long data stands before its size', () => {
  const exif = Buffer.alloc(32);
  exif.write('Exif\0\0MM', 0, 'latin1');
  exif.writeUInt16BE(42, 8);
  exif.writeUInt32BE(8, 10);
  exif.writeUInt16BE(1, 14);
  exif.writeUInt16BE(0x0112, 16);
  exif.writeUInt16BE(3, 18);
  exif.writeUInt32BE(1, 20);
  exif.writeUInt16BE(6, 24);
  const segment = (marker: number, body: Buffer): Buffer => {
    const head = Buffer.from([0xff, marker, 0, 0]);
    head.writeUInt16BE(body.length + 2, 2);
    return Buffer.concat([head, body]);
  };
  const frame = segment(0xc0, Buffer.from([8, 0x00, 0xc8, 0x01, 0x40, 3, 0, 0, 0, 0]));
  const file = path.join(tmp, 'photo.jpg');
  fs.writeFileSync(file, Buffer.concat([Buffer.from([0xff, 0xd8]), segment(0xe1, exif), segment(0xe2, Buffer.alloc(60000)), segment(0xe2, Buffer.alloc(60000)), frame]));
  expect(imageSizeOf(file)).toEqual({ width: 200, height: 320 });
});
