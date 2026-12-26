import { createHash } from 'node:crypto';
import fs from 'node:fs';
import type { FileHandle } from 'node:fs/promises';
import type http from 'node:http';
import path from 'node:path';
import { z } from 'zod';

const latestSchema = z.object({
  versionCode: z.number().int().positive(),
  versionName: z.string().regex(/^[0-9A-Za-z.+-]{1,40}$/),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  size: z.number().int().positive().max(64 * 1024 * 1024),
  file: z.string().regex(/^harness-\d{1,9}\.apk$/),
  signer: z.string().regex(/^[0-9a-f]{64}$/),
});

type Latest = z.infer<typeof latestSchema>;

const style = `
body { margin: 0; background: radial-gradient(circle at 1px 1px, rgba(255, 255, 255, .045) 1px, transparent 1.6px) 0 0 / 22px 22px #0f0f0f; color: #ebebe8; font: 16px/1.5 system-ui, sans-serif; }
main { max-width: 28rem; margin: 0 auto; padding: 2rem 1.25rem; }
h1 { font-size: 1.6rem; margin: 0 0 1.5rem; }
a.button { display: block; margin: 0 0 1rem; padding: 1.1rem 1rem; border-radius: 3px; text-align: center; font-size: 1.2rem; font-weight: 600; text-decoration: none; color: #1d130c; background: linear-gradient(90deg, #e6544f, #f5733b); }
a.button.second { color: #ebebe8; background: #1b1b1b; border: 1px solid #2c2c2c; }
a.button[aria-disabled="true"] { opacity: 0.4; pointer-events: none; }
p { margin: 0 0 1rem; color: #a3a39e; }
p.note { color: #f4a683; }
ol { padding-left: 1.25rem; color: #a3a39e; }
`;

const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>Harness for the phone</title>
<style>${style}</style>
</head>
<body>
<main>
<h1>Harness for the phone</h1>
<p id="missing" class="note" hidden>The app is not on this phone yet. Tap Get the app first.</p>
<a id="get" class="button second" href="/phone/app.apk" download>Get the app</a>
<p id="version">Looking for the app on the PC...</p>
<a id="open" class="button" href="#" aria-disabled="true">Open the app</a>
<p id="code">Open this page from the QR code on the Devices page of the PC.</p>
<ol>
<li>Tap Get the app and install it. Android asks one time to allow installs from your browser.</li>
<li>Come back to this page and tap Open the app. The app pairs with this PC.</li>
</ol>
</main>
<script src="/phone/phone.js"></script>
</body>
</html>
`;

const script = `"use strict";
(function () {
  var byId = function (id) { return document.getElementById(id); };
  var code = null;
  try {
    var raw = decodeURIComponent(location.hash.slice(1)).toUpperCase().replace(/[\\s-]/g, "").replace(/[IL]/g, "1").replace(/O/g, "0");
    if (/^[0-9A-HJKMNP-TV-Z]{12}$/.test(raw)) code = raw;
  } catch (error) {
    code = null;
  }
  if (new URLSearchParams(location.search).get("app") === "missing") byId("missing").hidden = false;
  var open = byId("open");
  if (code !== null) {
    var shown = code.slice(0, 4) + "-" + code.slice(4, 8) + "-" + code.slice(8);
    var fallback = location.origin + "/phone?app=missing#" + shown;
    open.setAttribute("href", "intent://pair?origin=" + encodeURIComponent(location.origin) + "&code=" + shown + "#Intent;scheme=harness;package=app.harness.phone;S.browser_fallback_url=" + encodeURIComponent(fallback) + ";end");
    open.setAttribute("aria-disabled", "false");
    byId("code").textContent = "Pairing code " + shown + ". It works one time, for a few minutes.";
  }
  fetch("/phone/latest.json", { cache: "no-store" }).then(function (response) {
    if (!response.ok) throw new Error(String(response.status));
    return response.json();
  }).then(function (latest) {
    byId("version").textContent = "Harness " + latest.versionName + " (build " + latest.versionCode + "), " + Math.ceil(latest.size / 1024) + " KB";
  }).catch(function () {
    byId("version").textContent = "This PC has no app build yet. On the PC, run npm run android.";
    byId("get").setAttribute("aria-disabled", "true");
  });
})();
`;

const styleHash = createHash('sha256').update(style).digest('base64');

const pageSecurity = `default-src 'none'; script-src 'self'; style-src 'sha256-${styleHash}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;

const fileSecurity = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

const headers = (type: string, security: string, extra: Record<string, string | number> = {}): Record<string, string | number> => ({
  'Content-Type': type,
  'Content-Security-Policy': security,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Cache-Control': 'no-cache',
  ...extra,
});

function send(req: http.IncomingMessage, res: http.ServerResponse, status: number, type: string, security: string, body: string): void {
  const bytes = Buffer.from(body, 'utf8');
  res.writeHead(status, headers(type, security, { 'Content-Length': bytes.length }));
  res.end(req.method === 'HEAD' ? undefined : bytes);
}

function readLatest(dataDir: string): Latest | null {
  try {
    const parsed = latestSchema.safeParse(JSON.parse(fs.readFileSync(path.join(dataDir, 'android', 'latest.json'), 'utf8')));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

const notFound = (req: http.IncomingMessage, res: http.ServerResponse): void => send(req, res, 404, 'text/plain; charset=utf-8', fileSecurity, 'Not found.');

async function sendApk(req: http.IncomingMessage, res: http.ServerResponse, dataDir: string): Promise<void> {
  const latest = readLatest(dataDir);
  if (latest === null) return notFound(req, res);
  let handle: FileHandle;
  try {
    handle = await fs.promises.open(path.join(dataDir, 'android', latest.file), 'r');
  } catch {
    return notFound(req, res);
  }
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) {
      await handle.close();
      return notFound(req, res);
    }
    res.writeHead(200, headers('application/vnd.android.package-archive', fileSecurity, { 'Content-Length': stat.size, 'Content-Disposition': `attachment; filename="${latest.file}"` }));
    if (req.method === 'HEAD') {
      await handle.close();
      res.end();
      return;
    }
    const stream = handle.createReadStream();
    stream.on('error', () => res.destroy());
    res.on('close', () => stream.destroy());
    stream.pipe(res);
  } catch {
    await handle.close().catch(() => {});
    if (res.headersSent) res.destroy();
    else notFound(req, res);
  }
}

export async function servePhone(req: http.IncomingMessage, res: http.ServerResponse, dataDir: string): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, headers('text/plain; charset=utf-8', fileSecurity, { Allow: 'GET, HEAD' }));
    res.end('The method is wrong.');
    return;
  }
  let pathname: string;
  try {
    pathname = new URL(req.url ?? '', 'http://127.0.0.1').pathname;
  } catch {
    return notFound(req, res);
  }
  if (pathname === '/phone' || pathname === '/phone/') return send(req, res, 200, 'text/html; charset=utf-8', pageSecurity, page);
  if (pathname === '/phone/phone.js') return send(req, res, 200, 'text/javascript; charset=utf-8', fileSecurity, script);
  if (pathname === '/phone/latest.json') {
    const latest = readLatest(dataDir);
    if (latest === null) return notFound(req, res);
    const { versionCode, versionName, sha256, size, signer } = latest;
    return send(req, res, 200, 'application/json; charset=utf-8', fileSecurity, JSON.stringify({ versionCode, versionName, sha256, size, signer }));
  }
  if (pathname === '/phone/app.apk') return sendApk(req, res, dataDir);
  return notFound(req, res);
}
