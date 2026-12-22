import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';

const brotli = promisify(zlib.brotliCompress);

const packable: ReadonlySet<string> = new Set(['.js', '.css', '.svg', '.json', '.html']);

const keepLimit = 200;

export const remoteDeflate = { threshold: 2048, serverNoContextTakeover: true, clientNoContextTakeover: true, concurrencyLimit: 4, zlibDeflateOptions: { level: 4 } };

export type Packed = (file: string, body: Buffer, accepts: string | string[] | undefined) => Promise<{ encoding: 'br' | null; body: Buffer }>;

export const takesBrotli = (accepts: string | string[] | undefined): boolean =>
  String(accepts ?? '')
    .split(',')
    .some((part) => /^\s*br\s*(?:;\s*q=(?!0(?:\.0*)?\s*$)[0-9.]+\s*)?$/i.test(part));

export function createPacked(): Packed {
  const kept = new Map<string, { size: number; body: Promise<Buffer> }>();
  return async (file, body, accepts) => {
    if (!takesBrotli(accepts) || !packable.has(path.extname(file))) return { encoding: null, body };
    const known = kept.get(file);
    if (known !== undefined && known.size === body.length) return { encoding: 'br', body: await known.body };
    if (kept.size >= keepLimit) kept.clear();
    const packing = brotli(body, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 6, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: body.length } });
    kept.set(file, { size: body.length, body: packing });
    try {
      return { encoding: 'br', body: await packing };
    } catch {
      kept.delete(file);
      return { encoding: null, body };
    }
  };
}
