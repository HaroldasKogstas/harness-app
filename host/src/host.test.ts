import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { readApplies, readRunning, startCommand } from '@harness/protocol/builds';
import { readWhatsNewRecord } from '@harness/protocol/changelog';
import { loadConfig, systemTool, type HarnessConfig } from '@harness/protocol/config';
import { createLineSplitter } from '@harness/protocol/lines';
import { hostLine, parseHostLine, usageRunPrefix, type PipeMessage } from '@harness/protocol/pipe';
import { pipeAnswers as pipeAnswersOf } from '@harness/protocol/pipe-client';
import { startHost, type Host } from './host.ts';
import { createJobs, serverLimits, type Jobs, type Kernel } from '@harness/protocol/jobs';
import type { UpdateState } from '@harness/protocol/update';

const fixtures = path.join(import.meta.dirname, 'fixtures');

let tmp: string;
let config: HarnessConfig;
let host: Host | undefined;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-host-'));
  const dataDir = path.join(tmp, 'data');
  fs.mkdirSync(dataDir);
  fs.writeFileSync(
    path.join(dataDir, 'settings.json'),
    JSON.stringify({ port: 47999, pipeName: `\\\\.\\pipe\\harness-test-${randomUUID()}`, claudeFolder: path.join(tmp, 'claude') }),
  );
  config = loadConfig({ HARNESS_DATA_DIR: dataDir });
});

afterEach(async () => {
  await host?.close();
  host = undefined;
  await fs.promises.rm(tmp, { recursive: true, force: true });
});

let quits = 0;

function start(server = true, env: Record<string, string> = {}, engineBuffer?: number, extra: Partial<Parameters<typeof startHost>[0]> = {}): Promise<Host | 'pipe-in-use'> {
  return startHost({
    config,
    engineBuffer,
    onQuit: () => void quits++,
    ...extra,
    server: server ? () => ({ command: process.execPath, args: [path.join(fixtures, 'fake-server.ts')] }) : null,
    processEnv: {
      ...process.env,
      HARNESS_DATA_DIR: config.dataDir,
      CLAUDECODE: '1',
      CLAUDE_CODE_ENTRYPOINT: 'claude-desktop',
      PARENT_ONLY_VARIABLE: 'from the parent',
      ...env,
    },
  });
}

async function started(server = true, env: Record<string, string> = {}, engineBuffer?: number, extra: Partial<Parameters<typeof startHost>[0]> = {}): Promise<Host> {
  const result = await start(server, env, engineBuffer, extra);
  if (result === 'pipe-in-use') throw new Error('pipe in use');
  host = result;
  return result;
}

type Client = {
  socket: net.Socket;
  send(line: string): void;
  next(match: (line: string) => boolean): Promise<string>;
  closed: Promise<void>;
};

function connect(token?: string): Promise<Client> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(config.pipeName);
    const lines: string[] = [];
    const waiters: Array<{ match: (line: string) => boolean; resolve: (line: string) => void }> = [];
    socket.on(
      'data',
      createLineSplitter((line) => {
        const waiter = waiters.find((w) => w.match(line));
        if (waiter === undefined) lines.push(line);
        else {
          waiters.splice(waiters.indexOf(waiter), 1);
          waiter.resolve(line);
        }
      }),
    );
    const closed = new Promise<void>((done) => socket.on('close', () => done()));
    socket.on('error', () => {});
    socket.once('connect', () => {
      if (token !== undefined) socket.write(hostLine({ __host: 'hello', token }));
      resolve({
        socket,
        send: (line) => socket.write(line),
        next: (match) => {
          const found = lines.find(match);
          if (found !== undefined) {
            lines.splice(lines.indexOf(found), 1);
            return Promise.resolve(found);
          }
          return new Promise((done) => waiters.push({ match, resolve: done }));
        },
        closed,
      });
    });
    socket.once('error', reject);
  });
}

const pipeAnswers = (): Promise<boolean> => pipeAnswersOf(config.pipeName);
const token = (): string => fs.readFileSync(config.tokenFile, 'utf8').trim();
const isHost = (kind: PipeMessage['__host']) => (line: string) => parseHostLine(line)?.__host === kind;

function spawnEcho(client: Client, session: string): void {
  client.send(
    hostLine({
      __host: 'spawn-engine',
      session,
      command: process.execPath,
      args: [path.join(fixtures, 'echo-engine.ts')],
      cwd: tmp,
      env: { CLAUDE_CODE_ENTRYPOINT: 'sdk-ts' },
    }),
  );
}

const noJobs = { add: () => false, stop: () => false, release: () => {} };

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function markedPids(mark: string): number[] {
  const script = `Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -like '*${mark}*' } | ForEach-Object { $_.ProcessId }`;
  return execFileSync(systemTool('WindowsPowerShell\\v1.0\\powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true })
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .map(Number);
}

async function until(check: () => boolean): Promise<void> {
  for (const end = Date.now() + 20_000; Date.now() < end && !check(); ) await new Promise((r) => setTimeout(r, 50));
}

describe('Session host', () => {
  test('makes the token file when it is missing, so that only you can read it', async () => {
    await started(false);

    expect(token()).toMatch(/^[0-9a-f]{64}$/);
    const acl = execFileSync(systemTool('icacls.exe'), [config.tokenFile], { encoding: 'utf8', windowsHide: true });
    const entries = acl.split(/\r?\n/).slice(0, -2).filter((line) => line.trim() !== '');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toContain(`${os.userInfo().username}:(F)`);
  });

  test('keeps a token file that exists', async () => {
    fs.writeFileSync(config.tokenFile, 'a'.repeat(64));

    await started(false);

    expect(token()).toBe('a'.repeat(64));
  });

  test('does not make the token file when another server holds the pipe', async () => {
    const other = net.createServer();
    await new Promise<void>((resolve) => other.listen(config.pipeName, resolve));

    const result = await start(false);
    await new Promise<void>((resolve) => other.close(() => resolve()));

    expect(result).toBe('pipe-in-use');
    expect(fs.existsSync(config.tokenFile)).toBe(false);
  });

  test('closes a client whose first message has a wrong token', async () => {
    await started(false);
    const client = await connect('b'.repeat(64));
    client.send(hostLine({ __host: 'watch' }));

    await client.closed;
  });

  test('a crash that the window tells goes to the engine server, held until the engine server is ready', async () => {
    await started(false);
    const window = await connect(token());
    const early = { __host: 'part-crashed', part: 'Session host', detail: 'The Session host ended.' } as const;
    window.send(hostLine(early));
    await new Promise((resolve) => setTimeout(resolve, 100));
    const server = await connect(token());
    server.send(hostLine({ __host: 'server-ready', port: 12345 }));
    expect(parseHostLine(await server.next(isHost('part-crashed')))).toEqual(early);

    const late = { __host: 'part-crashed', part: 'UI page', detail: 'The UI page ended: crashed.' } as const;
    window.send(hostLine(late));
    expect(parseHostLine(await server.next((line) => line.includes('UI page')))).toEqual(late);
  });

  test('starts the engine server with the fresh environment and the HARNESS_ variables, and tells the window when it is ready', async () => {
    await started();
    const window = await connect(token());
    window.send(hostLine({ __host: 'watch' }));

    expect(parseHostLine(await window.next(isHost('server-ready')))).toEqual({ __host: 'server-ready', port: 12345 });
    const env = JSON.parse(fs.readFileSync(path.join(config.dataDir, 'fake-server-env.json'), 'utf8'));
    expect(env.HARNESS_DATA_DIR).toBe(config.dataDir);
    expect(env.CLAUDE_CONFIG_DIR).toBe(config.claudeFolder);
    expect(env.names).not.toContain('CLAUDECODE');
    expect(env.names).not.toContain('PARENT_ONLY_VARIABLE');
  });

  test('in a test instance, the engine server gets the LOCALAPPDATA, APPDATA, TEMP, and home folder of the test instance, so it never reads the real Claude app data or the real global git config', async () => {
    const places = { LOCALAPPDATA: path.join(tmp, 'local'), APPDATA: path.join(tmp, 'roaming'), TEMP: path.join(tmp, 'temp'), USERPROFILE: path.join(tmp, 'home'), HOME: path.join(tmp, 'home') };
    await started(true, places);
    const window = await connect(token());
    window.send(hostLine({ __host: 'watch' }));

    await window.next(isHost('server-ready'));
    const env = JSON.parse(fs.readFileSync(path.join(config.dataDir, 'fake-server-env.json'), 'utf8'));
    expect(env.places).toEqual(places);
  });

  test('starts an Engine with the fresh environment and the named variables, and passes its lines both ways', async () => {
    await started(false);
    const client = await connect(token());
    spawnEcho(client, 's1');
    await client.next(isHost('engine-started'));

    client.send('{"type":"user"}\n');

    expect(JSON.parse(await client.next((line) => line.startsWith('{"echo"')))).toEqual({
      echo: '{"type":"user"}',
      entrypoint: 'sdk-ts',
      claudecode: null,
      parentOnly: null,
      configDir: config.claudeFolder,
      hasPath: true,
    });
    const engineLog = (): string => fs.readdirSync(config.logsDir).filter((name) => name.startsWith('engine-s1-')).map((name) => fs.readFileSync(path.join(config.logsDir, name), 'utf8')).join('');
    await until(() => engineLog().includes('echo engine started'));
    expect(engineLog()).toContain('echo engine started');
  });

  test('passes only whole lines to the Engine', async () => {
    await started(false);
    const client = await connect(token());
    spawnEcho(client, 's1');
    await client.next(isHost('engine-started'));

    client.send('{"a":1}\n{"b":');
    client.socket.destroy();
    const received = path.join(tmp, 'received.jsonl');
    await until(() => fs.existsSync(received));
    await new Promise((r) => setTimeout(r, 300));

    expect(fs.readFileSync(received, 'utf8')).toBe('{"a":1}\n');
  });

  test('refuses a second Engine for one Session', async () => {
    await started(false);
    const first = await connect(token());
    spawnEcho(first, 's1');
    await first.next(isHost('engine-started'));

    const second = await connect(token());
    spawnEcho(second, 's1');

    expect(parseHostLine(await second.next(isHost('engine-refused')))).toMatchObject({ __host: 'engine-refused' });
  });

  test('tells the client when its Engine exits', async () => {
    await started(false);
    const client = await connect(token());
    spawnEcho(client, 's1');
    await client.next(isHost('engine-started'));

    client.send(hostLine({ __host: 'end-stdin' }));

    expect(parseHostLine(await client.next(isHost('engine-exit')))).toEqual({ __host: 'engine-exit', code: 0, signal: null });
  });

  test('an Engine starts and the Session host keeps running when the logs folder is gone', async () => {
    await started(false);
    fs.rmSync(config.logsDir, { recursive: true, force: true });
    const client = await connect(token());
    spawnEcho(client, 's1');
    await client.next(isHost('engine-started'));

    client.send('{"type":"user"}\n');
    await client.next((line) => line.startsWith('{"echo"'));
    await new Promise((r) => setTimeout(r, 200));
    expect(await pipeAnswers()).toBe(true);
  });

  test('an Engine that writes nothing to stderr leaves no log file', async () => {
    await started(false);
    const client = await connect(token());
    client.send(hostLine({ __host: 'spawn-engine', session: 'quiet', command: process.execPath, args: ['-e', "process.stdin.resume(); process.stdin.on('end', () => process.exit(0))"], cwd: tmp, env: {} }));
    await client.next(isHost('engine-started'));
    client.send(hostLine({ __host: 'end-stdin' }));
    await client.next(isHost('engine-exit'));

    expect(fs.readdirSync(config.logsDir).filter((name) => name.startsWith('engine-quiet-'))).toEqual([]);
  });

  test('an incognito Engine leaves no file and no ID in a log, and its lines stay in the memory until the engine server drops them', async () => {
    const left = path.join(config.dataDir, 'incognito', 'left-over');
    fs.mkdirSync(left, { recursive: true });
    await started(false);
    expect(fs.existsSync(left)).toBe(false);
    const client = await connect(token());
    const program = "process.stderr.write('zebrafalcon'); process.stdin.once('data', () => { console.log(JSON.stringify({ type: 'user', uuid: 'u1', message: { role: 'user', content: 'zebrafalcon' } })); process.exit(0); })";
    client.send(hostLine({ __host: 'spawn-engine', session: 'hidden-one', command: process.execPath, args: ['-e', program], cwd: tmp, env: {}, incognito: true }));
    await client.next(isHost('engine-started'));
    client.send(`${JSON.stringify({ type: 'user', uuid: 'u1', message: { role: 'user', content: 'zebrafalcon' }, inline_pastes: ['a paste'] })}\n`);
    await client.next(isHost('engine-exit'));

    const other = await connect(token());
    other.send(hostLine({ __host: 'keep-memory', key: 'hidden-one', data: 'a fact' }));
    other.send(hostLine({ __host: 'read-memory' }));
    expect(parseHostLine(await other.next(isHost('memory')))).toEqual({ __host: 'memory', entries: [{ key: 'hidden-one', data: 'a fact' }] });
    other.send(hostLine({ __host: 'read-engine-lines', session: 'hidden-one' }));
    const kept = parseHostLine(await other.next(isHost('engine-lines')));
    expect(kept?.__host === 'engine-lines' ? kept.lines.map((line) => (JSON.parse(line) as { type: string }).type) : null).toEqual(['prompt-facts', 'user']);
    other.send(hostLine({ __host: 'keep-memory', key: 'hidden-one', data: null }));
    other.send(hostLine({ __host: 'read-engine-lines', session: 'hidden-one' }));
    expect(parseHostLine(await other.next(isHost('engine-lines')))).toEqual({ __host: 'engine-lines', lines: [], last: true });
    const logs = fs.readdirSync(config.logsDir).map((name) => `${name} ${fs.readFileSync(path.join(config.logsDir, name), 'utf8')}`).join('\n');
    expect(logs).not.toContain('hidden-one');
    expect(logs).not.toContain('zebrafalcon');
  });

  test('a second Session host sees the pipe in use and exits', async () => {
    await started(false);

    const second = spawn(process.execPath, [path.join(import.meta.dirname, 'main.ts')], {
      env: { ...process.env, HARNESS_DATA_DIR: config.dataDir },
      stdio: 'ignore',
      windowsHide: true,
    });
    const code = await new Promise((resolve) => second.on('exit', resolve));

    expect(code).toBe(0);
    const client = await connect(token());
    client.send(hostLine({ __host: 'watch' }));
    client.socket.destroy();
  });
});

const hostLog = (): Array<Record<string, unknown>> =>
  fs
    .readdirSync(config.logsDir)
    .filter((name) => name.startsWith('host'))
    .flatMap((name) => fs.readFileSync(path.join(config.logsDir, name), 'utf8').split('\n').filter(Boolean))
    .map((line) => JSON.parse(line) as Record<string, unknown>);

const serverStarts = (): Array<Record<string, unknown>> => hostLog().filter((entry) => entry.event === 'server-started');

const laterWritten = (): boolean =>
  fs
    .readdirSync(config.logsDir)
    .filter((name) => name.startsWith('engine-s1-'))
    .some((name) => fs.readFileSync(path.join(config.logsDir, name), 'utf8').includes('later written'));

describe('Session host across an engine server restart', () => {

  test('keeps the output of an Engine as whole lines while no engine server reads it, and an attach gets the kept lines first', async () => {
    await started(false);
    const first = await connect(token());
    spawnEcho(first, 's1');
    await first.next(isHost('engine-started'));
    first.send('{"later":3}\n');
    first.socket.destroy();
    await vi.waitFor(() => expect(laterWritten()).toBe(true));

    const second = await connect(token());
    second.send(hostLine({ __host: 'attach-engine', session: 's1' }));

    expect(parseHostLine(await second.next(isHost('engine-started')))).toMatchObject({ __host: 'engine-started' });
    expect([await second.next((line) => line.startsWith('{"n"')), await second.next((line) => line.startsWith('{"n"')), await second.next((line) => line.startsWith('{"n"'))]).toEqual(['{"n":0}', '{"n":1}', '{"n":2}']);
    second.send('{"type":"user"}\n');
    expect(await second.next((line) => line.startsWith('{"echo"'))).toContain('{\\"type\\":\\"user\\"}');
  });

  const runCommand = (client: Client, id: string, script: string): void =>
    client.send(hostLine({ __host: 'spawn-command', id, session: 's1', label: 'echo hi', command: process.execPath, args: ['-e', script], cwd: tmp }));
  const outputOf = async (client: Client, count: number): Promise<string[]> => {
    const texts: string[] = [];
    for (let index = 0; index < count; index++) {
      const message = parseHostLine(await client.next(isHost('command-output')));
      if (message?.__host === 'command-output') texts.push(`${message.stream}:${message.text.trim()}`);
    }
    return texts;
  };

  test('a ! command streams its output and its exit, is in the child list while it runs, and Kill stops it', async () => {
    await started(false);
    const client = await connect(token());
    runCommand(client, 'c1', "console.log('hi'); console.error('oops'); process.exit(3)");
    const begun = parseHostLine(await client.next(isHost('command-started')));
    expect(begun).toMatchObject({ __host: 'command-started', pid: expect.any(Number) });
    expect((await outputOf(client, 2)).sort()).toEqual(['stderr:oops', 'stdout:hi']);
    expect(parseHostLine(await client.next(isHost('command-exit')))).toEqual({ __host: 'command-exit', code: 3, signal: null });

    const slow = await connect(token());
    runCommand(slow, 'c2', 'setTimeout(() => {}, 60000)');
    const pid = (parseHostLine(await slow.next(isHost('command-started'))) as { pid: number }).pid;
    expect((JSON.parse(fs.readFileSync(path.join(config.dataDir, 'child-list.json'), 'utf8')) as Array<{ pid: number }>).map((item) => item.pid)).toContain(pid);
    slow.send(hostLine({ __host: 'kill' }));
    expect(parseHostLine(await slow.next(isHost('command-exit')))).toMatchObject({ __host: 'command-exit' });
    expect((JSON.parse(fs.readFileSync(path.join(config.dataDir, 'child-list.json'), 'utf8')) as Array<{ pid: number }>).map((item) => item.pid)).not.toContain(pid);
  });

  test('Kill ends a git operation through its Job in one step, so it cannot start its next hook between the end of a child and its own end', async () => {
    const real = createJobs(() => {});
    const steps: string[] = [];
    const jobs: Jobs = { add: real.add, release: real.release, stop: (child) => (steps.push(alive(child.pid ?? 0) ? 'alive' : 'gone'), real.stop(child)) };
    host = (await startHost({ config, server: null, processEnv: process.env, jobs })) as Host;
    const client = await connect(token());
    client.send(hostLine({ __host: 'spawn-command', id: 'g1', session: 's1', label: 'git', command: process.execPath, args: ['-e', 'setInterval(() => {}, 1000)'], cwd: tmp, env: {} }));
    await client.next(isHost('command-started'));
    client.send(hostLine({ __host: 'kill' }));
    await client.next(isHost('command-exit'));
    expect(steps).toEqual(['alive']);
  });

  test('a character that two output chunks of a command split comes through whole', async () => {
    await started(false);
    const client = await connect(token());
    runCommand(client, 'c3', 'process.stdout.write(Buffer.from([0xe2, 0x82])); setTimeout(() => process.stdout.write(Buffer.from([0xac, 0x0a])), 300)');
    let text = '';
    for (;;) {
      const message = parseHostLine(await client.next((line) => isHost('command-output')(line) || isHost('command-exit')(line)));
      if (message?.__host !== 'command-output') break;
      text += message.text;
    }
    expect(text).toBe('€\n');
  });

  test('a ! command keeps running when its engine server goes; the list shows it, and an attach gets all its output from the start and its exit', async () => {
    await started(false);
    const first = await connect(token());
    runCommand(first, 'c1', "console.log('one'); setTimeout(() => { console.log('two'); }, 600)");
    await first.next(isHost('command-started'));
    expect(await outputOf(first, 1)).toEqual(['stdout:one']);
    first.socket.destroy();
    const lister = await connect(token());
    lister.send(hostLine({ __host: 'list-commands' }));
    expect(parseHostLine(await lister.next(isHost('commands')))).toEqual({ __host: 'commands', commands: [{ id: 'c1', session: 's1', label: 'echo hi', cwd: tmp, pid: expect.any(Number), startedAt: expect.any(Number), exited: false }] });
    await new Promise((r) => setTimeout(r, 1200));

    const second = await connect(token());
    second.send(hostLine({ __host: 'attach-command', id: 'c1' }));
    await second.next(isHost('command-started'));
    expect(await outputOf(second, 2)).toEqual(['stdout:one', 'stdout:two']);
    expect(parseHostLine(await second.next(isHost('command-exit')))).toEqual({ __host: 'command-exit', code: 0, signal: null });
    lister.send(hostLine({ __host: 'list-commands' }));
    expect(parseHostLine(await lister.next(isHost('commands')))).toEqual({ __host: 'commands', commands: [] });
    const third = await connect(token());
    third.send(hostLine({ __host: 'attach-command', id: 'c9' }));
    expect(parseHostLine(await third.next(isHost('command-refused')))).toMatchObject({ __host: 'command-refused' });
  });

  test('a Start command runs outside the jobs and the child list and hides from the list; its exit comes while its program holds the output, Kill ends only the shell, and its programs outlive a Quit', async () => {
    await started(false);
    const pidFile = (name: string): string => path.join(tmp, `${name}.pid`);
    const program = (name: string): string => `require('node:fs').writeFileSync(${JSON.stringify(pidFile(name))}, String(process.pid)); setTimeout(() => {}, 60000)`;
    const shell = (name: string, stay: boolean): string =>
      `require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(program(name))}], { stdio: 'inherit', detached: true, windowsHide: true }); console.log('started ${name}'); ${stay ? 'setTimeout(() => {}, 60000)' : "setTimeout(() => process.exit(0), 300)"}`;
    const runKept = (client: Client, id: string, script: string): void =>
      client.send(hostLine({ __host: 'spawn-command', id, session: 'start-command', label: 'start', command: process.execPath, args: ['-e', script], cwd: tmp, keep: true }));
    const pidOf = async (name: string): Promise<number> => {
      await until(() => fs.existsSync(pidFile(name)));
      return Number(fs.readFileSync(pidFile(name), 'utf8'));
    };
    const programs: number[] = [];
    try {
      const first = await connect(token());
      runKept(first, 'k1', shell('one', false));
      const shellPid = (parseHostLine(await first.next(isHost('command-started'))) as { pid: number }).pid;
      expect(await outputOf(first, 1)).toEqual(['stdout:started one']);
      programs.push(await pidOf('one'));
      expect(parseHostLine(await first.next(isHost('command-exit')))).toEqual({ __host: 'command-exit', code: 0, signal: null });
      const listed = fs.existsSync(path.join(config.dataDir, 'child-list.json')) ? (JSON.parse(fs.readFileSync(path.join(config.dataDir, 'child-list.json'), 'utf8')) as Array<{ pid: number }>).map((item) => item.pid) : [];
      expect(listed).not.toContain(shellPid);

      const second = await connect(token());
      runKept(second, 'k2', shell('two', true));
      const secondShell = (parseHostLine(await second.next(isHost('command-started'))) as { pid: number }).pid;
      programs.push(await pidOf('two'));
      const lister = await connect(token());
      lister.send(hostLine({ __host: 'list-commands' }));
      expect(parseHostLine(await lister.next(isHost('commands')))).toEqual({ __host: 'commands', commands: [] });
      second.send(hostLine({ __host: 'kill' }));
      expect(parseHostLine(await second.next(isHost('command-exit')))).toMatchObject({ __host: 'command-exit' });
      expect(alive(secondShell)).toBe(false);

      const third = await connect(token());
      runKept(third, 'k3', shell('three', true));
      const thirdShell = (parseHostLine(await third.next(isHost('command-started'))) as { pid: number }).pid;
      programs.push(await pidOf('three'));
      await host?.close();
      host = undefined;
      await new Promise((r) => setTimeout(r, 300));
      expect(programs.map(alive)).toEqual([true, true, true]);
      programs.push(thirdShell);
    } finally {
      for (const pid of programs) if (alive(pid)) process.kill(pid);
      await until(() => !programs.some(alive));
      await new Promise((r) => setTimeout(r, 500));
    }
  });

  test('the Engine of a /usage run ends when its engine server goes, so no new engine server finds it', async () => {
    await started(false);
    const first = await connect(token());
    spawnEcho(first, `${usageRunPrefix}5e55a0f1`);
    const pid = (parseHostLine(await first.next(isHost('engine-started'))) as { pid: number }).pid;

    first.socket.destroy();

    await until(() => !alive(pid));
    expect(alive(pid)).toBe(false);
    const lister = await connect(token());
    let listed: unknown;
    for (let i = 0; i < 100; i++) {
      lister.send(hostLine({ __host: 'list-engines' }));
      listed = parseHostLine(await lister.next(isHost('engines')));
      if ((listed as { engines: unknown[] }).engines.length === 0) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    expect(listed).toEqual({ __host: 'engines', engines: [] });
  });

  test('a full buffer drops the oldest lines', async () => {
    await started(false, {}, 20);
    const first = await connect(token());
    spawnEcho(first, 's1');
    await first.next(isHost('engine-started'));
    first.send('{"later":3}\n');
    first.socket.destroy();
    await vi.waitFor(() => expect(laterWritten()).toBe(true));

    const second = await connect(token());
    second.send(hostLine({ __host: 'attach-engine', session: 's1' }));
    await second.next(isHost('engine-started'));

    expect([await second.next((line) => line.startsWith('{"n"')), await second.next((line) => line.startsWith('{"n"'))]).toEqual(['{"n":1}', '{"n":2}']);
  });

  test('lists the running Engines with their command, and refuses an attach to a Session with no Engine', async () => {
    await started(false);
    const first = await connect(token());
    spawnEcho(first, 's1');
    await first.next(isHost('engine-started'));

    const client = await connect(token());
    client.send(hostLine({ __host: 'list-engines' }));
    expect(parseHostLine(await client.next(isHost('engines')))).toEqual({ __host: 'engines', engines: [{ session: 's1', pid: expect.any(Number), cwd: tmp, command: [process.execPath, expect.stringContaining('echo-engine.ts')] }] });
    client.send(hostLine({ __host: 'attach-engine', session: 's2' }));
    expect(parseHostLine(await client.next(isHost('engine-refused')))).toMatchObject({ __host: 'engine-refused' });
  });

  test('a Restart request restarts the engine server and answers at once, the Engines keep running, and a Restart of the window goes to the window shell', async () => {
    await started();
    const watcher = await connect(token());
    watcher.send(hostLine({ __host: 'watch' }));
    await watcher.next(isHost('server-ready'));
    const engine = await connect(token());
    spawnEcho(engine, 's1');
    await engine.next(isHost('engine-started'));

    const tool = await connect(token());
    tool.send(hostLine({ __host: 'restart', part: 'server' }));
    expect(parseHostLine(await tool.next(isHost('restarting')))).toEqual({ __host: 'restarting', part: 'server' });
    await watcher.next(isHost('server-ready'));
    await until(() => serverStarts().length === 2);
    expect(serverStarts()).toHaveLength(2);

    tool.send(hostLine({ __host: 'restart', part: 'window' }));
    expect(parseHostLine(await watcher.next(isHost('restart-window')))).toEqual({ __host: 'restart-window' });

    engine.send('{"type":"user"}\n');
    expect(await engine.next((line) => line.startsWith('{"echo"'))).toContain('user');
  });

  test('Quit tells the window to stop last, and Full restart tells it to start again; both stop every part', async () => {
    for (const [request, windowMessage] of [['quit', 'quit-window'], ['full-restart', 'restart-window']] as const) {
      quits = 0;
      const running = await started();
      const watcher = await connect(token());
      watcher.send(hostLine({ __host: 'watch' }));
      await watcher.next(isHost('server-ready'));
      const tool = await connect(token());
      tool.send(hostLine({ __host: request }));
      await watcher.next(isHost(windowMessage));
      await until(() => quits === 1);
      expect(await pipeAnswers()).toBe(false);
      await running.close();
      host = undefined;
    }
  });

  test('a Quit waits at most the stop limit for an Engine whose output a left-over process holds open, and logs the wait', async () => {
    const pidFile = path.join(tmp, 'holder.pid');
    quits = 0;
    await started(false, {}, undefined, { stopLimitMs: 1000, jobs: noJobs });
    const engine = await connect(token());
    engine.send(hostLine({ __host: 'spawn-engine', session: 's1', command: process.execPath, args: [path.join(fixtures, 'orphan-engine.ts'), pidFile], cwd: tmp, env: {} }));
    await engine.next((line) => line.includes('"ready"'));
    const holder = Number(fs.readFileSync(pidFile, 'utf8'));
    try {
      const tool = await connect(token());
      tool.send(hostLine({ __host: 'quit' }));
      await until(() => quits === 1);
      expect(quits).toBe(1);
      const waits = fs
        .readdirSync(config.logsDir)
        .filter((name) => name.startsWith('host'))
        .flatMap((name) => fs.readFileSync(path.join(config.logsDir, name), 'utf8').split('\n').filter(Boolean))
        .map((line) => JSON.parse(line) as Record<string, unknown>)
        .filter((entry) => entry.event === 'stop-limit');
      expect(waits).toHaveLength(1);
    } finally {
      process.kill(holder);
    }
  });

  for (const stop of ['kill', 'quit', 'quit that cuts s1'] as const) {
    test(`a ${stop} ends a process that the Engine started, also when its parent process ended`, async () => {
      const pidFile = path.join(tmp, 'holder.pid');
      quits = 0;
      await started(false, {}, undefined, { stopLimitMs: 5000 });
      const engine = await connect(token());
      engine.send(hostLine({ __host: 'spawn-engine', session: 's1', command: process.execPath, args: [path.join(fixtures, 'orphan-engine.ts'), pidFile], cwd: tmp, env: {} }));
      await engine.next((line) => line.includes('"ready"'));
      const holder = `hold ${pidFile}`;
      expect(markedPids(holder)).toEqual([Number(fs.readFileSync(pidFile, 'utf8'))]);
      try {
        if (stop === 'kill') engine.send(hostLine({ __host: 'kill' }));
        else (await connect(token())).send(hostLine(stop === 'quit' ? { __host: 'quit' } : { __host: 'quit', cut: ['s1'] }));
        await until(() => markedPids(holder).length === 0);
        expect(markedPids(holder)).toEqual([]);
      } finally {
        for (const pid of markedPids(holder)) process.kill(pid);
      }
    });
  }

  for (const stop of ['idle kill', 'idle quit'] as const) {
    test(`an ${stop} ends the Engine and keeps a program that left its tree, such as an editor`, async () => {
      const pidFile = path.join(tmp, 'holder.pid');
      quits = 0;
      await started(false, {}, undefined, { stopLimitMs: 1000 });
      const engine = await connect(token());
      engine.send(hostLine({ __host: 'spawn-engine', session: 's1', command: process.execPath, args: [path.join(fixtures, 'orphan-engine.ts'), pidFile], cwd: tmp, env: {} }));
      const first = parseHostLine(await engine.next(isHost('engine-started')));
      const pid = first?.__host === 'engine-started' ? first.pid : 0;
      await engine.next((line) => line.includes('"ready"'));
      const holder = Number(fs.readFileSync(pidFile, 'utf8'));
      try {
        if (stop === 'idle kill') {
          engine.send(hostLine({ __host: 'kill', cut: false }));
          engine.send(hostLine({ __host: 'list-engines' }));
          await engine.next(isHost('engines'));
        } else {
          (await connect(token())).send(hostLine({ __host: 'quit', cut: [] }));
          await until(() => quits === 1);
        }
        await until(() => !alive(pid));

        expect(alive(pid)).toBe(false);
        expect(alive(holder)).toBe(true);
      } finally {
        if (alive(holder)) process.kill(holder);
      }
    });
  }

  test('a Win32 call of the jobs that throws logs job-failed, and the Engine runs', async () => {
    const logged: string[] = [];
    const throwing = new Proxy({}, { get: () => () => { throw new Error('no job'); } }) as Kernel;
    await started(false, {}, undefined, { jobs: createJobs((event) => logged.push(event), () => throwing) });
    const engine = await connect(token());
    spawnEcho(engine, 's1');
    await engine.next(isHost('engine-started'));
    engine.send('{"type":"ping"}\n');
    await engine.next((line) => line.startsWith('{"echo"'));
    engine.send(hostLine({ __host: 'kill' }));
    await engine.next(isHost('engine-exit'));

    expect(logged).toContain('job-failed');
  });

  test('the jobs log jobs-off when node:ffi is missing', () => {
    const logged: string[] = [];
    createJobs((event) => logged.push(event), () => null);
    expect(logged).toEqual(['jobs-off']);
  });

  test('the Job of the engine server gets the process and memory limits and logs them, and the Job of an Engine gets none', async () => {
    const added: Array<{ pid: number | undefined; limits: unknown }> = [];
    await started(true, {}, undefined, { jobs: { add: (child, limits) => (added.push({ pid: child.pid, limits }), true), stop: () => false, release: () => {} } });
    const watcher = await connect(token());
    watcher.send(hostLine({ __host: 'watch' }));
    await watcher.next(isHost('server-ready'));
    const engine = await connect(token());
    spawnEcho(engine, 's1');
    const message = parseHostLine(await engine.next(isHost('engine-started')));

    expect(added).toEqual([
      { pid: serverStarts()[0]?.pid, limits: serverLimits },
      { pid: message?.__host === 'engine-started' ? message.pid : 0, limits: undefined },
    ]);
    expect(hostLog().filter((entry) => entry.event === 'server-job')).toMatchObject([{ processes: 200, memoryBytes: 8 * 1024 ** 3 }]);
  });

  test('the engine server and an Engine go into their Job before the child list is written, so a slow disk gives them no time to start a process outside the Job', async () => {
    const file = path.join(config.dataDir, 'child-list.json');
    const listed = (pid: number | undefined): boolean => fs.existsSync(file) && (JSON.parse(fs.readFileSync(file, 'utf8')) as Array<{ pid: number }>).some((item) => item.pid === pid);
    const before: boolean[] = [];
    await started(true, {}, undefined, { jobs: { add: (child) => (before.push(listed(child.pid)), true), stop: () => false, release: () => {} } });
    const watcher = await connect(token());
    watcher.send(hostLine({ __host: 'watch' }));
    await watcher.next(isHost('server-ready'));
    const engine = await connect(token());
    spawnEcho(engine, 's1');
    await engine.next(isHost('engine-started'));

    expect(before).toEqual([false, false]);
  });

  test('a Full restart with no window shell starts the new Session host itself after the pipe closes; a Quit starts nothing', async () => {
    for (const [request, starts] of [['full-restart', 1], ['quit', 0]] as const) {
      quits = 0;
      let newHosts = 0;
      let pipeClosed: boolean | null = null;
      const running = await started(true, {}, undefined, {
        startHost: () => {
          newHosts++;
          void pipeAnswers().then((answers) => (pipeClosed = !answers));
        },
      });
      const tool = await connect(token());
      tool.send(hostLine({ __host: request }));
      await until(() => quits === 1);
      await until(() => newHosts === starts && (starts === 0 || pipeClosed !== null));
      expect(newHosts).toBe(starts);
      if (starts === 1) expect(pipeClosed).toBe(true);
      await running.close();
      host = undefined;
    }
  });

  test('Status gives the state of each part', async () => {
    await started();
    const tool = await connect(token());
    tool.send(hostLine({ __host: 'status' }));
    expect(parseHostLine(await tool.next(isHost('status-result')))).toMatchObject({ parts: { host: 'running', server: expect.stringMatching(/^(starting|ready)$/), window: 'none' }, keptCommands: true });

    const watcher = await connect(token());
    watcher.send(hostLine({ __host: 'watch' }));
    await watcher.next(isHost('server-ready'));
    tool.send(hostLine({ __host: 'status' }));
    expect(parseHostLine(await tool.next(isHost('status-result')))).toMatchObject({ parts: { host: 'running', server: 'ready', window: 'connected' } });
  });

  test('a Restart of all parts and a wait request go to the engine server, which runs the wait; with no engine server, the answer says so', async () => {
    await started();
    const watcher = await connect(token());
    watcher.send(hostLine({ __host: 'watch' }));
    await watcher.next(isHost('server-ready'));
    const tool = await connect(token());
    tool.send(hostLine({ __host: 'restart', part: 'all' }));
    expect(parseHostLine(await tool.next(isHost('restarting')))).toEqual({ __host: 'restarting', part: 'all' });
    tool.send(hostLine({ __host: 'shutdown-wait', kind: 'quit', quiet: false }));
    const received = (): string => (fs.existsSync(path.join(config.dataDir, 'fake-server-in.txt')) ? fs.readFileSync(path.join(config.dataDir, 'fake-server-in.txt'), 'utf8') : '');
    await until(() => received().includes('"kind":"quit"'));
    expect(received().split('\n').filter(Boolean).map((line) => JSON.parse(line) as unknown)).toEqual([
      { __host: 'shutdown-wait', kind: 'restart', quiet: false },
      { __host: 'shutdown-wait', kind: 'quit', quiet: false },
    ]);

    await host?.close();
    await started(false);
    const lone = await connect(token());
    lone.send(hostLine({ __host: 'shutdown-wait', kind: 'quit', quiet: false }));
    expect(parseHostLine(await lone.next(isHost('no-server')))).toEqual({ __host: 'no-server', kind: 'quit' });
  });

  test('after 3 crashes in 5 minutes the engine server is not started again, the window gets the error and the log, and a Restart starts it again', async () => {
    const crash = () => ({ command: process.execPath, args: ['-e', "console.log('The made-up server crash.'); process.exit(3)"] });
    host = (await startHost({ config, server: crash, processEnv: { ...process.env, HARNESS_DATA_DIR: config.dataDir } })) as Host;
    const watcher = await connect(token());
    watcher.send(hostLine({ __host: 'watch' }));
    const failed = parseHostLine(await watcher.next(isHost('part-failed')));
    expect(failed).toMatchObject({ __host: 'part-failed', part: 'server', error: 'The engine server crashed 3 times in 5 minutes.' });
    expect(failed?.__host === 'part-failed' ? failed.log : '').toContain('The made-up server crash.');
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(serverStarts()).toHaveLength(3);
    const tool = await connect(token());
    tool.send(hostLine({ __host: 'restart', part: 'server' }));
    await until(() => serverStarts().length >= 4);
  });

  test('a crash of the engine server ends the processes that it started, also those that left its tree, before the next start', async () => {
    const pidFile = path.join(tmp, 'holders.txt');
    const mark = `crash-holder-${randomUUID()}`;
    const script = `const holder = require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)', '${mark}'], { detached: true, stdio: 'ignore', windowsHide: true }); require('node:fs').appendFileSync(${JSON.stringify(pidFile)}, holder.pid + '\\n'); setTimeout(() => process.exit(3), 300);`;
    host = (await startHost({ config, server: () => ({ command: process.execPath, args: ['-e', script] }), processEnv: { ...process.env, HARNESS_DATA_DIR: config.dataDir } })) as Host;
    const watcher = await connect(token());
    watcher.send(hostLine({ __host: 'watch' }));
    await watcher.next(isHost('part-failed'));
    try {
      expect(fs.readFileSync(pidFile, 'utf8').split('\n').filter(Boolean)).toHaveLength(3);
      await until(() => markedPids(mark).length === 0);
      expect(markedPids(mark)).toEqual([]);
    } finally {
      for (const pid of markedPids(mark)) process.kill(pid);
    }
  });

  test('a program that the engine server asks the Session host to start keeps running after a crash of the engine server and after the Session host ends', async () => {
    const pidFile = path.join(tmp, 'program.pid');
    host = (await startHost({ config, server: () => ({ command: process.execPath, args: [path.join(fixtures, 'program-server.ts'), pidFile] }), processEnv: { ...process.env, HARNESS_DATA_DIR: config.dataDir } })) as Host;
    const watcher = await connect(token());
    watcher.send(hostLine({ __host: 'watch' }));
    await watcher.next(isHost('server-ready'));
    const program = Number(fs.readFileSync(pidFile, 'utf8'));
    try {
      expect(serverStarts()).toHaveLength(2);
      expect(alive(program)).toBe(true);
      await host.close();
      host = undefined;
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(alive(program)).toBe(true);
      expect(JSON.parse(fs.readFileSync(path.join(config.dataDir, 'child-list.json'), 'utf8'))).not.toContainEqual(expect.objectContaining({ pid: program }));
    } finally {
      if (alive(program)) process.kill(program);
    }
  });

  test('a program that the Session host starts gives the error of a failed start or of a nonzero exit code', async () => {
    await started(false);
    const ask = async (request: Omit<Extract<PipeMessage, { __host: 'start-program' }>, '__host'>): Promise<PipeMessage | null> => {
      const client = await connect(token());
      client.send(hostLine({ __host: 'start-program', ...request }));
      return parseHostLine(await client.next(isHost('program-result')));
    };
    const env = { SystemRoot: process.env.SystemRoot ?? '' };
    expect(await ask({ command: path.join(tmp, 'missing.exe'), args: [], env, label: 'Made-up app', checkCode: false })).toEqual({ __host: 'program-result', error: expect.stringMatching(/^Made-up app did not start: /) });
    expect(await ask({ command: process.execPath, args: ['-e', "process.stderr.write('The made-up app is gone.'); process.exit(3)"], env, label: 'Made-up app', checkCode: true })).toEqual({ __host: 'program-result', error: 'Made-up app ended with code 3: The made-up app is gone.' });
  });

  test('a new Session host ends each process of the child list that still runs with the same start time, before it starts the engine server', async () => {
    const sleeper = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore', windowsHide: true });
    const pid = sleeper.pid as number;
    const at = Date.now();
    fs.writeFileSync(path.join(config.dataDir, 'child-list.json'), JSON.stringify([{ pid, at }, { pid: 999_999, at }]));
    const exited = new Promise((resolve) => sleeper.once('exit', resolve));
    await started(true, {}, undefined, { processStarts: () => new Map([[pid, at + 50]]) });
    await exited;
    await until(() => serverStarts().length === 1);
    const list = JSON.parse(fs.readFileSync(path.join(config.dataDir, 'child-list.json'), 'utf8')) as Array<{ pid: number }>;
    expect(list.map((entry) => entry.pid)).toEqual([Number(serverStarts()[0]?.pid)]);
  });

  test('starts a crashed engine server again at once', async () => {
    await started();
    const watcher = await connect(token());
    watcher.send(hostLine({ __host: 'watch' }));
    await watcher.next(isHost('server-ready'));
    const pid = Number(serverStarts()[0]?.pid);

    execFileSync(systemTool('taskkill.exe'), ['/PID', String(pid), '/F'], { stdio: 'ignore', windowsHide: true });

    await watcher.next(isHost('server-ready'));
    expect(serverStarts()).toHaveLength(2);
  });

  test('starts a crashed engine server again when the logs folder is gone', async () => {
    await started();
    const watcher = await connect(token());
    watcher.send(hostLine({ __host: 'watch' }));
    await watcher.next(isHost('server-ready'));
    const pid = Number(serverStarts()[0]?.pid);
    fs.rmSync(config.logsDir, { recursive: true, force: true });

    execFileSync(systemTool('taskkill.exe'), ['/PID', String(pid), '/F'], { stdio: 'ignore', windowsHide: true });

    await watcher.next(isHost('server-ready'));
    expect(await pipeAnswers()).toBe(true);
  });
});

describe('Apply and Roll back', () => {
  const serverJs = (body: string): string =>
    [
      "import fs from 'node:fs';",
      "import net from 'node:net';",
      "import path from 'node:path';",
      'const dataDir = process.env.HARNESS_DATA_DIR;',
      "const settings = JSON.parse(fs.readFileSync(path.join(dataDir, 'settings.json'), 'utf8'));",
      body,
      'const socket = net.connect(settings.pipeName);',
      "const line = (message) => JSON.stringify(message) + String.fromCharCode(10);",
      "socket.write(line({ __host: 'hello', token: fs.readFileSync(path.join(dataDir, 'token'), 'utf8').trim() }));",
      "socket.write(line({ __host: 'server-ready', port: 12345 }));",
      "socket.on('close', () => process.exit(0));",
    ].join('\n');

  function writeBuild(number: number, parts: Record<string, string>): void {
    const dir = path.join(config.dataDir, 'builds', String(number));
    const files: Record<string, string> = { 'package.json': '{"type":"module"}', 'host/main.js': '', 'window/main.js': '', 'ui/index.html': 'ui', 'server/main.js': serverJs(''), ...parts };
    for (const [name, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      fs.writeFileSync(path.join(dir, name), text);
    }
    const versions = { node: process.versions.node, electron: '45.2.1', sdk: '0.3.316', engine: '2.1.316' };
    fs.writeFileSync(path.join(dir, 'build.json'), JSON.stringify({ number, time: '2026-11-01T00:00:00.000Z', branch: 'master', commit: 'abc', uncommitted: false, versions }));
  }

  async function prepare(extra: Partial<Parameters<typeof startHost>[0]> = {}, watch = true): Promise<Client> {
    writeBuild(1, {});
    fs.writeFileSync(path.join(config.dataDir, 'builds', 'current.json'), JSON.stringify({ current: 1, lastGood: 1 }));
    host = (await startHost({ config, server: (build) => ({ ...startCommand(config.dataDir, 'server', build), command: process.execPath }), processEnv: { ...process.env, HARNESS_DATA_DIR: config.dataDir }, goodWaitMs: 5000, ...extra })) as Host;
    const watcher = await connect(token());
    if (!watch) return watcher;
    watcher.send(hostLine({ __host: 'watch' }));
    await watcher.next(isHost('server-ready'));
    return watcher;
  }

  const current = (): unknown => JSON.parse(fs.readFileSync(path.join(config.dataDir, 'builds', 'current.json'), 'utf8'));

  test('an engine server change restarts the engine server and makes the build good; a UI change reloads the window, which must show the UI shell', async () => {
    const watcher = await prepare();
    writeBuild(2, { 'server/main.js': serverJs('// build 2') });
    const tool = await connect(token());
    tool.send(hostLine({ __host: 'apply', build: 2 }));
    expect(parseHostLine(await tool.next(isHost('applied')))).toEqual({ __host: 'applied', ok: true, build: 2, running: 2, parts: ['server'], error: null, log: '' });
    expect(current()).toEqual({ current: 2, lastGood: 1 });

    writeBuild(3, { 'server/main.js': serverJs('// build 2'), 'ui/index.html': 'ui 3' });
    tool.send(hostLine({ __host: 'apply', build: 3 }));
    await watcher.next(isHost('reload-window'));
    watcher.send(hostLine({ __host: 'ui-ready' }));
    expect(parseHostLine(await tool.next(isHost('applied')))).toMatchObject({ ok: true, build: 3, parts: ['ui'] });

    tool.send(hostLine({ __host: 'status' }));
    expect(parseHostLine(await tool.next(isHost('status-result')))).toMatchObject({ __host: 'status-result', current: 3, lastGood: 2 });
    expect(readApplies(config.dataDir)).toEqual([
      { build: 2, ok: true, running: 2, parts: ['server'], error: null, log: '', time: expect.any(String) },
      { build: 3, ok: true, running: 3, parts: ['ui'], error: null, log: '', time: expect.any(String) },
    ]);
  });

  test('a running Harness keeps its build: after a publish, a crash and a Restart start the engine server of the build in use, and an apply switches it', async () => {
    const watcher = await prepare();
    writeBuild(2, { 'server/main.js': serverJs('// build 2') });
    fs.writeFileSync(path.join(config.dataDir, 'builds', 'current.json'), JSON.stringify({ current: 2, lastGood: 1 }));
    execFileSync(systemTool('taskkill.exe'), ['/PID', String(serverStarts()[0]?.pid), '/F'], { stdio: 'ignore', windowsHide: true });
    await watcher.next(isHost('server-ready'));
    const tool = await connect(token());
    tool.send(hostLine({ __host: 'restart', part: 'server' }));
    await watcher.next(isHost('server-ready'));
    expect(serverStarts().map((entry) => entry.build)).toEqual([1, 1, 1]);
    expect(readRunning(config.dataDir)).toEqual([1]);

    fs.writeFileSync(path.join(config.dataDir, 'builds', 'current.json'), JSON.stringify({ current: 1, lastGood: 1 }));
    tool.send(hostLine({ __host: 'apply', build: 2 }));
    expect(parseHostLine(await tool.next(isHost('applied')))).toMatchObject({ ok: true, build: 2, parts: ['server'] });
    expect(serverStarts().map((entry) => entry.build)).toEqual([1, 1, 1, 2]);
    expect(readRunning(config.dataDir)).toEqual([2]);
  });

  test('an apply switches each part that differs from the part that runs, also when npm run build made another build current before it', async () => {
    await prepare();
    writeBuild(2, { 'server/main.js': serverJs('// build 2') });
    writeBuild(3, { 'server/main.js': serverJs('// build 2') });
    fs.writeFileSync(path.join(config.dataDir, 'builds', 'current.json'), JSON.stringify({ current: 2, lastGood: 1 }));
    const tool = await connect(token());
    tool.send(hostLine({ __host: 'apply', build: 3 }));

    expect(parseHostLine(await tool.next(isHost('applied')))).toMatchObject({ ok: true, build: 3, parts: ['server'] });
    expect(serverStarts().map((entry) => entry.build)).toEqual([1, 3]);
  });

  test('an apply of the build that runs keeps the last good build, so Roll back still has a build to go to', async () => {
    await prepare();
    writeBuild(2, { 'server/main.js': serverJs('// build 2') });
    const tool = await connect(token());
    for (const _ of [1, 2]) {
      tool.send(hostLine({ __host: 'apply', build: 2 }));
      expect(parseHostLine(await tool.next(isHost('applied')))).toMatchObject({ ok: true, build: 2 });
    }
    expect(current()).toEqual({ current: 2, lastGood: 1 });
  });

  test('a window shell that does not close in time fails the apply, so a Quit does not wait for it, and a new window starts when it closes', async () => {
    let starts = 0;
    const watcher = await prepare({ goodWaitMs: 1500, startWindow: () => void starts++ });
    fs.mkdirSync(path.join(config.dataDir, 'window', 'resources', 'app'), { recursive: true });
    fs.writeFileSync(path.join(config.dataDir, 'window', 'resources', 'app', 'main.js'), '');
    writeBuild(2, { 'window/main.js': '// window 2' });
    const tool = await connect(token());
    tool.send(hostLine({ __host: 'apply', build: 2 }));

    expect(parseHostLine(await tool.next(isHost('applied')))).toMatchObject({ ok: false, build: 2, running: 1, error: 'The window did not close in time.' });
    expect(fs.readFileSync(path.join(config.dataDir, 'window', 'resources', 'app', 'main.js'), 'utf8')).toBe('');
    expect(starts).toBe(0);
    watcher.socket.destroy();
    await until(() => starts === 1);
    expect(starts).toBe(1);
  });

  test('an engine server that cannot start, such as a node.exe that is gone, gives its error to the window, and Retry starts it', async () => {
    let command = path.join(config.dataDir, 'gone', 'node.exe');
    const watcher = await prepare({ server: (build) => ({ ...startCommand(config.dataDir, 'server', build), command }) }, false);
    watcher.send(hostLine({ __host: 'watch' }));
    expect(parseHostLine(await watcher.next(isHost('part-failed')))).toMatchObject({ part: 'server', error: expect.stringContaining('ENOENT') });

    command = process.execPath;
    watcher.send(hostLine({ __host: 'restart', part: 'server' }));
    await watcher.next(isHost('server-ready'));
  });

  test('a build whose engine server fails starts the last good build again and gives the error and the log tail', async () => {
    await prepare();
    writeBuild(2, { 'server/main.js': "console.log('The made-up server fails.');\nprocess.exit(1);" });
    const tool = await connect(token());
    tool.send(hostLine({ __host: 'apply', build: 2 }));

    const result = parseHostLine(await tool.next(isHost('applied')));
    expect(result).toMatchObject({ ok: false, build: 2, running: 1, error: 'The new build did not answer in time.' });
    expect(result?.__host === 'applied' ? result.log : '').toContain('The made-up server fails.');
    expect(current()).toEqual({ current: 1, lastGood: 1 });
    expect(readApplies(config.dataDir)).toEqual([{ build: 2, ok: false, running: 1, parts: ['server'], error: 'The new build did not answer in time.', log: expect.stringContaining('The made-up server fails.'), time: expect.any(String) }]);
  });

  test('the window gets no failure of an engine server while an apply rolls back by itself, and gets it one time when the last good build fails too', async () => {
    const watcher = await prepare();
    const failures: string[] = [];
    watcher.socket.on(
      'data',
      createLineSplitter((line) => void (isHost('part-failed')(line) && failures.push(line))),
    );
    writeBuild(2, { 'server/main.js': 'process.exit(1);' });
    const tool = await connect(token());
    tool.send(hostLine({ __host: 'apply', build: 2 }));
    await tool.next(isHost('applied'));
    expect(failures).toEqual([]);

    fs.writeFileSync(path.join(config.dataDir, 'builds', '1', 'server', 'main.js'), 'process.exit(2);');
    tool.send(hostLine({ __host: 'apply', build: 2 }));
    await tool.next(isHost('applied'));
    await watcher.next(isHost('part-failed'));
    expect(failures).toHaveLength(1);
  });

  test('a UI change tells the engine server the build of the UI before the window reloads', async () => {
    const watcher = await prepare();
    const server = await connect(token());
    server.send(hostLine({ __host: 'server-ready', port: 12345 }));
    await watcher.next(isHost('server-ready'));
    writeBuild(2, { 'ui/index.html': 'ui 2' });
    const tool = await connect(token());
    tool.send(hostLine({ __host: 'apply', build: 2 }));

    expect(parseHostLine(await server.next(isHost('ui-build')))).toEqual({ __host: 'ui-build', build: 2 });
    expect(readRunning(config.dataDir)).toEqual([1, 2]);
    await watcher.next(isHost('reload-window'));
    watcher.send(hostLine({ __host: 'ui-ready' }));
    expect(parseHostLine(await tool.next(isHost('applied')))).toMatchObject({ ok: true, build: 2, parts: ['ui'] });
  });

  test('an apply record that cannot be written never stops or fails an apply', async () => {
    await prepare();
    fs.mkdirSync(path.join(config.dataDir, 'builds', 'applies.json'));
    writeBuild(2, { 'server/main.js': serverJs('// build 2') });
    const tool = await connect(token());
    tool.send(hostLine({ __host: 'apply', build: 2 }));
    expect(parseHostLine(await tool.next(isHost('applied')))).toMatchObject({ ok: true, build: 2, running: 2 });
    expect(current()).toEqual({ current: 2, lastGood: 1 });
  });

  test('an apply that cannot write current.json answers with the error, and the Session host keeps running', async () => {
    await prepare();
    writeBuild(2, { 'ui/index.html': 'ui 2' });
    const file = path.join(config.dataDir, 'builds', 'current.json');
    fs.chmodSync(file, 0o444);
    try {
      const tool = await connect(token());
      tool.send(hostLine({ __host: 'apply', build: 2 }));
      expect(parseHostLine(await tool.next(isHost('applied')))).toMatchObject({ __host: 'applied', ok: false, build: 2, running: 1, error: expect.stringContaining('EPERM') });
      tool.send(hostLine({ __host: 'status' }));
      expect(parseHostLine(await tool.next(isHost('status-result')))).toMatchObject({ __host: 'status-result', current: 1, lastGood: 1 });
    } finally {
      fs.chmodSync(file, 0o666);
    }
  });

  test('a UI that fails rolls back, and a Roll back after it has nothing to switch', async () => {
    const watcher = await prepare();
    writeBuild(2, { 'ui/index.html': 'ui 2' });
    const tool = await connect(token());
    tool.send(hostLine({ __host: 'apply', build: 2 }));
    await watcher.next(isHost('reload-window'));
    watcher.send(hostLine({ __host: 'ui-failed', error: 'The UI shell did not show.' }));
    await watcher.next(isHost('reload-window'));
    watcher.send(hostLine({ __host: 'ui-ready' }));
    expect(parseHostLine(await tool.next(isHost('applied')))).toMatchObject({ ok: false, running: 1, error: 'The UI shell did not show.' });

    tool.send(hostLine({ __host: 'roll-back' }));
    expect(parseHostLine(await tool.next(isHost('applied')))).toMatchObject({ ok: true, build: 1, running: 1, parts: [] });
  });

  test('after a good apply, Roll back switches to the build that ran before it, which stays the last good build', async () => {
    const watcher = await prepare();
    writeBuild(2, { 'ui/index.html': 'ui 2' });
    const tool = await connect(token());
    tool.send(hostLine({ __host: 'apply', build: 2 }));
    await watcher.next(isHost('reload-window'));
    watcher.send(hostLine({ __host: 'ui-ready' }));
    expect(parseHostLine(await tool.next(isHost('applied')))).toMatchObject({ ok: true, build: 2, running: 2 });

    tool.send(hostLine({ __host: 'roll-back' }));
    await watcher.next(isHost('reload-window'));
    watcher.send(hostLine({ __host: 'ui-ready' }));

    expect(parseHostLine(await tool.next(isHost('applied')))).toMatchObject({ ok: true, build: 1, running: 1, parts: ['ui'] });
    expect(current()).toEqual({ current: 1, lastGood: 1 });
  });

  test('while an apply waits, current.json names the build that ran before it as the last good build, not a build that only npm run build made current', async () => {
    const watcher = await prepare();
    writeBuild(2, { 'ui/index.html': 'ui 2' });
    writeBuild(3, { 'ui/index.html': 'ui 3' });
    fs.writeFileSync(path.join(config.dataDir, 'builds', 'current.json'), JSON.stringify({ current: 2, lastGood: 1 }));
    const tool = await connect(token());
    tool.send(hostLine({ __host: 'apply', build: 3 }));
    await watcher.next(isHost('reload-window'));

    expect(current()).toEqual({ current: 3, lastGood: 1 });
    watcher.send(hostLine({ __host: 'ui-ready' }));
    expect(parseHostLine(await tool.next(isHost('applied')))).toMatchObject({ ok: true, build: 3 });
  });

  test('a Session host change asks each new engine server for the quiet wait until the Session host runs the code of the applied build', async () => {
    const watcher = await prepare({ build: 1 });
    const tool = await connect(token());
    const reload = async (): Promise<void> => {
      await watcher.next(isHost('reload-window'));
      watcher.send(hostLine({ __host: 'ui-ready' }));
    };
    const asks = async (): Promise<boolean> => {
      const server = await connect(token());
      server.send(hostLine({ __host: 'server-ready', port: 12345 }));
      const asked = await Promise.race([server.next(isHost('shutdown-wait')).then((line) => parseHostLine(line)), new Promise<null>((resolve) => setTimeout(() => resolve(null), 500))]);
      server.socket.destroy();
      if (asked !== null) expect(asked).toEqual({ __host: 'shutdown-wait', kind: 'restart', quiet: true });
      return asked !== null;
    };

    writeBuild(2, { 'host/main.js': '// host 2' });
    tool.send(hostLine({ __host: 'apply', build: 2 }));
    expect(parseHostLine(await tool.next(isHost('applied')))).toMatchObject({ ok: true, build: 2, parts: ['host'] });
    expect(await asks()).toBe(true);
    expect(await asks()).toBe(true);

    writeBuild(3, { 'host/main.js': '// host 2', 'ui/index.html': 'ui 3' });
    tool.send(hostLine({ __host: 'apply', build: 3 }));
    await reload();
    expect(parseHostLine(await tool.next(isHost('applied')))).toMatchObject({ ok: true, build: 3, parts: ['host', 'ui'] });
    expect(await asks()).toBe(true);

    writeBuild(4, {});
    tool.send(hostLine({ __host: 'apply', build: 4 }));
    await reload();
    expect(parseHostLine(await tool.next(isHost('applied')))).toMatchObject({ ok: true, build: 4, parts: ['ui'] });
    expect(await asks()).toBe(false);
  });

  for (const request of ['quit', 'full-restart'] as const) {
    test(`a ${request} during an apply waits until the apply answers`, async () => {
      quits = 0;
      const watcher = await prepare({ onQuit: () => void quits++, startHost: () => {} });
      writeBuild(2, { 'ui/index.html': 'ui 2' });
      const tool = await connect(token());
      tool.send(hostLine({ __host: 'apply', build: 2 }));
      await watcher.next(isHost('reload-window'));
      (await connect(token())).send(hostLine({ __host: request }));
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(quits).toBe(0);

      watcher.send(hostLine({ __host: 'ui-ready' }));
      expect(parseHostLine(await tool.next(isHost('applied')))).toMatchObject({ ok: true, build: 2 });
      await until(() => quits === 1);
      expect(quits).toBe(1);
    });
  }

  test('a window shell build installs its app also when no window shell runs', async () => {
    await prepare({}, false);
    fs.mkdirSync(path.join(config.dataDir, 'window', 'resources'), { recursive: true });
    writeBuild(2, { 'window/main.js': '// window 2' });
    const tool = await connect(token());
    tool.send(hostLine({ __host: 'apply', build: 2 }));

    expect(parseHostLine(await tool.next(isHost('applied')))).toMatchObject({ ok: true, build: 2, running: 2, parts: ['window'] });
    expect(fs.readFileSync(path.join(config.dataDir, 'window', 'resources', 'app', 'main.js'), 'utf8')).toBe('// window 2');
  });

  test('a build with a staged Electron copy swaps the whole window folder, also when the window shell code is the same', async () => {
    await prepare({}, false);
    fs.mkdirSync(path.join(config.dataDir, 'window', 'resources'), { recursive: true });
    fs.writeFileSync(path.join(config.dataDir, 'window', 'Harness.exe'), 'old Electron');
    writeBuild(2, {});
    const stage = path.join(config.dataDir, 'window-stages', '2');
    fs.mkdirSync(path.join(stage, 'resources'), { recursive: true });
    fs.writeFileSync(path.join(stage, 'Harness.exe'), 'new Electron');
    fs.writeFileSync(path.join(stage, 'stamp.json'), 'new stamp');
    const tool = await connect(token());
    tool.send(hostLine({ __host: 'apply', build: 2 }));

    expect(parseHostLine(await tool.next(isHost('applied')))).toMatchObject({ ok: true, build: 2, running: 2, parts: ['window'] });
    expect(fs.readFileSync(path.join(config.dataDir, 'window', 'Harness.exe'), 'utf8')).toBe('new Electron');
    expect(fs.existsSync(path.join(config.dataDir, 'window', 'resources', 'app', 'main.js'))).toBe(true);
    expect(fs.existsSync(stage)).toBe(false);
  });

  for (const restart of ['Restart > Window', 'Full restart'] as const) {
    test(`a ${restart} with a pending stage of the current build stops the window shell, swaps the window folder, and starts the window shell`, async () => {
      let starts = 0;
      let hosts = 0;
      const watcher = await prepare({ startWindow: () => void starts++, startHost: () => void hosts++ });
      fs.mkdirSync(path.join(config.dataDir, 'window', 'resources'), { recursive: true });
      fs.writeFileSync(path.join(config.dataDir, 'window', 'Harness.exe'), 'old Electron');
      const stage = path.join(config.dataDir, 'window-stages', '1');
      fs.mkdirSync(path.join(stage, 'resources'), { recursive: true });
      fs.writeFileSync(path.join(stage, 'Harness.exe'), 'new Electron');
      fs.writeFileSync(path.join(stage, 'stamp.json'), 'new stamp');
      const tool = await connect(token());
      tool.send(hostLine(restart === 'Full restart' ? { __host: 'full-restart' } : { __host: 'restart', part: 'window' }));

      await watcher.next(isHost('replace-window'));
      watcher.socket.end();
      await until(() => starts === 1);

      expect(starts).toBe(1);
      expect(hosts).toBe(0);
      expect(fs.readFileSync(path.join(config.dataDir, 'window', 'Harness.exe'), 'utf8')).toBe('new Electron');
      expect(fs.readFileSync(path.join(config.dataDir, 'window', 'stamp.json'), 'utf8')).toBe('new stamp');
      expect(fs.existsSync(path.join(config.dataDir, 'window', 'resources', 'app'))).toBe(true);
    });
  }

  test('a window shell build whose window never answers is rolled back: the old app goes back into window and the old window starts', async () => {
    let starts = 0;
    const watcher = await prepare({ goodWaitMs: 1500, startWindow: () => void starts++ });
    fs.mkdirSync(path.join(config.dataDir, 'window', 'resources'), { recursive: true });
    writeBuild(2, { 'window/main.js': '// window 2 crashes' });
    const tool = await connect(token());
    tool.send(hostLine({ __host: 'apply', build: 2 }));
    await watcher.next(isHost('replace-window'));
    watcher.socket.end();

    expect(parseHostLine(await tool.next(isHost('applied')))).toMatchObject({ ok: false, build: 2, running: 1, error: 'The window did not show the UI shell in time.' });
    expect(fs.readFileSync(path.join(config.dataDir, 'window', 'resources', 'app', 'main.js'), 'utf8')).toBe('');
    expect(starts).toBe(2);
    expect(current()).toEqual({ current: 1, lastGood: 1 });
  });

  test('a throw after the switch starts, such as a window app that cannot be installed, runs the rollback', async () => {
    await prepare({}, false);
    writeBuild(2, { 'window/main.js': '// window 2' });
    const tool = await connect(token());
    tool.send(hostLine({ __host: 'apply', build: 2 }));

    expect(parseHostLine(await tool.next(isHost('applied')))).toMatchObject({ ok: false, build: 2, running: 1, error: expect.stringContaining('ENOENT') });
    expect(current()).toEqual({ current: 1, lastGood: 1 });
  });
});

describe('Update', () => {
  const gitEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith('GIT_')));
  const git = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, env: gitEnv, encoding: 'utf8', windowsHide: true }).trim();

  function checkout(): { repo: string; other: string } {
    git(tmp, 'init', '-q', '--bare', '-b', 'master', 'origin');
    for (const name of ['other', 'checkout']) {
      git(tmp, 'clone', '-q', 'origin', name);
      git(path.join(tmp, name), 'config', 'user.name', 'Test');
      git(path.join(tmp, name), 'config', 'user.email', 'test@example.com');
    }
    const [repo, other] = [path.join(tmp, 'checkout'), path.join(tmp, 'other')];
    fs.writeFileSync(path.join(other, 'a.txt'), 'a');
    git(other, 'add', '-A');
    git(other, 'commit', '-q', '-m', 'First');
    git(other, 'push', '-q', 'origin', 'master');
    git(repo, 'pull', '-q', 'origin', 'master');
    const build = path.join(config.dataDir, 'builds', '1');
    fs.mkdirSync(build, { recursive: true });
    const versions = { node: '26.13.0', electron: '45.2.1', sdk: '0.3.316', engine: '2.1.316' };
    fs.writeFileSync(path.join(build, 'build.json'), JSON.stringify({ number: 1, time: new Date().toISOString(), branch: 'master', commit: git(repo, 'rev-parse', 'HEAD'), uncommitted: false, source: repo, versions }));
    fs.writeFileSync(path.join(config.dataDir, 'builds', 'current.json'), JSON.stringify({ current: 1, lastGood: 1 }));
    return { repo, other };
  }

  const stateOf = async (window: Client): Promise<UpdateState> => {
    const message = parseHostLine(await window.next(isHost('update-state')));
    if (message?.__host !== 'update-state') throw new Error('no update-state');
    return message.state;
  };

  test('a test instance does not check by itself, and a check marks an update when origin/master is ahead of the build', async () => {
    const { other } = checkout();
    await started(false);
    const window = await connect(token());
    window.send(hostLine({ __host: 'watch' }));
    expect(await stateOf(window)).toEqual({ available: false, running: false, checkedAt: null, last: null, checking: false, step: null });

    window.send(hostLine({ __host: 'update-check' }));
    expect(await stateOf(window)).toMatchObject({ checking: true, checkedAt: null });
    expect(await stateOf(window)).toMatchObject({ available: false, checking: false, checkedAt: expect.any(String), channel: { branch: 'master' }, error: null });
    fs.writeFileSync(path.join(other, 'a.txt'), 'b');
    git(other, 'commit', '-q', '-am', 'Second');
    git(other, 'push', '-q', 'origin', 'master');
    window.send(hostLine({ __host: 'update-check' }));
    await stateOf(window);
    expect(await stateOf(window)).toMatchObject({ available: true, newer: { commit: git(other, 'rev-parse', 'HEAD'), count: 1 } });
    expect(JSON.parse(fs.readFileSync(path.join(config.dataDir, 'builds', 'update.json'), 'utf8'))).toMatchObject({ available: true });
  });

  test('a check while a check runs starts no second git fetch', async () => {
    const { repo } = checkout();
    const sockets: net.Socket[] = [];
    const server = net.createServer((socket) => {
      sockets.push(socket);
      socket.on('error', () => {});
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      git(repo, 'remote', 'set-url', 'origin', `http://127.0.0.1:${(server.address() as net.AddressInfo).port}/origin.git`);
      await started(false);
      const window = await connect(token());
      window.send(hostLine({ __host: 'watch' }));
      await stateOf(window);

      window.send(hostLine({ __host: 'update-check' }));
      window.send(hostLine({ __host: 'update-check' }));
      await until(() => sockets.length > 0);
      await new Promise((resolve) => setTimeout(resolve, 1500));
      expect(sockets).toHaveLength(1);
      for (const socket of sockets) socket.destroy();
      expect(await stateOf(window)).toMatchObject({ checking: true });
      expect(await stateOf(window)).toMatchObject({ available: false, checking: false, checkedAt: expect.any(String), error: expect.stringContaining('git could not reach the remote') });
    } finally {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  test('Update runs the update in the source checkout, shows it as running, and tells the new build or the failed step', async () => {
    const { repo } = checkout();
    let script = "require('node:fs').writeFileSync('ran.txt', 'yes')";
    await started(false, {}, undefined, { updateCommand: () => ({ command: process.execPath, args: ['-e', script] }) });
    const window = await connect(token());
    window.send(hostLine({ __host: 'watch' }));
    await stateOf(window);

    window.send(hostLine({ __host: 'update' }));
    expect(await stateOf(window)).toMatchObject({ running: true, step: 'fetch' });
    expect(await stateOf(window)).toMatchObject({ running: false, step: null, last: { ok: true, text: 'Updated to build 1.' } });
    expect(fs.readFileSync(path.join(repo, 'ran.txt'), 'utf8')).toBe('yes');
    expect(readWhatsNewRecord(config.dataDir)).toEqual({ from: { commit: expect.any(String) }, build: 1 });

    script = "console.log('Update step: packages'); setTimeout(() => { console.log('npm install failed:'); console.log('npm ERR! made up'); process.exitCode = 1 }, 300)";
    window.send(hostLine({ __host: 'update' }));
    expect(await stateOf(window)).toMatchObject({ running: true, step: 'fetch' });
    expect(await stateOf(window)).toMatchObject({ running: true, step: 'packages' });
    expect(await stateOf(window)).toMatchObject({ running: false, last: { ok: false, text: 'npm install failed:\nnpm ERR! made up' } });
    expect(readWhatsNewRecord(config.dataDir)).toBeNull();
  });
});
