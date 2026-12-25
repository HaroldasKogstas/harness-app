import { spawn, spawnSync } from 'node:child_process';
import { randomInt, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { startCommand } from '@harness/protocol/builds';
import { loadConfig } from '@harness/protocol/config';
import { connectHost, pipeAnswers, serverReady } from '@harness/protocol/pipe-client';
import { quitHost } from '../../tools/quit.ts';

export const repo = path.join(import.meta.dirname, '..', '..');

export const fakeEngine = path.join(repo, 'tools', 'fake-engine.ts');

export const oldLook = {
  zoom: 100,
  panelZoom: {},
  tabDesign: 'classic',
  spinnerAnimation: 'breath',
  runningDotAnimation: 'breath',
  taskbarAnimation: 'breath',
  statusLine: ['status-line.session', 'status-line.git', 'status-line.model', 'status-line.memory', 'status-line.cost', 'status-line.session-clock', 'status-line.5-hour', 'status-line.weekly', '|', 'status-line.context', 'status-line.tokens'],
  statusLineLow: false,
  railLayout: [['lot-map.map', 'flame-chart.flame'], ['session-rail.context', 'session-rail.environment', 'session-rail.mcp', 'session-rail.tasks', 'session-rail.outputs']],
  defaultModel: 'claude-code',
  defaultEffort: 'claude-code',
  defaultPermissionMode: 'claude-code',
};

export type TestInstance = {
  dataDir: string;
  claudeDir: string;
  port: number;
  devicePort: number;
  pipeName: string;
  env: Record<string, string>;
  token(): string;
  seedFakeEngine(): void;
  build(options?: { extensions?: string[] }): void;
  startHost(env?: Record<string, string>, options?: { engine?: 'real' }): void;
  serverPort(): Promise<number>;
  quit(options?: { thrownErrors?: 'allowed' }): Promise<void>;
  dispose(): void;
};

const reservedPorts = [47800, 8765, 47810, 47811];

const portFree = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
  });

export async function freePort(): Promise<number> {
  for (;;) {
    const port = randomInt(20_000, 45_000);
    if (!reservedPorts.includes(port) && (await portFree(port))) return port;
  }
}

export async function createTestInstance(options: { claudeFolder?: string; settings?: Record<string, unknown> } = {}): Promise<TestInstance> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-instance-'));
  const dataDir = path.join(root, 'data');
  const claudeDir = options.claudeFolder ?? path.join(root, 'claude');
  const port = await freePort();
  const devicePort = await freePort();
  const pipeName = `\\\\.\\pipe\\harness-test-${randomUUID()}`;
  const appData = path.join(root, 'appdata');
  const localAppData = path.join(root, 'localappdata');
  const temp = path.join(root, 'temp');
  const home = path.join(root, 'home');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(claudeDir, { recursive: true });
  fs.mkdirSync(appData);
  fs.mkdirSync(localAppData);
  fs.mkdirSync(temp);
  fs.mkdirSync(home);
  fs.writeFileSync(path.join(home, '.gitconfig'), '[user]\n\tname = Fixture Author\n\temail = fixture@example.com\n[init]\n\tdefaultBranch = main\n[core]\n\tautocrlf = false\n');
  fs.writeFileSync(path.join(dataDir, 'settings.json'), JSON.stringify({ port, pipeName, claudeFolder: claudeDir, devicePort, ...options.settings }));
  const token = (): string => fs.readFileSync(path.join(dataDir, 'token'), 'utf8').trim();
  const ownHome: Record<string, string> = options.claudeFolder === undefined ? { USERPROFILE: home, HOME: home } : {};
  const env = { HARNESS_DATA_DIR: dataDir, APPDATA: appData, LOCALAPPDATA: localAppData, TEMP: temp, ...ownHome };
  return {
    dataDir,
    claudeDir,
    port,
    devicePort,
    pipeName,
    env,
    token,
    build(options = {}) {
      const result = spawnSync(process.execPath, [path.join(repo, 'tools', 'build.ts')], {
        env: { ...process.env, HARNESS_DATA_DIR: dataDir, HARNESS_EXTRA_EXTENSIONS: (options.extensions ?? []).join(path.delimiter) },
        encoding: 'utf8',
        windowsHide: true,
      });
      if (result.status !== 0) throw new Error(`npm run build failed:\n${result.stdout}\n${result.stderr}`);
    },
    startHost(extra = {}, options = {}) {
      const host = startCommand(dataDir, 'host');
      spawn(host.command, host.args, {
        cwd: host.cwd,
        env: { ...process.env, ...env, ...(options.engine === 'real' ? {} : { HARNESS_ENGINE: fakeEngine }), ...extra },
        stdio: 'ignore',
        windowsHide: true,
      }).unref();
    },
    async serverPort() {
      for (let i = 0; i < 150 && !(await pipeAnswers(pipeName)); i++) await new Promise((resolve) => setTimeout(resolve, 100));
      const socket = await connectHost({ pipeName, tokenFile: path.join(dataDir, 'token') });
      if (socket === null) throw new Error('The Session host does not answer.');
      const port = await serverReady(socket);
      socket.destroy();
      return port;
    },
    seedFakeEngine() {
      fs.copyFileSync(path.join(repo, 'test', 'fixtures', 'runs', 'hello.jsonl'), path.join(claudeDir, 'fake-engine-run.jsonl'));
      const project = path.join(claudeDir, 'projects', 'C--fixture-project');
      fs.mkdirSync(project, { recursive: true });
      fs.copyFileSync(path.join(repo, 'test', 'fixtures', 'transcripts', 'hello.jsonl'), path.join(project, '00000000-0000-4000-8000-000000000000.jsonl'));
    },
    async quit(options = {}) {
      const config = loadConfig({ HARNESS_DATA_DIR: dataDir });
      await quitHost(config);
      const logs = fs.existsSync(config.logsDir) ? fs.readdirSync(config.logsDir).filter((name) => name.startsWith('host') || name.startsWith('window') || (name.startsWith('server') && !name.startsWith('server-console'))) : [];
      const lines = logs.flatMap((name) => fs.readFileSync(path.join(config.logsDir, name), 'utf8').split('\n').map((line) => `${name}: ${line}`));
      for (const line of lines) if (line.includes('"stop-limit"')) process.stderr.write(`Session host: ${line}\n`);
      const thrown = lines.filter((line) => line.includes('"uncaught-exception"') || line.includes('"unhandled-rejection"')).map((line) => line.replaceAll('\\n', '\n'));
      if (thrown.length > 0 && options.thrownErrors !== 'allowed') throw new Error(`The test instance logged ${thrown.length} error(s) that nothing handled:\n${thrown.join('\n')}`);
    },
    dispose() {
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
    },
  };
}
