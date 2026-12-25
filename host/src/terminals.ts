import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type net from 'node:net';
import { spawn as spawnPty, type IPty } from 'node-pty';
import { hostLine, type PipeMessage } from '@harness/protocol/pipe';
import { parseProcesses, type ProcessFact } from '@harness/protocol/processes';
import { createOutputTail, outputFolderName, type OutputTail } from '@harness/protocol/terminal-output';
import { createConsoleHosts, type ConsoleHost } from './consoles.ts';

type SpawnTerminal = Extract<PipeMessage, { __host: 'spawn-terminal' }>;

type Listed = Extract<PipeMessage, { __host: 'terminals' }>['terminals'][number];

type Terminal = { pty: IPty; session: string; command: string; client: net.Socket | null; tail: OutputTail; code: number | null; stopped: boolean; keep: boolean; closed: Promise<void>; frame: string; timer: NodeJS.Timeout | null; paused: boolean; console: ConsoleHost | null; ended: boolean; startedAt: number | null; done(): void };

export type TerminalDeps = {
  outputDir: string;
  saveEveryMs: number;
  environment(named: Record<string, string>): Record<string, string>;
  log(event: string, fields?: Record<string, unknown>): void;
  processHelper(): string | null;
};

export type Terminals = {
  spawn(socket: net.Socket, message: SpawnTerminal): string | null;
  attach(socket: net.Socket, terminal: string): string | null;
  detach(socket: net.Socket, terminal: string): void;
  input(terminal: string, data: string): void;
  resize(terminal: string, cols: number, rows: number): void;
  stop(terminal: string): void;
  sleep(terminal: string): void;
  owner(terminal: string, session: string): void;
  pause(terminal: string): void;
  resume(terminal: string): void;
  list(): Promise<Listed[]>;
  stopAll(): Promise<void>;
};

const consoleHosts = new Set(['conhost.exe', 'openconsole.exe']);

export const frameMs = 16;

const closeMs = 6000;

const stopMs = 8000;

const lookMs = 100;

const idleHostMs = 1000;

const startSlackMs = 500;

const stuckLooks = 10;

type ListsConsole = { _agent?: { _getConsoleProcessList?: () => Promise<number[]> } };

function closeOnly(pty: IPty): void {
  const agent = (pty as unknown as ListsConsole)._agent;
  if (agent?._getConsoleProcessList !== undefined) agent._getConsoleProcessList = () => Promise.resolve([]);
}

function readProcesses(helper: string): Promise<ProcessFact[] | null> {
  return new Promise((resolve) => {
    execFile(helper, { encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 }, (error, output) => {
      if (error !== null) {
        resolve(null);
        return;
      }
      try {
        resolve(parseProcesses(output));
      } catch {
        resolve(null);
      }
    });
  });
}

export function runsCommand(facts: readonly ProcessFact[], pid: number): boolean {
  const name = facts.find((fact) => fact.pid === pid)?.name.toLowerCase();
  const kids = facts.filter((fact) => fact.parent === pid && fact.pid !== pid && !consoleHosts.has(fact.name.toLowerCase()));
  const only = kids.length === 1 ? kids[0] : undefined;
  if (only !== undefined && only.name.toLowerCase() === name) return runsCommand(facts, only.pid);
  return kids.length > 0;
}

export function createTerminals(deps: TerminalDeps): Terminals {
  const terminals = new Map<string, Terminal>();
  const consoles = createConsoleHosts(deps.log);
  const closings = new Set<Promise<void>>();
  const fileOf = (id: string, terminal: Terminal): string => path.join(deps.outputDir, outputFolderName(terminal.session), `${id}.txt`);
  const save = (id: string, terminal: Terminal): void => {
    try {
      fs.mkdirSync(path.dirname(fileOf(id, terminal)), { recursive: true });
      fs.writeFileSync(fileOf(id, terminal), terminal.tail.text());
    } catch (error) {
      deps.log('terminal-save-failed', { terminal: id, error: String(error) });
    }
  };
  const saveAll = (): void => {
    for (const [id, terminal] of terminals) save(id, terminal);
  };
  const saving = setInterval(saveAll, deps.saveEveryMs).unref();
  const endAll = (terminal: Terminal, pids: readonly number[], waited: number): void => {
    if (pids.length === 0) return;
    deps.log('terminal-survivors', { session: terminal.session, pids, waited });
    for (const pid of pids) {
      try {
        process.kill(pid);
      } catch {}
    }
  };
  const endPrograms = async (terminal: Terminal, stoppedAt: number): Promise<void> => {
    const shell = (): number[] => {
      const startedAt = terminal.ended ? null : consoles.startedAt(terminal.pty.pid);
      if (startedAt === null || startedAt > stoppedAt) return [];
      terminal.startedAt ??= startedAt;
      return startedAt === terminal.startedAt ? [terminal.pty.pid] : [];
    };
    let idleSince: number | null = null;
    let lateOnes = '';
    let starting = new Map<number, { cycles: bigint; looks: number }>();
    while (Date.now() - stoppedAt < stopMs) {
      await new Promise((resolve) => setTimeout(resolve, lookMs));
      terminal.console ??= consoles.of(terminal.pty.pid);
      const clients = terminal.console?.clients() ?? [];
      const programs = clients.filter((client) => !client.windowed && client.joined);
      starting = new Map(
        clients.flatMap((client) => {
          if (client.windowed || client.joined) return [];
          const before = starting.get(client.pid);
          return [[client.pid, { cycles: client.cycles, looks: before?.cycles === client.cycles ? before.looks + 1 : 1 }] as const];
        }),
      );
      const stuck = [...starting].flatMap(([pid, { looks }]) => (looks >= stuckLooks ? [pid] : []));
      endAll(terminal, stuck, Date.now() - stoppedAt);
      if (starting.size > stuck.length && programs.length === 0) continue;
      const waited = Date.now() - stoppedAt;
      const pids = [...new Set([...programs.map((client) => client.pid), ...shell()])];
      if (pids.length === 0) {
        if (terminal.console?.runs() !== true) break;
        if (clients.some((client) => client.windowed && client.joined)) break;
        idleSince ??= Date.now();
        if (Date.now() - idleSince < idleHostMs) continue;
        terminal.console.end();
        break;
      }
      idleSince = null;
      const late = shell().length === 0 && programs.every((client) => client.startedAt > stoppedAt - startSlackMs) ? pids.join(' ') : '';
      const seenBefore = late !== '' && late === lateOnes;
      lateOnes = late;
      if (waited < closeMs && !seenBefore) continue;
      endAll(terminal, pids, waited);
    }
    terminal.console?.release();
    terminal.console = null;
  };
  const kill = (terminal: Terminal): void => {
    terminal.console ??= consoles.of(terminal.pty.pid);
    terminal.console?.clients();
    terminal.pty.kill();
    const closing = endPrograms(terminal, Date.now())
      .catch((error: unknown) => deps.log('terminal-end-failed', { session: terminal.session, error: String(error) }))
      .finally(() => {
        closings.delete(closing);
        terminal.done();
      });
    closings.add(closing);
  };
  const end = (id: string, terminal: Terminal): void => {
    terminals.delete(id);
    if (!terminal.keep) fs.rmSync(fileOf(id, terminal), { force: true });
  };

  const findConsole = (terminal: Terminal, tries = 10): void => {
    if (terminal.code !== null) return;
    terminal.console = consoles.of(terminal.pty.pid);
    if (terminal.console === null && tries > 1) setTimeout(() => findConsole(terminal, tries - 1), 200).unref();
  };

  const greet = (socket: net.Socket, terminal: Terminal): void => {
    socket.write(hostLine({ __host: 'terminal-started', pid: terminal.pty.pid }));
  };
  const flush = (terminal: Terminal): void => {
    if (terminal.timer !== null) clearTimeout(terminal.timer);
    terminal.timer = null;
    if (terminal.frame !== '') terminal.client?.write(hostLine({ __host: 'terminal-output', data: terminal.frame }));
    terminal.frame = '';
  };
  const drop = (terminal: Terminal): void => {
    if (terminal.timer !== null) clearTimeout(terminal.timer);
    terminal.timer = null;
    terminal.frame = '';
    flow(terminal, false);
  };
  const flow = (terminal: Terminal, paused: boolean): void => {
    if (terminal.paused === paused || terminal.code !== null) return;
    terminal.paused = paused;
    if (paused) terminal.pty.pause();
    else terminal.pty.resume();
  };

  return {
    spawn(socket, message) {
      if (terminals.has(message.terminal)) {
        socket.write(hostLine({ __host: 'terminal-refused', reason: `Terminal ${message.terminal} already runs.` }));
        return null;
      }
      if (!fs.existsSync(message.cwd)) {
        socket.write(hostLine({ __host: 'terminal-refused', reason: `The folder ${message.cwd} is not there, so no shell can start in it.` }));
        return null;
      }
      let pty: IPty;
      try {
        pty = spawnPty(message.command, message.commandLine ?? message.args, { name: 'xterm-256color', cols: message.cols, rows: message.rows, cwd: message.cwd, env: deps.environment(message.env), useConpty: true });
        closeOnly(pty);
      } catch (error) {
        socket.write(hostLine({ __host: 'terminal-refused', reason: error instanceof Error ? error.message : String(error) }));
        return null;
      }
      let closed!: () => void;
      const terminal: Terminal = { pty, session: message.session, command: message.command, client: socket, tail: createOutputTail(), code: null, stopped: false, keep: false, closed: new Promise((resolve) => (closed = resolve)), ended: false, startedAt: null, done: () => closed(), frame: '', timer: null, paused: false, console: null };
      if (message.kept !== undefined) terminal.tail.append(message.kept);
      terminals.set(message.terminal, terminal);
      let announced = false;
      const announce = (): void => {
        if (announced) return;
        announced = true;
        if (!terminal.ended) terminal.startedAt = consoles.startedAt(pty.pid);
        findConsole(terminal);
        deps.log('terminal-started', { terminal: message.terminal, session: message.session, pid: pty.pid });
        if (terminal.client !== null) greet(terminal.client, terminal);
      };
      pty.onData((data) => {
        announce();
        terminal.tail.append(data);
        if (terminal.client === null) return;
        terminal.frame += data;
        terminal.timer ??= setTimeout(() => flush(terminal), frameMs);
      });
      pty.onExit(({ exitCode: shellCode }: { exitCode: number | undefined }) => {
        const exitCode = shellCode ?? -1;
        terminal.ended = shellCode !== undefined;
        announce();
        flush(terminal);
        terminal.code = exitCode;
        deps.log('terminal-exit', { terminal: message.terminal, pid: pty.pid, code: exitCode });
        terminal.client?.write(hostLine({ __host: 'terminal-exit', code: exitCode }));
        if (!terminal.stopped) {
          terminal.console?.end();
          terminal.console = null;
        }
        if (terminal.stopped) end(message.terminal, terminal);
        if (!terminal.stopped) closed();
      });
      return message.terminal;
    },
    attach(socket, id) {
      const terminal = terminals.get(id);
      if (terminal === undefined) {
        socket.write(hostLine({ __host: 'terminal-refused', reason: `Terminal ${id} does not run.` }));
        return null;
      }
      drop(terminal);
      terminal.client = socket;
      greet(socket, terminal);
      const kept = terminal.tail.text();
      if (kept !== '') socket.write(hostLine({ __host: 'terminal-output', data: kept }));
      if (terminal.code !== null) socket.write(hostLine({ __host: 'terminal-exit', code: terminal.code }));
      return id;
    },
    detach(socket, id) {
      const terminal = terminals.get(id);
      if (terminal?.client !== socket) return;
      drop(terminal);
      terminal.client = null;
    },
    input(id, data) {
      const terminal = terminals.get(id);
      if (terminal !== undefined && terminal.code === null) terminal.pty.write(data);
    },
    resize(id, cols, rows) {
      const terminal = terminals.get(id);
      if (terminal === undefined || terminal.code !== null) return;
      try {
        terminal.pty.resize(cols, rows);
      } catch {}
    },
    stop(id) {
      const terminal = terminals.get(id);
      if (terminal === undefined) return;
      terminal.stopped = true;
      if (terminal.code !== null) end(id, terminal);
      else kill(terminal);
    },
    pause(id) {
      const terminal = terminals.get(id);
      if (terminal !== undefined) flow(terminal, true);
    },
    resume(id) {
      const terminal = terminals.get(id);
      if (terminal !== undefined) flow(terminal, false);
    },
    owner(id, session) {
      const terminal = terminals.get(id);
      if (terminal === undefined || terminal.session === session) return;
      fs.rmSync(fileOf(id, terminal), { force: true });
      terminal.session = session;
      save(id, terminal);
    },
    sleep(id) {
      const terminal = terminals.get(id);
      if (terminal === undefined) return;
      terminal.keep = true;
      save(id, terminal);
      terminal.stopped = true;
      if (terminal.code !== null) end(id, terminal);
      else kill(terminal);
    },
    async list() {
      const helper = deps.processHelper();
      const facts = helper === null ? null : await readProcesses(helper);
      return [...terminals].map(([terminal, item]) => ({ terminal, session: item.session, pid: item.pty.pid, busy: item.code === null && facts !== null && runsCommand(facts, item.pty.pid), ...(facts === null ? { busyUnknown: true as const } : {}), code: item.code, command: item.command }));
    },
    async stopAll() {
      saveAll();
      for (const terminal of terminals.values()) terminal.keep = true;
      const running = [...terminals.values()].filter((terminal) => terminal.code === null);
      for (const terminal of running) {
        terminal.stopped = true;
        kill(terminal);
      }
      await Promise.all([...running.map((terminal) => terminal.closed), ...closings]);
      clearInterval(saving);
    },
  };
}
