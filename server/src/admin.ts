import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { systemTool, userSid } from '@harness/protocol/config';
import { noteTag } from '@harness/protocol/directives';
import type { AdminView } from '@harness/protocol/sessions';
import { clockSeconds } from '@harness/protocol/when';
import { helperGone, openAdminLink, type AdminLink, type HelperAnswer } from './admin-link.ts';
import { callEach } from './listeners.ts';

export const connectMs = 30_000;
export const restartMs = 15_000;
export const lostMs = 5000;
export const adminTickMs = 15_000;

const refusedCode = 1223;

export const refusedText = 'Windows gave no administrator rights, because its question got no Yes. Admin mode stays off.';

export const noToolsText = 'Admin mode stays off: the agent has no tool for it while Settings > Chat > Harness commands for Claude is off.';

export const agentNote = [
  '[Harness] The user turned on the Admin mode of this Session. For a step that needs administrator rights, use the tool mcp__harness__run_as_admin: it runs a PowerShell or cmd command as administrator, and Windows shows no question.',
  'Use it in place of Start-Process -Verb RunAs, sudo, or a program that asks for approval, and only for the step that needs it.',
  'The tools mcp__harness__screen_prompts and mcp__harness__press_prompt read and press a dialog on the screen that your own work opened.',
].join(' ');

const goOn = 'Go on with the work that needs no administrator rights, and name the open step in your last message. Do not start a program that asks for approval: nobody may be at the PC to answer.';

export const offText = `The Admin mode of this Session is off. Only the user can turn it on, with the shield button in the Prompt row or with /admin-mode on. ${goOn}`;
export const askingText = `The Admin mode of this Session waits for the user: Windows asks on the screen, and only the user can answer. ${goOn}`;
export const endedText = `The Admin mode of this Session has no administrator rights now: its helper ended, because the PC or the Harness restarted. Only the user can start it again, with a click on the shield button in the Prompt row. ${goOn}`;

export type AdminRun = { id: string; pipe: string; key: string; host: number };

const Record = z.object({ id: z.string().min(1), pipe: z.string().min(1), key: z.string().regex(/^[0-9a-f]{64}$/), host: z.number().int().positive() });

export type StartResult = { ok: true } | { ok: false; reason: string };

export type AdminOptions = {
  db: DatabaseSync;
  dataDir: string;
  logsDir: string;
  host: number;
  start(run: AdminRun, file: string): Promise<StartResult>;
  needsRights: boolean;
  notice(sessionId: string, text: string): void;
  tell(sessionId: string, text: string): boolean;
  toolsOn?(): boolean;
  nameOf?(sessionId: string): string | null;
  deleted?(sessionId: string): boolean;
  event?(event: string, data?: { [name: string]: unknown }): void;
  now?: () => number;
  times?: { connect?: number; restart?: number; lost?: number };
};

export type RunInput = { command: string; shell: 'powershell' | 'cmd'; cwd: string; seconds: number; reason: string };

export type AdminMode = {
  views(): { [sessionId: string]: AdminView };
  set(sessionId: string, on: boolean): void;
  move(from: string, to: string): void;
  offAll(): void;
  note(sessionId: string, prompt: string): string | null;
  run(sessionId: string, input: RunInput, signal?: AbortSignal): Promise<HelperAnswer | string>;
  ask(sessionId: string, request: { op: 'prompts' } | { op: 'press'; prompt: string; button: string }): Promise<HelperAnswer | string>;
  tick(): void;
  logFile(): string | null;
  subscribe(listener: (views: { [sessionId: string]: AdminView }) => void): () => void;
  close(): void;
};

export function protectedFile(file: string, text: string): void {
  fs.writeFileSync(file, '');
  execFileSync(systemTool('icacls.exe'), [file, '/inheritance:r', '/grant:r', `*${userSid()}:F`], { stdio: 'ignore', windowsHide: true });
  fs.writeFileSync(file, text);
}

const codeOf = (command: string, args: string[]): Promise<number | null> =>
  new Promise((resolve) => {
    const child = spawn(command, args, { stdio: 'ignore', windowsHide: true });
    child.once('error', () => resolve(null));
    child.once('exit', (code) => resolve(code));
  });

export function adminStarter(helper: string, env: { [name: string]: string | undefined } = process.env): AdminOptions['start'] {
  return async (run, file) => {
    if (env.HARNESS_DATA_DIR !== undefined) {
      if (env.HARNESS_TEST_ADMIN === 'refuse') return new Promise((resolve) => setTimeout(() => resolve({ ok: false, reason: refusedText }), 1500));
      if (env.HARNESS_TEST_ADMIN !== 'serve') return { ok: false, reason: 'A test instance never asks Windows for administrator rights. Admin mode stays off.' };
      spawn(systemTool('cmd.exe'), ['/d', '/s', '/c', `"start "" /b "${helper}" serve ${run.pipe} ${run.host} "${file}""`], { stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true }).on('error', () => {});
      return { ok: true };
    }
    const code = await codeOf(helper, ['ask', run.pipe, String(run.host), file]);
    if (code === 0) return { ok: true };
    return { ok: false, reason: code === refusedCode ? refusedText : `Windows did not start the helper of the Admin mode (${code === null ? `${helper} does not start` : `code ${code}`}). Admin mode stays off.` };
  };
}

const pad = (value: number): string => String(value).padStart(2, '0');

export function adminLog(logsDir: string, now: () => number = Date.now): { write(text: string): void; newest(): string | null } {
  return {
    write(text) {
      const at = new Date(now());
      const [first = '', ...rest] = text.split(/\r?\n/);
      const lines = [`${clockSeconds(at.getTime())}  ${first}`, ...rest.map((line) => `          ${line}`)];
      try {
        fs.mkdirSync(logsDir, { recursive: true });
        fs.appendFileSync(path.join(logsDir, `admin-${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}.log`), `${lines.join('\r\n')}\r\n`);
      } catch {}
    },
    newest() {
      try {
        const last = fs.readdirSync(logsDir).filter((name) => /^admin-\d{4}-\d\d-\d\d\.log$/.test(name)).sort().at(-1);
        return last === undefined ? null : path.join(logsDir, last);
      } catch {
        return null;
      }
    },
  };
}

const isForm = (id: string): boolean => id.startsWith('tab:');

export const secondsText = (ms: number): string => `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;

export function openAdminMode(options: AdminOptions): AdminMode {
  const { db } = options;
  const now = options.now ?? Date.now;
  const times = { connect: connectMs, restart: restartMs, lost: lostMs, ...options.times };
  const file = path.join(options.dataDir, 'admin.json');
  const log = adminLog(options.logsDir, now);
  const select = db.prepare('SELECT session_id, set_at, run FROM admin_mode');
  const insert = db.prepare('INSERT INTO admin_mode (session_id, set_at, run) VALUES (?, ?, ?) ON CONFLICT (session_id) DO UPDATE SET set_at = excluded.set_at, run = excluded.run');
  const remove = db.prepare('DELETE FROM admin_mode WHERE session_id = ?');
  const forms = new Map<string, { since: number; run: string }>();
  const asking = new Map<string, number>();
  const notes = new Set<string>();
  const queues = new Map<string, Promise<unknown>>();
  const listeners = new Set<(views: { [sessionId: string]: AdminView }) => void>();
  let run: AdminRun | null = null;
  let link: AdminLink | null = null;
  let starting = false;
  let count = 0;
  let shown = '';
  let lost: NodeJS.Timeout | null = null;
  let opening: Promise<void> = Promise.resolve();

  const rows = (): Array<{ sessionId: string; since: number; run: string }> => [...select.all().map((row) => ({ sessionId: String(row.session_id), since: Number(row.set_at), run: String(row.run) })), ...[...forms].map(([sessionId, held]) => ({ sessionId, ...held }))];

  function hold(sessionId: string, since: number, helper: string): void {
    if (isForm(sessionId)) forms.set(sessionId, { since, run: helper });
    else insert.run(sessionId, since, helper);
  }

  function drop(sessionId: string): void {
    if (!forms.delete(sessionId)) remove.run(sessionId);
  }

  function views(): { [sessionId: string]: AdminView } {
    const found: { [sessionId: string]: AdminView } = {};
    for (const row of rows()) found[row.sessionId] = { state: row.run === run?.id ? 'on' : 'ended', since: row.since };
    for (const [sessionId, since] of asking) found[sessionId] = { state: 'asking', since };
    return found;
  }

  function publish(): void {
    const current = views();
    const text = JSON.stringify(current);
    if (text === shown) return;
    shown = text;
    callEach(listeners, [current]);
  }

  const nameOf = (sessionId: string): string => {
    const name = isForm(sessionId) ? 'New Session form' : (options.nameOf?.(sessionId) ?? null);
    return name === null ? sessionId : `${name} (${sessionId})`;
  };

  function forget(reason: string): void {
    if (lost !== null) clearTimeout(lost);
    lost = null;
    const open = link;
    link = null;
    if (run !== null) {
      log.write(`The helper with administrator rights ends: ${reason}.`);
      options.event?.('admin-helper-end', { reason });
    }
    run = null;
    open?.close();
    fs.rmSync(file, { force: true });
  }

  function wait(ms: number): void {
    if (lost !== null) clearTimeout(lost);
    lost = setTimeout(() => {
      if (link?.up() === true) return;
      forget('its connection is lost');
      if (asking.size > 0) void begin();
      publish();
    }, ms);
    lost.unref();
  }

  function changed(up: boolean): void {
    options.event?.('admin-helper', { up });
    if (!up) return wait(times.lost);
    if (lost !== null) clearTimeout(lost);
    lost = null;
    if (!starting) turnOnAsked();
    endUnused();
    publish();
  }

  function endUnused(): void {
    if (run === null || starting || asking.size > 0) return;
    const { id } = run;
    if (!rows().some((row) => row.run === id)) forget('no Session and no New Session form has Admin mode on');
  }

  const open = (next: AdminRun): Promise<AdminLink> => openAdminLink({ pipe: next.pipe, key: next.key, onChange: changed, onRefused: (reason) => options.event?.('admin-link-refused', { reason }) });

  function turnOn(sessionId: string): void {
    if (run === null) return;
    hold(sessionId, now(), run.id);
    log.write(`Admin mode on: ${nameOf(sessionId)}`);
    if (!options.tell(sessionId, agentNote)) notes.add(sessionId);
  }

  function turnOnAsked(): void {
    const waited = [...asking.keys()];
    asking.clear();
    for (const sessionId of waited) turnOn(sessionId);
  }

  function failed(reason: string): void {
    const waited = [...asking.keys()];
    asking.clear();
    for (const sessionId of waited) {
      drop(sessionId);
      options.notice(sessionId, reason);
    }
    options.event?.('admin-start-failed', { reason });
  }

  async function begin(): Promise<void> {
    starting = true;
    const next: AdminRun = { id: randomBytes(8).toString('hex'), pipe: `harness-admin-${randomBytes(16).toString('hex')}`, key: randomBytes(32).toString('hex'), host: options.host };
    let problem: string | null = null;
    try {
      protectedFile(file, JSON.stringify(next));
      link = await open(next);
      const result = await options.start(next, file);
      if (!result.ok) problem = result.reason;
      else if (!(await link.ready(times.connect))) problem = 'The helper of the Admin mode did not answer. Admin mode stays off.';
      else if (options.needsRights && !link.admin()) problem = 'Windows started the helper with no administrator rights. Admin mode stays off.';
    } catch (error) {
      problem = `Admin mode stays off: ${error instanceof Error ? error.message : String(error)}`;
    }
    starting = false;
    if (problem !== null) {
      forget(problem);
      failed(problem);
      return publish();
    }
    run = next;
    options.event?.('admin-helper-start');
    log.write('The helper with administrator rights starts.');
    turnOnAsked();
    endUnused();
    publish();
  }

  function set(sessionId: string, on: boolean): void {
    if (on) {
      if (views()[sessionId]?.state === 'on' || asking.has(sessionId)) return;
      if (options.toolsOn?.() === false) return options.notice(sessionId, noToolsText);
      if (run !== null && link?.up() === true) turnOn(sessionId);
      else {
        asking.set(sessionId, now());
        if (run === null && !starting) void begin();
      }
      return publish();
    }
    asking.delete(sessionId);
    notes.delete(sessionId);
    if (rows().some((row) => row.sessionId === sessionId)) {
      drop(sessionId);
      log.write(`Admin mode off: ${nameOf(sessionId)}`);
      link?.send({ op: 'stop', session: sessionId });
    }
    endUnused();
    publish();
  }

  function move(from: string, to: string): void {
    const row = rows().find((item) => item.sessionId === from);
    const asked = asking.get(from);
    if (row === undefined && asked === undefined) return;
    if (row !== undefined) {
      drop(from);
      hold(to, row.since, row.run);
      log.write(`Admin mode goes from ${nameOf(from)} to ${nameOf(to)}`);
    }
    if (asked !== undefined) {
      asking.delete(from);
      asking.set(to, asked);
    }
    if (notes.delete(from)) notes.add(to);
    publish();
  }

  async function ready(sessionId: string): Promise<AdminLink | string> {
    const view = views()[sessionId];
    if (view === undefined) return offText;
    if (view.state === 'asking') return askingText;
    await opening;
    if (view.state === 'ended' || link === null) return endedText;
    const current = link;
    return (await current.ready(times.restart)) && views()[sessionId]?.state === 'on' ? current : (views()[sessionId] === undefined ? offText : endedText);
  }

  function inTurn<T>(sessionId: string, call: () => Promise<T>): Promise<T> {
    const next = (queues.get(sessionId) ?? Promise.resolve()).then(call, call);
    queues.set(sessionId, next);
    const done = (): void => {
      if (queues.get(sessionId) === next) queues.delete(sessionId);
    };
    next.then(done, done);
    return next;
  }

  async function execute(sessionId: string, input: RunInput, signal?: AbortSignal): Promise<HelperAnswer | string> {
    const helper = await ready(sessionId);
    if (typeof helper === 'string') return helper;
    if (signal?.aborted === true) return 'The call stopped before the command started.';
    const number = `#${++count}`;
    const began = now();
    log.write(`${number}  ${nameOf(sessionId)}\nFolder: ${input.cwd}\nReason: ${input.reason}\n${input.shell}> ${input.command}`);
    const stop = (): void => helper.send({ op: 'stop', session: sessionId });
    signal?.addEventListener('abort', stop, { once: true });
    try {
      const answer = await helper.ask({ op: 'run', session: sessionId, shell: input.shell, command: input.command, cwd: input.cwd, seconds: input.seconds });
      const ms = typeof answer.ms === 'number' ? answer.ms : now() - began;
      log.write(`${number}  ${typeof answer.error === 'string' ? `failed: ${answer.error}` : answer.timedOut === true ? `stopped at the time limit of ${input.seconds} s` : answer.stopped === true ? `stopped after ${secondsText(ms)}` : `exit code ${String(answer.code)}, ${secondsText(ms)}`}`);
      return answer;
    } catch (error) {
      log.write(`${number}  no result: ${error instanceof Error ? error.message : String(error)}`);
      return `${helperGone} The command can still have an effect: check it. ${views()[sessionId]?.state === 'on' ? 'Then try again.' : endedText}`;
    } finally {
      signal?.removeEventListener('abort', stop);
    }
  }

  try {
    const record = Record.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
    if (record.host === options.host && rows().some((row) => row.run === record.id)) {
      run = record;
      opening = open(record).then(
        (opened) => {
          if (run !== record) return opened.close();
          link = opened;
          wait(times.restart);
        },
        () => {
          forget('its pipe did not open');
          publish();
        },
      );
    } else fs.rmSync(file, { force: true });
  } catch {
    fs.rmSync(file, { force: true });
  }

  return {
    views,
    set,
    move,
    offAll() {
      for (const sessionId of Object.keys(views())) set(sessionId, false);
    },
    note(sessionId, prompt) {
      if (prompt.trimStart().startsWith('/') || !notes.delete(sessionId)) return null;
      return views()[sessionId]?.state === 'on' ? `<${noteTag}>\n${agentNote}\n</${noteTag}>` : null;
    },
    run: (sessionId, input, signal) => inTurn(sessionId, () => execute(sessionId, input, signal)),
    async ask(sessionId, request) {
      const helper = await ready(sessionId);
      if (typeof helper === 'string') return helper;
      if (request.op === 'press') log.write(`Press "${request.button}" for ${nameOf(sessionId)}`);
      try {
        return await helper.ask(request);
      } catch {
        return endedText;
      }
    },
    tick() {
      for (const { sessionId } of rows()) if (options.deleted?.(sessionId) === true) set(sessionId, false);
      endUnused();
      publish();
    },
    logFile: log.newest,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    close() {
      if (lost !== null) clearTimeout(lost);
      link?.close(false);
    },
  };
}
