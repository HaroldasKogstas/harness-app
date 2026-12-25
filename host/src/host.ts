import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { appendApply, buildFolder, changedParts, partsToSwitch, processHelper, readCurrent, pendingStage, startCommand, switchWindow, writeCurrent, writeRunning, type BuildPart } from '@harness/protocol/builds';
import { defaultClaudeFolder, systemTool, userSid, type HarnessConfig } from '@harness/protocol/config';
import { childEnvironment } from '@harness/protocol/environment';
import { createLineLog, inputLogLine, outputLogLine, type LineLog } from '@harness/protocol/incognito';
import { sweepOwnFolders } from '@harness/protocol/incognito-folder';
import { createJobs, serverLimits, type Jobs } from '@harness/protocol/jobs';
import { killChild, killTree } from '@harness/protocol/kill-tree';
import { createLineSplitter } from '@harness/protocol/lines';
import { createLog } from '@harness/protocol/log';
import { hostLine, isHostLine, parseHostLine, usageRunPrefix, type PipeMessage } from '@harness/protocol/pipe';
import { runProgram } from '@harness/protocol/programs';
import { isToken, sameToken } from '@harness/protocol/pipe-client';
import { openChildList, processStarts } from './child-list.ts';
import { crashCause } from './crash-cause.ts';
import { crashLimit, crashLoop } from '@harness/protocol/crash-loop';
import { freshEnvironment, keptEnvironment } from './environment.ts';
import { createTerminals } from './terminals.ts';
import { createUpdates, type UpdateCommand } from './updates.ts';
import { checkDue, readUpdateRule, updateTickMs } from '@harness/protocol/update';

export type Host = { close(): Promise<void> };

type ServerCommand = { command: string; args: string[]; cwd?: string };

export type HostOptions = {
  config: HarnessConfig;
  server: ((build?: number) => ServerCommand) | null;
  processEnv: Record<string, string | undefined>;
  engineBuffer?: number;
  goodWaitMs?: number;
  onQuit?: () => void;
  processStarts?: () => ReadonlyMap<number, number>;
  processHelper?: string;
  startWindow?: () => void;
  startHost?: () => void;
  terminalSaveMs?: number;
  stopLimitMs?: number;
  jobs?: Jobs;
  updateCommand?: UpdateCommand;
  build?: number;
};


const defaultEngineBuffer = 8 * 1024 * 1024;

type Engine = { child: ChildProcess; cwd: string | null; command: string[]; client: net.Socket | null; kept: string[]; keptBytes: number; exited: boolean; closed: Promise<void>; log: LineLog | null };

type SpawnEngine = Extract<PipeMessage, { __host: 'spawn-engine' }>;

type SpawnCommand = Extract<PipeMessage, { __host: 'spawn-command' }>;

type Command = { child: ChildProcess; id: string; session: string; label: string; cwd: string; startedAt: number; client: net.Socket | null; output: PipeMessage[]; outputBytes: number; exit: PipeMessage | null; closed: Promise<void>; keep: boolean; env: boolean };

const keptDrainMs = 1000;

const commandBuffer = 1024 * 1024;

const linesPart = 1024 * 1024;

type Applied = Extract<PipeMessage, { __host: 'applied' }>;

function ensureToken(file: string): string {
  try {
    const existing = fs.readFileSync(file, 'utf8').trim();
    if (isToken(existing)) return existing;
  } catch {}
  const token = randomBytes(32).toString('hex');
  fs.writeFileSync(file, token);
  execFileSync(systemTool('icacls.exe'), [file, '/inheritance:r', '/grant:r', `*${userSid()}:F`], { stdio: 'ignore', windowsHide: true });
  return token;
}

function harnessVariables(env: Record<string, string | undefined>): Record<string, string> {
  return Object.fromEntries(Object.entries(env).filter((entry): entry is [string, string] => entry[0].startsWith('HARNESS_') && entry[1] !== undefined));
}

const testInstancePlaces = ['LOCALAPPDATA', 'APPDATA', 'TEMP', 'USERPROFILE', 'HOME'];

function serverVariables(env: Record<string, string | undefined>): Record<string, string> {
  const named = harnessVariables(env);
  if (env.HARNESS_DATA_DIR === undefined) return named;
  for (const name of testInstancePlaces) {
    const value = env[name];
    if (value !== undefined) named[name] = value;
  }
  return named;
}

function listen(pipe: net.Server, pipeName: string): Promise<boolean> {
  return new Promise((resolve, reject) => {
    pipe.once('error', (error: NodeJS.ErrnoException) => (error.code === 'EADDRINUSE' ? resolve(false) : reject(error)));
    pipe.listen(pipeName, () => resolve(true));
  });
}

export async function startHost(options: HostOptions): Promise<Host | 'pipe-in-use'> {
  const { config, processEnv } = options;
  fs.mkdirSync(config.dataDir, { recursive: true });
  const log = createLog(config.logsDir, 'host');
  if (config.settingsProblem !== null) log('settings-defaults', { problem: config.settingsProblem });
  const engines = new Map<string, Engine>();
  const memory = new Map<string, string>();
  const lineLogs = new Map<string, LineLog>();
  const shownId = (session: string): string => (lineLogs.has(session) ? 'incognito' : session);
  const commands = new Map<string, Command>();
  const sockets = new Set<net.Socket>();
  const watchers = new Set<net.Socket>();
  let serverPort: number | null = null;
  let serverSocket: net.Socket | null = null;
  const crashes: PipeMessage[] = [];
  let serverChild: ChildProcess | null = null;
  let closing = false;
  const engineBuffer = options.engineBuffer ?? defaultEngineBuffer;
  const goodWaitMs = options.goodWaitMs ?? 30_000;
  const serverWaiters = new Set<(ready: boolean) => void>();
  const uiWaiters = new Set<(error: string | null) => void>();
  let queue: Promise<unknown> = Promise.resolve();
  const children = openChildList(path.join(config.dataDir, 'child-list.json'), Date.now, log);
  const jobs = options.jobs ?? createJobs(log);
  const cutTree = (child: ChildProcess): void => {
    killChild(child);
    jobs.stop(child);
  };
  const cutCommand = (command: Command): void => {
    if (!command.env || !jobs.stop(command.child)) cutTree(command.child);
  };
  const idleStop = (child: ChildProcess): void => {
    killChild(child);
    jobs.release(child);
  };
  const updates = createUpdates({ dataDir: config.dataDir, env: processEnv, command: options.updateCommand, log, send: (state) => { for (const watcher of watchers) watcher.write(hostLine({ __host: 'update-state', state })); } });
  const checkUpdate = (): void => void updates.check().catch((error: unknown) => log('update-check-failed', { error: String(error) }));
  const serverCrashes = crashLoop();
  let plannedServerExit = false;
  let serverFailure: Extract<PipeMessage, { __host: 'part-failed' }> | null = null;
  let applying = false;
  let hostTarget: number | null = null;
  let serverBuild: number | undefined;
  let serverRuns: number | undefined;

  function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = queue.then(task, task);
    queue = next.catch(() => {});
    return next;
  }

  function waitFor<T>(waiters: Set<(value: T) => void>, late: T): Promise<T> {
    return new Promise((resolve) => {
      const done = (value: T): void => {
        clearTimeout(timer);
        waiters.delete(done);
        resolve(value);
      };
      const timer = setTimeout(() => done(late), goodWaitMs);
      waiters.add(done);
    });
  }

  async function closeWindows(): Promise<boolean> {
    const open = [...watchers];
    const gone = Promise.all(open.map((socket) => new Promise<void>((resolve) => (socket.destroyed ? resolve() : socket.once('close', () => resolve()))))).then(() => true);
    for (const watcher of open) watcher.write(hostLine({ __host: 'replace-window' }));
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<false>((resolve) => (timer = setTimeout(() => resolve(false), goodWaitMs)));
    const closed = await Promise.race([gone, late]);
    clearTimeout(timer);
    if (closed) return true;
    log('window-stays', { waitMs: goodWaitMs });
    void gone.then(() => {
      if (!closing) startWindow();
    });
    return false;
  }

  function startWindow(): void {
    if (options.startWindow !== undefined) {
      options.startWindow();
      return;
    }
    const exe = path.join(config.dataDir, 'window', 'Harness.exe');
    const child = spawn(exe, [], { detached: true, stdio: 'ignore', env: processEnv });
    child.once('error', (error) => log('window-start-failed', { exe, error: error.message }));
    child.unref();
    log('window-started', { exe });
  }

  async function switchParts(parts: readonly BuildPart[], build: number, windowRan: boolean): Promise<string | null> {
    serverBuild = build;
    if (parts.includes('server')) {
      serverCrashes.reset();
      const ready = waitFor(serverWaiters, false);
      restartServer();
      if (!(await ready)) return 'The new build did not answer in time.';
    } else if (parts.includes('ui')) {
      recordRunning(inUse());
      serverSocket?.write(hostLine({ __host: 'ui-build', build }));
    }
    if (parts.includes('window')) {
      if (!(await closeWindows())) return 'The window did not close in time.';
      await switchWindow(config.dataDir, build);
      if (!windowRan) return null;
      const shown = waitFor<string | null>(uiWaiters, 'The window did not show the UI shell in time.');
      startWindow();
      return shown;
    }
    if (watchers.size === 0) return null;
    if (parts.includes('ui')) {
      const shown = waitFor<string | null>(uiWaiters, 'The window did not show the UI shell in time.');
      for (const watcher of watchers) watcher.write(hostLine({ __host: 'reload-window' }));
      return shown;
    }
    return null;
  }

  const inUse = (): number[] => [...new Set([options.build, serverRuns, serverBuild].flatMap((item) => (item === undefined ? [] : [item])))];

  function recordRunning(builds: number[]): void {
    try {
      writeRunning(config.dataDir, builds);
    } catch (error) {
      log('running-builds-failed', { error: messageOf(error) });
    }
  }

  function serverConsoleLog(): string {
    return path.join(config.logsDir, `server-console-${new Date().toISOString().slice(0, 10)}.log`);
  }

  function logTail(): string {
    const file = serverConsoleLog();
    try {
      return fs.readFileSync(file, 'utf8').split('\n').slice(-30).join('\n');
    } catch {
      return '';
    }
  }

  async function apply(build: number, rollBack = false): Promise<Applied> {
    applying = true;
    const result = await switchTo(build, rollBack).catch((error: unknown): Applied => {
      const message = error instanceof Error ? error.message : String(error);
      log('apply-failed', { build, error: message });
      return { __host: 'applied', ok: false, build, running: readCurrent(config.dataDir)?.current ?? build, parts: [], error: message, log: '' };
    });
    applying = false;
    tellFailure();
    const { __host: _host, ...record } = result;
    appendApply(config.dataDir, { ...record, time: new Date().toISOString() });
    return result;
  }

  const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

  function waitForHostRestart(): void {
    if (hostTarget === null) return;
    log('host-change-waits', { build: hostTarget });
    serverSocket?.write(hostLine({ __host: 'shutdown-wait', kind: 'restart', quiet: true }));
  }

  async function switchTo(build: number, rollBack: boolean): Promise<Applied> {
    const before = readCurrent(config.dataDir);
    if (before === null) return { __host: 'applied', ok: false, build, running: build, parts: [], error: 'No current build.', log: '' };
    const ran = serverBuild ?? before.current;
    const partsTo = (to: number): BuildPart[] => partsToSwitch(config.dataDir, { server: serverRuns ?? ran, ui: serverBuild ?? ran }, to);
    const changed = partsTo(build);
    const next = { current: build, lastGood: rollBack ? build : build === ran ? before.lastGood : ran };
    const hostDiffers = options.build === undefined ? changed.includes('host') : changedParts(config.dataDir, options.build, build).includes('host');
    const parts = [...(hostDiffers ? ['host' as const] : []), ...changed.filter((part) => part !== 'host')];
    const windowRan = watchers.size > 0;
    log('apply', { build, from: ran, parts });
    writeCurrent(config.dataDir, next);
    const error = await switchParts(parts.filter((part) => part !== 'host'), build, windowRan).catch(messageOf);
    if (error === null) {
      writeCurrent(config.dataDir, next);
      log('applied', { build });
      hostTarget = hostDiffers ? build : null;
      waitForHostRestart();
      return { __host: 'applied', ok: true, build, running: build, parts, error: null, log: '' };
    }
    const tail = logTail();
    log('apply-failed', { build, error, back: ran });
    writeCurrent(config.dataDir, before);
    const back = partsTo(ran).filter((part) => part !== 'host');
    const backError = await switchParts(back, ran, windowRan).catch(messageOf);
    if (backError !== null) log('roll-back-failed', { build: ran, error: backError });
    waitForHostRestart();
    return { __host: 'applied', ok: false, build, running: ran, parts, error, log: tail };
  }

  function keep(engine: Engine, line: string): void {
    const bytes = Buffer.byteLength(line) + 1;
    if (bytes > engineBuffer) return;
    engine.kept.push(line);
    engine.keptBytes += bytes;
    while (engine.keptBytes > engineBuffer) engine.keptBytes -= Buffer.byteLength(engine.kept.shift() ?? '') + 1;
  }

  const fresh = keptEnvironment(() => freshEnvironment(processEnv));
  const environment = (named: Record<string, string>) =>
    childEnvironment(fresh(), {
      claudeFolder: config.claudeFolder,
      defaultClaudeFolder: defaultClaudeFolder(),
      named,
    });

  const terminals = createTerminals({
    outputDir: path.join(config.dataDir, 'terminal-output'),
    saveEveryMs: options.terminalSaveMs ?? 60_000,
    environment,
    log,
    processHelper: () => {
      if (options.processHelper !== undefined) return options.processHelper;
      const current = readCurrent(config.dataDir);
      return current === null ? null : processHelper(buildFolder(config.dataDir, current.current));
    },
  });

  function spawnEngine(socket: net.Socket, message: SpawnEngine): Engine | null {
    if (engines.has(message.session)) {
      socket.end(hostLine({ __host: 'engine-refused', reason: `Session ${message.session} already has an Engine.` }));
      return null;
    }
    const child = spawn(message.command, message.args, {
      cwd: message.cwd,
      env: environment(message.env),
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    if (child.pid === undefined) {
      child.once('error', (error) => socket.end(hostLine({ __host: 'engine-refused', reason: error.message })));
      return null;
    }
    jobs.add(child);
    const lineLog = message.incognito === true ? createLineLog() : null;
    if (lineLog !== null) lineLogs.set(message.session, lineLog);
    const engine: Engine = { child, cwd: message.cwd ?? null, command: [message.command, ...message.args], client: socket, kept: [], keptBytes: 0, exited: false, closed: new Promise((resolve) => child.once('close', () => resolve())), log: lineLog };
    engines.set(message.session, engine);
    children.add(child.pid);
    log('engine-started', { session: shownId(message.session), pid: child.pid, command: path.basename(message.command) });
    let stderrLog: fs.WriteStream | null = null;
    child.stderr?.on('data', (chunk: Buffer) => {
      if (engine.log !== null) return;
      if (stderrLog === null) {
        stderrLog = fs.createWriteStream(path.join(config.logsDir, `engine-${message.session}-${child.pid}.log`));
        stderrLog.on('error', (error) => log('engine-log-failed', { session: message.session, error: error.message }));
      }
      stderrLog.write(chunk);
    });
    child.stderr?.once('end', () => stderrLog?.end());
    child.stdout?.on(
      'data',
      createLineSplitter((line) => {
        const logged = engine.log === null ? null : outputLogLine(line);
        if (logged !== null) engine.log?.add(logged);
        if (engine.client === null) keep(engine, line);
        else engine.client.write(`${line}\n`);
      }),
    );
    child.stdin?.on('error', () => {});
    child.on('close', (code, signal) => {
      engine.exited = true;
      engines.delete(message.session);
      if (child.pid !== undefined) children.remove(child.pid);
      jobs.release(child);
      log('engine-exit', { session: shownId(message.session), pid: child.pid, code, signal });
      engine.client?.end(hostLine({ __host: 'engine-exit', code, signal }));
    });
    socket.write(hostLine({ __host: 'engine-started', pid: child.pid }));
    return engine;
  }

  function sendLines(socket: net.Socket, lines: readonly string[]): void {
    let part: string[] = [];
    let size = 0;
    for (const line of lines) {
      part.push(line);
      size += line.length;
      if (size < linesPart) continue;
      socket.write(hostLine({ __host: 'engine-lines', lines: part, last: false }));
      part = [];
      size = 0;
    }
    socket.write(hostLine({ __host: 'engine-lines', lines: part, last: true }));
  }

  function attachEngine(socket: net.Socket, session: string): Engine | null {
    const engine = engines.get(session);
    if (engine === undefined || engine.child.pid === undefined) {
      socket.end(hostLine({ __host: 'engine-refused', reason: `Session ${session} has no running Engine.` }));
      return null;
    }
    engine.client = socket;
    log('engine-attached', { session: shownId(session), kept: engine.kept.length });
    socket.write(hostLine({ __host: 'engine-started', pid: engine.child.pid }));
    for (const line of engine.kept) socket.write(`${line}\n`);
    engine.kept = [];
    engine.keptBytes = 0;
    return engine;
  }

  function spawnCommand(socket: net.Socket, message: SpawnCommand): Command | null {
    if (commands.has(message.id)) {
      socket.end(hostLine({ __host: 'command-refused', reason: `The command ${message.id} runs already.` }));
      return null;
    }
    const keep = message.keep === true;
    const child = spawn(message.command, message.args, { cwd: message.cwd, env: message.env ?? environment({}), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, windowsVerbatimArguments: message.verbatim === true });
    if (child.pid === undefined) {
      child.once('error', (error) => socket.end(hostLine({ __host: 'command-refused', reason: error.message })));
      return null;
    }
    if (!keep) jobs.add(child, undefined, message.env !== undefined);
    let code: number | null = null;
    let signal: NodeJS.Signals | null = null;
    const ended = new Promise<void>((resolve) => {
      child.once('exit', (exitCode, exitSignal) => {
        code = exitCode;
        signal = exitSignal;
        if (keep) setTimeout(resolve, keptDrainMs).unref();
      });
      child.once('close', () => resolve());
    });
    const command: Command = { child, id: message.id, session: message.session, label: message.label, cwd: message.cwd, startedAt: Date.now(), client: socket, output: [], outputBytes: 0, exit: null, closed: ended, keep, env: message.env !== undefined };
    commands.set(message.id, command);
    if (!keep) children.add(child.pid);
    log('command-started', { id: message.id, session: shownId(message.session), pid: child.pid });
    const pass = (stream: 'stdout' | 'stderr') => {
      const decoder = new StringDecoder('utf8');
      return (chunk: Buffer) => {
        const text = decoder.write(chunk);
        if (text === '') return;
        const out: PipeMessage = { __host: 'command-output', stream, text };
        command.output.push(out);
        command.outputBytes += Buffer.byteLength(text);
        while (command.outputBytes > commandBuffer && command.output.length > 1) {
          const dropped = command.output.shift();
          command.outputBytes -= dropped?.__host === 'command-output' ? Buffer.byteLength(dropped.text) : 0;
        }
        command.client?.write(hostLine(out));
      };
    };
    child.stdout?.on('data', pass('stdout'));
    child.stderr?.on('data', pass('stderr'));
    void ended.then(() => {
      if (keep) {
        child.stdout?.destroy();
        child.stderr?.destroy();
      } else {
        if (child.pid !== undefined) children.remove(child.pid);
        jobs.release(child);
      }
      log('command-exit', { id: message.id, code, signal });
      command.exit = { __host: 'command-exit', code, signal };
      if (command.client !== null) {
        command.client.write(hostLine(command.exit));
        commands.delete(message.id);
      } else if (keep) {
        commands.delete(message.id);
      }
    });
    socket.write(hostLine({ __host: 'command-started', pid: child.pid }));
    return command;
  }

  function attachCommand(socket: net.Socket, id: string): Command | null {
    const command = commands.get(id);
    if (command === undefined || command.child.pid === undefined) {
      socket.end(hostLine({ __host: 'command-refused', reason: `No command ${id} runs.` }));
      return null;
    }
    command.client = socket;
    socket.write(hostLine({ __host: 'command-started', pid: command.child.pid }));
    for (const out of command.output) socket.write(hostLine(out));
    if (command.exit !== null) {
      socket.write(hostLine(command.exit));
      commands.delete(id);
    }
    return command;
  }

  function restartServer(): void {
    if (serverChild !== null && serverChild.exitCode === null) {
      plannedServerExit = true;
      killChild(serverChild);
    } else if (options.server !== null) {
      serverCrashes.reset();
      serverFailure = null;
      startServer();
    }
  }

  function waitShutdown(socket: net.Socket, kind: 'quit' | 'restart', quiet = false): void {
    if (serverSocket !== null) serverSocket.write(hostLine({ __host: 'shutdown-wait', kind, quiet }));
    else for (const asked of new Set([socket, ...watchers])) asked.write(hostLine({ __host: 'no-server', kind }));
  }

  function startNewHost(): void {
    if (options.startHost !== undefined) {
      options.startHost();
      return;
    }
    const host = startCommand(config.dataDir, 'host');
    const child = spawn(host.command, host.args, { cwd: host.cwd, env: processEnv, detached: true, stdio: 'ignore', windowsHide: true });
    child.once('error', (error) => log('host-start-failed', { error: error.message }));
    child.unref();
    log('host-started', { main: host.args[0] });
  }

  async function swapWindow(): Promise<void> {
    const current = readCurrent(config.dataDir)?.current;
    if (current === undefined) return;
    await switchWindow(config.dataDir, current).then(
      () => log('window-swapped', { build: current }),
      (error: unknown) => log('window-swap-failed', { build: current, error: String(error) }),
    );
  }

  async function swapAndStartWindow(): Promise<void> {
    if (!(await closeWindows())) return;
    await swapWindow();
    startWindow();
  }

  async function stopAll(windowMessage: 'quit-window' | 'restart-window', cut?: string[]): Promise<void> {
    const windowRuns = watchers.size > 0;
    const swap = windowMessage === 'restart-window' && pendingStage(config.dataDir) !== null;
    if (windowMessage === 'restart-window' && processEnv.HARNESS_DATA_DIR === undefined) updates.restarting();
    await stopChildren(cut);
    const closed = new Promise<void>((resolve) => pipe.close(() => resolve()));
    const message = swap && windowRuns ? 'replace-window' : windowMessage;
    await Promise.all([...watchers].map((watcher) => new Promise<void>((resolve) => watcher.end(hostLine({ __host: message }), () => resolve()))));
    for (const socket of sockets) socket.destroy();
    await closed;
    if (swap) await swapWindow();
    if (swap && windowRuns) startWindow();
    else if (windowMessage === 'restart-window' && !windowRuns) startNewHost();
    options.onQuit?.();
  }

  function onClient(socket: net.Socket): void {
    let trusted = false;
    let engine: Engine | null = null;
    let command: Command | null = null;
    let terminal: string | null = null;
    let usage = false;
    sockets.add(socket);
    socket.on('error', () => {});
    socket.on('close', () => {
      sockets.delete(socket);
      watchers.delete(socket);
      if (engine?.client === socket) engine.client = null;
      if (usage && engine !== null && !engine.exited) idleStop(engine.child);
      if (command?.client === socket) command.client = null;
      if (terminal !== null) terminals.detach(socket, terminal);
      if (socket === serverSocket) {
        serverSocket = null;
        serverPort = null;
      }
    });
    socket.on(
      'data',
      createLineSplitter((line) => {
        const message = parseHostLine(line);
        if (!trusted) {
          if (message?.__host === 'hello' && sameToken(message.token, token)) trusted = true;
          else socket.destroy();
          return;
        }
        if (message === null) {
          if (!isHostLine(line) && engine?.client === socket && !engine.exited) {
            const logged = engine.log === null ? null : inputLogLine(line);
            if (logged !== null) engine.log?.add(logged);
            engine.child.stdin?.write(`${line}\n`);
          }
          return;
        }
        switch (message.__host) {
          case 'watch':
            watchers.add(socket);
            if (serverPort !== null) socket.write(hostLine({ __host: 'server-ready', port: serverPort }));
            if (serverFailure !== null && !applying) socket.write(hostLine(serverFailure));
            socket.write(hostLine({ __host: 'update-state', state: updates.state() }));
            break;
          case 'update':
            updates.run();
            break;
          case 'update-check':
            checkUpdate();
            break;
          case 'server-ready':
            serverSocket = socket;
            serverPort = message.port;
            for (const crash of crashes.splice(0)) socket.write(hostLine(crash));
            log('server-ready', { port: message.port });
            for (const watcher of watchers) watcher.write(hostLine(message));
            for (const waiter of [...serverWaiters]) waiter(true);
            if (!applying) waitForHostRestart();
            break;
          case 'ui-ready':
            for (const waiter of [...uiWaiters]) waiter(null);
            break;
          case 'ui-failed':
            for (const waiter of [...uiWaiters]) waiter(message.error);
            break;
          case 'apply':
            updates.switching();
            void enqueue(() => apply(message.build)).then((result) => socket.write(hostLine(result)));
            break;
          case 'roll-back':
            void enqueue(async () => apply(readCurrent(config.dataDir)?.lastGood ?? 0, true)).then((result) => socket.write(hostLine(result)));
            break;
          case 'status': {
            const current = readCurrent(config.dataDir);
            const server = serverFailure !== null ? 'failed' : serverPort !== null ? 'ready' : options.server === null ? 'off' : 'starting';
            socket.write(hostLine({ __host: 'status-result', current: current?.current ?? null, lastGood: current?.lastGood ?? null, parts: { host: 'running', server, window: watchers.size > 0 ? 'connected' : 'none' }, keptCommands: true, keptWindows: true, commandEnv: true, incognito: true }));
            break;
          }
          case 'spawn-engine':
            usage = message.session.startsWith(usageRunPrefix);
            if (engine === null) engine = spawnEngine(socket, message);
            break;
          case 'attach-engine':
            if (engine === null) engine = attachEngine(socket, message.session);
            break;
          case 'spawn-command':
            if (engine === null && command === null) command = spawnCommand(socket, message);
            break;
          case 'attach-command':
            if (engine === null && command === null) command = attachCommand(socket, message.id);
            break;
          case 'list-commands':
            socket.write(hostLine({ __host: 'commands', commands: [...commands.values()].flatMap((item) => (item.child.pid === undefined || item.keep || item.env !== (message.env === true) ? [] : [{ id: item.id, session: item.session, label: item.label, cwd: item.cwd, pid: item.child.pid, startedAt: item.startedAt, exited: item.exit !== null }])) }));
            break;
          case 'list-engines':
            socket.write(hostLine({ __host: 'engines', engines: [...engines].flatMap(([session, item]) => (item.child.pid === undefined ? [] : [{ session, pid: item.child.pid, cwd: item.cwd, command: item.command, ...(item.log === null ? {} : { incognito: true }) }])) }));
            break;
          case 'keep-memory':
            if (message.data !== null) memory.set(message.key, message.data);
            else {
              memory.delete(message.key);
              lineLogs.delete(message.key);
            }
            break;
          case 'read-memory':
            socket.write(hostLine({ __host: 'memory', entries: [...memory].map(([key, data]) => ({ key, data })) }));
            break;
          case 'read-engine-lines':
            sendLines(socket, lineLogs.get(message.session)?.lines() ?? []);
            break;
          case 'restart':
            log('restart', { part: message.part });
            socket.write(hostLine({ __host: 'restarting', part: message.part, ...(message.part === 'all' && serverSocket === null ? { asks: watchers.size > 0 ? ('window' as const) : ('nobody' as const) } : {}) }));
            void enqueue(async () => {
              if (message.part === 'server') restartServer();
              else if (message.part === 'all') waitShutdown(socket, 'restart');
              else if (pendingStage(config.dataDir) !== null) await swapAndStartWindow();
              else for (const watcher of watchers) watcher.write(hostLine({ __host: 'restart-window' }));
            });
            break;
          case 'part-crashed':
            log('part-crashed', { part: message.part });
            if (serverSocket === null) crashes.push(message);
            else serverSocket.write(hostLine(message));
            break;
          case 'shutdown-wait':
            log('shutdown-wait', { kind: message.kind });
            waitShutdown(socket, message.kind, message.quiet);
            break;
          case 'full-restart':
            log('full-restart');
            void enqueue(() => stopAll('restart-window', message.cut));
            break;
          case 'spawn-terminal':
            if (engine === null && terminal === null) terminal = terminals.spawn(socket, message);
            break;
          case 'attach-terminal':
            if (engine === null && terminal === null) terminal = terminals.attach(socket, message.terminal);
            break;
          case 'terminal-input':
            if (terminal !== null) terminals.input(terminal, message.data);
            break;
          case 'terminal-resize':
            if (terminal !== null) terminals.resize(terminal, message.cols, message.rows);
            break;
          case 'terminal-sleep':
            if (terminal !== null) terminals.sleep(terminal);
            break;
          case 'terminal-owner':
            if (terminal !== null) terminals.owner(terminal, message.session);
            break;
          case 'terminal-pause':
            if (terminal !== null) terminals.pause(terminal);
            break;
          case 'terminal-resume':
            if (terminal !== null) terminals.resume(terminal);
            break;
          case 'list-terminals':
            void terminals.list().then((list) => socket.write(hostLine({ __host: 'terminals', terminals: list })));
            break;
          case 'end-stdin':
            if (engine?.client === socket && !engine.exited) engine.child.stdin?.end();
            break;
          case 'kill':
            if (terminal !== null) terminals.stop(terminal);
            if (engine?.client === socket && !engine.exited) (message.cut === false ? idleStop : cutTree)(engine.child);
            if (command?.client === socket && command.exit === null) {
              if (command.keep) command.child.kill();
              else cutCommand(command);
            }
            break;
          case 'quit':
            log('quit');
            void enqueue(() => stopAll('quit-window', message.cut));
            break;
          case 'start-program': {
            const { __host: _host, ...request } = message;
            log('program-start', { label: request.label, command: path.basename(request.command) });
            void runProgram(request).then((error) => socket.end(hostLine({ __host: 'program-result', error })));
            break;
          }
        }
      }),
    );
  }

  function serverFails(error: string): void {
    const tail = logTail();
    serverFailure = { __host: 'part-failed', part: 'server', error: `${error}${crashCause(tail, config.settingsFile)}`, log: tail };
    tellFailure();
    for (const waiter of [...serverWaiters]) waiter(false);
  }

  function tellFailure(): void {
    if (serverFailure === null || applying) return;
    for (const watcher of watchers) watcher.write(hostLine(serverFailure));
  }

  function startServer(crash?: string): void {
    if (options.server === null) return;
    let server: ServerCommand;
    try {
      server = options.server(serverBuild);
    } catch (error) {
      log('server-start-failed', { build: serverBuild, error: messageOf(error) });
      serverChild = null;
      serverFails(`The engine server did not start: ${messageOf(error)}`);
      return;
    }
    serverRuns = serverBuild;
    recordRunning(inUse());
    let out: number | 'ignore' = 'ignore';
    try {
      fs.mkdirSync(config.logsDir, { recursive: true });
      out = fs.openSync(serverConsoleLog(), 'a');
    } catch (error) {
      log('server-console-failed', { error: messageOf(error) });
    }
    const child = spawn(server.command, server.args, {
      cwd: server.cwd,
      env: environment({ ...serverVariables(processEnv), ...(crash === undefined ? {} : { HARNESS_SERVER_CRASH: crash }) }),
      stdio: ['ignore', out, out],
      windowsHide: true,
    });
    serverChild = child;
    child.once('error', (error) => {
      if (child.pid !== undefined) return void log('server-error', { error: error.message });
      log('server-start-failed', { build: serverBuild, error: error.message });
      serverChild = null;
      serverFails(`The engine server did not start: ${error.message}`);
    });
    if (out !== 'ignore') fs.closeSync(out);
    if (child.pid === undefined) return;
    const inJob = jobs.add(child, serverLimits);
    log('server-started', { pid: child.pid, build: serverBuild });
    children.add(child.pid);
    if (inJob) log('server-job', serverLimits);
    child.on('exit', (code, signal) => {
      log('server-exit', { code, signal });
      if (child.pid !== undefined) children.remove(child.pid);
      if (plannedServerExit || closing) jobs.release(child);
      else jobs.stop(child);
      if (closing || options.server === null) return;
      if (!plannedServerExit) {
        const now = Date.now();
        if (serverCrashes.crash(now)) {
          log('server-failed', { crashes: crashLimit });
          serverFails(`The engine server crashed ${crashLimit} times in 5 minutes.`);
          return;
        }
      }
      const crash = plannedServerExit ? undefined : `The engine server ended with ${signal === null ? `code ${code}` : `signal ${signal}`}.`;
      plannedServerExit = false;
      startServer(crash);
    });
  }

  function sweepIncognito(): void {
    const left = sweepOwnFolders(config.dataDir, new Set());
    if (left.length > 0) log('incognito-sweep-left', { folders: left.length });
  }

  async function stopChildren(cut?: string[]): Promise<void> {
    closing = true;
    const waiting = new Map<string, Promise<void>>();
    const stopped = [...commands.entries()].filter(([, command]) => !command.keep);
    for (const [key, child] of [...engines.entries(), ...stopped]) waiting.set(`${key} ${child.child.pid ?? ''}`, child.closed);
    waiting.set('terminals', terminals.stopAll());
    for (const [session, engine] of engines) (cut === undefined || cut.includes(session) ? cutTree : idleStop)(engine.child);
    for (const [, command] of stopped) cutCommand(command);
    if (serverChild !== null && serverChild.exitCode === null) {
      waiting.set(`server ${serverChild.pid ?? ''}`, new Promise((resolve) => serverChild?.once('exit', () => resolve())));
      killChild(serverChild);
    }
    const open = new Set(waiting.keys());
    for (const [name, exit] of waiting) void exit.then(() => open.delete(name));
    let timer: NodeJS.Timeout | undefined;
    const limit = new Promise<'limit'>((resolve) => (timer = setTimeout(() => resolve('limit'), options.stopLimitMs ?? 10_000)));
    if ((await Promise.race([Promise.all(waiting.values()), limit])) === 'limit') log('stop-limit', { waiting: [...open] });
    clearTimeout(timer);
    sweepIncognito();
  }

  async function close(): Promise<void> {
    const children = stopChildren();
    for (const socket of sockets) socket.destroy();
    await Promise.all([children, new Promise<void>((resolve) => (pipe.listening ? pipe.close(() => resolve()) : resolve()))]);
  }

  const pipe = net.createServer(onClient);
  if (!(await listen(pipe, config.pipeName))) {
    log('pipe-in-use', { pipe: config.pipeName });
    return 'pipe-in-use';
  }
  const token = ensureToken(config.tokenFile);
  const current = readCurrent(config.dataDir);
  serverBuild = options.build ?? current?.current;
  const starts = options.processStarts ?? (() => (current === null ? new Map<number, number>() : processStarts(processHelper(buildFolder(config.dataDir, current.current)))));
  const ended = children.endLeftovers(starts(), killTree);
  if (ended.length > 0) log('children-ended', { pids: ended });
  sweepIncognito();
  log('listening', { pipe: config.pipeName, node: process.version, exe: process.execPath, main: process.argv[1] });
  startServer();
  if (processEnv.HARNESS_DATA_DIR === undefined) {
    const checkWhenDue = (start: boolean): void => {
      if (checkDue(readUpdateRule(config.settingsFile), updates.state(), Date.now(), start)) checkUpdate();
    };
    checkWhenDue(updates.fresh());
    setInterval(() => checkWhenDue(false), updateTickMs).unref();
  }
  return { close };
}
