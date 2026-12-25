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
import { helperGone, openAdminLink, type AdminLink, type HelperAnswer, type LeftRun } from './admin-link.ts';
import { firstLine, leftText, secondsText } from './admin-text.ts';
import { callEach } from './listeners.ts';

export const connectMs = 30_000;
export const restartMs = 15_000;
export const lostMs = 5000;
export const adminTickMs = 15_000;
export const askMs = 150_000;
const recentMs = 60_000;
export const handoverMs = 10 * 60_000;
const handMs = 3000;
const sameRunMs = 2 * 60_000;

const unansweredCodes: ReadonlySet<number | null> = new Set([1223, 1460]);

export const refusedText = 'Windows gave no administrator rights, because its question got no Yes. Admin mode stays off.';

export const noToolsText = 'Admin mode stays off: the agent has no tool for it while Settings > Chat > Harness commands for Claude is off.';

export const nobodyText = (place: string): string => `Admin mode is off: nobody approved the question of Windows on the screen of ${place}.`;

export const noRightText = (device: string): string => `Admin mode stays off: ${device} may not turn it on here now.`;

export const agentNote = [
  '[Harness] The user turned on the Admin mode of this Session. For a step that needs administrator rights, use the tool mcp__harness__run_as_admin: it runs a PowerShell or cmd command as administrator, and Windows shows no question.',
  'Use it in place of Start-Process -Verb RunAs, sudo, or a program that asks for approval, and only for the step that needs it.',
  'The tools mcp__harness__screen_prompts and mcp__harness__press_prompt read and press a dialog on the screen that your own work opened.',
].join(' ');

const goOn = 'Go on with the work that needs no administrator rights, and name the open step in your last message. Do not start a program that asks for approval: nobody may be at the PC to answer.';

export const offText = `The Admin mode of this Session is off. Only the user can turn it on, with the shield button in the Prompt row or with /admin-mode on. ${goOn}`;
export const askingText = `The Admin mode of this Session waits for the user: Windows asks on the screen, and only the user can answer. ${goOn}`;
export const endedText = `The Admin mode of this Session has no administrator rights now: its helper ended, because the PC restarted or the Harness was off for more than 10 minutes. Only the user can start it again, with a click on the shield button in the Prompt row. ${goOn}`;

export type AdminRun = { id: string; pipe: string; key: string; host: number; build?: number; left?: number };

const Record = z.object({
  id: z.string().min(1),
  pipe: z.string().min(1),
  key: z.string().regex(/^[0-9a-f]{64}$/),
  host: z.number().int().positive(),
  build: z.number().int().optional(),
  left: z.number().optional(),
  forms: z.record(z.string(), z.object({ since: z.number(), by: z.string().nullable() })).default({}),
  last: z.record(z.string(), z.object({ command: z.string(), at: z.number(), ended: z.number().nullable() })).default({}),
});

const Input = z.object({ command: z.string(), shell: z.enum(['powershell', 'cmd']), cwd: z.string(), seconds: z.number(), reason: z.string(), away: z.object({ id: z.string(), device: z.string() }).optional() });

const Call = z.object({ number: z.string(), at: z.number(), input: Input });

export type StartResult = { ok: true } | { ok: false; reason: string; unanswered?: true };

export type AdminOptions = {
  db: DatabaseSync;
  dataDir: string;
  logsDir: string;
  host: number;
  build?: number;
  start(run: AdminRun, file: string): Promise<StartResult>;
  needsRights: boolean;
  notice(sessionId: string, text: string): void;
  tell(sessionId: string, text: string): boolean;
  toolsOn?(): boolean;
  nameOf?(sessionId: string): string | null;
  place?(): string;
  deviceName?(deviceId: string): string | null;
  mayTurnOn?(deviceId: string): boolean;
  deleted?(sessionId: string): boolean;
  event?(event: string, data?: { [name: string]: unknown }): void;
  now?: () => number;
  times?: { connect?: number; restart?: number; lost?: number; ask?: number };
};

export type RunInput = z.infer<typeof Input>;

type Call = z.infer<typeof Call>;

export type LeftAway = { device: string; seconds: number; result: Promise<HelperAnswer | string>; stop(): void };

export type AdminMode = {
  views(): { [sessionId: string]: AdminView };
  recent(): Array<{ sessionId: string; text: string }>;
  set(sessionId: string, on: boolean, by?: string | null): void;
  move(from: string, to: string): void;
  offAll(): void;
  again(): void;
  note(sessionId: string, prompt: string): string | null;
  run(sessionId: string, input: RunInput, signal?: AbortSignal): Promise<HelperAnswer | string>;
  ask(sessionId: string, request: { op: 'prompts' } | { op: 'press'; prompt: string; button: string }): Promise<HelperAnswer | string>;
  touch(sessionId: string): void;
  leftAway(id: string): Promise<LeftAway | null>;
  handOver(): Promise<void>;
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
      if (env.HARNESS_TEST_ADMIN === 'refuse') return new Promise((resolve) => setTimeout(() => resolve({ ok: false, reason: refusedText, unanswered: true }), 1500));
      if (env.HARNESS_TEST_ADMIN !== 'serve') return { ok: false, reason: 'A test instance never asks Windows for administrator rights. Admin mode stays off.' };
      spawn(helper, ['serve-out', run.pipe, String(run.host), file], { stdio: 'ignore', windowsHide: true }).on('error', () => {});
      return { ok: true };
    }
    const code = await codeOf(helper, ['ask', run.pipe, String(run.host), file]);
    if (code === 0) return { ok: true };
    if (unansweredCodes.has(code)) return { ok: false, reason: refusedText, unanswered: true };
    return { ok: false, reason: `Windows did not start the helper of the Admin mode (${code === null ? `${helper} does not start` : `code ${code}`}). Admin mode stays off.` };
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

export function openAdminMode(options: AdminOptions): AdminMode {
  const { db } = options;
  const now = options.now ?? Date.now;
  const times = { connect: connectMs, restart: restartMs, lost: lostMs, ask: askMs, ...options.times };
  const file = path.join(options.dataDir, 'admin.json');
  const log = adminLog(options.logsDir, now);
  const select = db.prepare('SELECT session_id, set_at, run FROM admin_mode');
  const insert = db.prepare('INSERT INTO admin_mode (session_id, set_at, run) VALUES (?, ?, ?) ON CONFLICT (session_id) DO UPDATE SET set_at = excluded.set_at, run = excluded.run');
  const remove = db.prepare('DELETE FROM admin_mode WHERE session_id = ?');
  const forms = new Map<string, { since: number; run: string; by: string | null }>();
  const asking = new Map<string, { since: number; by: string | null }>();
  const said = new Map<string, { text: string; at: number }>();
  const notes = new Set<string>();
  const queues = new Map<string, Promise<unknown>>();
  const last = new Map<string, NonNullable<AdminView['last']>>();
  const results = new Map<string, Array<{ input: RunInput; answer: HelperAnswer; told: number | null }>>();
  const aways = new Map<string, LeftAway>();
  const listeners = new Set<(views: { [sessionId: string]: AdminView }) => void>();
  let run: AdminRun | null = null;
  let link: AdminLink | null = null;
  let starting = false;
  let leaving = false;
  let count = 0;
  let shown = '';
  let lost: NodeJS.Timeout | null = null;
  let opening: Promise<void> = Promise.resolve();

  const saved = (row: { [column: string]: unknown }): { sessionId: string; since: number; run: string; by: string | null } => {
    const [helper = '', by = null] = String(row.run).split(' ');
    return { sessionId: String(row.session_id), since: Number(row.set_at), run: helper, by };
  };

  const rows = (): Array<{ sessionId: string; since: number; run: string; by: string | null }> => [...select.all().map(saved), ...[...forms].map(([sessionId, held]) => ({ sessionId, ...held }))];

  const deviceName = (by: string): string => options.deviceName?.(by) ?? 'another PC';

  const byOf = (by: string | null): { by?: string } => (by === null ? {} : { by: deviceName(by) });

  const mayTurnOn = (by: string | null): boolean => by === null || options.mayTurnOn?.(by) === true;

  function hold(sessionId: string, since: number, helper: string, by: string | null): void {
    if (isForm(sessionId)) forms.set(sessionId, { since, run: helper, by });
    else insert.run(sessionId, since, by === null ? helper : `${helper} ${by}`);
  }

  function say(sessionId: string, text: string, by: string | null): void {
    if (by !== null) said.set(sessionId, { text, at: now() });
    options.notice(sessionId, text);
  }

  function drop(sessionId: string): void {
    if (!forms.delete(sessionId)) remove.run(sessionId);
  }

  function views(): { [sessionId: string]: AdminView } {
    const found: { [sessionId: string]: AdminView } = {};
    for (const row of rows()) found[row.sessionId] = { state: row.run === run?.id ? 'on' : 'ended', since: row.since, ...byOf(row.by) };
    for (const [sessionId, { since, by }] of asking) found[sessionId] = { state: 'asking', since, ...byOf(by) };
    for (const [sessionId, view] of Object.entries(found)) if (last.has(sessionId)) view.last = last.get(sessionId);
    return found;
  }

  function publish(): void {
    const current = views();
    const text = JSON.stringify(current);
    if (text === shown) return;
    shown = text;
    save();
    callEach(listeners, [current]);
  }

  function save(): void {
    if (run === null || !fs.existsSync(file)) return;
    const { id } = run;
    const held = { forms: Object.fromEntries([...forms].flatMap(([tab, form]) => (form.run === id ? [[tab, { since: form.since, by: form.by }]] : []))), last: Object.fromEntries(Object.entries(views()).flatMap(([sessionId, view]) => (view.last === undefined ? [] : [[sessionId, view.last]]))) };
    try {
      fs.writeFileSync(file, JSON.stringify({ ...run, ...held }));
    } catch (error) {
      options.event?.('admin-file-failed', { error: String(error) });
    }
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

  function foreign(version: number): void {
    forget(`it speaks version ${version} of the pipe, and this Harness does not know it`);
    publish();
  }

  const open = (next: AdminRun): Promise<AdminLink> => openAdminLink({ pipe: next.pipe, key: next.key, onChange: changed, onRefused: (reason) => options.event?.('admin-link-refused', { reason }), onForeign: foreign, onLeft: leave });

  function turnOn(sessionId: string, by: string | null): void {
    if (run === null) return;
    hold(sessionId, now(), run.id, by);
    log.write(`Admin mode on: ${nameOf(sessionId)}${by === null ? '' : `, turned on from ${deviceName(by)}`}`);
    if (!options.tell(sessionId, agentNote)) notes.add(sessionId);
  }

  function giveUp(sessionId: string, by: string | null, reason: string): void {
    asking.delete(sessionId);
    if (by !== null) log.write(`Admin mode stays off: ${nameOf(sessionId)}, asked from ${deviceName(by)}`);
    say(sessionId, reason, by);
  }

  function turnOnAsked(): void {
    const waited = [...asking];
    asking.clear();
    for (const [sessionId, { by }] of waited) {
      if (mayTurnOn(by)) turnOn(sessionId, by);
      else giveUp(sessionId, by, noRightText(deviceName(by ?? '')));
    }
  }

  const nobody = (): string => nobodyText(options.place?.() ?? 'that PC');

  function failed(reason: string, unanswered: boolean): void {
    for (const [sessionId, { by }] of [...asking]) giveUp(sessionId, by, unanswered && by !== null ? nobody() : reason);
    options.event?.('admin-start-failed', { reason });
  }

  async function begin(): Promise<void> {
    starting = true;
    const next: AdminRun = { id: randomBytes(8).toString('hex'), pipe: `harness-admin-${randomBytes(16).toString('hex')}`, key: randomBytes(32).toString('hex'), host: options.host, ...(options.build === undefined ? {} : { build: options.build }) };
    let problem: string | null = null;
    let unanswered = false;
    try {
      protectedFile(file, JSON.stringify(next));
      link = await open(next);
      const result = await options.start(next, file);
      if (!result.ok) {
        problem = result.reason;
        unanswered = result.unanswered === true;
      } else if (!(await link.ready(times.connect))) problem = 'The helper of the Admin mode did not answer. Admin mode stays off.';
      else if (options.needsRights && !link.admin()) problem = 'Windows started the helper with no administrator rights. Admin mode stays off.';
    } catch (error) {
      problem = `Admin mode stays off: ${error instanceof Error ? error.message : String(error)}`;
    }
    starting = false;
    if (problem !== null) {
      forget(problem);
      failed(problem, unanswered);
      return publish();
    }
    run = next;
    options.event?.('admin-helper-start');
    log.write('The helper with administrator rights starts.');
    turnOnAsked();
    endUnused();
    publish();
  }

  function set(sessionId: string, on: boolean, by: string | null = null): void {
    if (on) {
      if (views()[sessionId]?.state === 'on' || asking.has(sessionId)) return;
      if (options.toolsOn?.() === false) return say(sessionId, noToolsText, by);
      if (!mayTurnOn(by)) return say(sessionId, noRightText(deviceName(by ?? '')), by);
      said.delete(sessionId);
      if (run !== null && link?.up() === true) turnOn(sessionId, by);
      else {
        asking.set(sessionId, { since: now(), by });
        if (by !== null) log.write(`Windows asks for administrator rights for ${nameOf(sessionId)}, asked from ${deviceName(by)}`);
        if (run === null && !starting) void begin();
      }
      return publish();
    }
    asking.delete(sessionId);
    notes.delete(sessionId);
    if (rows().some((row) => row.sessionId === sessionId)) {
      drop(sessionId);
      log.write(`Admin mode off: ${nameOf(sessionId)}${by === null ? '' : `, turned off from ${deviceName(by)}`}`);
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
      hold(to, row.since, row.run, row.by);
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

  function ran(sessionId: string, call: Call, ended: number | null): void {
    last.set(sessionId, { command: firstLine(call.input.command), at: call.at, ended });
    publish();
  }

  function logEnd({ number, at, input }: Call, answer: HelperAnswer): void {
    const ms = typeof answer.ms === 'number' ? answer.ms : now() - at;
    log.write(`${number}  ${typeof answer.error === 'string' ? `failed: ${answer.error}` : answer.timedOut === true ? `stopped at the time limit of ${input.seconds} s` : answer.stopped === true ? `stopped after ${secondsText(ms)}` : `exit code ${String(answer.code)}, ${secondsText(ms)}`}`);
  }

  function resultOf(sessionId: string, input: RunInput): HelperAnswer | null {
    const kept = results.get(sessionId) ?? [];
    const same = kept.find((item) => (item.told === null || now() - item.told < sameRunMs) && item.input.command === input.command && item.input.shell === input.shell && item.input.cwd === input.cwd);
    if (same === undefined || input.away !== undefined) return null;
    results.set(sessionId, kept.filter((item) => item !== same));
    return { ...same.answer, before: true };
  }

  const untold = (sessionId: string) => (results.get(sessionId) ?? []).filter((item) => item.told === null);

  const resultTexts = (sessionId: string): string[] => (untold(sessionId).length === 0 || queues.has(sessionId) || views()[sessionId]?.state !== 'on' ? [] : untold(sessionId).map(({ input, answer }) => leftText(input, answer)));

  const told = (sessionId: string): void => untold(sessionId).forEach((item) => (item.told = now()));

  function touch(sessionId: string): void {
    const texts = resultTexts(sessionId);
    if (texts.length > 0 && options.tell(sessionId, texts.join('\n\n'))) told(sessionId);
  }

  function leave({ session, tag, result }: LeftRun): void {
    const parsed = Call.safeParse(tag);
    if (!parsed.success) return;
    const call = parsed.data;
    const { away, seconds } = call.input;
    const done = inTurn(session, async () => {
      ran(session, call, null);
      try {
        const answer = await result;
        logEnd(call, answer);
        ran(session, call, typeof answer.ms === 'number' ? call.at + answer.ms : now());
        if (away === undefined) results.set(session, [...(results.get(session) ?? []), { input: call.input, answer, told: null }]);
        return answer;
      } catch {
        log.write(`${call.number}  no result: ${helperGone}`);
        ran(session, call, now());
        return `${helperGone} The command can still have an effect: check it.`;
      }
    });
    if (away === undefined) void inTurn(session, async () => setImmediate(() => touch(session)));
    else aways.set(away.id, { device: away.device, seconds, result: done, stop: () => link?.send({ op: 'stop', session }) });
  }

  async function handOver(): Promise<void> {
    leaving = true;
    const before = run;
    if (before === null || link?.hands() !== true) return;
    run = { ...before, key: randomBytes(32).toString('hex'), left: now() };
    save();
    const taken = await Promise.race([link.ask({ op: 'handover', key: run.key }).catch(() => null), new Promise<null>((resolve) => void setTimeout(resolve, handMs, null).unref())]);
    if (taken?.ok === true) return log.write('The Harness ends or restarts. The helper with administrator rights waits for it, at most 10 minutes.');
    run = before;
    save();
  }

  async function execute(sessionId: string, input: RunInput, signal?: AbortSignal): Promise<HelperAnswer | string> {
    const helper = await ready(sessionId);
    if (typeof helper === 'string') return helper;
    if (signal?.aborted === true) return 'The call stopped before the command started.';
    const before = resultOf(sessionId, input);
    if (before !== null) return before;
    const call: Call = { number: `#${++count}`, at: now(), input };
    log.write(`${call.number}  ${nameOf(sessionId)}\nFolder: ${input.cwd}\nReason: ${input.reason}\n${input.shell}> ${input.command}`);
    ran(sessionId, call, null);
    const stop = (): void => {
      if (!leaving) helper.send({ op: 'stop', session: sessionId });
    };
    signal?.addEventListener('abort', stop, { once: true });
    try {
      const answer = await helper.ask({ op: 'run', session: sessionId, shell: input.shell, command: input.command, cwd: input.cwd, seconds: input.seconds, tag: call });
      logEnd(call, answer);
      return answer;
    } catch (error) {
      log.write(`${call.number}  no result: ${error instanceof Error ? error.message : String(error)}`);
      return `${helperGone} The command can still have an effect: check it. ${views()[sessionId]?.state === 'on' ? 'Then try again.' : endedText}`;
    } finally {
      signal?.removeEventListener('abort', stop);
      ran(sessionId, call, now());
    }
  }

  try {
    const { forms: heldForms, last: lastRuns, left, ...record } = Record.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
    for (const [tab, form] of Object.entries(heldForms)) forms.set(tab, { ...form, run: record.id });
    for (const [sessionId, command] of Object.entries(lastRuns)) last.set(sessionId, { ...command, ended: command.ended ?? now() });
    const back = record.host === options.host || (left !== undefined && now() - left < handoverMs);
    if (back && rows().some((row) => row.run === record.id)) {
      const taken: AdminRun = { ...record, host: options.host };
      run = taken;
      save();
      opening = open(taken).then(
        (opened) => {
          if (run !== taken) return opened.close();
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
    recent: () => [...said].flatMap(([sessionId, { text, at }]) => (now() - at < recentMs ? [{ sessionId, text }] : [])),
    set,
    move,
    offAll() {
      for (const sessionId of Object.keys(views())) set(sessionId, false);
    },
    again() {
      for (const [sessionId, { state }] of Object.entries(views())) if (state === 'ended') set(sessionId, true);
    },
    note(sessionId, prompt) {
      if (prompt.trimStart().startsWith('/')) return null;
      const left = resultTexts(sessionId);
      if (left.length > 0) told(sessionId);
      const texts = [...(notes.delete(sessionId) && views()[sessionId]?.state === 'on' ? [agentNote] : []), ...left];
      return texts.length === 0 ? null : `<${noteTag}>\n${texts.join('\n\n').replaceAll(`</${noteTag}>`, '')}\n</${noteTag}>`;
    },
    async run(sessionId, input, signal) {
      await ready(sessionId);
      return inTurn(sessionId, () => execute(sessionId, input, signal));
    },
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
    touch,
    async leftAway(id) {
      await opening;
      await link?.ready(times.restart);
      return aways.get(id) ?? null;
    },
    handOver,
    tick() {
      for (const { sessionId } of rows()) if (options.deleted?.(sessionId) === true) set(sessionId, false);
      for (const [sessionId, { since, by }] of [...asking]) if (by !== null && now() - since > times.ask) giveUp(sessionId, by, nobody());
      for (const [sessionId, { at }] of said) if (now() - at >= recentMs) said.delete(sessionId);
      for (const [sessionId, kept] of results) results.set(sessionId, kept.filter((item) => item.told === null || now() - item.told < sameRunMs));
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
