import zlib from 'node:zlib';
import { expect, test } from 'vitest';
import { createPacked, takesBrotli } from './packed.ts';

test('a client gets a packed file only when it takes brotli', () => {
  expect(['gzip, deflate, br, zstd', 'br', 'br;q=0.8', ' BR '].map(takesBrotli)).toEqual([true, true, true, true]);
  expect([undefined, '', 'gzip', 'br;q=0', 'br; q=0.0', 'brotli', 'abr'].map(takesBrotli)).toEqual([false, false, false, false, false, false, false]);
});

test('a script of the UI goes out packed with the same content, and a font or a client with no brotli gets the file as it is', async () => {
  const packed = createPacked();
  const body = Buffer.from('export const add = (a, b) => a + b;\n'.repeat(500));
  const first = await packed('C:\\work\\ui\\assets\\index-abc.js', body, 'gzip, br');
  expect([first.encoding, first.body.length < body.length / 10, zlib.brotliDecompressSync(first.body).equals(body)]).toEqual(['br', true, true]);
  expect((await packed('C:\\work\\ui\\assets\\index-abc.js', body, 'gzip, br')).body).toBe(first.body);
  expect(await packed('C:\\work\\ui\\assets\\index-abc.js', body, 'gzip')).toEqual({ encoding: null, body });
  expect(await packed('C:\\work\\ui\\assets\\text.woff2', body, 'br')).toEqual({ encoding: null, body });
});
