import fs from 'node:fs';
import type net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { parseHostLine } from '@harness/protocol/pipe';
import { createTerminals, frameMs } from './terminals.ts';

type Listener<T> = (value: T) => void;

class FakePty {
  pid = 4242;
  paused = false;
  pauses = 0;
  data: Listener<string> = () => {};
  exit: Listener<{ exitCode: number }> = () => {};
  onData(listener: Listener<string>) {
    this.data = listener;
    return { dispose() {} };
  }
  onExit(listener: Listener<{ exitCode: number }>) {
    this.exit = listener;
    return { dispose() {} };
  }
  pause() {
    this.paused = true;
    this.pauses++;
  }
  resume() {
    this.paused = false;
  }
  write() {}
  resize() {}
  kill() {}
}

const made: FakePty[] = [];

vi.mock('node-pty', () => ({
  spawn: () => {
    const pty = new FakePty();
    made.push(pty);
    return pty;
  },
}));

let tmp: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-terminal-flow-'));
  made.length = 0;
});

afterEach(() => fs.promises.rm(tmp, { recursive: true, force: true }));

function terminalsWith(processHelper: string | null) {
  return createTerminals({ outputDir: tmp, saveEveryMs: 3_600_000, environment: (named) => named, log: () => {}, processHelper: () => processHelper });
}

const spawnMessage = { __host: 'spawn-terminal' as const, terminal: 't1', session: 's1', command: 'fake.exe', args: [], cwd: os.tmpdir(), cols: 80, rows: 24, env: {} };

test('a flood of 8 MB reaches the engine server in frames, the pty pauses while the reader is behind, and no byte is lost', async () => {
  const high = 256 * 1024;
  const low = 32 * 1024;
  const frames: string[] = [];
  let pending = 0;
  let most = 0;
  const terminals = terminalsWith(null);
  const reader = {
    write(text: string) {
      for (const line of text.split('\n')) {
        const message = parseHostLine(line);
        if (message?.__host !== 'terminal-output') continue;
        frames.push(message.data);
        pending += message.data.length;
        most = Math.max(most, pending);
        if (pending > high) terminals.pause('t1');
        setTimeout(() => {
          pending -= message.data.length;
          if (pending < low) terminals.resume('t1');
        }, 20);
      }
      return true;
    },
  } as unknown as net.Socket;
  terminals.spawn(reader, spawnMessage);
  const pty = made[0] as FakePty;
  const chunk = 64 * 1024;
  const total = 8 * 1024 * 1024;
  let sent = 0;
  let produced = '';
  let chunks = 0;
  await new Promise<void>((done) => {
    const pump = (): void => {
      if (sent >= total) {
        done();
        return;
      }
      if (!pty.paused) {
        const data = `${String(chunks).padStart(8, '0')}${'x'.repeat(chunk - 8)}`;
        produced += data;
        sent += data.length;
        chunks++;
        pty.data(data);
      }
      setTimeout(pump, 0);
    };
    pump();
  });
  await new Promise((resolve) => setTimeout(resolve, frameMs * 3));

  expect(pty.pauses).toBeGreaterThan(0);
  expect(frames.join('')).toBe(produced);
  expect(frames.length).toBeLessThan(chunks);
  expect(most).toBeLessThan(high + 4 * 1024 * 1024);
});

test('a Terminal that the engine server lets go of runs on, and the end of a program sends its last output before the exit', async () => {
  const lines: string[] = [];
  const terminals = terminalsWith(null);
  const socket = { write: (text: string) => (lines.push(text), true) } as unknown as net.Socket;
  terminals.spawn(socket, spawnMessage);
  const pty = made[0] as FakePty;
  terminals.pause('t1');
  terminals.detach(socket, 't1');
  expect(pty.paused).toBe(false);

  terminals.attach(socket, 't1');
  pty.data('last words');
  pty.exit({ exitCode: 3 });

  expect(lines.slice(-2).map((line) => JSON.parse(line).__host)).toEqual(['terminal-output', 'terminal-exit']);
  expect(JSON.parse(lines.at(-2) as string).data).toBe('last words');
});

test('a new size for a shell that has just ended is no error, and its exit still arrives', () => {
  const lines: string[] = [];
  const terminals = terminalsWith(null);
  terminals.spawn({ write: (text: string) => (lines.push(text), true) } as unknown as net.Socket, spawnMessage);
  const pty = made[0] as FakePty;
  pty.resize = () => {
    throw new Error('Cannot resize a pty that has already exited');
  };
  expect(() => terminals.resize('t1', 90, 30)).not.toThrow();
  pty.exit({ exitCode: 0 });
  expect(JSON.parse(lines.at(-1) as string).__host).toBe('terminal-exit');
});

test('when the process helper is missing or fails, the list says that it cannot tell which Terminals run a command', async () => {
  for (const helper of [path.join(tmp, 'missing.exe'), null]) {
    const terminals = terminalsWith(helper);
    terminals.spawn({ write: () => true } as unknown as net.Socket, spawnMessage);
    expect(await terminals.list()).toEqual([expect.objectContaining({ terminal: 't1', busy: false, busyUnknown: true })]);
  }
});
