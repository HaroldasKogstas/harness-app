import type http from 'node:http';

export type ByteRange = { from: number; to: number };

export function byteRangeOf(header: string | undefined, size: number): ByteRange | 'none' | 'bad' {
  const found = header === undefined ? null : /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (found === null || (found[1] === '' && found[2] === '')) return 'none';
  const last = size - 1;
  const from = found[1] === '' ? Math.max(0, size - Number(found[2])) : Number(found[1]);
  const to = found[1] === '' || found[2] === '' ? last : Math.min(last, Number(found[2]));
  return from > last || from > to ? 'bad' : { from, to };
}

export function sendBytes(req: http.IncomingMessage, res: http.ServerResponse, headers: Record<string, string>, body: Buffer): void {
  const range = byteRangeOf(req.headers.range, body.length);
  if (range === 'bad') return void res.writeHead(416, { ...headers, 'Content-Range': `bytes */${body.length}`, 'Content-Length': '0' }).end();
  const part = range === 'none' ? body : body.subarray(range.from, range.to + 1);
  res.writeHead(range === 'none' ? 200 : 206, { ...headers, 'Accept-Ranges': 'bytes', 'Content-Length': String(part.length), ...(range === 'none' ? {} : { 'Content-Range': `bytes ${range.from}-${range.to}/${body.length}` }) });
  res.end(req.method === 'HEAD' ? undefined : part);
}
