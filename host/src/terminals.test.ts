import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { compileHelper } from '@harness/protocol/builds';
import { loadConfig, systemTool, type HarnessConfig } from '@harness/protocol/config';
import { createLineSplitter } from '@harness/protocol/lines';
import { hostLine, parseHostLine, type PipeMessage } from '@harness/protocol/pipe';
import { parseProcesses } from '@harness/protocol/processes';
import { startHost, type Host } from './host.ts';

let helperDir: string;
let helper: string;
let tmp: string;
let config: HarnessConfig;
let host: Host | undefined;

beforeAll(() => {
  helperDir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-helper-'));
  helper = path.join(helperDir, 'processes.exe');
  compileHelper(path.join(import.meta.dirname, '..', '..', 'server', 'src', 'registry', 'processes.cs'), helper);
});

afterAll(() => fs.promises.rm(helperDir, { recursive: true, force: true }));

beforeEach(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-terminals-'));
  const dataDir = path.join(tmp, 'data');
  fs.mkdirSync(dataDir);
  fs.writeFileSync(path.join(dataDir, 'settings.json'), JSON.stringify({ port: 47999, pipeName: `\\\\.\\pipe\\harness-test-${randomUUID()}`, claudeFolder: path.join(tmp, 'claude') }));
  config = loadConfig({ HARNESS_DATA_DIR: dataDir });
  const started = await startHost({ config, server: null, processHelper: helper, terminalSaveMs: 300, processEnv: { ...process.env, HARNESS_DATA_DIR: dataDir, PARENT_ONLY_VARIABLE: 'from the parent' } });
  if (started === 'pipe-in-use') throw new Error('pipe in use');
  host = started;
});

afterEach(async () => {
  await host?.close();
  host = undefined;
  await fs.promises.rm(tmp, { recursive: true, force: true });
});

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

type Client = { send(message: PipeMessage): void; next(kind: PipeMessage['__host']): Promise<PipeMessage>; output(): string; untilOutput(text: string): Promise<void>; close(): Promise<void> };

function connect(): Promise<Client> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(config.pipeName);
    const messages: PipeMessage[] = [];
    let output = '';
    const changed = new Set<() => void>();
    socket.on(
      'data',
      createLineSplitter((line) => {
        const message = parseHostLine(line);
        if (message === null) return;
        if (message.__host === 'terminal-output') output += message.data;
        else messages.push(message);
        for (const listener of [...changed]) listener();
      }),
    );
    socket.on('error', () => {});
    socket.once('error', reject);
    socket.once('connect', () => {
      socket.write(hostLine({ __host: 'hello', token: fs.readFileSync(config.tokenFile, 'utf8').trim() }));
      const when = <T,>(check: () => T | undefined): Promise<T> =>
        new Promise((done, fail) => {
          const timer = setTimeout(() => fail(new Error(`timed out; output so far:\n${output}`)), 30_000);
          const listener = (): void => {
            const found = check();
            if (found === undefined) return;
            clearTimeout(timer);
            changed.delete(listener);
            done(found);
          };
          changed.add(listener);
          listener();
        });
      resolve({
        send: (message) => socket.write(hostLine(message)),
        next: (kind) =>
          when(() => {
            const at = messages.findIndex((message) => message.__host === kind);
            return at < 0 ? undefined : messages.splice(at, 1)[0];
          }),
        output: () => output,
        untilOutput: (text) => when(() => (output.includes(text) ? true : undefined)).then(() => {}),
        close: () => new Promise((done) => socket.end(() => done())),
      });
    });
  });
}

const powershell = systemTool(path.join('WindowsPowerShell', 'v1.0', 'powershell.exe'));

function startShell(client: Client, terminal: string, command = powershell, args = ['-NoLogo', '-NoProfile'], session = 's1'): void {
  client.send({ __host: 'spawn-terminal', terminal, session, command, args, cwd: tmp, cols: 100, rows: 30, env: { NAMED_VARIABLE: 'named' } });
}

async function list(): Promise<Extract<PipeMessage, { __host: 'terminals' }>['terminals']> {
  const client = await connect();
  client.send({ __host: 'list-terminals' });
  const answer = await client.next('terminals');
  await client.close();
  return answer.__host === 'terminals' ? answer.terminals : [];
}

describe('Terminals of the Session host', () => {
  test('starts a shell in a PTY in the folder, with the fresh environment and the named variables, passes its input and output, and keeps it out of the child list, so a restart of the Session host never ends a program that it started', async () => {
    const client = await connect();
    startShell(client, 't1');
    const started = await client.next('terminal-started');
    await client.untilOutput('PS ');

    client.send({ __host: 'terminal-input', data: "echo ('mar'+'k1'); (Get-Location).Path; $env:NAMED_VARIABLE + '|' + $env:PARENT_ONLY_VARIABLE + '|'\r" });

    await client.untilOutput('named||');
    expect(client.output()).toContain('mark1');
    expect(client.output()).toContain(tmp);
    const pid = started.__host === 'terminal-started' ? started.pid : 0;
    expect(pid).toBeGreaterThan(0);
    expect(JSON.parse(fs.readFileSync(path.join(config.dataDir, 'child-list.json'), 'utf8')).map((entry: { pid: number }) => entry.pid)).not.toContain(pid);
  });

  test('changes the size of the PTY', async () => {
    const client = await connect();
    startShell(client, 't1');
    await client.next('terminal-started');
    await client.untilOutput('PS ');

    client.send({ __host: 'terminal-resize', cols: 61, rows: 17 });
    client.send({ __host: 'terminal-input', data: "'size=' + [Console]::WindowWidth + 'x' + [Console]::WindowHeight\r" });

    await client.untilOutput('size=61x17');
  });

  test('keeps the recent output while no client reads it, and an attach gets it first, then the live output', async () => {
    const first = await connect();
    startShell(first, 't1');
    await first.next('terminal-started');
    await first.untilOutput('PS ');
    first.send({ __host: 'terminal-input', data: "echo ('bef'+'ore')\r" });
    await first.untilOutput('before');
    await first.close();

    const second = await connect();
    second.send({ __host: 'attach-terminal', terminal: 't1' });
    await second.next('terminal-started');
    await second.untilOutput('before');
    second.send({ __host: 'terminal-input', data: "echo ('aft'+'er')\r" });
    await second.untilOutput('after');
  });

  test('lists each Terminal with its Session and whether its shell runs a command', async () => {
    const client = await connect();
    startShell(client, 't1');
    await client.next('terminal-started');
    await client.untilOutput('PS ');
    await expect.poll(list, { timeout: 30_000 }).toEqual([expect.objectContaining({ terminal: 't1', session: 's1', busy: false, code: null, command: powershell })]);

    client.send({ __host: 'terminal-input', data: 'ping -n 60 127.0.0.1\r' });

    await expect.poll(list, { timeout: 30_000 }).toEqual([expect.objectContaining({ terminal: 't1', busy: true })]);

    const interrupted = () => {
      client.send({ __host: 'terminal-input', data: '\x03' });
      return list();
    };
    await expect.poll(interrupted, { timeout: 30_000, interval: 500 }).toEqual([expect.objectContaining({ terminal: 't1', busy: false })]);
  });

  test('Stop ends the commands that the shell runs, with the shell', async () => {
    const client = await connect();
    startShell(client, 't1');
    const started = await client.next('terminal-started');
    const shell = started.__host === 'terminal-started' ? started.pid : 0;
    await client.untilOutput('PS ');
    client.send({ __host: 'terminal-input', data: 'ping -n 30 127.0.0.1\r' });
    const pingOf = () => parseProcesses(execFileSync(helper, { encoding: 'utf8', windowsHide: true })).find((fact) => fact.parent === shell && fact.name.toLowerCase() === 'ping.exe');
    await expect.poll(pingOf, { timeout: 10_000 }).toBeDefined();
    const ping = pingOf();

    client.send({ __host: 'kill' });
    await client.next('terminal-exit');

    await expect.poll(() => parseProcesses(execFileSync(helper, { encoding: 'utf8', windowsHide: true })).some((fact) => fact.pid === ping?.pid), { timeout: 10_000 }).toBe(false);
  });

  for (const stop of ['kill', 'terminal-sleep'] as const) {
    test(`a ${stop} ends the shell and keeps a program that left its tree, such as an editor`, async () => {
      const pidFile = path.join(tmp, 'holder.pid');
      const client = await connect();
      startShell(client, 't1');
      await client.untilOutput('PS ');
      client.send({ __host: 'terminal-input', data: `& "${process.execPath}" "${path.join(import.meta.dirname, 'fixtures', 'orphan-engine.ts')}" "${pidFile}"\r` });
      await client.untilOutput('"ready"');
      const holder = Number(fs.readFileSync(pidFile, 'utf8'));
      const alive = (): boolean => parseProcesses(execFileSync(helper, { encoding: 'utf8', windowsHide: true })).some((fact) => fact.pid === holder);
      try {
        client.send({ __host: stop });
        await client.next('terminal-exit');
        await new Promise((resolve) => setTimeout(resolve, 500));

        expect(alive()).toBe(true);
      } finally {
        if (alive()) process.kill(holder);
      }
    });
  }

  for (const stop of ['kill', 'terminal-sleep'] as const) {
    test(`a ${stop} keeps a program that the shell started with its own window, as Windows Terminal does`, async () => {
      const pidFile = path.join(tmp, 'window.pid');
      const client = await connect();
      startShell(client, 't1');
      const started = await client.next('terminal-started');
      const shell = started.__host === 'terminal-started' ? started.pid : 0;
      await client.untilOutput('PS ');
      client.send({ __host: 'terminal-input', data: `(Start-Process -WindowStyle Hidden -PassThru -FilePath '${process.execPath}' -ArgumentList '-e','setInterval(()=>{},1e9)').Id | Set-Content -Path '${pidFile}'\r` });
      await expect.poll(() => fs.existsSync(pidFile) && fs.readFileSync(pidFile, 'utf8').trim() !== '', { timeout: 15_000 }).toBe(true);
      const windowed = Number(fs.readFileSync(pidFile, 'utf8').trim());
      const facts = (): ReturnType<typeof parseProcesses> => parseProcesses(execFileSync(helper, { encoding: 'utf8', windowsHide: true }));
      expect(facts().find((fact) => fact.pid === windowed)?.parent).toBe(shell);
      try {
        client.send({ __host: stop });
        await client.next('terminal-exit');
        await new Promise((resolve) => setTimeout(resolve, 500));

        expect(facts().some((fact) => fact.pid === windowed)).toBe(true);
      } finally {
        if (facts().some((fact) => fact.pid === windowed)) process.kill(windowed);
      }
    });
  }

  test('no console host of Windows stays after its shell ends by itself or after a stop', async () => {
    const consoles = (): number => parseProcesses(execFileSync(helper, { encoding: 'utf8', windowsHide: true })).filter((fact) => fact.parent === process.pid && fact.name.toLowerCase() === 'conhost.exe').length;
    const before = consoles();
    for (const id of ['t1', 't2', 't3', 't4']) {
      const client = await connect();
      startShell(client, id);
      await client.next('terminal-started');
      await client.untilOutput('PS ');
      client.send(id < 't3' ? { __host: 'terminal-input', data: 'exit\r' } : { __host: 'kill' });
      await client.next('terminal-exit');
    }

    await expect.poll(consoles, { timeout: 8000 }).toBe(before);
  });

  test('a spawn with a command line passes it to the shell as it is', async () => {
    const client = await connect();
    client.send({ __host: 'spawn-terminal', terminal: 't1', session: 's1', command: systemTool('cmd.exe'), args: [], commandLine: '/s /k "echo made-up "line" & exit 4"', cwd: tmp, cols: 100, rows: 30, env: {} });
    await client.untilOutput('made-up "line"');
    expect(await client.next('terminal-exit')).toEqual({ __host: 'terminal-exit', code: 4 });
  });

  test('tells the client the exit code, keeps an ended Terminal with its output until a stop, and Stop ends a running one', async () => {
    const client = await connect();
    startShell(client, 't1', systemTool('cmd.exe'), ['/c', 'echo gone & exit 3']);
    await client.next('terminal-started');
    expect(await client.next('terminal-exit')).toEqual({ __host: 'terminal-exit', code: 3 });

    const again = await connect();
    again.send({ __host: 'attach-terminal', terminal: 't1' });
    await again.next('terminal-started');
    await again.untilOutput('gone');
    expect(await again.next('terminal-exit')).toEqual({ __host: 'terminal-exit', code: 3 });
    again.send({ __host: 'kill' });
    await again.close();
    expect(await list()).toEqual([]);

    const running = await connect();
    startShell(running, 't2');
    await running.next('terminal-started');
    running.send({ __host: 'kill' });
    await running.next('terminal-exit');
    expect(await list()).toEqual([]);
  });

  test('a program that ignores the close of its Terminal ends soon after it, the shell of another Terminal goes on, and a Quit waits for each of them', async () => {
    const stubborn = async (id: string): Promise<{ client: Client; pid: number }> => {
      const client = await connect();
      startShell(client, id, process.execPath, ['-e', "process.on('SIGHUP', () => {}); console.log('re' + 'ady'); setInterval(() => {}, 1000)"]);
      const started = await client.next('terminal-started');
      await client.untilOutput('ready');
      return { client, pid: started.__host === 'terminal-started' ? started.pid : 0 };
    };
    const [first, second, third] = [await stubborn('t1'), await stubborn('t2'), await connect()];
    startShell(third, 't3');
    const shell = await third.next('terminal-started');
    first.client.send({ __host: 'kill' });
    await expect.poll(() => alive(first.pid), { timeout: 30_000 }).toBe(false);
    const others = [second.pid, shell.__host === 'terminal-started' ? shell.pid : 0];
    expect(others.map(alive)).toEqual([true, true]);
    await host?.close();
    expect(others.map(alive)).toEqual([false, false]);
  });

  test('a Quit while a second Git Bash starts in each Terminal leaves no shell and no console host, because a program that joins the console after its close never hears of the close', async () => {
    const consoles = (): number => parseProcesses(execFileSync(helper, { encoding: 'utf8', windowsHide: true })).filter((fact) => fact.parent === process.pid && fact.name.toLowerCase() === 'conhost.exe').length;
    const before = consoles();
    const bash = path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Git', 'bin', 'bash.exe');
    await Promise.all(
      Array.from({ length: 8 }, async (_, index) => {
        const client = await connect();
        startShell(client, `t${index}`, bash, ['--login', '-i', '-c', 'echo first-$((1+1)); exec bash --login -i']);
        await client.untilOutput('first-2');
      }),
    );
    await host?.close();
    expect(consoles()).toBe(before);
  });

  test('a Terminal whose folder is gone gives the reason, not only an exit code of Windows', async () => {
    const client = await connect();
    client.send({ __host: 'spawn-terminal', terminal: 't1', session: 's1', command: systemTool('cmd.exe'), args: [], cwd: path.join(tmp, 'gone'), env: {}, cols: 80, rows: 24 });
    expect(await client.next('terminal-refused')).toMatchObject({ reason: expect.stringContaining('is not there') });
  });

  test('refuses a second Terminal with the same ID and an attach to a Terminal that does not exist', async () => {
    const client = await connect();
    startShell(client, 't1');
    await client.next('terminal-started');

    const second = await connect();
    startShell(second, 't1');
    expect((await second.next('terminal-refused')).__host).toBe('terminal-refused');
    const third = await connect();
    third.send({ __host: 'attach-terminal', terminal: 'none' });
    expect((await third.next('terminal-refused')).__host).toBe('terminal-refused');
  });

  test('saves the recent output of each Terminal into terminal-output, one folder for each Session, again and again and at a Quit, and a stop deletes it', async () => {
    const client = await connect();
    startShell(client, 't1');
    await client.next('terminal-started');
    client.send({ __host: 'terminal-input', data: "echo ('sa'+'ved1')\r" });
    await client.untilOutput('saved1');
    const file = path.join(config.dataDir, 'terminal-output', 's1', 't1.txt');
    await expect.poll(() => fs.existsSync(file) && fs.readFileSync(file, 'utf8').includes('saved1'), { timeout: 5000 }).toBe(true);

    client.send({ __host: 'terminal-input', data: "echo ('sa'+'ved2')\r" });
    await client.untilOutput('saved2');
    await host?.close();
    host = undefined;
    expect(fs.readFileSync(file, 'utf8')).toContain('saved2');
  });

  test('a Terminal of the New Session page saves into a folder name that Windows takes, and after the first Prompt into the folder of its Session', async () => {
    const client = await connect();
    startShell(client, 't5', powershell, ['-NoLogo', '-NoProfile'], 'tab:abc');
    await client.next('terminal-started');
    client.send({ __host: 'terminal-input', data: "echo ('fi'+'rst')\r" });
    await client.untilOutput('first');
    const before = path.join(config.dataDir, 'terminal-output', 'new-abc', 't5.txt');
    await expect.poll(() => fs.existsSync(before) && fs.readFileSync(before, 'utf8').includes('first'), { timeout: 5000 }).toBe(true);
    client.send({ __host: 'terminal-owner', session: 's9' });
    const after = path.join(config.dataDir, 'terminal-output', 's9', 't5.txt');
    await expect.poll(() => fs.existsSync(after) && fs.readFileSync(after, 'utf8').includes('first'), { timeout: 5000 }).toBe(true);
    expect(fs.existsSync(before)).toBe(false);
    client.send({ __host: 'kill' });
    await client.next('terminal-exit');
  });

  test('a stop deletes the saved output, and a sleep ends the process and keeps it', async () => {
    const closed = await connect();
    startShell(closed, 't1');
    await closed.next('terminal-started');
    await closed.untilOutput('PS ');
    const file = path.join(config.dataDir, 'terminal-output', 's1', 't1.txt');
    await expect.poll(() => fs.existsSync(file), { timeout: 5000 }).toBe(true);
    closed.send({ __host: 'kill' });
    await closed.next('terminal-exit');
    await expect.poll(() => fs.existsSync(file)).toBe(false);

    const sleeping = await connect();
    startShell(sleeping, 't2');
    await sleeping.next('terminal-started');
    sleeping.send({ __host: 'terminal-input', data: "echo ('ke'+'pt')\r" });
    await sleeping.untilOutput('kept');
    sleeping.send({ __host: 'terminal-sleep' });
    await sleeping.next('terminal-exit');
    expect(await list()).toEqual([]);
    expect(fs.readFileSync(path.join(config.dataDir, 'terminal-output', 's1', 't2.txt'), 'utf8')).toContain('kept');
  });

  test('a new shell can start with kept output, which the spawning client already has, and an attach replays it first', async () => {
    const client = await connect();
    client.send({ __host: 'spawn-terminal', terminal: 't1', session: 's1', command: powershell, args: ['-NoLogo', '-NoProfile'], cwd: tmp, cols: 100, rows: 30, env: {}, kept: 'old screen\r\n--- Harness restarted ---\r\n' });
    await client.next('terminal-started');
    await client.untilOutput('PS ');
    expect(client.output()).not.toContain('old screen');
    await client.close();

    const again = await connect();
    again.send({ __host: 'attach-terminal', terminal: 't1' });
    await again.untilOutput('PS ');
    expect(again.output().startsWith('old screen')).toBe(true);
  });
});
