import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { PipeMessage } from '@harness/protocol/pipe';
import { Shell } from '@harness/protocol/settings';
import { createOutputTail, outputFolderName, type OutputTail } from '@harness/protocol/terminal-output';
import { shellNames, type TerminalsState, type TerminalView } from '@harness/protocol/terminals';
import { callEach } from './listeners.ts';

export type TerminalRequest = { terminal: string; session: string; command: string; args: string[]; commandLine?: string; cwd: string; cols: number; rows: number; kept?: string; env?: Record<string, string> };

export type CliRun = { command: string; args: string[]; name: string; folder: string; env: Record<string, string>; persist?: boolean };

export type ChannelEvents = { output(data: string): void; exit(code: number): void; started?(pid: number): void };

export type TerminalChannel = { input(data: string): void; resize(cols: number, rows: number): void; stop(): void; sleep(): void; owner(session: string): void; pause(): void; resume(): void };

export type ListedTerminal = Extract<PipeMessage, { __host: 'terminals' }>['terminals'][number];

export type TerminalLink = {
  spawn(request: TerminalRequest, events: ChannelEvents): TerminalChannel;
  attach(terminal: string, events: ChannelEvents): TerminalChannel;
  list(): Promise<ListedTerminal[]>;
};

export type TerminalEvent = { type: 'state' } | { type: 'output'; id: string; data: string } | { type: 'ended'; id: string; sessionId?: string; code: number | null } | { type: 'started'; id: string; pid: number };

export type Size = { cols: number; rows: number };

export type Terminals = {
  state(): TerminalsState;
  output(id: string): string;
  start(sessionId: string, shell: Shell, size: Size, folder?: string, line?: string): string;
  again(id: string, line: string, size: Size): string | null;
  run(sessionId: string, cli: CliRun, size: Size): string;
  wake(id: string, size: Size): void;
  input(id: string, data: string): void;
  flow(id: string, client: object, paused: boolean): void;
  resize(id: string, cols: number, rows: number): void;
  close(id: string): void;
  rename(id: string, name: string): void;
  link(id: string, url: string): void;
  move(id: string, owner: string): void;
  setOpen(sessionId: string, open: boolean): void;
  setLayout(change: { height?: number | null; fill?: boolean }): void;
  adopt(from: string, to: string): void;
  endOwner(owner: string): void;
  sweep(shown: ReadonlySet<string>): Promise<void>;
  commands(): Promise<Array<{ id: string; sessionId: string; name: string }>>;
  subscribe(listener: (event: TerminalEvent) => void): () => void;
};

export type TerminalOptions = {
  db: DatabaseSync;
  link: TerminalLink;
  folderOf(sessionId: string): string;
  programFiles: string;
  systemRoot?: string;
  outputDir?: string;
  now?: () => number;
  keepsWindows?: Promise<boolean>;
};

export const idleTerminalMs = 15 * 60_000;

export const flowMarks = { high: 256 * 1024, low: 32 * 1024 };

export const restartLine = '\r\n\x1b[2m--- Harness restarted ---\x1b[0m\r\n';

type Live = { view: TerminalView; tail: OutputTail; channel: TerminalChannel | null; cli?: CliRun };

export function shellCommand(shell: Shell, places: { programFiles: string; systemRoot: string }, line = ''): { command: string; args: string[]; commandLine?: string } {
  const system = path.win32.join(places.systemRoot, 'System32');
  const run = line.trim();
  if (shell === 'git-bash') return { command: path.win32.join(places.programFiles, 'Git', 'bin', 'bash.exe'), args: run === '' ? ['--login', '-i'] : ['--login', '-i', '-c', `${run}; exec bash --login -i`] };
  if (shell === 'cmd') return { command: path.win32.join(system, 'cmd.exe'), args: run === '' ? [] : ['/s', '/k', run], ...(run === '' ? {} : { commandLine: `/s /k "${run}"` }) };
  return { command: path.win32.join(system, 'WindowsPowerShell', 'v1.0', 'powershell.exe'), args: run === '' ? ['-NoLogo'] : ['-NoLogo', '-NoExit', '-EncodedCommand', Buffer.from(run, 'utf16le').toString('base64')] };
}

export async function createTerminals(options: TerminalOptions): Promise<Terminals> {
  const { db, link } = options;
  const now = options.now ?? Date.now;
  const places = { programFiles: options.programFiles, systemRoot: options.systemRoot ?? 'C:\\Windows' };
  const rows = db.prepare('SELECT id, session_id, shell, folder, name, cli, line FROM terminals ORDER BY position');
  const setCli = db.prepare('UPDATE terminals SET cli = ? WHERE id = ?');
  const setLine = db.prepare('UPDATE terminals SET line = ? WHERE id = ?');
  const insert = db.prepare('INSERT INTO terminals (id, session_id, position, shell, folder, name) VALUES (?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM terminals), ?, ?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name');
  const remove = db.prepare('DELETE FROM terminals WHERE id = ?');
  const renameRow = db.prepare('UPDATE terminals SET name = ? WHERE id = ?');
  const moveRows = db.prepare('UPDATE terminals SET session_id = ? WHERE session_id = ?');
  const moveRow = db.prepare('UPDATE terminals SET session_id = ? WHERE id = ?');
  const openRows = db.prepare('SELECT session_id FROM terminal_panes WHERE open = 1 ORDER BY session_id');
  const setOpenRow = db.prepare('INSERT INTO terminal_panes (session_id, open) VALUES (?, ?) ON CONFLICT (session_id) DO UPDATE SET open = excluded.open');
  const removePane = db.prepare('DELETE FROM terminal_panes WHERE session_id = ?');
  const layoutRow = db.prepare('SELECT height, fill FROM terminal_layout WHERE id = 1');
  const setHeight = db.prepare('INSERT INTO terminal_layout (id, height) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET height = excluded.height');
  const setFill = db.prepare('INSERT INTO terminal_layout (id, fill) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET fill = excluded.fill');

  const live = new Map<string, Live>();
  const hiddenSince = new Map<string, number>();
  const holds = new Map<string, Set<object>>();
  const listeners = new Set<(event: TerminalEvent) => void>();
  const emit = (event: TerminalEvent): void => callEach(listeners, [event]);
  const changed = (): void => emit({ type: 'state' });
  let windowsEnd = false;
  void options.keepsWindows?.then((keeps) => {
    windowsEnd = !keeps;
    if (windowsEnd) changed();
  });

  const drop = (id: string, code: number | null = null): void => {
    const item = live.get(id);
    item?.channel?.stop();
    live.delete(id);
    holds.delete(id);
    remove.run(id);
    const owner = item?.view.sessionId;
    if (owner !== undefined && ![...live.values()].some((other) => other.view.sessionId === owner)) setOpenRow.run(owner, 0);
    changed();
    emit({ type: 'ended', id, sessionId: item?.view.sessionId ?? '', code });
  };

  const lineless = (item: Live): void => {
    if (item.view.line === undefined) return;
    const { line: _, ...view } = item.view;
    item.view = view;
    setLine.run(null, view.id);
  };

  const eventsOf = (item: Live): ChannelEvents => ({
    started(pid) {
      emit({ type: 'started', id: item.view.id, pid });
    },
    output(data) {
      item.tail.append(data);
      emit({ type: 'output', id: item.view.id, data });
    },
    exit(code) {
      if (item.view.asleep) return;
      if (code === 0) {
        drop(item.view.id, 0);
        return;
      }
      item.view = { ...item.view, code };
      changed();
      emit({ type: 'ended', id: item.view.id, sessionId: item.view.sessionId, code });
    },
  });

  const spawn = (item: Live, size: Size, kept?: string, line?: string): void => {
    if (item.view.shell === 'cli') {
      if (item.cli === undefined) return;
      const cli = item.cli;
      item.channel = link.spawn({ terminal: item.view.id, session: item.view.sessionId, command: cli.command, args: cli.args, cwd: cli.folder, cols: size.cols, rows: size.rows, env: cli.env, ...(kept === undefined ? {} : { kept }) }, eventsOf(item));
      return;
    }
    const request: TerminalRequest = { terminal: item.view.id, session: item.view.sessionId, ...shellCommand(item.view.shell, places, line), cwd: item.view.folder, cols: size.cols, rows: size.rows };
    item.channel = link.spawn(kept === undefined ? request : { ...request, kept }, eventsOf(item));
  };

  const room = (item: Live, size: Size): void => {
    const lines = '\r\n'.repeat(size.rows);
    item.tail.append(lines);
    emit({ type: 'output', id: item.view.id, data: lines });
  };

  const revive = (item: Live, size: Size): void => {
    room(item, size);
    item.view = { ...item.view, asleep: false };
    spawn(item, size, item.tail.text());
    changed();
  };

  const startShell = (sessionId: string, shell: Shell, size: Size, folder: string, line: string, kept?: string): string => {
    const id = randomUUID();
    const run = line.trim();
    const item: Live = { view: { id, sessionId, shell, folder, name: shellNames[shell], code: null, asleep: false, ...(run === '' ? {} : { line: run }) }, tail: createOutputTail(), channel: null };
    live.set(id, item);
    insert.run(id, sessionId, shell, folder, item.view.name);
    if (run !== '') setLine.run(run, id);
    if (kept !== undefined) {
      item.tail.append(kept);
      emit({ type: 'output', id, data: kept });
    }
    changed();
    spawn(item, size, kept, run);
    return id;
  };

  const savedFile = (owner: string, id: string): string | null => (options.outputDir === undefined ? null : path.join(options.outputDir, outputFolderName(owner), `${id}.txt`));

  const moveSaved = (from: string, to: string, id: string): void => {
    const old = savedFile(from, id);
    const next = savedFile(to, id);
    if (old === null || next === null || !fs.existsSync(old)) return;
    try {
      fs.mkdirSync(path.dirname(next), { recursive: true });
      fs.renameSync(old, next);
    } catch {
      return;
    }
  };

  const savedOutput = (sessionId: string, id: string): string => {
    if (options.outputDir === undefined) return '';
    try {
      return fs.readFileSync(savedFile(sessionId, id) ?? '', 'utf8');
    } catch {
      return '';
    }
  };

  const running = new Map((await link.list()).map((terminal) => [terminal.terminal, terminal]));
  for (const row of rows.all()) {
    const id = String(row.id);
    const sessionId = String(row.session_id);
    const shell = row.shell === 'cli' ? ({ success: true, data: 'cli' } as const) : Shell.safeParse(row.shell);
    const cli = (() => {
      try {
        return row.cli == null ? undefined : (JSON.parse(String(row.cli)) as CliRun);
      } catch {
        return undefined;
      }
    })();
    if (!shell.success || (!running.has(id) && (sessionId.startsWith('tab:') || (shell.data === 'cli' && cli === undefined)))) {
      remove.run(id);
      continue;
    }
    const asleep = !running.has(id);
    const line = !asleep && typeof row.line === 'string' ? { line: row.line } : {};
    if (asleep && row.line != null) setLine.run(null, id);
    const item: Live = { view: { id, sessionId, shell: shell.data, folder: String(row.folder), name: String(row.name ?? (shell.data === 'cli' ? 'claude' : shellNames[shell.data])), code: null, asleep, ...line }, tail: createOutputTail(), channel: null, ...(cli === undefined ? {} : { cli }) };
    live.set(id, item);
    if (asleep) item.tail.append(`${savedOutput(sessionId, id)}${restartLine}`);
    else item.channel = link.attach(id, eventsOf(item));
  }

  return {
    state() {
      const layout = layoutRow.get();
      return {
        terminals: [...live.values()].map((item) => item.view),
        open: openRows.all().map((row) => String(row.session_id)).filter((owner) => [...live.values()].some((item) => item.view.sessionId === owner)),
        height: layout?.height == null ? null : Number(layout.height),
        fill: Number(layout?.fill ?? 0) === 1,
        ...(windowsEnd ? { windowsEnd: true } : {}),
      };
    },
    output: (id) => live.get(id)?.tail.text() ?? '',
    start: (sessionId, shell, size, folder, line = '') => startShell(sessionId, shell, size, folder ?? options.folderOf(sessionId), line),
    again(id, line, size) {
      const item = live.get(id);
      if (item === undefined || item.view.shell === 'cli') return null;
      room(item, size);
      const next = startShell(item.view.sessionId, item.view.shell, size, item.view.folder, line, item.tail.text());
      const added = live.get(next);
      if (added !== undefined && item.view.name !== added.view.name) {
        added.view = { ...added.view, name: item.view.name };
        renameRow.run(item.view.name, next);
      }
      drop(id);
      return next;
    },
    run(sessionId, cli, size) {
      const id = randomUUID();
      const item: Live = { view: { id, sessionId, shell: 'cli', folder: cli.folder, name: cli.name, code: null, asleep: false }, tail: createOutputTail(), channel: null, ...(cli.persist === true ? { cli } : {}) };
      live.set(id, item);
      insert.run(id, sessionId, 'cli', cli.folder, cli.name);
      if (cli.persist === true) setCli.run(JSON.stringify(cli), id);
      changed();
      item.channel = link.spawn({ terminal: id, session: sessionId, command: cli.command, args: cli.args, cwd: cli.folder, cols: size.cols, rows: size.rows, env: cli.env }, eventsOf(item));
      return id;
    },
    wake(id, size) {
      const item = live.get(id);
      if (item !== undefined && item.view.asleep) revive(item, size);
    },
    input: (id, data) => live.get(id)?.channel?.input(data),
    flow(id, client, paused) {
      const held = holds.get(id) ?? new Set<object>();
      const before = held.size > 0;
      if (paused) held.add(client);
      else held.delete(client);
      if (held.size === 0) holds.delete(id);
      else holds.set(id, held);
      if (before === held.size > 0) return;
      const channel = live.get(id)?.channel;
      if (paused) channel?.pause();
      else channel?.resume();
    },
    resize: (id, cols, rows) => live.get(id)?.channel?.resize(cols, rows),
    close(id) {
      const item = live.get(id);
      if (item === undefined) return;
      const asleep = item.channel === null;
      const file = savedFile(item.view.sessionId, id);
      drop(id);
      if (asleep && file !== null) fs.rmSync(file, { force: true });
    },
    rename(id, name) {
      const item = live.get(id);
      if (item === undefined || item.view.name === name) return;
      item.view = { ...item.view, name };
      renameRow.run(name, id);
      changed();
    },
    link(id, url) {
      const item = live.get(id);
      if (item === undefined || item.view.link === url) return;
      item.view = { ...item.view, link: url };
      changed();
    },
    move(id, owner) {
      const item = live.get(id);
      if (item === undefined || item.view.sessionId === owner) return;
      item.view = { ...item.view, sessionId: owner };
      item.channel?.owner(owner);
      moveRow.run(owner, id);
      changed();
    },
    setOpen(sessionId, open) {
      setOpenRow.run(sessionId, open ? 1 : 0);
      changed();
    },
    setLayout(change) {
      if (change.height !== undefined) setHeight.run(change.height === null ? null : Math.round(change.height));
      if (change.fill !== undefined) setFill.run(change.fill ? 1 : 0);
      changed();
    },
    adopt(from, to) {
      for (const item of live.values()) {
        if (item.view.sessionId !== from) continue;
        item.view = { ...item.view, sessionId: to };
        if (item.channel !== null) item.channel.owner(to);
        else moveSaved(from, to, item.view.id);
      }
      moveRows.run(to, from);
      const open = openRows.all().some((row) => String(row.session_id) === from);
      removePane.run(from);
      if (open) setOpenRow.run(to, 1);
      changed();
    },
    endOwner(owner) {
      for (const item of [...live.values()]) if (item.view.sessionId === owner) drop(item.view.id);
      removePane.run(owner);
      changed();
    },
    async sweep(shown) {
      const at = now();
      const listed = await link.list();
      if (listed.some((terminal) => terminal.busyUnknown === true)) return;
      const busy = new Set(listed.filter((terminal) => terminal.busy).map((terminal) => terminal.terminal));
      for (const item of live.values()) {
        const sessionId = item.view.sessionId;
        if (shown.has(sessionId)) {
          hiddenSince.delete(sessionId);
          continue;
        }
        const since = hiddenSince.get(sessionId) ?? at;
        hiddenSince.set(sessionId, since);
        if (item.view.shell === 'cli' || item.view.asleep || item.view.code !== null || busy.has(item.view.id) || at - since < idleTerminalMs) continue;
        lineless(item);
        item.view = { ...item.view, asleep: true };
        item.channel?.sleep();
        item.channel = null;
        changed();
      }
    },
    async commands() {
      const busy = new Set((await link.list()).filter((terminal) => terminal.busy).map((terminal) => terminal.terminal));
      return [...live.values()].filter((item) => busy.has(item.view.id)).map((item) => ({ id: item.view.id, sessionId: item.view.sessionId, name: item.view.name }));
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
