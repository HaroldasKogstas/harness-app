import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { adminHelperReferences, compileHelper } from '@harness/protocol/builds';
import { compareTextLoose } from '@harness/protocol/list-sort';
import { openAdminLink, type AdminLink, type HelperAnswer } from './admin-link.ts';
import { agentNote, askMs, endedText, nobodyText, noRightText, noToolsText, offText, openAdminMode, refusedText, type AdminMode, type AdminOptions, type AdminRun } from './admin.ts';
import { adminTools, promptsText } from './admin-tools.ts';

let folder: string;
let exe: string;
let dir: string;
const helpers: ChildProcess[] = [];
const modes: AdminMode[] = [];
const stores: DatabaseSync[] = [];
const links: AdminLink[] = [];

beforeAll(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-admin-'));
  exe = path.join(folder, 'admin-helper.exe');
  compileHelper(path.join(import.meta.dirname, 'admin-helper.cs'), exe, adminHelperReferences, 'winexe');
});

afterAll(async () => {
  await fs.promises.rm(folder, { recursive: true, force: true });
});

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(folder, 'data-'));
});

afterEach(async () => {
  for (const mode of modes.splice(0)) mode.close();
  for (const link of links.splice(0)) link.close(false);
  for (const helper of helpers.splice(0)) {
    helper.kill();
    await ended(helper);
  }
  for (const db of stores.splice(0)) db.close();
});

function serve(run: Pick<AdminRun, 'pipe' | 'host'>, file: string, lost = 3000): ChildProcess {
  const child = spawn(exe, ['serve', run.pipe, String(run.host), file], { stdio: 'ignore', windowsHide: true, env: { ...process.env, HARNESS_DATA_DIR: dir, HARNESS_TEST_ADMIN_LOST_MS: String(lost) } });
  helpers.push(child);
  return child;
}

const ended = (child: ChildProcess): Promise<number | null> => new Promise((resolve) => (child.exitCode !== null || child.signalCode !== null ? resolve(child.exitCode) : child.once('exit', resolve)));

function open(extra: Partial<AdminOptions> = {}) {
  const db = new DatabaseSync(path.join(dir, 'side-store.db'));
  stores.push(db);
  db.exec('CREATE TABLE IF NOT EXISTS admin_mode (session_id TEXT PRIMARY KEY, set_at INTEGER NOT NULL, run TEXT NOT NULL)');
  const notices: string[] = [];
  const told: string[] = [];
  const starts: ChildProcess[] = [];
  const mode = openAdminMode({
    db,
    dataDir: dir,
    logsDir: path.join(dir, 'logs'),
    host: process.ppid,
    start: async (run, file) => (starts.push(serve(run, file)), { ok: true }),
    needsRights: false,
    notice: (_sessionId, text) => notices.push(text),
    tell: (sessionId, text) => (told.push(`${sessionId}: ${text}`), sessionId === 'busy'),
    ...extra,
  });
  modes.push(mode);
  return { mode, notices, told, starts };
}

const stateOf = (mode: AdminMode, sessionId: string): string | undefined => mode.views()[sessionId]?.state;

const command = (text: string, extra: { shell?: 'powershell' | 'cmd'; cwd?: string; seconds?: number } = {}) => ({ command: text, shell: 'powershell' as const, cwd: dir, seconds: 60, reason: 'A test', ...extra });

async function linked(key = 'a'.repeat(64), given = key, host = process.ppid): Promise<{ link: AdminLink; helper: ChildProcess; refused: string[]; run: { pipe: string; host: number }; file: string }> {
  const place = await pipeOf(key, given, host);
  return { ...place, helper: serve(place.run, place.file) };
}

async function pipeOf(key = 'a'.repeat(64), given = key, host = process.ppid): Promise<{ link: AdminLink; refused: string[]; run: { pipe: string; host: number }; file: string }> {
  const run = { pipe: `harness-admin-test-${process.pid}-${Math.random().toString(16).slice(2)}`, host };
  const file = path.join(dir, 'key.json');
  fs.writeFileSync(file, JSON.stringify({ key: given }));
  const refused: string[] = [];
  const link = await openAdminLink({ pipe: run.pipe, key, onChange: () => {}, onRefused: (reason) => refused.push(reason) });
  links.push(link);
  return { link, refused, run, file };
}

const runs = (link: AdminLink, text: string, extra: { shell?: string; cwd?: string; seconds?: number } = {}): Promise<HelperAnswer> => link.ask({ op: 'run', session: 'demo', shell: 'powershell', command: text, cwd: dir, seconds: 60, ...extra });

test('the helper and the engine server refuse each other when the key is wrong, and the helper ends', async () => {
  const { link, helper } = await linked('a'.repeat(64), 'b'.repeat(64));
  expect(await ended(helper)).toBe(6);
  expect(link.up()).toBe(false);
});

test('the helper takes no command from a process that is not the engine server of its Session host', async () => {
  const other = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true });
  helpers.push(other);
  const { link, helper } = await linked(undefined, undefined, other.pid);
  expect(await link.ready(1500)).toBe(false);
  other.kill();
  expect(await ended(helper)).toBe(0);
});

test('a program that connects to the pipe with no key gets nothing', async () => {
  const { link, helper, refused, run } = await linked();
  expect(await link.ready(10_000)).toBe(true);
  const { connect } = await import('node:net');
  const socket = connect(`\\\\.\\pipe\\${run.pipe}`);
  let heard = '';
  socket.on('data', (chunk) => (heard += String(chunk)));
  socket.write(`${JSON.stringify({ op: 'hello', nonce: 'c'.repeat(64) })}\n${JSON.stringify({ op: 'proof', proof: 'd'.repeat(64) })}\n`);
  await new Promise((resolve) => socket.once('close', resolve));
  expect(refused).toEqual(['a wrong key']);
  expect(heard).not.toContain('a'.repeat(64));
  expect(link.up()).toBe(true);
  expect(helper.exitCode).toBeNull();
});

test('a command gives its exit code and its output as UTF-8, in both shells', async () => {
  const { link } = await linked();
  await link.ready(10_000);
  expect(await runs(link, 'Write-Output "Grün ж ✓"')).toMatchObject({ code: 0, out: 'Grün ж ✓\r\n', err: '', timedOut: false, left: 0 });
  expect(await runs(link, "Write-Output 'say \"hi\" & 50% | $x'\nWrite-Output two # the end")).toMatchObject({ code: 0, out: 'say "hi" & 50% | $x\r\ntwo\r\n' });
  expect(await runs(link, 'cmd /c exit 7')).toMatchObject({ code: 7 });
  expect(await runs(link, 'exit 5')).toMatchObject({ code: 5 });
  const objects = await runs(link, "'first'\n[pscustomobject]@{ Name = 'demo'; Size = 3 }\n'last'\ncmd /c exit 7");
  expect(objects).toMatchObject({ code: 7, out: expect.stringMatching(/^first\r\n[^]*Name[^]*demo[^]*last\r\n/) });
  const failed = await runs(link, 'Get-Item C:\\work\\missing-demo');
  expect(failed).toMatchObject({ code: 1, err: expect.stringContaining('missing-demo') });
  expect(failed.err).not.toContain('CLIXML');
  expect(await runs(link, 'echo "a b" & echo жы!\necho %OS% && exit 3', { shell: 'cmd' })).toMatchObject({ code: 3, out: '"a b" \r\nжы! \r\nWindows_NT \r\n' });
  expect(await runs(link, 'whoami', { cwd: path.join(dir, 'missing') })).toMatchObject({ error: expect.stringContaining('does not exist') });
});

test('the time limit and a stop end the command with each process that it started', async () => {
  const { link } = await linked();
  await link.ready(10_000);
  const file = path.join(dir, 'pid.txt');
  const child = `$p = Start-Process ping.exe -ArgumentList '-n 60 127.0.0.1' -WindowStyle Hidden -PassThru; Set-Content '${file}' $p.Id; Start-Sleep 60`;
  const runningPid = (): boolean => spawnSync('tasklist.exe', ['/FI', `PID eq ${fs.readFileSync(file, 'utf8').trim()}`, '/NH'], { encoding: 'utf8', windowsHide: true }).stdout.includes('PING');
  expect(await runs(link, child, { seconds: 4 })).toMatchObject({ timedOut: true, left: 0 });
  expect(runningPid()).toBe(false);
  fs.rmSync(file);
  const stopped = runs(link, child);
  await vi.waitFor(() => expect(fs.existsSync(file)).toBe(true), 20_000);
  link.send({ op: 'stop', session: 'demo' });
  expect(await stopped).toMatchObject({ stopped: true, timedOut: false });
  await vi.waitFor(() => expect(runningPid()).toBe(false), 5000);
});

test('a very long output keeps its start and its end, with a note in the middle', async () => {
  const { link } = await linked();
  await link.ready(10_000);
  const answer = await runs(link, "[Console]::Out.Write('first ' + ('ж' * 200000) + ' last')");
  const out = String(answer.out);
  expect(Buffer.byteLength(out)).toBeLessThan(101 * 1024);
  expect(out).toMatch(/^first ж+\n\[\.\.\. \d+ KB cut out here \.\.\.\]\nж+ last$/);
});

test('a click starts the helper one time, a second Session asks nothing, and the helper ends after the last Session', async () => {
  const { mode, told, starts } = open();
  mode.set('demo', true);
  expect(stateOf(mode, 'demo')).toBe('asking');
  await vi.waitFor(() => expect(stateOf(mode, 'demo')).toBe('on'), 15_000);
  mode.set('busy', true);
  expect(stateOf(mode, 'busy')).toBe('on');
  expect(starts).toHaveLength(1);
  expect(told).toEqual([`demo: ${agentNote}`, `busy: ${agentNote}`]);
  expect(mode.note('demo', '/compact')).toBeNull();
  expect(mode.note('demo', 'Fix the build')).toContain(agentNote);
  expect(mode.note('demo', 'Fix the build')).toBeNull();
  expect(mode.note('busy', 'Fix the build')).toBeNull();
  expect(await mode.run('demo', command('Write-Output ok'))).toMatchObject({ code: 0, out: 'ok\r\n' });
  expect(await mode.run('a-fork-of-demo', command('Write-Output ok'))).toBe(offText);
  mode.set('demo', false);
  expect(await mode.run('demo', command('Write-Output ok'))).toBe(offText);
  expect(starts[0]?.exitCode).toBeNull();
  mode.set('busy', false);
  expect(await ended(starts[0]!)).toBe(0);
  expect(fs.existsSync(path.join(dir, 'admin.json'))).toBe(false);
  const log = fs.readFileSync(mode.logFile()!, 'utf8');
  expect(log).toContain('Reason: A test');
  expect(log).toContain('powershell> Write-Output ok');
  expect(log).toMatch(/#1 {2}exit code 0, \d/);
});

test('a New Session form holds the mode only in memory, gives it with the note to its Session, and the helper ends after the last form', async () => {
  const { mode, told, starts } = open();
  const stored = () => stores[0]?.prepare('SELECT session_id FROM admin_mode').all().map((row) => row.session_id);
  mode.set('tab:t1', true);
  await vi.waitFor(() => expect(stateOf(mode, 'tab:t1')).toBe('on'), 15_000);
  expect(stored()).toEqual([]);
  mode.set('tab:t2', true);
  mode.move('tab:t1', 'demo');
  expect(Object.keys(mode.views())).toEqual(['demo', 'tab:t2']);
  expect(stored()).toEqual(['demo']);
  expect(told).toEqual([`tab:t1: ${agentNote}`, `tab:t2: ${agentNote}`]);
  expect(mode.note('demo', 'Fix the build')).toContain(agentNote);
  expect(await mode.run('demo', command('Write-Output ok'))).toMatchObject({ code: 0, out: 'ok\r\n' });
  expect(await mode.run('tab:t1', command('Write-Output ok'))).toBe(offText);
  mode.set('demo', false);
  mode.tick();
  expect(starts[0]?.exitCode).toBeNull();
  mode.set('tab:t2', false);
  expect(await ended(starts[0]!)).toBe(0);
  expect(starts).toHaveLength(1);
});

test('a New Session form that starts its Session while Windows asks gives the question to that Session', async () => {
  const answer = Promise.withResolvers<{ ok: false; reason: string }>();
  const { mode, notices } = open({ start: () => answer.promise });
  mode.set('tab:t1', true);
  mode.move('tab:t1', 'demo');
  expect(mode.views()).toEqual({ demo: { state: 'asking', since: expect.any(Number) } });
  answer.resolve({ ok: false, reason: refusedText });
  await vi.waitFor(() => expect(mode.views()).toEqual({}));
  expect(notices).toEqual([refusedText]);
});

test('a deleted Session loses the mode at the next check, so its helper ends', async () => {
  let deleted = false;
  const { mode, starts } = open({ deleted: () => deleted });
  mode.set('demo', true);
  await vi.waitFor(() => expect(stateOf(mode, 'demo')).toBe('on'), 15_000);
  mode.tick();
  expect(stateOf(mode, 'demo')).toBe('on');
  deleted = true;
  mode.tick();
  expect(mode.views()).toEqual({});
  expect(await ended(starts[0]!)).toBe(0);
});

test('a refusal of the user keeps the mode off, says so, and leaves no key', async () => {
  const { mode, notices } = open({ start: async () => ({ ok: false, reason: refusedText }) });
  mode.set('demo', true);
  await vi.waitFor(() => expect(mode.views()).toEqual({}), 10_000);
  expect(notices).toEqual([refusedText]);
  expect(fs.existsSync(path.join(dir, 'admin.json'))).toBe(false);
});

const logText = (): string => fs.readdirSync(path.join(dir, 'logs')).map((name) => fs.readFileSync(path.join(dir, 'logs', name), 'utf8')).join('');

const fromLaptop: Partial<AdminOptions> = { place: () => 'desk-pc', deviceName: (id) => (id === 'laptop-id' ? 'travel-laptop' : null), mayTurnOn: (id) => id === 'laptop-id' };

test('an ask from another PC names that PC in the view and in the log, also after a restart of the engine server', async () => {
  const first = open(fromLaptop);
  first.mode.set('demo', true, 'laptop-id');
  expect(first.mode.views()).toEqual({ demo: { state: 'asking', since: expect.any(Number), by: 'travel-laptop' } });
  await vi.waitFor(() => expect(stateOf(first.mode, 'demo')).toBe('on'), 15_000);
  first.mode.set('own', true);
  expect(first.mode.views()).toEqual({ demo: { state: 'on', since: expect.any(Number), by: 'travel-laptop' }, own: { state: 'on', since: expect.any(Number) } });
  modes.splice(0);
  first.mode.close();
  const next = open({ ...fromLaptop, start: async () => ({ ok: false, reason: 'not again' }) });
  expect(next.mode.views().demo).toMatchObject({ state: 'on', by: 'travel-laptop' });
  expect(await next.mode.run('demo', command('Write-Output again'))).toMatchObject({ code: 0 });
  next.mode.set('demo', false, 'laptop-id');
  const text = logText();
  expect(text).toContain('Windows asks for administrator rights for demo, asked from travel-laptop');
  expect(text).toContain('Admin mode on: demo, turned on from travel-laptop');
  expect(text).toMatch(/Admin mode on: own\r?\n/);
  expect(text).toContain('Admin mode off: demo, turned off from travel-laptop');
});

test('an ask from another PC that nobody approves goes off with one line that names the screen, and a window that opens a moment later still gets the line', async () => {
  let time = 1_000_000;
  const { mode, notices } = open({ ...fromLaptop, now: () => time, start: async () => ({ ok: false, reason: refusedText, unanswered: true }) });
  mode.set('demo', true, 'laptop-id');
  await vi.waitFor(() => expect(mode.views()).toEqual({}), 10_000);
  expect(notices).toEqual([nobodyText('desk-pc')]);
  expect(mode.recent()).toEqual([{ sessionId: 'demo', text: nobodyText('desk-pc') }]);
  expect(logText()).toContain('Admin mode stays off: demo, asked from travel-laptop');
  time += 61_000;
  expect(mode.recent()).toEqual([]);
  mode.set('own', true);
  await vi.waitFor(() => expect(notices).toEqual([nobodyText('desk-pc'), refusedText]), 10_000);
  expect(mode.recent()).toEqual([]);
});

test('an ask from another PC ends after its time also when Windows still waits, and a Yes after that gives no rights to anything', async () => {
  let time = 1_000_000;
  const answer = Promise.withResolvers<void>();
  const late: ChildProcess[] = [];
  const { mode, notices } = open({ ...fromLaptop, now: () => time, start: async (run, file) => (await answer.promise, late.push(serve(run, file)), { ok: true }) });
  mode.set('demo', true, 'laptop-id');
  time += askMs;
  mode.tick();
  expect(stateOf(mode, 'demo')).toBe('asking');
  time += 1;
  mode.tick();
  expect(mode.views()).toEqual({});
  answer.resolve();
  await vi.waitFor(() => expect(late).toHaveLength(1));
  expect(await ended(late[0]!)).toBe(0);
  expect([mode.views(), notices]).toEqual([{}, [nobodyText('desk-pc')]]);
});

test('a Device that lost its trust or its share while Windows asked gets nothing, and one with no right at all makes no question', async () => {
  let may = true;
  const answer = Promise.withResolvers<void>();
  const late: ChildProcess[] = [];
  const { mode, notices, told } = open({ ...fromLaptop, mayTurnOn: () => may, start: async (run, file) => (await answer.promise, late.push(serve(run, file)), { ok: true }) });
  mode.set('demo', true, 'laptop-id');
  expect(stateOf(mode, 'demo')).toBe('asking');
  may = false;
  answer.resolve();
  await vi.waitFor(() => expect(mode.views()).toEqual({}), 15_000);
  expect([notices, told]).toEqual([[noRightText('travel-laptop')], []]);
  expect(await ended(late[0]!)).toBe(0);
  mode.set('demo', true, 'laptop-id');
  expect([mode.views(), notices.length, late.length]).toEqual([{}, 2, 1]);
  const closed = open({ ...fromLaptop, toolsOn: () => false });
  closed.mode.set('demo', true, 'laptop-id');
  expect([closed.mode.views(), closed.notices]).toEqual([{}, [noToolsText]]);
});

test('after a No, a Session whose helper ended still shows that, and it has no rights', async () => {
  let yes = true;
  const helper: ChildProcess[] = [];
  const { mode, notices } = open({ times: { lost: 200 }, start: async (run, file) => (yes ? (helper.push(serve(run, file)), { ok: true }) : { ok: false, reason: refusedText, unanswered: true }) });
  mode.set('demo', true);
  await vi.waitFor(() => expect(stateOf(mode, 'demo')).toBe('on'), 15_000);
  yes = false;
  helper[0]?.kill();
  await vi.waitFor(() => expect(stateOf(mode, 'demo')).toBe('ended'), 10_000);
  mode.set('demo', true);
  expect(stateOf(mode, 'demo')).toBe('asking');
  await vi.waitFor(() => expect(notices).toEqual([refusedText]), 10_000);
  expect(stateOf(mode, 'demo')).toBe('ended');
  expect(await mode.run('demo', command('Write-Output ok'))).toBe(endedText);
});

test('a helper with no administrator rights does not count in the real app', async () => {
  const { mode, notices, starts } = open({ needsRights: true });
  if (spawnSync('net.exe', ['session'], { windowsHide: true }).status === 0) return;
  mode.set('demo', true);
  await vi.waitFor(() => expect(notices).toEqual(['Windows started the helper with no administrator rights. Admin mode stays off.']), 15_000);
  expect(mode.views()).toEqual({});
  expect(await ended(starts[0]!)).toBe(0);
});

test('after a restart of the engine server the same helper connects again with the same key', async () => {
  const first = open();
  first.mode.set('demo', true);
  await vi.waitFor(() => expect(stateOf(first.mode, 'demo')).toBe('on'), 15_000);
  modes.splice(0);
  first.mode.close();
  const next = open({ start: async () => ({ ok: false, reason: 'not again' }) });
  expect(stateOf(next.mode, 'demo')).toBe('on');
  expect(await next.mode.run('demo', command('Write-Output again'))).toMatchObject({ code: 0, out: 'again\r\n' });
  expect(first.starts[0]?.exitCode).toBeNull();
});

test('a click while the helper is lost waits for it, and then starts a new helper', async () => {
  const { mode, starts } = open({ times: { lost: 500 } });
  mode.set('demo', true);
  await vi.waitFor(() => expect(stateOf(mode, 'demo')).toBe('on'), 15_000);
  starts[0]?.kill();
  await ended(starts[0]!);
  await new Promise((resolve) => setTimeout(resolve, 100));
  mode.set('other', true);
  expect(stateOf(mode, 'other')).toBe('asking');
  await vi.waitFor(() => expect(stateOf(mode, 'other')).toBe('on'), 15_000);
  expect(starts).toHaveLength(2);
  expect(stateOf(mode, 'demo')).toBe('ended');
});

test('a helper that ends leaves the mode with no rights until the user clicks again, and a new Session host never takes the old one', async () => {
  const { mode, starts } = open({ times: { lost: 200 } });
  mode.set('demo', true);
  await vi.waitFor(() => expect(stateOf(mode, 'demo')).toBe('on'), 15_000);
  mode.set('other', true);
  starts[0]?.kill();
  await vi.waitFor(() => expect(stateOf(mode, 'demo')).toBe('ended'), 10_000);
  expect(await mode.run('demo', command('Write-Output ok'))).toBe(endedText);
  mode.set('demo', true);
  await vi.waitFor(() => expect(stateOf(mode, 'demo')).toBe('on'), 15_000);
  expect(stateOf(mode, 'other')).toBe('ended');
  modes.splice(0);
  mode.close();
  const restarted = open({ host: process.pid });
  expect(stateOf(restarted.mode, 'demo')).toBe('ended');
  expect(fs.existsSync(path.join(dir, 'admin.json'))).toBe(false);
  expect(await ended(starts[1]!)).toBe(6);
});

test('the ask mode of the helper refuses in a test instance, so no test asks Windows', () => {
  const asked = spawnSync(exe, ['ask', 'harness-admin-none', String(process.ppid), path.join(dir, 'key.json')], { encoding: 'utf8', windowsHide: true, env: { ...process.env, HARNESS_DATA_DIR: dir } });
  expect(asked.status).toBe(3);
});

test('screen_prompts reads the dialogs of the desktop and press_prompt presses one, but never a password window, a payment, or a normal window', async () => {
  const dialogs = path.join(dir, 'dialogs.exe');
  compileHelper(path.join(import.meta.dirname, '..', '..', 'test', 'helpers', 'dialogs.cs'), dialogs, ['System.Windows.Forms.dll', 'System.Drawing.dll'], 'winexe');
  const { link, run, file } = await pipeOf();
  const record = path.join(dir, 'pressed.txt');
  helpers.push(spawn(dialogs, ['desktop', `harness-test-${process.pid}`, `"${exe}" serve ${run.pipe} ${run.host} "${file}"`, record], { stdio: 'ignore', windowsHide: true, env: { ...process.env, HARNESS_DATA_DIR: dir, HARNESS_TEST_ADMIN_LOST_MS: '300' } }));
  expect(await link.ready(15_000)).toBe(true);
  type Row = { id: string | null; title: string; text: string; buttons: string[]; held: string | null };
  let rows: Row[] = [];
  await vi.waitFor(async () => {
    const answer = await link.ask({ op: 'prompts' });
    rows = (answer.prompts as Row[]).sort((a, b) => compareTextLoose(a.title, b.title));
    expect(rows).toHaveLength(4);
  }, 20_000);
  expect(rows.map(({ title, text, buttons, held }) => ({ title, text, buttons, held }))).toEqual([
    { title: 'Demo account', text: '', buttons: [], held: 'it asks for a password' },
    { title: 'Demo Setup', text: 'Install the demo?', buttons: ['Next >'], held: null },
    { title: 'Demo shop', text: '', buttons: [], held: 'it can be a payment' },
    { title: 'Replace the file', text: 'The file C:\\work\\demo\\notes.txt is in use.', buttons: ['Abort', 'Retry', 'Ignore'], held: null },
  ]);
  const press = (title: string, button: string): Promise<HelperAnswer> => link.ask({ op: 'press', prompt: rows.find((row) => row.title === title)?.id ?? 'w0-0', button });
  expect(await press('Demo account', 'Go on')).toMatchObject({ error: expect.stringContaining('No window has the ID') });
  expect(await press('Replace the file', 'Delete')).toMatchObject({ error: expect.stringContaining('Its buttons: Abort, Retry, Ignore') });
  expect(await press('Replace the file', 'retry')).toMatchObject({ pressed: 'Retry', closed: true });
  expect(await press('Demo Setup', 'Next >')).toMatchObject({ pressed: 'Next >', closed: true });
  expect(fs.readFileSync(record, 'utf8')).toBe('box Retry\nform Demo Setup Next >\n');
  link.close();
});

test('with the mode off, each tool says that only the user can turn it on', async () => {
  const { mode } = open();
  const tools = adminTools({ run: mode.run, ask: mode.ask, folderOf: () => dir, away: async () => null }, 'demo');
  const call = async (name: string, input: object): Promise<string> => {
    const answer = await tools.find((item) => item.name === name)?.handler(input as never, {});
    return answer?.content[0]?.type === 'text' ? answer.content[0].text : '';
  };
  expect(await call('run_as_admin', { command: 'whoami', reason: 'A test' })).toBe(offText);
  expect(await call('screen_prompts', {})).toBe(offText);
  expect(await call('press_prompt', { id: 'w1-1', button: 'OK' })).toBe(offText);
});

test('a window that is not for the agent shows with the reason and with no ID and no button', () => {
  const text = promptsText({ prompts: [{ id: null, program: 'demo', title: 'Sign in', text: '', buttons: [], held: 'it asks for a password' }, { id: 'w1-2', program: 'setup', title: 'Setup', text: 'Ready', buttons: ['Install', 'Cancel'], held: null }] });
  expect(text).toContain('No ID  demo: "Sign in"\n  You cannot press this window, because it asks for a password.');
  expect(text).toContain('ID w1-2  setup: "Setup"\n  Text: Ready\n  Buttons: Install | Cancel');
});
