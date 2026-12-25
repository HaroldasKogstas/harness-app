import { createHash, randomBytes } from 'node:crypto';
import type http from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import { deviceOrigin, remoteWindowId, shareClasses, sharesFor, TicketRequest, type ShareSet } from '@harness/protocol/devices';
import { bothShares } from '@harness/protocol/remote-access';
import type { Settings } from '@harness/protocol/settings';
import { apiHeaders, sendJson } from './listener.ts';
import type { Device, TrustStore } from './trust.ts';

export const ticketMs = 60_000;

export const remoteIdleMs = 30 * 24 * 60 * 60_000;

export const remoteCookie = 'harness_remote';

export const notSharedText = 'This PC does not share its Sessions with the Device.';

const ticketLimit = 200;

const touchMs = 60 * 60_000;

const secretForm = /^[A-Za-z0-9_-]{43}$/;

export type RemoteSession = { key: string; deviceId: string; via: string | null; hostOrigin: string | null; device: Device; shares(): ShareSet };

export type Closable = { close(code?: number, reason?: string): void };

export type RemoteSessions = {
  ticket(asker: Device, input: unknown): { status: number; body: unknown };
  enter(req: http.IncomingMessage, res: http.ServerResponse): void;
  find(req: http.IncomingMessage): RemoteSession | null;
  track(session: RemoteSession, socket: Closable): () => void;
  check(): void;
  refresh(): void;
  endAll(): void;
};

type Row = { token_hash: string; device_id: string; via_device: string | null; host_origin: string | null; created_at: number; used_at: number };

const columns = 'token_hash, device_id, via_device, host_origin, created_at, used_at';

const hashOf = (secret: string): string => createHash('sha256').update(secret, 'utf8').digest('hex');

export function cookieValue(header: string | undefined, name: string): string | null {
  if (header === undefined) return null;
  for (const part of header.split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
}

export function safeNext(text: string | null): string | null {
  if (text === null || text === '') return '/';
  if (text.length > 2000 || !text.startsWith('/') || /[\\\s]/.test(text) || text.startsWith('//')) return null;
  try {
    return new URL(text, 'http://device.invalid').origin === 'http://device.invalid' ? text : null;
  } catch {
    return null;
  }
}

export function openRemoteSessions(options: {
  db: DatabaseSync;
  trust: Pick<TrustStore, 'trusted' | 'list'>;
  settings: () => Settings['devices'];
  on: () => boolean;
  publicHost: () => string | null;
  now?: () => number;
}): RemoteSessions {
  const now = options.now ?? Date.now;
  const tickets = new Map<string, { deviceId: string; via: string | null; hostOrigin: string | null; expires: number }>();
  const sockets = new Map<Closable, { key: string; shares: ShareSet }>();
  const sharesOf = (device: Device): ShareSet => sharesFor(device.kind, options.settings().shares, device.shares);
  const noShares = (): ShareSet => Object.fromEntries(shareClasses.map((share) => [share, false])) as ShareSet;
  const sameShares = (first: ShareSet, second: ShareSet): boolean => shareClasses.every((share) => first[share] === second[share]);
  const sharesNow = (deviceId: string, via: string | null): ShareSet => {
    const device = options.trust.trusted(deviceId);
    const asker = via === null ? null : options.trust.trusted(via);
    if (device === null || (via !== null && asker === null)) return noShares();
    return asker === null ? sharesOf(device) : bothShares(sharesOf(device), sharesOf(asker));
  };
  const live = (deviceId: string, via: string | null = null): Device | null => {
    const device = options.trust.trusted(deviceId);
    return device !== null && sharesNow(deviceId, via).sessions ? device : null;
  };
  const hostAllowed = (origin: string | null): boolean => {
    if (origin === null) return true;
    const url = new URL(origin);
    if (url.protocol === 'http:') return url.hostname === '127.0.0.1' || url.hostname === 'localhost';
    return options.trust.list().some((device) => device.state === 'trusted' && device.kind === 'pc' && device.origin === origin);
  };
  const remove = (key: string) => options.db.prepare('DELETE FROM remote_sessions WHERE token_hash = ?').run(key);
  const touch = (row: Row) => {
    if (row.used_at + touchMs <= now()) options.db.prepare('UPDATE remote_sessions SET used_at = ? WHERE token_hash = ?').run(now(), row.token_hash);
  };
  const sessionOf = (row: Row): RemoteSession | null => {
    const device = live(row.device_id, row.via_device);
    if (device === null || row.used_at + remoteIdleMs <= now()) return null;
    return { key: row.token_hash, deviceId: row.device_id, via: row.via_device, hostOrigin: row.host_origin, device, shares: () => (options.on() ? sharesNow(row.device_id, row.via_device) : noShares()) };
  };
  const rowOf = (key: string): Row | null => (options.db.prepare(`SELECT ${columns} FROM remote_sessions WHERE token_hash = ?`).get(key) as Row | undefined) ?? null;
  const cookieRow = (req: http.IncomingMessage): Row | null => {
    const secret = cookieValue(req.headers.cookie, remoteCookie);
    return secret === null || !secretForm.test(secret) ? null : rowOf(hashOf(secret));
  };
  const check = () => {
    for (const [socket, held] of sockets) {
      const row = rowOf(held.key);
      const session = row === null ? null : sessionOf(row);
      if (session === null || !options.on()) {
        sockets.delete(socket);
        socket.close(4403, 'The remote session ended.');
      } else if (!sameShares(session.shares(), held.shares)) {
        sockets.delete(socket);
        socket.close(4409, 'The shares changed.');
      }
    }
    for (const row of options.db.prepare(`SELECT ${columns} FROM remote_sessions`).all() as Row[]) {
      if (sessionOf(row) === null) remove(row.token_hash);
    }
  };
  return {
    refresh() {
      for (const socket of sockets.keys()) socket.close(4409, 'The page is new.');
      sockets.clear();
    },
    ticket(asker, input) {
      const parsed = TicketRequest.safeParse(input);
      if (!parsed.success) return { status: 400, body: { error: 'The request has a wrong form.' } };
      const { window, hostOrigin, onBehalfOf } = parsed.data;
      if (onBehalfOf !== undefined && asker.kind !== 'pc') return { status: 403, body: { error: 'Only a PC can ask for another Device.' } };
      const device = onBehalfOf === undefined ? asker : options.trust.trusted(onBehalfOf);
      if (device === null) return { status: 403, body: { error: 'The Device is not trusted here.' } };
      const via = onBehalfOf === undefined ? null : asker.deviceId;
      if (via === device.deviceId) return { status: 400, body: { error: 'A Device cannot ask for itself on behalf of itself.' } };
      if (live(device.deviceId, via) === null) return { status: 403, body: { error: notSharedText } };
      if (hostOrigin !== null && (deviceOrigin(hostOrigin) === null || !hostAllowed(hostOrigin))) return { status: 403, body: { error: 'The frame address is not allowed.' } };
      const at = now();
      for (const [ticket, held] of tickets) if (held.expires <= at) tickets.delete(ticket);
      if (tickets.size >= ticketLimit) return { status: 429, body: { error: 'Too many open tickets.' } };
      const ticket = randomBytes(32).toString('base64url');
      tickets.set(ticket, { deviceId: device.deviceId, via, hostOrigin, expires: at + ticketMs });
      return { status: 200, body: { ticket, expires: at + ticketMs, window: remoteWindowId(device.deviceId, window) } };
    },
    enter(req, res) {
      const url = new URL(req.url ?? '/', 'http://device.invalid');
      const ticket = url.searchParams.get('ticket') ?? '';
      const held = secretForm.test(ticket) ? tickets.get(ticket) : undefined;
      if (held !== undefined) tickets.delete(ticket);
      const next = safeNext(url.searchParams.get('next'));
      if (held === undefined || held.expires <= now()) return sendJson(res, 403, { error: 'The ticket is unknown, used, or too old.' });
      if (next === null) return sendJson(res, 400, { error: 'The next path is not allowed.' });
      if (live(held.deviceId, held.via) === null) return sendJson(res, 403, { error: notSharedText });
      const current = cookieRow(req);
      if (current !== null && sessionOf(current) !== null && current.device_id === held.deviceId && current.via_device === held.via && current.host_origin === held.hostOrigin) {
        touch(current);
        res.writeHead(303, { ...apiHeaders(), Location: next }).end();
        return;
      }
      const secret = randomBytes(32).toString('base64url');
      const at = now();
      options.db.prepare(`INSERT INTO remote_sessions (${columns}) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (token_hash) DO UPDATE SET used_at = excluded.used_at`).run(hashOf(secret), held.deviceId, held.via, held.hostOrigin, at, at);
      const publicHost = options.publicHost();
      const secure = publicHost !== null && req.headers.host?.toLowerCase() === publicHost;
      const cookie = `${remoteCookie}=${secret}; HttpOnly; Path=/; Max-Age=${Math.floor(remoteIdleMs / 1000)}; ${secure ? 'SameSite=None; Secure; Partitioned' : 'SameSite=Lax'}`;
      res.writeHead(303, { ...apiHeaders(), Location: next, 'Set-Cookie': cookie }).end();
    },
    find(req) {
      if (!options.on()) return null;
      const row = cookieRow(req);
      if (row === null) return null;
      const session = sessionOf(row);
      if (session === null) {
        remove(row.token_hash);
        return null;
      }
      touch(row);
      return session;
    },
    track(session, socket) {
      sockets.set(socket, { key: session.key, shares: session.shares() });
      return () => sockets.delete(socket);
    },
    check,
    endAll() {
      tickets.clear();
      options.db.prepare('DELETE FROM remote_sessions').run();
      for (const socket of sockets.keys()) socket.close(4403, 'The Device link is off.');
      sockets.clear();
    },
  };
}
