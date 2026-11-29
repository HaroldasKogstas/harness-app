import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { compileHelper } from '@harness/protocol/builds';
import type { Origin } from '@harness/protocol/sessions';
import { createHarnessEvents, type CoreHarnessEvents } from '../harness-events.ts';
import { readProcesses, type Command } from './processes.ts';
import { openRegistry, type CoreRegistry } from './registry.ts';

const repo = path.join(import.meta.dirname, '..', '..', '..');
const fakeEngine = path.join(repo, 'tools', 'fake-engine.ts');
const id = (n: number): string => `5e55a0f1-0000-4000-8000-${String(n).padStart(12, '0')}`;
const sleeperScript = 'setTimeout(() => {}, 600000)';

let helperDir: string;
let helper: Command;
let riderCopy: string;
let tmp: string;
let claudeFolder: string;
let sessionsDir: string;
let events: CoreHarnessEvents;
let origins: { known: Map<string, Origin>; records: Array<[string, Origin]>; originKnown(sessionId: string): boolean; recordOrigin(sessionId: string, origin: Origin): void };
const running: CoreRegistry[] = [];
const children: ChildProcess[] = [];

beforeAll(() => {
  helperDir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-registry-helper-'));
  helper = { command: path.join(helperDir, 'processes.exe'), args: [] };
  compileHelper(path.join(import.meta.dirname, 'processes.cs'), helper.command);
  riderCopy = path.join(helperDir, 'rider64.exe');
  fs.copyFileSync(process.execPath, riderCopy);
});

afterAll(() => {
  fs.rmSync(helperDir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-registry-'));
  claudeFolder = path.join(tmp, 'claude');
  sessionsDir = path.join(claudeFolder, 'sessions');
  fs.mkdirSync(sessionsDir, { recursive: true });
  events = createHarnessEvents();
  const known = new Map<string, Origin>();
  const records: Array<[string, Origin]> = [];
  origins = {
    known,
    records,
    originKnown: (sessionId) => known.has(sessionId),
    recordOrigin(sessionId, origin) {
      records.push([sessionId, origin]);
      if (!known.has(sessionId)) known.set(sessionId, origin);
    },
  };
});

afterEach(async () => {
  for (const registry of running.splice(0)) await registry.close();
  for (const child of children.splice(0)) child.kill();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

async function start({
  checkMs = 3_600_000,
  sessionHostPid = 1,
  claude = { command: process.execPath, args: [fakeEngine] },
}: { checkMs?: number; sessionHostPid?: number; claude?: Command } = {}): Promise<CoreRegistry> {
  const registry = openRegistry({ claudeFolder, helper, claude, sessionHostPid, origins, events, checkMs });
  running.push(registry);
  await registry.ready;
  return registry;
}

async function startOf(pid: number): Promise<string> {
  const start = (await readProcesses(helper)).get(pid)?.start;
  if (start === undefined || start === null) throw new Error(`No start time for process ${pid}.`);
  return start;
}

async function liveSleeper(): Promise<{ pid: number; procStart: string }> {
  const child = spawn(process.execPath, ['-e', sleeperScript], { stdio: 'ignore', windowsHide: true });
  children.push(child);
  const pid = child.pid ?? 0;
  return { pid, procStart: await startOf(pid) };
}

async function sleeperUnder(parentExe: string): Promise<{ pid: number; procStart: string }> {
  const script = `const c = require('node:child_process').spawn(process.argv[1], ['-e', ${JSON.stringify(sleeperScript)}], { stdio: 'ignore', windowsHide: true }); process.stdout.write(String(c.pid)); ${sleeperScript};`;
  const parent = spawn(parentExe, ['-e', script, process.execPath], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  children.push(parent);
  const pid = await new Promise<number>((resolve) => parent.stdout?.once('data', (data: Buffer) => resolve(Number(String(data).trim()))));
  return { pid, procStart: await startOf(pid) };
}

async function endedProcess(): Promise<{ pid: number; procStart: string }> {
  const child = spawn(process.execPath, ['-e', sleeperScript], { stdio: 'ignore', windowsHide: true });
  const pid = child.pid ?? 0;
  const procStart = await startOf(pid);
  child.kill();
  await once(child, 'exit');
  return { pid, procStart };
}

const registryFile = (pid: number): string => path.join(sessionsDir, `${pid}.json`);

function writeRecord(pid: number, fields: Record<string, unknown>): void {
  fs.writeFileSync(registryFile(pid), JSON.stringify(fields));
}

function fakeAgents(rows: ReadonlyArray<Record<string, unknown>>): void {
  fs.writeFileSync(path.join(claudeFolder, 'fake-agents.json'), JSON.stringify(rows, null, 2));
}

const agentsRow = (pid: number, sessionId: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  pid,
  cwd: 'C:\\work\\demo',
  kind: 'interactive',
  startedAt: 1793488870338,
  sessionId,
  name: 'demo',
  status: 'idle',
  ...extra,
});

const record = (pid: number, procStart: string, sessionId: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  pid,
  sessionId,
  cwd: 'C:\\work\\demo',
  startedAt: 1793488870338,
  procStart,
  version: '2.1.316',
  kind: 'interactive',
  entrypoint: 'cli',
  name: 'demo',
  status: 'idle',
  updatedAt: 1793534564151,
  statusUpdatedAt: 1793534564151,
  ...extra,
});

test('a registry file of a live process counts with its Session, process kind, entrypoint, status, and wait, and the reader skips unknown fields', async () => {
  const live = await liveSleeper();
  writeRecord(live.pid, record(live.pid, live.procStart, id(1), { status: 'waiting', waitingFor: 'permission prompt', peerProtocol: 1, peerFeatures: { inbox: true }, pidDomain: 'local' }));

  const registry = await start();

  expect(registry.processes()).toEqual([
    {
      pid: live.pid,
      procStart: live.procStart,
      sessionId: id(1),
      kind: 'interactive',
      entrypoint: 'cli',
      status: 'waiting',
      waitingFor: 'permission prompt',
      statusUpdatedAt: 1793534564151,
    },
  ]);
});

test('a file counts only when its PID lives with the same start time, so a stale file and a file whose PID another process has now do not count', async () => {
  const stale = await endedProcess();
  const live = await liveSleeper();
  writeRecord(stale.pid, record(stale.pid, stale.procStart, id(1)));
  writeRecord(live.pid, record(live.pid, String(BigInt(live.procStart) - 1n), id(2)));

  const registry = await start();

  expect(registry.processes()).toEqual([]);
});

test('each field is optional: a file with only a Session ID and a start time counts, a value outside the spec counts as no value, and a file with no Session ID or start time does not count', async () => {
  const [bare, odd, noSession, noStart] = await Promise.all([liveSleeper(), liveSleeper(), liveSleeper(), liveSleeper()]);
  writeRecord(bare.pid, { sessionId: id(1), procStart: bare.procStart });
  writeRecord(odd.pid, record(odd.pid, odd.procStart, id(2), { status: 'compacting', waitingFor: 'a new wait', kind: 7, statusUpdatedAt: 'soon' }));
  writeRecord(noSession.pid, record(noSession.pid, noSession.procStart, id(3), { sessionId: undefined }));
  writeRecord(noStart.pid, record(noStart.pid, noStart.procStart, id(4), { procStart: Number(noStart.procStart) }));

  const registry = await start();

  const empty = { kind: null, entrypoint: null, status: null, waitingFor: null, statusUpdatedAt: null };
  expect(registry.processes()).toEqual(
    [
      { ...empty, pid: bare.pid, procStart: bare.procStart, sessionId: id(1) },
      { ...empty, pid: odd.pid, procStart: odd.procStart, sessionId: id(2), entrypoint: 'cli' },
    ].sort((a, b) => a.pid - b.pid),
  );
});

test('a change reaches the registry at once through the folder watcher: a new file, a new status, and a file that goes', async () => {
  const registry = await start();
  const heard: Array<Array<string | null>> = [];
  registry.subscribe((processes) => heard.push(processes.map((process) => process.status)));
  const live = await liveSleeper();

  writeRecord(live.pid, record(live.pid, live.procStart, id(1), { status: 'busy' }));
  await vi.waitFor(() => expect(registry.processes().map((process) => process.status)).toEqual(['busy']));
  writeRecord(live.pid, record(live.pid, live.procStart, id(1), { status: 'idle' }));
  await vi.waitFor(() => expect(registry.processes().map((process) => process.status)).toEqual(['idle']));
  fs.rmSync(registryFile(live.pid));
  await vi.waitFor(() => expect(registry.processes()).toEqual([]));

  expect(heard).toEqual([['busy'], ['idle'], []]);
});

test('when a registry file does not parse, the engine server runs claude agents --json, uses its values, and emits the format notice', async () => {
  const live = await liveSleeper();
  fakeAgents([agentsRow(live.pid, id(1), { status: 'waiting', waitingFor: 'input needed' })]);
  fs.writeFileSync(registryFile(live.pid), `{"pid":${live.pid},"sessionId":`);

  const registry = await start();

  await vi.waitFor(() =>
    expect(registry.processes()).toEqual([
      { pid: live.pid, procStart: null, sessionId: id(1), kind: 'interactive', entrypoint: null, status: 'waiting', waitingFor: 'input needed', statusUpdatedAt: null },
    ]),
  );
  expect(events.list()).toEqual([expect.objectContaining({ kind: 'format-changed', format: 'registry' })]);
});

test('the reader tries a torn read again, so a file that Claude Code writes at that moment is no format change', async () => {
  const live = await liveSleeper();
  fakeAgents([agentsRow(live.pid, id(1), { status: 'busy' })]);
  const registry = await start();
  const json = JSON.stringify(record(live.pid, live.procStart, id(1), { status: 'idle' }));

  fs.writeFileSync(registryFile(live.pid), json.slice(0, 40));
  await new Promise((resolve) => setTimeout(resolve, 150));
  fs.writeFileSync(registryFile(live.pid), json);

  await vi.waitFor(() => expect(registry.processes().map((process) => process.status)).toEqual(['idle']));
  await new Promise((resolve) => setTimeout(resolve, 1000));
  expect(registry.processes().map((process) => process.status)).toEqual(['idle']);
  expect(events.list()).toEqual([]);
});

test('the reader never reads a key file, also when it changes', async () => {
  const [live, other] = await Promise.all([liveSleeper(), liveSleeper()]);
  const keyFile = path.join(sessionsDir, `${other.pid}.${'0f'.repeat(32)}.key`);
  const reads = vi.spyOn(fsp, 'readFile');
  writeRecord(live.pid, record(live.pid, live.procStart, id(1)));
  fs.writeFileSync(keyFile, JSON.stringify(record(other.pid, other.procStart, id(2))));

  const registry = await start();
  fs.appendFileSync(keyFile, ' ');
  writeRecord(live.pid, record(live.pid, live.procStart, id(1), { status: 'busy' }));
  await vi.waitFor(() => expect(registry.processes().map((process) => [process.sessionId, process.status])).toEqual([[id(1), 'busy']]));

  expect(reads.mock.calls.map(([file]) => String(file)).filter((file) => file.endsWith('.key'))).toEqual([]);
  expect(reads.mock.calls.length).toBeGreaterThan(0);
  reads.mockRestore();
});

const agentsCalls = (): Array<{ args: string[]; claudeFolder: string; leaked: string[] }> => {
  const file = path.join(claudeFolder, 'fake-agents-calls.jsonl');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter((line) => line !== '').map((line) => JSON.parse(line)) : [];
};

test('once a minute the engine server runs claude agents --json as a cross-check, and when the two disagree it uses the values of claude agents --json and emits the format notice one time', async () => {
  const live = await liveSleeper();
  writeRecord(live.pid, record(live.pid, live.procStart, id(1), { status: 'idle' }));
  fakeAgents([agentsRow(live.pid, id(1), { status: 'waiting', waitingFor: 'permission prompt' })]);

  const registry = await start({ checkMs: 300 });
  expect(registry.processes().map((process) => [process.status, process.waitingFor])).toEqual([['idle', null]]);

  await vi.waitFor(() => expect(registry.processes().map((process) => [process.status, process.waitingFor])).toEqual([['waiting', 'permission prompt']]), { timeout: 5000 });
  await vi.waitFor(() => expect(agentsCalls().length).toBeGreaterThanOrEqual(3), { timeout: 5000 });
  expect(events.list()).toEqual([
    {
      kind: 'format-changed',
      format: 'registry',
      detail: `For process ${live.pid}, claude agents --json gives status waiting, and the registry file gives idle. The Harness uses the values of claude agents --json.`,
      at: expect.any(Number),
    },
  ]);
});

test('when claude agents --json agrees, the values of the registry files stay and no notice comes, and its busy agrees with a shell status', async () => {
  const live = await liveSleeper();
  writeRecord(live.pid, record(live.pid, live.procStart, id(1), { status: 'shell' }));
  fakeAgents([agentsRow(live.pid, id(1), { status: 'busy' })]);

  const registry = await start({ checkMs: 200 });

  await vi.waitFor(() => expect(agentsCalls().length).toBeGreaterThanOrEqual(2), { timeout: 5000 });
  expect(registry.processes().map((process) => process.status)).toEqual(['shell']);
  expect(events.list()).toEqual([]);
});

test('claude agents --json runs with the Engine claude.exe in the clean environment, with CLAUDE_CONFIG_DIR set to the Claude folder', async () => {
  vi.stubEnv('CLAUDECODE', '1');
  vi.stubEnv('CLAUDE_CODE_ENTRYPOINT', 'claude-desktop');
  vi.stubEnv('ANTHROPIC_API_KEY', 'not-a-key');

  await start({ checkMs: 200 });

  await vi.waitFor(() => expect(agentsCalls().length).toBeGreaterThanOrEqual(1), { timeout: 5000 });
  expect(agentsCalls()[0]).toEqual({ args: ['agents', '--json'], claudeFolder, leaked: [] });
  vi.unstubAllEnvs();
});

test('the reader tolerates the registry files that the start-up of claude agents --json deletes', async () => {
  const [stale, live] = await Promise.all([endedProcess(), liveSleeper()]);
  writeRecord(stale.pid, record(stale.pid, stale.procStart, id(1)));
  writeRecord(live.pid, record(live.pid, live.procStart, id(2)));
  fakeAgents([agentsRow(live.pid, id(2))]);

  const registry = await start({ checkMs: 200 });

  await vi.waitFor(() => expect(fs.existsSync(registryFile(stale.pid))).toBe(false), { timeout: 5000 });
  await vi.waitFor(() => expect(agentsCalls().length).toBeGreaterThanOrEqual(2), { timeout: 5000 });
  expect(registry.processes().map((process) => process.sessionId)).toEqual([id(2)]);
  expect(events.list()).toEqual([]);
});

test('when the registry file of a CLI Session that the side store does not know shows up, the engine server walks its parent processes: rider64.exe gives Rider, the Session host gives Harness, and the side store gets that Origin one time', async () => {
  const [rider, app, known] = await Promise.all([sleeperUnder(riderCopy), sleeperUnder(riderCopy), sleeperUnder(riderCopy)]);
  const harness = await liveSleeper();
  origins.known.set(id(4), 'cli');
  const registry = await start({ sessionHostPid: process.pid });

  writeRecord(rider.pid, record(rider.pid, rider.procStart, id(1)));
  writeRecord(harness.pid, record(harness.pid, harness.procStart, id(2)));
  writeRecord(app.pid, record(app.pid, app.procStart, id(3), { entrypoint: 'claude-desktop' }));
  writeRecord(known.pid, record(known.pid, known.procStart, id(4)));
  await vi.waitFor(() => expect(registry.processes()).toHaveLength(4), { timeout: 10_000 });
  writeRecord(rider.pid, record(rider.pid, rider.procStart, id(1), { status: 'busy' }));
  await vi.waitFor(() => expect(registry.processes().find((process) => process.pid === rider.pid)?.status).toBe('busy'), { timeout: 10_000 });

  expect([...origins.records].sort()).toEqual([
    [id(1), 'rider'],
    [id(2), 'harness'],
  ]);
});

test('once a minute the engine server checks each process again, also when claude agents --json fails, so a process that ended with no clean exit stops to count', async () => {
  const live = await liveSleeper();
  const child = children.at(-1);
  writeRecord(live.pid, record(live.pid, live.procStart, id(1)));

  const registry = await start({ checkMs: 200, claude: { command: path.join(tmp, 'no-claude.exe'), args: [] } });
  expect(registry.processes().map((process) => process.sessionId)).toEqual([id(1)]);
  child?.kill();

  await vi.waitFor(() => expect(registry.processes()).toEqual([]), { timeout: 5000 });
  expect(fs.existsSync(registryFile(live.pid))).toBe(true);
});

test('a sessions folder that comes after the start is watched from the next check on', async () => {
  fs.rmSync(sessionsDir, { recursive: true });
  const registry = await start({ checkMs: 200 });
  const live = await liveSleeper();

  fs.mkdirSync(sessionsDir);
  writeRecord(live.pid, record(live.pid, live.procStart, id(1), { status: 'busy' }));
  await vi.waitFor(() => expect(registry.processes().map((process) => process.status)).toEqual(['busy']), { timeout: 5000 });
  writeRecord(live.pid, record(live.pid, live.procStart, id(1), { status: 'idle' }));

  await vi.waitFor(() => expect(registry.processes().map((process) => process.status)).toEqual(['idle']), { timeout: 5000 });
});

test('a process that claude agents --json lists with no registry file is a format change, so a registry that moves keeps its live facts', async () => {
  const live = await liveSleeper();
  fakeAgents([agentsRow(live.pid, id(1), { status: 'busy' })]);

  const registry = await start({ checkMs: 200 });

  await vi.waitFor(() => expect(registry.processes().map((process) => [process.pid, process.sessionId, process.status])).toEqual([[live.pid, id(1), 'busy']]), { timeout: 5000 });
  expect(events.list()).toEqual([expect.objectContaining({ detail: expect.stringContaining(`claude agents --json lists process ${live.pid}`) })]);
});

test('in the fallback, a registry change runs no claude agents --json, which runs only for a file that does not parse and at the minute check', async () => {
  const live = await liveSleeper();
  const other = await liveSleeper();
  writeRecord(live.pid, record(live.pid, live.procStart, id(1), { status: 'idle' }));
  fakeAgents([agentsRow(live.pid, id(1), { status: 'busy' })]);
  fs.writeFileSync(registryFile(other.pid), `{"pid":${other.pid},"sessionId":`);
  const registry = await start();
  await vi.waitFor(() => expect(events.list()).toHaveLength(1));
  const calls = agentsCalls().length;

  for (const status of ['busy', 'idle', 'busy']) {
    writeRecord(live.pid, record(live.pid, live.procStart, id(1), { status }));
    await new Promise((resolve) => setTimeout(resolve, 150));
  }

  expect(registry.processes().map((process) => process.status)).toEqual(['busy']);
  expect(agentsCalls().length).toBe(calls);
});

test('in the fallback, a registry file that changes after the cross-check comes before the older row of claude agents --json, and a file that goes takes its process with it', async () => {
  const live = await liveSleeper();
  const other = await liveSleeper();
  writeRecord(live.pid, record(live.pid, live.procStart, id(1), { status: 'idle' }));
  fakeAgents([agentsRow(live.pid, id(1), { status: 'waiting', waitingFor: 'permission prompt' })]);
  fs.writeFileSync(registryFile(other.pid), `{"pid":${other.pid},"sessionId":`);
  const registry = await start();
  await vi.waitFor(() => expect(registry.processes().map((process) => [process.status, process.waitingFor])).toEqual([['waiting', 'permission prompt']]));

  writeRecord(live.pid, record(live.pid, live.procStart, id(1), { status: 'busy' }));
  await vi.waitFor(() => expect(registry.processes().map((process) => [process.status, process.waitingFor])).toEqual([['busy', null]]));
  fs.rmSync(registryFile(live.pid));

  await vi.waitFor(() => expect(registry.processes()).toEqual([]));
});

test('a process that claude agents --json lists with no registry file is no format change at its first check', async () => {
  const live = await liveSleeper();
  const other = await liveSleeper();
  fakeAgents([agentsRow(live.pid, id(1), { status: 'busy' })]);
  fs.writeFileSync(registryFile(other.pid), `{"pid":${other.pid},"sessionId":`);

  await start();

  await vi.waitFor(() => expect(agentsCalls().length).toBeGreaterThanOrEqual(1));
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(events.list().filter((event) => 'detail' in event && event.detail.includes(`lists process ${live.pid}`))).toEqual([]);
});
