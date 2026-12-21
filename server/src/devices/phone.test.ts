import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { servePhone } from './phone.ts';

let dataDir: string;
let server: http.Server;
let base: string;
const apk = randomBytes(40_000);

beforeAll(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-phone-'));
  server = http.createServer((req, res) => void servePhone(req, res, dataDir).catch(() => res.writeHead(500).end()));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const writeLatest = (file: string) => {
  const latest = { versionCode: 2, versionName: '0.4.0', sha256: createHash('sha256').update(apk).digest('hex'), size: apk.length, file, signer: 'ab'.repeat(32), source: 'cd'.repeat(32) };
  fs.writeFileSync(path.join(dataDir, 'android', 'latest.json'), JSON.stringify(latest));
};

test('the phone page loads only its own script and gives nothing before a build', async () => {
  const page = await fetch(`${base}/phone`);
  expect(page.status).toBe(200);
  const security = page.headers.get('content-security-policy') ?? '';
  expect(security).toContain("script-src 'self'");
  expect(security).not.toContain('unsafe');
  const html = await page.text();
  const style = /<style>([\s\S]*?)<\/style>/.exec(html)?.[1] ?? '';
  expect(security).toContain(`'sha256-${createHash('sha256').update(style).digest('base64')}'`);
  expect(html).not.toMatch(/<script>/);
  expect(html).toContain('<script src="/phone/phone.js"></script>');
  const script = await fetch(`${base}/phone/phone.js`);
  expect(script.headers.get('content-type')).toContain('text/javascript');
  expect(await script.text()).toContain('package=app.harness.phone;');
  expect((await fetch(`${base}/phone/latest.json`)).status).toBe(404);
  expect((await fetch(`${base}/phone/app.apk`)).status).toBe(404);
  expect((await fetch(`${base}/phone/other`)).status).toBe(404);
  const post = await fetch(`${base}/phone`, { method: 'POST', body: '{}' });
  expect(post.status).toBe(405);
});

test('the phone paths give the release APK and its version and nothing else', async () => {
  fs.mkdirSync(path.join(dataDir, 'android', 'debug'), { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'android', 'harness-2.apk'), apk);
  writeLatest('harness-2.apk');
  const latest = (await (await fetch(`${base}/phone/latest.json`)).json()) as Record<string, unknown>;
  expect(Object.keys(latest).sort()).toEqual(['sha256', 'signer', 'size', 'versionCode', 'versionName']);
  const download = await fetch(`${base}/phone/app.apk`);
  expect(download.headers.get('content-type')).toBe('application/vnd.android.package-archive');
  expect(Buffer.from(await download.arrayBuffer()).equals(apk)).toBe(true);
  const head = await fetch(`${base}/phone/app.apk`, { method: 'HEAD' });
  expect(head.headers.get('content-length')).toBe(String(apk.length));
  expect((await head.arrayBuffer()).byteLength).toBe(0);
  fs.writeFileSync(path.join(dataDir, 'android', 'debug', 'harness-2.apk'), apk);
  fs.writeFileSync(path.join(dataDir, 'secret.apk'), apk);
  for (const file of ['debug/harness-2.apk', '..\\secret.apk', '../secret.apk', 'harness-2.apk.bak']) {
    writeLatest(file);
    expect((await fetch(`${base}/phone/latest.json`)).status).toBe(404);
    expect((await fetch(`${base}/phone/app.apk`)).status).toBe(404);
  }
});
