import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { ProcessFact } from '@harness/protocol/processes';
import { defaultKeepGoingPrompt } from '@harness/protocol/settings';
import { engineAncestor, openKeepGoing, sessionIdle, shutdownBlock, stoppedText, type KeepGoingOptions } from './keep-going.ts';
import { migrations } from './migrations.ts';
import { createShutdown } from './shutdown.ts';
import { openSideStore, type SideStore } from './side-store.ts';

const minute = 60_000;
const id = 'k1';

let tmp: string;
let store: SideStore;
let clock: number;
let sent: string[];
let stopped: string[];

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-keep-going-'));
  store = openSideStore(path.join(tmp, 'data'), migrations);
  clock = 1_000_000;
  sent = [];
  stopped = [];
});

afterEach(() => {
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

function open(extra: Partial<KeepGoingOptions> = {}) {
  return openKeepGoing({
    db: store.db,
    now: () => clock,
    settings: () => ({ minutes: 10, prompt: defaultKeepGoingPrompt }),
    readings: () => [],
    idle: () => true,
    blocked: () => null,
    send: (sessionId) => void sent.push(sessionId),
    onStopped: (sessionId) => void stopped.push(sessionId),
    ...extra,
  });
}

const idleState = { state: 'idle', busy: false, tasks: false, needs: null } as const;

test('the idle rule: a running Turn, a waiting card, a running background task, or a Limit wait is not idle', () => {
  expect(sessionIdle(false, idleState)).toBe(true);
  expect(sessionIdle(true, idleState)).toBe(false);
  expect(sessionIdle(false, { ...idleState, state: 'running', busy: true })).toBe(false);
  for (const kind of ['permission', 'question', 'plan'] as const) expect(sessionIdle(false, { ...idleState, state: 'needs-you', needs: { kind, detail: null } })).toBe(false);
  expect(sessionIdle(false, { ...idleState, tasks: true, busy: true })).toBe(false);
  expect(sessionIdle(false, { ...idleState, limitWait: clock + minute })).toBe(false);
  expect(sessionIdle(false, { ...idleState, state: 'needs-you', needs: { kind: 'error', detail: null } })).toBe(true);
});

test('no keep-going Prompt while the Session is not idle, and one Prompt when it is idle for the idle time', () => {
  let idle = false;
  const keep = open({ idle: () => idle });
  keep.set(id, true);
  for (let step = 0; step < 30; step++) {
    clock += minute;
    keep.tick();
  }
  expect(sent).toEqual([]);
  idle = true;
  clock += 10 * minute - 1;
  keep.tick();
  expect(sent).toEqual([]);
  clock += 1;
  keep.tick();
  expect(sent).toEqual([id]);
  clock += 5 * minute;
  keep.tick();
  expect(sent).toEqual([id]);
});

test('activity of the Session and a blocked Session start the idle time again', () => {
  let blocked: string | null = null;
  const keep = open({ blocked: () => blocked });
  keep.set(id, true);
  clock += 8 * minute;
  keep.touch(id);
  clock += 8 * minute;
  keep.tick();
  expect(sent).toEqual([]);
  blocked = 'A CLI has this Session open';
  clock += 30 * minute;
  keep.tick();
  expect(sent).toEqual([]);
  expect(keep.views()[id]).toEqual({ next: null, limit: null, blocked: 'A CLI has this Session open' });
  blocked = null;
  clock += 9 * minute;
  keep.tick();
  expect(sent).toEqual([]);
  clock += minute;
  keep.tick();
  expect(sent).toEqual([id]);
});

test('a 5-hour or weekly limit at 95 % or more holds the Prompt until 1 minute after its reset', () => {
  const resetsAt = clock + 30 * minute;
  const keep = open({ readings: () => [{ limit: 'five_hour', name: '5-hour limit', percent: 95, resetsAt }, { limit: 'seven_day_opus', name: 'Weekly Opus limit', percent: 100, resetsAt: clock + 90 * minute }] });
  keep.set(id, true);
  clock += 10 * minute;
  keep.tick();
  expect(sent).toEqual([]);
  expect(keep.views()[id]).toEqual({ next: resetsAt + minute, limit: '5-hour limit', blocked: null });
  clock = resetsAt + minute - 1;
  keep.tick();
  expect(sent).toEqual([]);
  clock += 1;
  keep.tick();
  expect(sent).toEqual([id]);
});

test('after 3 keep-going Prompts in a row whose Turns call no tool, the switch turns off and the Inbox gets one event', () => {
  const keep = open();
  keep.set(id, true);
  const round = (tool: boolean): void => {
    clock += 10 * minute;
    keep.tick();
    if (tool) keep.edge(id, 'tools');
    keep.edge(id, 'end');
  };
  round(false);
  round(false);
  round(true);
  round(false);
  round(false);
  expect(keep.on(id)).toBe(true);
  round(false);
  expect(keep.on(id)).toBe(false);
  expect(sent).toHaveLength(6);
  expect(stopped).toEqual([id]);
  clock += 60 * minute;
  keep.tick();
  expect(sent).toHaveLength(6);
  expect(stoppedText).toBe('Keep going stopped: the Session did not continue');
});

test('the switch survives a restart of the engine server, and a Session with no Engine gets its Prompt the idle time after the start', () => {
  open().set(id, true);
  clock += 120 * minute;
  const again = open();
  expect(again.on(id)).toBe(true);
  clock += 10 * minute - 1;
  again.tick();
  expect(sent).toEqual([]);
  clock += 1;
  again.tick();
  expect(sent).toEqual([id]);
});

test('a quiet Full restart that waits for another busy Session does not hold the Prompt, and a Full restart with its bar does', () => {
  const holds: Record<string, 'turn' | null> = { busy: 'turn' };
  const engines = { ids: () => Object.keys(holds), hold: (sessionId: string) => holds[sessionId] ?? null, waiting: () => false, stop: async () => {}, subscribe: () => () => {} };
  const shutdown = createShutdown({ engines, toHost: () => {} });
  shutdown.start('restart', true);
  const keep = open({ blocked: () => shutdownBlock(shutdown) });
  keep.set(id, true);
  clock += 10 * minute;
  keep.tick();
  expect(shutdown.active()).toBe(true);
  expect(sent).toEqual([id]);

  shutdown.start('restart', false);
  clock += 30 * minute;
  keep.tick();
  expect(sent).toEqual([id]);
  expect(keep.views()[id]).toEqual({ next: null, limit: null, blocked: 'A Full restart waits' });
});

test('the command line tool finds the Session of the Engine that is an ancestor of its process', async () => {
  const fact = (pid: number, parent: number, name: string, start: string): [number, ProcessFact] => [pid, { pid, parent, name, start }];
  const table = new Map([fact(10, 1, 'node.exe', '100'), fact(20, 10, 'claude.exe', '200'), fact(30, 20, 'bash.exe', '300'), fact(40, 30, 'node.exe', '400'), fact(50, 40, 'cmd.exe', '500'), fact(60, 50, 'node.exe', '600'), fact(70, 1, 'node.exe', '700')]);
  const engines = new Map([[20, 'session-a']]);
  expect(engineAncestor(table, 60, engines)).toBe('session-a');
  expect(engineAncestor(table, 70, engines)).toBeNull();
  expect(engineAncestor(new Map([...table, fact(30, 20, 'bash.exe', '450')]), 60, engines)).toBeNull();

  const gitBash = new Map([fact(100, 1, 'node.exe', '100'), fact(110, 100, 'claude.exe', '110'), fact(120, 110, 'bash.exe', '120'), fact(140, 135, 'bash.exe', '140'), fact(150, 140, 'bash.exe', '150'), fact(160, 150, 'node.exe', '160'), fact(170, 160, 'cmd.exe', '170'), fact(180, 170, 'node.exe', '180')]);
  const gitBashEngines = new Map([[110, 'session-b']]);
  expect(engineAncestor(gitBash, 180, gitBashEngines)).toBeNull();
  expect(engineAncestor(gitBash, 180, gitBashEngines, 110)).toBe('session-b');
  expect(engineAncestor(gitBash, 180, gitBashEngines, 999)).toBeNull();
  expect(engineAncestor(table, 60, engines, 110)).toBe('session-a');

  const keep = open({ findSession: async (pid) => engineAncestor(table, pid, engines), known: (sessionId) => sessionId === 'session-a', nameOf: () => 'Fix the motor' });
  expect(await keep.request({ action: 'on', pid: 60 })).toMatchObject({ ok: true, text: expect.stringContaining('Session "Fix the motor" (session-a): Keep going is on.') });
  expect(keep.on('session-a')).toBe(true);
  expect(await keep.request({ action: 'status', pid: 70 })).toEqual({ ok: false, text: 'No Session found: the tool does not run inside an Engine of the Harness. Give --session <id>.' });
  expect(await keep.request({ action: 'off', pid: 70, session: 'session-a' })).toMatchObject({ ok: true, text: expect.stringContaining('Keep going is off.') });
  expect(keep.on('session-a')).toBe(false);
});
