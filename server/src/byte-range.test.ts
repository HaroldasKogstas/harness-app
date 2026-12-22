import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from 'vitest';
import { byteRangeOf, sendBytes } from './byte-range.ts';

test('a range header gives the part of the file that it names, and a range after the end is bad', () => {
  expect(byteRangeOf(undefined, 100)).toBe('none');
  expect(byteRangeOf('bytes=0-', 100)).toEqual({ from: 0, to: 99 });
  expect(byteRangeOf('bytes=10-19', 100)).toEqual({ from: 10, to: 19 });
  expect(byteRangeOf('bytes=90-500', 100)).toEqual({ from: 90, to: 99 });
  expect(byteRangeOf('bytes=-30', 100)).toEqual({ from: 70, to: 99 });
  expect(byteRangeOf('bytes=-500', 100)).toEqual({ from: 0, to: 99 });
  expect(byteRangeOf('bytes=100-', 100)).toBe('bad');
  expect(byteRangeOf('bytes=5-2', 100)).toBe('bad');
  expect(byteRangeOf('bytes=0-1,4-5', 100)).toBe('none');
  expect(byteRangeOf('bytes=0-', 0)).toBe('bad');
});

test('a media file has its length and its parts, so the audio player knows how long it is and can seek', async () => {
  const server = http.createServer((req, res) => sendBytes(req, res, { 'Content-Type': 'audio/wav' }, Buffer.from('0123456789')));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  try {
    const whole = await fetch(url);
    expect([whole.status, whole.headers.get('content-length'), whole.headers.get('accept-ranges'), await whole.text()]).toEqual([200, '10', 'bytes', '0123456789']);
    const part = await fetch(url, { headers: { Range: 'bytes=4-6' } });
    expect([part.status, part.headers.get('content-range'), await part.text()]).toEqual([206, 'bytes 4-6/10', '456']);
    expect((await fetch(url, { headers: { Range: 'bytes=10-' } })).status).toBe(416);
  } finally {
    server.close();
  }
});
