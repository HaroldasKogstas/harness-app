import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { createLineSplitter } from './lines.ts';
import { hostLine, parseHostLine, type PipeMessage } from './pipe.ts';
import { connectHost, pipeAnswers, sameToken, serverReady } from './pipe-client.ts';

const good = 'a'.repeat(64);
let tmp: string;
let pipeName: string;
let tokenFile: string;
let host: net.Server | null = null;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-pipe-client-'));
  pipeName = `\\\\.\\pipe\\harness-test-${randomUUID()}`;
  tokenFile = path.join(tmp, 'token');
});

afterEach(async () => {
  await new Promise((resolve) => (host === null ? resolve(null) : host.close(resolve)));
  host = null;
  await fs.promises.rm(tmp, { recursive: true, force: true });
});

function startHost(onMessage: (message: PipeMessage, socket: net.Socket) => void): Promise<PipeMessage[]> {
  const received: PipeMessage[] = [];
  host = net.createServer((socket) => {
    socket.on(
      'data',
      createLineSplitter((line) => {
        const message = parseHostLine(line);
        if (message === null) return;
        received.push(message);
        onMessage(message, socket);
      }),
    );
    socket.on('error', () => {});
  });
  const server = host;
  return new Promise((resolve) => server.listen(pipeName, () => resolve(received)));
}

function trustingHost(port: number): Promise<PipeMessage[]> {
  let trusted = false;
  return startHost((message, socket) => {
    if (message.__host === 'hello') {
      trusted = sameToken(message.token, good);
      if (!trusted) socket.destroy();
    }
    if (message.__host === 'watch' && trusted) setTimeout(() => socket.write(hostLine({ __host: 'server-ready', port })), 30);
  });
}

test('sameToken is true only for the same token', () => {
  expect(sameToken(good, good)).toBe(true);
  expect(sameToken('b'.repeat(64), good)).toBe(false);
  expect(sameToken('a', good)).toBe(false);
});

test('a pipe that does not answer gives no link', async () => {
  fs.writeFileSync(tokenFile, good);
  expect(await pipeAnswers(pipeName)).toBe(false);
  expect(await connectHost({ pipeName, tokenFile })).toBeNull();
});

test('hello with a good token, then the wait for server-ready gives the port', async () => {
  fs.writeFileSync(tokenFile, `${good}\n`);
  const received = await trustingHost(51234);
  expect(await pipeAnswers(pipeName)).toBe(true);
  const socket = await connectHost({ pipeName, tokenFile });
  if (socket === null) throw new Error('No link.');
  expect(await serverReady(socket)).toBe(51234);
  socket.destroy();
  expect(received).toEqual([{ __host: 'hello', token: good }, { __host: 'watch' }]);
});

test('hello with a bad token: the host closes the pipe, so the wait for server-ready fails', async () => {
  fs.writeFileSync(tokenFile, 'b'.repeat(64));
  await trustingHost(51234);
  const socket = await connectHost({ pipeName, tokenFile });
  if (socket === null) throw new Error('No link.');
  await expect(serverReady(socket)).rejects.toThrow('The Session host closed the pipe.');
});

test('the pipe answers before the token file exists: the client waits for the token, and its hello holds it', async () => {
  const received = await startHost(() => {});
  setTimeout(() => fs.writeFileSync(tokenFile, ''), 10);
  setTimeout(() => fs.writeFileSync(tokenFile, good), 50);
  const socket = await connectHost({ pipeName, tokenFile });
  if (socket === null) throw new Error('No link.');
  await expect.poll(() => received).toEqual([{ __host: 'hello', token: good }]);
  socket.destroy();
});
