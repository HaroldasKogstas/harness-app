import { EventEmitter } from 'node:events';
import { PassThrough, Writable } from 'node:stream';
import type { SpawnedProcess, SpawnOptions } from '@anthropic-ai/claude-agent-sdk/core';
import { createLineSplitter } from '@harness/protocol/lines';
import type { BuildRequest } from '@harness/protocol/builds';
import { hostLine, isHostLine, parseHostLine, type PipeMessage } from '@harness/protocol/pipe';
import { awaitApplied, openPipe } from '@harness/protocol/pipe-client';
import type { ProgramRequest } from '@harness/protocol/programs';
import type { ChannelEvents, TerminalChannel, TerminalLink } from './terminals.ts';

export type ControlLink = { ready(port: number): void; send(message: PipeMessage): void };

type Listener = Parameters<EventEmitter['on']>[1];

export function connectControl(pipeName: string, token: string, onClose: () => void, onMessage: (message: PipeMessage) => void = () => {}): Promise<ControlLink> {
  return new Promise((resolve, reject) => {
    const socket = openPipe(pipeName, token);
    socket.once('error', reject);
    socket.once('connect', () => {
      socket.on('close', onClose);
      socket.on(
        'data',
        createLineSplitter((line) => {
          const message = parseHostLine(line);
          if (message !== null) onMessage(message);
        }),
      );
      resolve({ ready: (port) => socket.write(hostLine({ __host: 'server-ready', port })), send: (message) => socket.write(hostLine(message)) });
    });
  });
}

export type Recorder = (dir: 'in' | 'out', line: string) => void;

export type RunningEngine = Extract<PipeMessage, { __host: 'engines' }>['engines'][number];

export function listEngines(pipeName: string, token: string): Promise<RunningEngine[]> {
  return new Promise((resolve) => {
    const socket = openPipe(pipeName, token);
    socket.on('error', () => resolve([]));
    socket.on('close', () => resolve([]));
    socket.on(
      'data',
      createLineSplitter((line) => {
        const message = parseHostLine(line);
        if (message?.__host !== 'engines') return;
        resolve(message.engines);
        socket.destroy();
      }),
    );
    socket.write(hostLine({ __host: 'list-engines' }));
  });
}

export function hostProgram(pipeName: string, token: string, waitMs = 15_000): (request: ProgramRequest) => Promise<string | null> {
  return (request) =>
    new Promise((resolve) => {
      const socket = openPipe(pipeName, token);
      const missing = `${request.label} did not start, because the Harness did not answer. Try again.`;
      const timer = setTimeout(() => socket.destroy(), waitMs);
      socket.on('error', () => resolve(missing));
      socket.on('close', () => {
        clearTimeout(timer);
        resolve(missing);
      });
      socket.on(
        'data',
        createLineSplitter((line) => {
          const message = parseHostLine(line);
          if (message?.__host !== 'program-result') return;
          resolve(message.error);
          socket.destroy();
        }),
      );
      socket.write(hostLine({ __host: 'start-program', ...request }));
    });
}

export function hostKeepsCommands(pipeName: string, token: string, waitMs = 15_000): Promise<boolean> {
  return hostKeeps(pipeName, token, 'keptCommands', waitMs);
}

export function hostKeepsWindows(pipeName: string, token: string, waitMs = 15_000): Promise<boolean> {
  return hostKeeps(pipeName, token, 'keptWindows', waitMs);
}

export function hostKnowsCommandEnv(pipeName: string, token: string, waitMs = 15_000): Promise<boolean> {
  return hostKeeps(pipeName, token, 'commandEnv', waitMs);
}

export function hostKeepsIncognito(pipeName: string, token: string, waitMs = 15_000): Promise<boolean> {
  return hostKeeps(pipeName, token, 'incognito', waitMs);
}

export function hostMemory(pipeName: string, token: string, waitMs = 15_000): Promise<Array<{ key: string; data: string }>> {
  return hostAnswer<Array<{ key: string; data: string }>>(pipeName, token, { __host: 'read-memory' }, [], waitMs, (message, done) => message.__host === 'memory' && done(message.entries));
}

export function hostEngineLines(pipeName: string, token: string, session: string, waitMs = 15_000): Promise<string[]> {
  const lines: string[] = [];
  return hostAnswer(pipeName, token, { __host: 'read-engine-lines', session }, lines, waitMs, (message, done) => {
    if (message.__host !== 'engine-lines') return;
    lines.push(...message.lines);
    if (message.last) done(lines);
  });
}

function hostAnswer<T>(pipeName: string, token: string, asked: PipeMessage, none: T, waitMs: number, take: (message: PipeMessage, done: (answer: T) => void) => void): Promise<T> {
  return new Promise((resolve) => {
    const socket = openPipe(pipeName, token);
    socket.setTimeout(waitMs, () => socket.destroy());
    socket.on('error', () => resolve(none));
    socket.on('close', () => resolve(none));
    socket.on(
      'data',
      createLineSplitter((line) => {
        const message = parseHostLine(line);
        if (message === null) return;
        take(message, (answer) => {
          resolve(answer);
          socket.destroy();
        });
      }),
    );
    socket.write(hostLine(asked));
  });
}

function hostKeeps(pipeName: string, token: string, flag: 'keptCommands' | 'keptWindows' | 'commandEnv' | 'incognito', waitMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = openPipe(pipeName, token);
    const timer = setTimeout(() => socket.destroy(), waitMs);
    socket.on('error', () => resolve(false));
    socket.on('close', () => {
      clearTimeout(timer);
      resolve(false);
    });
    socket.on(
      'data',
      createLineSplitter((line) => {
        const message = parseHostLine(line);
        if (message?.__host !== 'status-result') return;
        resolve(message[flag] === true);
        socket.destroy();
      }),
    );
    socket.write(hostLine({ __host: 'status' }));
  });
}

export function hostRequest(pipeName: string, token: string, message: BuildRequest): Promise<void> {
  return awaitApplied(openPipe(pipeName, token), message).then(() => {});
}

function openForms(line: string): unknown[] {
  if (!line.includes('"pending_elicitation_requests":[{')) return [];
  const forms = (JSON.parse(line) as { response?: { pending_elicitation_requests?: unknown } }).response?.pending_elicitation_requests;
  return Array.isArray(forms) ? forms : [];
}

export function hostSpawner(pipeName: string, token: string, record?: Recorder, onPid?: (pid: number) => void, onRefused?: (reason: string) => void, incognito = false): (options: SpawnOptions, sessionId: string, attach?: boolean, cut?: () => boolean) => SpawnedProcess {
  return (options, sessionId, attach = false, cut = () => true) => {
    const socket = openPipe(pipeName, token);
    const events = new EventEmitter();
    const stdout = new PassThrough();
    const recordIn = createLineSplitter((line) => record?.('in', line));
    let done = false;

    const engine = {
      stdin: new Writable({
        write(chunk: Buffer, _encoding, callback) {
          recordIn(chunk);
          socket.write(chunk, (error) => callback(error ?? null));
        },
        final(callback) {
          socket.write(hostLine({ __host: 'end-stdin' }), (error) => callback(error ?? null));
        },
      }),
      stdout,
      killed: false,
      exitCode: null as number | null,
      kill(): boolean {
        engine.killed = true;
        socket.write(hostLine({ __host: 'kill', cut: cut() }));
        return true;
      },
      on: (event: string, listener: Listener) => void events.on(event, listener),
      once: (event: string, listener: Listener) => void events.once(event, listener),
      off: (event: string, listener: Listener) => void events.off(event, listener),
    };

    const exit = (code: number | null, signal: string | null): void => {
      if (done) return;
      done = true;
      engine.exitCode = code;
      stdout.end();
      events.emit('exit', code, signal);
    };
    const fail = (error: Error): void => {
      if (events.listenerCount('error') > 0) events.emit('error', error);
    };

    const env: Record<string, string> = {};
    for (const [name, value] of Object.entries(options.env)) if (value !== undefined) env[name] = value;
    socket.write(attach ? hostLine({ __host: 'attach-engine', session: sessionId }) : hostLine({ __host: 'spawn-engine', session: sessionId, command: options.command, args: options.args, cwd: options.cwd, env, ...(incognito ? { incognito } : {}) }));
    socket.on(
      'data',
      createLineSplitter((line) => {
        const message = parseHostLine(line);
        if (message === null) {
          if (isHostLine(line)) return;
          record?.('out', line);
          stdout.write(`${line}\n`);
          if (attach) for (const form of openForms(line)) stdout.write(`${JSON.stringify(form)}\n`);
        } else if (message.__host === 'engine-started') {
          onPid?.(message.pid);
        } else if (message.__host === 'engine-exit') {
          exit(message.code, message.signal);
        } else if (message.__host === 'engine-refused') {
          onRefused?.(message.reason);
          fail(new Error(message.reason));
          exit(1, null);
        }
      }),
    );
    socket.on('error', fail);
    socket.on('close', () => exit(null, 'SIGPIPE'));
    options.signal.addEventListener('abort', () => engine.kill());
    return engine as unknown as SpawnedProcess;
  };
}

export function hostTerminals(pipeName: string, token: string): TerminalLink {
  const open = (first: PipeMessage, events: ChannelEvents): TerminalChannel => {
    const socket = openPipe(pipeName, token);
    socket.on('error', () => {});
    socket.on(
      'data',
      createLineSplitter((line) => {
        const message = parseHostLine(line);
        if (message?.__host === 'terminal-output') events.output(message.data);
        else if (message?.__host === 'terminal-started') events.started?.(message.pid);
        else if (message?.__host === 'terminal-exit') events.exit(message.code);
        else if (message?.__host === 'terminal-refused') {
          events.output(`${message.reason}\r\n`);
          events.exit(1);
        }
      }),
    );
    socket.write(hostLine(first));
    return {
      input: (data) => void socket.write(hostLine({ __host: 'terminal-input', data })),
      resize: (cols, rows) => void socket.write(hostLine({ __host: 'terminal-resize', cols, rows })),
      stop: () => void socket.end(hostLine({ __host: 'kill' })),
      sleep: () => void socket.end(hostLine({ __host: 'terminal-sleep' })),
      owner: (session) => void socket.write(hostLine({ __host: 'terminal-owner', session })),
      pause: () => void socket.write(hostLine({ __host: 'terminal-pause' })),
      resume: () => void socket.write(hostLine({ __host: 'terminal-resume' })),
    };
  };
  return {
    spawn: (request, events) => open({ __host: 'spawn-terminal', ...request, env: request.env ?? {} }, events),
    attach: (terminal, events) => open({ __host: 'attach-terminal', terminal }, events),
    list: () =>
      new Promise((resolve) => {
        const socket = openPipe(pipeName, token);
        socket.on('error', () => resolve([]));
        socket.on('close', () => resolve([]));
        socket.on(
          'data',
          createLineSplitter((line) => {
            const message = parseHostLine(line);
            if (message?.__host !== 'terminals') return;
            resolve(message.terminals);
            socket.destroy();
          }),
        );
        socket.write(hostLine({ __host: 'list-terminals' }));
      }),
  };
}

export type CommandSpec = { id: string; session: string; label: string; command: string; args: string[]; cwd: string; keep?: boolean; verbatim?: boolean; env?: Record<string, string> };
export type CommandHandlers = { output(stream: 'stdout' | 'stderr', text: string): void; exit(code: number | null, signal: string | null): void };
export type RunningCommand = Extract<PipeMessage, { __host: 'commands' }>['commands'][number];
export type CommandLink = {
  spawn(spec: CommandSpec, handlers: CommandHandlers): { kill(): void };
  attach(id: string, handlers: CommandHandlers): { kill(): void };
  list(env?: boolean): Promise<RunningCommand[]>;
};

export function hostCommands(pipeName: string, token: string): CommandLink {
  function open(first: PipeMessage, handlers: CommandHandlers): { kill(): void } {
    const socket = openPipe(pipeName, token);
    let done = false;
    const exit = (code: number | null, signal: string | null): void => {
      if (done) return;
      done = true;
      handlers.exit(code, signal);
    };
    socket.on('error', () => {});
    socket.on('close', () => exit(null, 'SIGPIPE'));
    socket.on(
      'data',
      createLineSplitter((line) => {
        const message = parseHostLine(line);
        if (message?.__host === 'command-output') handlers.output(message.stream, message.text);
        else if (message?.__host === 'command-exit') exit(message.code, message.signal);
        else if (message?.__host === 'command-refused') exit(null, 'refused');
      }),
    );
    socket.write(hostLine(first));
    return { kill: () => void socket.write(hostLine({ __host: 'kill' })) };
  }
  return {
    spawn: (spec, handlers) => open({ __host: 'spawn-command', ...spec }, handlers),
    attach: (id, handlers) => open({ __host: 'attach-command', id }, handlers),
    list: (env = false) =>
      new Promise((resolve) => {
        const socket = openPipe(pipeName, token);
        socket.on('error', () => resolve([]));
        socket.on('close', () => resolve([]));
        socket.on(
          'data',
          createLineSplitter((line) => {
            const message = parseHostLine(line);
            if (message?.__host !== 'commands') return;
            resolve(message.commands);
            socket.destroy();
          }),
        );
        socket.write(hostLine(env ? { __host: 'list-commands', env } : { __host: 'list-commands' }));
      }),
  };
}

export type OperationLink = Pick<CommandLink, 'spawn' | 'attach' | 'list'> & { commandEnv(): Promise<boolean> };

export function hostOperations(pipeName: string, token: string): OperationLink {
  const commands = hostCommands(pipeName, token);
  let knows: Promise<boolean> | null = null;
  return { ...commands, commandEnv: () => (knows ??= hostKnowsCommandEnv(pipeName, token, 5000)) };
}
