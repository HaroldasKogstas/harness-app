import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Duplex } from 'node:stream';
import { expect, test } from 'vitest';
import { loadIdentity } from './identity.ts';
import { createDeviceRoutes, startDeviceListener } from './listener.ts';
import { createSigner, signedHeaders, signedText, streamHash } from './signed.ts';
import type { Device } from './trust.ts';

test('a request whose body does not end is cut, and only a stream with a good signature can take longer', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-listener-'));
  const [pc, phone] = ['pc', 'phone'].map((name) => loadIdentity(path.join(tmp, name), () => {}));
  if (pc === undefined || phone === undefined) throw new Error('no identity');
  const routes = createDeviceRoutes();
  const got: number[] = [];
  routes.add({ path: '/open', methods: ['POST'], proof: 'none', handle: (_req, res) => void res.end('open') });
  routes.add({
    path: '/stream',
    methods: ['POST'],
    proof: 'stream',
    async handle(req, res) {
      let bytes = 0;
      for await (const chunk of req) bytes += (chunk as Buffer).length;
      got.push(bytes);
      res.end('stream');
    },
  });
  const trust = { trusted: (deviceId: string) => (deviceId === phone.deviceId ? ({ deviceId, publicKey: phone.publicKey } as Device) : null) };
  const listener = await startDeviceListener({ port: 0, routes, signer: createSigner({ identity: pc, trust }), address: () => ({ hosts: [], origins: [], owner: null }), requestMs: 150 });
  const slow = (url: string, headers: Record<string, string>): Promise<string> =>
    new Promise((resolve) => {
      const req = http.request({ host: '127.0.0.1', port: listener.port, method: 'POST', path: url, headers: { ...headers, 'content-length': 10 } }, (res) => {
        let body = '';
        res.on('data', (chunk) => (body += String(chunk)));
        res.on('end', () => resolve(`${res.statusCode ?? 0} ${body}`));
        res.on('error', () => resolve('cut'));
      });
      req.on('error', () => resolve('cut'));
      req.write('12345');
      setTimeout(() => req.end('67890'), 500);
    });
  const headers = (hash: string): Record<string, string> => {
    const [time, nonce] = [String(Date.now()), hash === streamHash ? 'A'.repeat(22) : 'B'.repeat(22)];
    return { [signedHeaders.device]: phone.deviceId, [signedHeaders.time]: time, [signedHeaders.nonce]: nonce, [signedHeaders.signature]: phone.sign(signedText('POST', '/stream', time, nonce, hash, pc.deviceId)) };
  };
  try {
    expect(await slow('/open', {})).toBe('cut');
    expect(await slow('/stream', headers('0'.repeat(64)))).not.toContain('200');
    expect(await slow('/stream', headers(streamHash))).toBe('200 stream');
    expect(got).toEqual([10]);
  } finally {
    await listener.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('a close ends the open links of other devices, so a restart does not wait for them', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-listener-'));
  const pc = loadIdentity(path.join(tmp, 'pc'), () => {});
  const routes = createDeviceRoutes();
  routes.setFallback({
    request: () => false,
    upgrade: (_req, socket) => {
      socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');
      return true;
    },
  });
  const listener = await startDeviceListener({ port: 0, routes, signer: createSigner({ identity: pc, trust: { trusted: () => null } }), address: () => ({ hosts: [], origins: [], owner: null }) });
  const link = await new Promise<Duplex>((resolve) => {
    const req = http.request({ host: '127.0.0.1', port: listener.port, path: '/ws', headers: { Connection: 'Upgrade', Upgrade: 'websocket' } });
    req.on('upgrade', (_res, socket) => resolve(socket));
    req.end();
  });
  link.on('error', () => {});
  const ended = new Promise((resolve) => link.once('close', () => resolve('ended')));

  const closed = await Promise.race([listener.close().then(() => 'closed'), new Promise((resolve) => setTimeout(() => resolve('late'), 2000))]);

  link.destroy();
  fs.rmSync(tmp, { recursive: true, force: true });
  expect(closed).toBe('closed');
  expect(await ended).toBe('ended');
});
