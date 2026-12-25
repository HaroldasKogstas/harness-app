import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { adminHelperReferences, compileHelper } from '@harness/protocol/builds';
import { createAwayJobs } from './admin-away.ts';
import { openAdminLink } from './admin-link.ts';
import { openAdminMode, type AdminMode, type AdminOptions, type AdminRun } from './admin.ts';

let data: string;
let dir: string;
let node: string;
let exe: string;
const children: ChildProcess[] = [];
const closers: Array<() => void> = [];

const hostCode = `require('node:child_process').spawn(process.execPath, [process.env.TEST_SERVER], { stdio: 'inherit', windowsHide: true });\nsetInterval(() => {}, 1000);\n`;

const serverCode = `
void (async () => {
  const { openAdminLink } = await import(process.env.TEST_LINK);
  const link = await openAdminLink({ pipe: process.env.TEST_PIPE, key: process.env.TEST_KEY, onChange: () => {} });
  const up = await link.ready(Number(process.env.TEST_WAIT));
  const answer = up ? await link.ask({ op: 'run', session: 'demo', shell: 'cmd', command: 'echo again', cwd: process.env.TEST_FOLDER, seconds: 30 }) : null;
  process.stdout.write(JSON.stringify({ up, out: answer?.out ?? null }) + '\\n');
})();
`;

beforeAll(() => {
  data = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-handover-')));
  node = path.join(data, 'runtime', 'node-26', 'node.exe');
  exe = path.join(data, 'builds', '1', 'server', 'admin-helper.exe');
  for (const folder of [path.dirname(node), path.dirname(exe), path.join(data, 'builds', '2', 'host'), path.join(data, 'builds', '2', 'server'), path.join(data, 'other')]) fs.mkdirSync(folder, { recursive: true });
  fs.copyFileSync(process.execPath, node);
  fs.writeFileSync(path.join(data, 'builds', '2', 'host', 'main.js'), hostCode);
  fs.writeFileSync(path.join(data, 'other', 'main.js'), hostCode);
  fs.writeFileSync(path.join(data, 'builds', '2', 'server', 'main.js'), serverCode);
  compileHelper(path.join(import.meta.dirname, 'admin-helper.cs'), exe, adminHelperReferences, 'winexe');
}, 60_000);

afterAll(async () => {
  await fs.promises.rm(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(data, 'state-'));
});

afterEach(async () => {
  for (const close of closers.splice(0)) close();
  for (const child of children.splice(0)) {
    child.kill();
    await ended(child);
  }
});

const ended = async (child: ChildProcess): Promise<number | null> => {
  if (child.exitCode === null && child.signalCode === null) await once(child, 'exit');
  return child.exitCode;
};

function serve(run: Pick<AdminRun, 'pipe' | 'host'>, file: string, waits = 20_000): ChildProcess {
  const child = spawn(exe, ['serve', run.pipe, String(run.host), file], { stdio: 'ignore', windowsHide: true, env: { ...process.env, HARNESS_DATA_DIR: data, HARNESS_TEST_ADMIN_LOST_MS: String(waits), HARNESS_TEST_ADMIN_HANDOVER_MS: String(waits) } });
  children.push(child);
  return child;
}

const oldKey = 'a'.repeat(64);
const newKey = 'b'.repeat(64);

async function leftHelper(told: boolean, waits?: number): Promise<{ helper: ChildProcess; pipe: string }> {
  const pipe = `harness-admin-test-${process.pid}-${Math.random().toString(16).slice(2)}`;
  const file = path.join(dir, 'admin.json');
  fs.writeFileSync(file, JSON.stringify({ key: oldKey }));
  const link = await openAdminLink({ pipe, key: oldKey, onChange: () => {} });
  const helper = serve({ pipe, host: process.ppid }, file, waits);
  expect(await link.ready(15_000)).toBe(true);
  expect(link.hands()).toBe(true);
  if (told) expect(await link.ask({ op: 'handover', key: newKey })).toMatchObject({ ok: true });
  link.close(false);
  return { helper, pipe };
}

async function newHost(pipe: string, options: { key?: string; host?: string; node?: string } = {}): Promise<{ up: boolean; out: string | null }> {
  const env = { ...process.env, TEST_SERVER: path.join(data, 'builds', '2', 'server', 'main.js'), TEST_LINK: pathToFileURL(path.join(import.meta.dirname, 'admin-link.ts')).href, TEST_PIPE: pipe, TEST_KEY: options.key ?? newKey, TEST_WAIT: '4000', TEST_FOLDER: dir };
  const host = spawn(options.node ?? node, [options.host ?? path.join(data, 'builds', '2', 'host', 'main.js')], { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true, env });
  children.push(host);
  let text = '';
  host.stdout?.on('data', (chunk) => (text += String(chunk)));
  await vi.waitFor(() => expect(text).toContain('\n'), 20_000);
  return JSON.parse(text) as { up: boolean; out: string | null };
}

test('after the message of a restart, the helper goes on with the Session host of a build of this data folder and the new key, and it ends with that host', async () => {
  const { helper, pipe } = await leftHelper(true);
  expect(await newHost(pipe)).toEqual({ up: true, out: 'again\r\n' });
  expect(helper.exitCode).toBeNull();
  children.at(-1)?.kill();
  expect(await ended(helper)).toBe(0);
}, 60_000);

test('the helper takes no other Session host: not with the old key, not with foreign code or a foreign Node, and not with no message of a restart', async () => {
  const { helper, pipe } = await leftHelper(true);
  expect(await newHost(pipe, { key: oldKey })).toEqual({ up: false, out: null });
  children.pop()?.kill();
  expect(await newHost(pipe, { host: path.join(data, 'other', 'main.js') })).toEqual({ up: false, out: null });
  children.pop()?.kill();
  expect(await newHost(pipe, { node: process.execPath })).toEqual({ up: false, out: null });
  children.pop()?.kill();
  expect(helper.exitCode).toBeNull();
  const quiet = await leftHelper(false);
  expect(await newHost(quiet.pipe, { key: oldKey })).toEqual({ up: false, out: null });
}, 90_000);

test('the helper ends when no Harness comes back in time, and when its key file is gone', async () => {
  const late = await leftHelper(true, 1500);
  expect(await ended(late.helper)).toBe(6);
  expect(await newHost(late.pipe)).toEqual({ up: false, out: null });
  const { helper } = await leftHelper(true);
  fs.rmSync(path.join(dir, 'admin.json'));
  expect(await ended(helper)).toBe(6);
}, 60_000);

function open(host: number, extra: Partial<AdminOptions> = {}) {
  const db = new DatabaseSync(path.join(dir, 'side-store.db'));
  db.exec('CREATE TABLE IF NOT EXISTS admin_mode (session_id TEXT PRIMARY KEY, set_at INTEGER NOT NULL, run TEXT NOT NULL)');
  const told: string[] = [];
  const starts: AdminRun[] = [];
  const mode = openAdminMode({
    db,
    dataDir: dir,
    logsDir: path.join(dir, 'logs'),
    host,
    build: 1,
    start: async (run, file) => {
      starts.push(run);
      serve({ pipe: run.pipe, host: process.ppid }, file);
      return { ok: true };
    },
    needsRights: false,
    notice: () => {},
    tell: (sessionId, text) => (told.push(`${sessionId}: ${text}`), true),
    ...extra,
  });
  const close = (): void => {
    mode.close();
    db.close();
  };
  closers.push(close);
  return { mode, told, starts, close: () => (closers.splice(closers.indexOf(close), 1), close()) };
}

const stateOf = (mode: AdminMode, id: string): string | undefined => mode.views()[id]?.state;

const record = (): { key: string; host: number; build?: number; left?: number } => JSON.parse(fs.readFileSync(path.join(dir, 'admin.json'), 'utf8'));

const slow = (word: string) => ({ command: `Start-Sleep 2\n'${word}' | Add-Content '${path.join(dir, `ran-${word}.txt`)}'\n'${word}'`, shell: 'powershell' as const, cwd: dir, seconds: 60, reason: 'A test' });

test('after a Full restart the Sessions and the forms have their rights again with a new key, and a command that ran gives its result one time', async () => {
  const first = open(101);
  first.mode.set('demo', true);
  first.mode.set('other', true);
  first.mode.set('tab:t1', true);
  await vi.waitFor(() => expect(stateOf(first.mode, 'demo')).toBe('on'), 15_000);
  const { key } = record();
  first.mode.run('demo', slow('one')).catch(() => undefined);
  first.mode.run('other', slow('two')).catch(() => undefined);
  await vi.waitFor(() => expect(first.mode.views().other?.last).toEqual({ command: 'Start-Sleep 2', at: expect.any(Number), ended: null }));
  await first.mode.handOver();
  expect(record()).toMatchObject({ host: 101, build: 1, left: expect.any(Number) });
  expect(record().key).not.toBe(key);
  first.close();

  const next = open(202);
  const again = next.mode.run('demo', slow('one'));
  expect(['demo', 'other', 'tab:t1'].map((id) => stateOf(next.mode, id))).toEqual(['on', 'on', 'on']);
  expect(record()).toMatchObject({ host: 202, build: 1 });
  expect(record().left).toBeUndefined();
  await vi.waitFor(() => expect(next.mode.views().demo?.last?.ended).toBeNull(), 15_000);
  expect(await again).toMatchObject({ code: 0, out: 'one\r\n', before: true });
  await vi.waitFor(() => expect(next.told).toEqual([expect.stringMatching(/^other: \[Harness\] The Harness restarted while your command with administrator rights ran\.[^]*Exit code 0[^]*two$/)]), 15_000);
  expect(await next.mode.run('other', slow('two'))).toMatchObject({ code: 0, before: true });
  for (const word of ['one', 'two']) expect(fs.readFileSync(path.join(dir, `ran-${word}.txt`), 'utf8')).toBe(`${word}\r\n`);
  expect(next.starts).toEqual([]);
  next.mode.offAll();
  expect(await ended(children[0]!)).toBe(0);
}, 60_000);

test('a Harness that comes back after the 10 minutes shows ended, and one click turns each of these Sessions on with one question', async () => {
  let clock = Date.now();
  const first = open(101, { now: () => clock });
  first.mode.set('demo', true);
  first.mode.set('other', true);
  await vi.waitFor(() => expect(stateOf(first.mode, 'other')).toBe('on'), 15_000);
  await first.mode.handOver();
  first.close();
  clock += 11 * 60_000;
  const next = open(202, { now: () => clock });
  expect([stateOf(next.mode, 'demo'), stateOf(next.mode, 'other')]).toEqual(['ended', 'ended']);
  expect(await ended(children[0]!)).toBe(6);
  next.mode.again();
  expect([stateOf(next.mode, 'demo'), stateOf(next.mode, 'other')]).toEqual(['asking', 'asking']);
  await vi.waitFor(() => expect([stateOf(next.mode, 'demo'), stateOf(next.mode, 'other')]).toEqual(['on', 'on']), 15_000);
  expect(next.starts).toHaveLength(1);
}, 60_000);

test('an agent of another PC gets the result of its command by the ID, also when the Harness here restarted in between, and no other PC gets it', async () => {
  const jobs = createAwayJobs(async () => 'no new run', async (id) => (id === 'job' ? { device: 'desk-pc', seconds: 60, result: Promise.resolve({ code: 0, ms: 5, out: 'done' }), stop: () => {} } : null));
  expect(await jobs.result('job', 'travel-laptop')).toMatchObject({ state: 'unknown' });
  expect(await jobs.result('job', 'desk-pc')).toMatchObject({ state: 'done', text: expect.stringContaining('done'), error: false });
  expect(await jobs.result('other', 'desk-pc')).toMatchObject({ state: 'unknown' });
});
