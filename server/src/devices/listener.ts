import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import type { Log } from '@harness/protocol/log';
import type { Signer } from './signed.ts';
import type { Device } from './trust.ts';

export const bodyLimit = 64 * 1024;

export const requestMs = 30_000;

const pairWindowMs = 60_000;

const pairLimit = 30;

export type RouteContext = { device: Device | null; body: Buffer };

export type DeviceRoute = {
  path: string;
  prefix?: boolean;
  methods: readonly string[];
  proof: 'none' | 'signed' | 'stream';
  limit?(req: http.IncomingMessage): number;
  handle(req: http.IncomingMessage, res: http.ServerResponse, context: RouteContext): void | Promise<void>;
};

export type UpgradeRoute = {
  path: string;
  proof: 'signed';
  upgrade(req: http.IncomingMessage, socket: Duplex, head: Buffer, context: { device: Device }): void;
};

export type FallbackRoute = {
  request(req: http.IncomingMessage, res: http.ServerResponse): boolean;
  upgrade(req: http.IncomingMessage, socket: Duplex, head: Buffer): boolean;
};

export type DeviceRoutes = {
  add(route: DeviceRoute): () => void;
  addUpgrade(route: UpgradeRoute): () => void;
  setFallback(route: FallbackRoute | null): void;
  find(pathname: string): DeviceRoute | null;
  findUpgrade(pathname: string): UpgradeRoute | null;
  fallback(): FallbackRoute | null;
};

export function createDeviceRoutes(): DeviceRoutes {
  const routes: DeviceRoute[] = [];
  const upgrades: UpgradeRoute[] = [];
  let last: FallbackRoute | null = null;
  return {
    add(route) {
      routes.push(route);
      return () => {
        const index = routes.indexOf(route);
        if (index >= 0) routes.splice(index, 1);
      };
    },
    addUpgrade(route) {
      upgrades.push(route);
      return () => {
        const index = upgrades.indexOf(route);
        if (index >= 0) upgrades.splice(index, 1);
      };
    },
    setFallback(route) {
      last = route;
    },
    find: (pathname) => routes.find((route) => (route.prefix === true ? pathname === route.path || pathname.startsWith(route.path.endsWith('/') ? route.path : `${route.path}/`) : pathname === route.path)) ?? null,
    findUpgrade: (pathname) => upgrades.find((route) => route.path === pathname) ?? null,
    fallback: () => last,
  };
}

export const apiHeaders = (): Record<string, string> => ({
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
});

export function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  if (res.headersSent) return void res.destroy();
  res.writeHead(status, { ...apiHeaders(), 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(body));
}

export const closeAfter = (req: http.IncomingMessage, res: http.ServerResponse): void => {
  if (res.writableFinished) req.destroy();
  else res.once('finish', () => req.destroy());
};

export const refuseUpgrade = (socket: Duplex, status: 400 | 401 | 403 | 404 | 429, headers: Record<string, string> = {}): void => {
  const text = { 400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 429: 'Too Many Requests' }[status];
  socket.on('error', () => {});
  socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\n${Object.entries(headers).map(([name, value]) => `${name}: ${value}\r\n`).join('')}\r\n`);
};

export type ListenerAddress = { hosts: string[]; origins: string[]; owner: string | null };

export type DeviceListener = { port: number; close(): Promise<void> };

function readBody(req: http.IncomingMessage, limit: number): Promise<Buffer | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let done = false;
    req.on('data', (chunk: Buffer) => {
      if (done) return;
      size += chunk.length;
      if (size > limit) {
        done = true;
        resolve(null);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!done) resolve(Buffer.concat(chunks));
      done = true;
    });
    req.on('error', () => {
      if (!done) resolve(null);
      done = true;
    });
  });
}

const pathnameOf = (url: string | undefined): string | null => {
  if (url === undefined || !url.startsWith('/') || url.startsWith('//')) return null;
  try {
    return new URL(url, 'http://127.0.0.1').pathname;
  } catch {
    return null;
  }
};

export async function startDeviceListener(options: { port: number; routes: DeviceRoutes; signer: Signer; address: () => ListenerAddress; log?: Log; now?: () => number; requestMs?: number }): Promise<DeviceListener> {
  const now = options.now ?? Date.now;
  const log = options.log ?? (() => {});
  const pairTimes: number[] = [];
  let port = options.port;
  const hostOk = (req: http.IncomingMessage): boolean => {
    const host = req.headers.host?.toLowerCase() ?? '';
    return host === `127.0.0.1:${port}` || host === `localhost:${port}` || options.address().hosts.includes(host);
  };
  const originOk = (req: http.IncomingMessage): boolean => {
    const origin = req.headers.origin;
    return origin === undefined || origin === `http://127.0.0.1:${port}` || options.address().origins.includes(origin);
  };
  const ownerOk = (req: http.IncomingMessage): boolean => {
    const login = req.headers['tailscale-user-login'];
    if (login === undefined) return true;
    const owner = options.address().owner;
    return owner !== null && login === owner;
  };
  const pairAllowed = (): boolean => {
    const at = now();
    while (pairTimes.length > 0 && (pairTimes[0] ?? 0) <= at - pairWindowMs) pairTimes.shift();
    if (pairTimes.length >= pairLimit) return false;
    pairTimes.push(at);
    return true;
  };
  const refuse = (req: http.IncomingMessage, res: http.ServerResponse, status: number, reason: string, headers: Record<string, string> = {}) => {
    log('device-refused', { path: pathnameOf(req.url) ?? '?', status, reason });
    for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
    sendJson(res, status, { error: reason });
  };

  async function onRequest(req: http.IncomingMessage, res: http.ServerResponse, streams: () => void): Promise<void> {
    if (!hostOk(req)) return refuse(req, res, 403, 'The host is wrong.');
    if (!ownerOk(req)) return refuse(req, res, 403, 'The Tailscale user is not the owner of this PC.');
    const pathname = pathnameOf(req.url);
    if (pathname === null) return refuse(req, res, 400, 'The path is wrong.');
    const method = req.method ?? 'GET';
    if (method !== 'GET' && method !== 'HEAD' && !originOk(req)) return refuse(req, res, 403, 'The origin is wrong.');
    const route = options.routes.find(pathname);
    if (route === null) {
      if (options.routes.fallback()?.request(req, res) === true) return;
      return refuse(req, res, 404, 'Not found.');
    }
    if (!route.methods.includes(method)) return refuse(req, res, 405, 'The method is wrong.');
    if (pathname.startsWith('/device/pair/') && !pairAllowed()) return refuse(req, res, 429, 'Too many pairing requests. Wait a minute.');
    if (route.proof === 'stream') {
      const verified = options.signer.verifyStream(req);
      if (!verified.ok) {
        refuse(req, res, verified.status, verified.reason, verified.headers);
        return closeAfter(req, res);
      }
      streams();
      return route.handle(req, res, { device: verified.device, body: Buffer.alloc(0) });
    }
    const body = method === 'GET' || method === 'HEAD' ? Buffer.alloc(0) : await readBody(req, route.limit?.(req) ?? bodyLimit);
    if (body === null) {
      refuse(req, res, 413, 'The request is too large.');
      req.destroy();
      return;
    }
    let device: Device | null = null;
    if (route.proof === 'signed') {
      const verified = options.signer.verifySigned(req, body);
      if (!verified.ok) return refuse(req, res, verified.status, verified.reason, verified.headers);
      device = verified.device;
    }
    await route.handle(req, res, { device, body });
  }

  const server = http.createServer((req, res) => {
    const late = setTimeout(() => {
      if (!req.complete) req.destroy();
    }, options.requestMs ?? requestMs);
    const streams = (): void => clearTimeout(late);
    req.once('close', streams);
    onRequest(req, res, streams).catch((error: unknown) => {
      log('device-route-failed', { path: pathnameOf(req.url) ?? '?', error: String(error) });
      if (!res.headersSent) sendJson(res, 500, { error: 'The device listener failed.' });
      else res.destroy();
    });
  });
  const upgraded = new Set<Duplex>();
  server.headersTimeout = 10_000;
  server.requestTimeout = 0;
  server.on('upgrade', (req: http.IncomingMessage, socket: Duplex, head: Buffer) => {
    upgraded.add(socket);
    socket.once('close', () => upgraded.delete(socket));
    const pathname = pathnameOf(req.url);
    const wrong = !hostOk(req) ? 'The host is wrong.' : !originOk(req) ? 'The origin is wrong.' : !ownerOk(req) ? 'The Tailscale user is not the owner of this PC.' : null;
    if (wrong !== null) {
      log('device-refused', { path: pathname ?? '?', status: 403, reason: wrong });
      return refuseUpgrade(socket, 403);
    }
    if (pathname === null) return refuseUpgrade(socket, 400);
    const route = options.routes.findUpgrade(pathname);
    if (route === null) {
      if (options.routes.fallback()?.upgrade(req, socket, head) === true) return;
      return refuseUpgrade(socket, 404);
    }
    const verified = options.signer.verifySigned(req);
    if (!verified.ok) {
      log('device-refused', { path: pathname, status: verified.status, reason: verified.reason });
      return refuseUpgrade(socket, verified.status, verified.headers);
    }
    route.upgrade(req, socket, head, { device: verified.device });
  });
  server.on('clientError', (_error, socket) => socket.destroy());
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
  port = (server.address() as AddressInfo).port;
  return {
    port,
    async close() {
      server.closeAllConnections();
      for (const socket of upgraded) socket.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
