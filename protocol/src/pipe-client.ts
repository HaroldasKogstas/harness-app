import { timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import { createLineSplitter } from './lines.ts';
import { hostLine, parseHostLine, type PipeMessage } from './pipe.ts';

export const isToken = (text: string): boolean => /^[0-9a-f]{64}$/.test(text);

export function sameToken(given: string, token: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function pipeAnswers(pipeName: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect(pipeName);
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
}

function tokenNow(tokenFile: string): string | null {
  try {
    const text = fs.readFileSync(tokenFile, 'utf8').trim();
    return isToken(text) ? text : null;
  } catch {
    return null;
  }
}

export async function readToken(tokenFile: string): Promise<string> {
  for (let i = 0; i < 200; i++) {
    const token = tokenNow(tokenFile);
    if (token !== null) return token;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`${tokenFile} holds no valid token.`);
}

const hello = (socket: net.Socket, token: string): void => void socket.write(hostLine({ __host: 'hello', token }));

export function openPipe(pipeName: string, token: string): net.Socket {
  const socket = net.connect(pipeName);
  hello(socket, token);
  return socket;
}

export type Applied = Extract<PipeMessage, { __host: 'applied' }>;

export function awaitApplied(socket: net.Socket, request: PipeMessage): Promise<Applied | null> {
  return new Promise((resolve) => {
    socket.on('error', () => resolve(null));
    socket.once('close', () => resolve(null));
    socket.on(
      'data',
      createLineSplitter((line) => {
        const message = parseHostLine(line);
        if (message?.__host !== 'applied') return;
        socket.destroy();
        resolve(message);
      }),
    );
    socket.write(hostLine(request));
  });
}

export function connectHost(place: { pipeName: string; tokenFile: string }): Promise<net.Socket | null> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(place.pipeName);
    socket.once('error', () => resolve(null));
    socket.once('connect', () => {
      readToken(place.tokenFile).then((token) => {
        hello(socket, token);
        resolve(socket);
      }, (error: unknown) => {
        socket.destroy();
        reject(error);
      });
    });
  });
}

export function serverReady(socket: net.Socket): Promise<number> {
  return new Promise((resolve, reject) => {
    socket.on(
      'data',
      createLineSplitter((line) => {
        const message = parseHostLine(line);
        if (message?.__host === 'server-ready') resolve(message.port);
      }),
    );
    socket.once('close', () => reject(new Error('The Session host closed the pipe.')));
    socket.write(hostLine({ __host: 'watch' }));
  });
}
