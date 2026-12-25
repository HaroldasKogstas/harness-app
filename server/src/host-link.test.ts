import { randomUUID } from 'node:crypto';
import net from 'node:net';
import { afterEach, expect, test } from 'vitest';
import { createLineSplitter } from '@harness/protocol/lines';
import { hostLine, parseHostLine } from '@harness/protocol/pipe';
import { hostEngineLines, hostMemory, hostProgram } from './host-link.ts';

const pipeName = `\\\\.\\pipe\\harness-test-${randomUUID()}`;
let pipe: net.Server | undefined;

afterEach(async () => {
  await new Promise<void>((resolve) => (pipe === undefined ? resolve() : pipe.close(() => resolve())));
  pipe = undefined;
});

function fakeHost(answer: boolean): Promise<void> {
  pipe = net.createServer((socket) => {
    socket.on(
      'data',
      createLineSplitter((line) => {
        if (answer && parseHostLine(line)?.__host === 'start-program') socket.end(hostLine({ __host: 'program-result', error: 'Made-up app ended with code 3: gone.' }));
      }),
    );
  });
  return new Promise((resolve) => pipe?.listen(pipeName, resolve));
}

const request = { command: 'made-up.exe', args: [], env: {}, label: 'Made-up app', checkCode: true };

test('a program start gives the answer of the Session host', async () => {
  await fakeHost(true);
  expect(await hostProgram(pipeName, 'a'.repeat(64))(request)).toBe('Made-up app ended with code 3: gone.');
});

test('a program start that an older Session host does not answer ends with an error after the wait', async () => {
  await fakeHost(false);
  expect(await hostProgram(pipeName, 'a'.repeat(64), 200)(request)).toBe('Made-up app did not start, because the Harness did not answer. Try again.');
});

test('an older Session host that does not know the memory of the incognito Sessions never holds the start of a new engine server', async () => {
  await fakeHost(false);
  expect(await hostMemory(pipeName, 'a'.repeat(64), 100)).toEqual([]);
  expect(await hostEngineLines(pipeName, 'a'.repeat(64), 's1', 100)).toEqual([]);
});
