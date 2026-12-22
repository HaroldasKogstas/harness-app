import { createHmac, randomBytes } from 'node:crypto';
import net from 'node:net';
import { createLineSplitter } from '@harness/protocol/lines';
import { sameToken } from '@harness/protocol/pipe-client';

export type HelperAnswer = Record<string, unknown>;

export type AdminLink = {
  up(): boolean;
  admin(): boolean;
  ready(ms: number): Promise<boolean>;
  ask(request: { op: string } & Record<string, unknown>): Promise<HelperAnswer>;
  send(request: { op: string } & Record<string, unknown>): void;
  close(end?: boolean): void;
};

export const helperGone = 'The helper of the Admin mode ended.';

const proveMs = 5000;
const unprovedMax = 4096;

const nonce = (value: unknown): string | null => (typeof value === 'string' && /^[0-9a-f]{64}$/.test(value) ? value : null);

export function adminProof(key: string, side: 'server' | 'helper', first: string, second: string): string {
  return createHmac('sha256', Buffer.from(key, 'hex')).update(`${side}:${first}:${second}`).digest('hex');
}

export function openAdminLink(options: { pipe: string; key: string; onChange(up: boolean): void; onRefused?(reason: string): void }): Promise<AdminLink> {
  const { key, onChange } = options;
  const sockets = new Set<net.Socket>();
  const pending = new Map<number, { resolve(answer: HelperAnswer): void; reject(error: Error): void }>();
  const waiting = new Set<(up: boolean) => void>();
  let helper: net.Socket | null = null;
  let admin = false;
  let last = 0;
  let closed = false;

  const refuse = (socket: net.Socket, reason: string): void => {
    options.onRefused?.(reason);
    socket.destroy();
  };

  const settle = (up: boolean): void => {
    for (const resolve of [...waiting]) resolve(up);
  };

  const connected = (socket: net.Socket): void => {
    sockets.add(socket);
    const own = randomBytes(32).toString('hex');
    let other: string | null = null;
    let size = 0;
    const timer = setTimeout(() => refuse(socket, 'no proof in time'), proveMs);
    const read = (line: string): void => {
      let message: Record<string, unknown>;
      try {
        message = JSON.parse(line) as Record<string, unknown>;
      } catch {
        return refuse(socket, 'not a message');
      }
      if (socket === helper) {
        const call = pending.get(Number(message.id));
        pending.delete(Number(message.id));
        return call?.resolve(message);
      }
      if (other === null) {
        other = nonce(message.nonce);
        if (message.op !== 'hello' || other === null) return refuse(socket, 'no hello');
        socket.write(`${JSON.stringify({ nonce: own, proof: adminProof(key, 'server', other, own) })}\n`);
        return;
      }
      if (message.op !== 'proof' || typeof message.proof !== 'string' || !sameToken(message.proof, adminProof(key, 'helper', own, other))) return refuse(socket, 'a wrong key');
      if (helper !== null) return refuse(socket, 'a second helper');
      clearTimeout(timer);
      helper = socket;
      admin = message.admin === true;
      onChange(true);
      settle(true);
    };
    const split = createLineSplitter((line) => {
      if (!socket.destroyed) read(line);
    });
    socket.on('data', (chunk) => {
      size += chunk.length;
      if (socket !== helper && size > unprovedMax) return refuse(socket, 'too much before the proof');
      split(chunk);
    });
    socket.on('error', () => {});
    socket.on('close', () => {
      clearTimeout(timer);
      sockets.delete(socket);
      if (socket !== helper) return;
      helper = null;
      const calls = [...pending.values()];
      pending.clear();
      for (const call of calls) call.reject(new Error(helperGone));
      if (!closed) onChange(false);
    });
  };

  const server = net.createServer(connected);

  const link: AdminLink = {
    up: () => helper !== null,
    admin: () => admin,
    ready(ms) {
      if (helper !== null || closed) return Promise.resolve(helper !== null);
      return new Promise((resolve) => {
        const done = (up: boolean): void => {
          clearTimeout(timer);
          waiting.delete(done);
          resolve(up);
        };
        const timer = setTimeout(() => done(false), ms);
        waiting.add(done);
      });
    },
    ask(request) {
      const socket = helper;
      if (socket === null) return Promise.reject(new Error(helperGone));
      const id = ++last;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        socket.write(`${JSON.stringify({ ...request, id })}\n`);
      });
    },
    send: (request) => void helper?.write(`${JSON.stringify(request)}\n`),
    close(end = true) {
      closed = true;
      settle(false);
      const socket = end ? helper : null;
      for (const open of sockets) if (open !== socket) open.destroy();
      socket?.end(`${JSON.stringify({ op: 'end' })}\n`);
      server.close();
    },
  };

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(`\\\\.\\pipe\\${options.pipe}`, () => {
      server.on('error', () => {});
      resolve(link);
    });
  });
}
