import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { RegistryProcess, RegistryStatus, RegistryWait, SessionStateEvent } from '@harness/extension-api';
import type { AppFacts } from '../app-data/app-records.ts';
import { migrations } from '../migrations.ts';
import { openSideStore, type SideStore } from '../side-store.ts';
import { watchTranscripts, type TranscriptWatcher } from '../transcript/watcher.ts';
import { openSessionStates, type CoreSessionStates } from './session-states.ts';

const id = (n: number): string => `57a7e500-0000-4000-8000-${String(n).padStart(12, '0')}`;
const at = (second: number): string => new Date(Date.UTC(2026, 10, 1, 12, 0, second)).toISOString();

let tmp: string;
let store: SideStore;
let watcher: TranscriptWatcher;
let states: CoreSessionStates;
let processes: RegistryProcess[];
let registryListeners: Set<(processes: readonly RegistryProcess[]) => void>;
let appFacts: Map<string, AppFacts>;
let appListeners: Set<(sessionIds: ReadonlySet<string>) => void>;
let events: SessionStateEvent[];
let endedTurns: Map<string, number>;

beforeEach(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-states-'));
  fs.mkdirSync(path.join(tmp, 'claude', 'projects', 'C--work-demo'), { recursive: true });
  store = openSideStore(path.join(tmp, 'data'), migrations);
  watcher = watchTranscripts({ claudeFolder: path.join(tmp, 'claude'), db: store.db });
  processes = [];
  registryListeners = new Set();
  appFacts = new Map();
  appListeners = new Set();
  events = [];
  endedTurns = new Map();
  await watcher.ready;
  await openStates([]);
});

async function openStates(listed: ReadonlyArray<{ sessionId: string; file: string }>, now?: () => number): Promise<void> {
  states?.close();
  states = openSessionStates({
    now: now ?? (() => Date.parse(at(60))),
    endedAt: (sessionId) => endedTurns.get(sessionId) ?? null,
    transcripts: watcher,
    sessions: { ready: Promise.resolve(), list: () => listed },
    registry: {
      processes: () => processes,
      subscribe: (listener) => {
        registryListeners.add(listener);
        return () => registryListeners.delete(listener);
      },
    },
    appRecords: {
      facts: (sessionId) => appFacts.get(sessionId) ?? null,
      subscribe: (listener) => {
        appListeners.add(listener);
        return () => appListeners.delete(listener);
      },
    },
  });
  states.subscribe((event) => events.push(event));
  await states.ready;
}

afterEach(async () => {
  states.close();
  await watcher.close();
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
});

type Line = Record<string, unknown>;
const base = (uuid: string, parentUuid: string | null, second: number): Line => ({ uuid, parentUuid, isSidechain: false, timestamp: at(second), entrypoint: 'cli', cwd: 'C:\\work\\demo' });
const prompt = (uuid: string, parentUuid: string | null, second: number, text = 'Do the work.'): Line => ({
  ...base(uuid, parentUuid, second),
  type: 'user',
  message: { role: 'user', content: text },
  origin: { kind: 'human' },
  promptSource: 'typed',
});
const reply = (uuid: string, parentUuid: string, second: number, stop: string | null, content: unknown[] = [{ type: 'text', text: 'Done.' }]): Line => ({
  ...base(uuid, parentUuid, second),
  type: 'assistant',
  message: { id: `msg_${uuid}`, role: 'assistant', model: 'claude-opus-5-5', content, stop_reason: stop },
});
const call = (uuid: string, parentUuid: string, second: number, name: string): Line => reply(uuid, parentUuid, second, 'tool_use', [{ type: 'tool_use', id: `toolu_${uuid}`, name, input: { command: 'npm test' } }]);
const apiError = (uuid: string, parentUuid: string, second: number): Line => ({
  ...reply(uuid, parentUuid, second, 'stop_sequence', [{ type: 'text', text: 'API Error' }]),
  isApiErrorMessage: true,
  error: 'server_error',
  apiErrorStatus: 500,
});

const fileOf = (sessionId: string): string => path.join(tmp, 'claude', 'projects', 'C--work-demo', `${sessionId}.jsonl`);

function writeNow(sessionId: string, lines: readonly Line[]): void {
  fs.appendFileSync(fileOf(sessionId), lines.map((line) => `${JSON.stringify(line)}
`).join(''));
}

async function write(sessionId: string, lines: readonly Line[]): Promise<void> {
  const last = lines.at(-1)?.uuid;
  const seen = new Promise<void>((resolve) => {
    const stop = watcher.subscribe((event) => {
      if (event.type === 'lines' && event.file.sessionId === sessionId && event.lines.some((line) => line.uuid === last)) {
        stop();
        resolve();
      }
    });
  });
  fs.appendFileSync(path.join(tmp, 'claude', 'projects', 'C--work-demo', `${sessionId}.jsonl`), lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
  await seen;
}

function setProcesses(next: Array<{ sessionId: string; status: RegistryStatus; waitingFor?: RegistryWait }>): void {
  processes = next.map((item, index) => ({
    pid: 100 + index,
    procStart: '1',
    sessionId: item.sessionId,
    kind: 'interactive',
    entrypoint: 'cli',
    status: item.status,
    waitingFor: item.waitingFor ?? null,
    statusUpdatedAt: null,
  }));
  for (const listener of registryListeners) listener(processes);
}

const idle = { state: 'idle', needs: null, tasks: false, busy: false };

test('a CLI Session runs from its Prompt to its end_turn reply, and the turn end is a live event with its time', async () => {
  setProcesses([{ sessionId: id(1), status: 'busy' }]);
  await write(id(1), [prompt('p1', null, 1)]);
  await vi.waitFor(() => expect(states.state(id(1))).toMatchObject({ state: 'running', needs: null, busy: true }));

  await write(id(1), [reply('r1', 'p1', 5, 'end_turn')]);
  await vi.waitFor(() => expect(states.state(id(1))).toMatchObject({ state: 'idle', busy: true, tasks: true, turnEnd: Date.parse(at(5)) }));
  setProcesses([{ sessionId: id(1), status: 'idle' }]);

  expect(states.state(id(1))).toEqual({ ...idle, turnEnd: Date.parse(at(5)) });
  expect(events).toContainEqual({ type: 'turn-finished', sessionId: id(1), at: Date.parse(at(5)) });
  expect(states.all()[id(1)]).toEqual(states.state(id(1)));
});

test('a new Fork is idle and finishes no Turn, although its last copied reply has the time of the Fork', async () => {
  const forkedFrom = { sessionId: id(1), messageUuid: 'r1' };
  await write(id(2), [
    { ...prompt('p2', null, 1), forkedFrom },
    { ...reply('r2', 'p2', 50, 'end_turn'), forkedFrom },
  ]);
  await vi.waitFor(() => expect(states.all()[id(2)]).toEqual({ ...idle, turnEnd: null }));

  expect(events.filter((event) => event.type === 'turn-finished')).toEqual([]);
});

test.each([
  ['permission prompt', 'Bash', 'permission'],
  ['permission prompt', 'AskUserQuestion', 'question'],
  ['input needed', 'ExitPlanMode', 'plan'],
  ['sandbox request', 'Bash', 'permission'],
  ['dialog open', 'Bash', 'question'],
  ['goal proposal', 'Bash', 'plan'],
  ['permission prompt', null, 'permission'],
  ['input needed', null, 'question'],
] as const)('a %s wait with the last tool call %s is Needs you, %s, with only the kind as the detail, and it is not Busy', async (waitingFor, tool, kind) => {
  await write(id(1), [prompt('p1', null, 1), ...(tool === null ? [] : [call('c1', 'p1', 2, tool)])]);
  setProcesses([{ sessionId: id(1), status: 'busy' }]);
  await vi.waitFor(() => expect(states.state(id(1)).state).toBe('running'));

  setProcesses([{ sessionId: id(1), status: 'waiting', waitingFor }]);

  expect(states.state(id(1))).toEqual({ state: 'needs-you', needs: { kind, detail: null }, tasks: false, busy: false, turnEnd: null });
  setProcesses([{ sessionId: id(1), status: 'busy' }]);
  expect(states.state(id(1)).state).toBe('running');
});

test('an API error line ends the turn as an error, which stays until the next Prompt', async () => {
  setProcesses([{ sessionId: id(1), status: 'busy' }]);
  await write(id(1), [prompt('p1', null, 1), apiError('e1', 'p1', 3)]);
  await vi.waitFor(() => expect(states.state(id(1))).toMatchObject({ state: 'needs-you', needs: { kind: 'error', detail: null }, turnEnd: Date.parse(at(3)) }));
  setProcesses([{ sessionId: id(1), status: 'idle' }]);
  expect(states.state(id(1)).needs?.kind).toBe('error');

  await write(id(1), [prompt('p2', 'e1', 9)]);
  setProcesses([{ sessionId: id(1), status: 'busy' }]);
  await vi.waitFor(() => expect(states.state(id(1))).toMatchObject({ state: 'running', needs: null }));
});

test('an error clears when a new turn that is not a Prompt ends well, such as a turn from a message of another Session or the continue after a limit reset', async () => {
  const meta = (uuid: string, parentUuid: string, second: number, text: string): Line => ({ ...base(uuid, parentUuid, second), type: 'user', isMeta: true, message: { role: 'user', content: text } });
  await write(id(1), [prompt('p1', null, 1), apiError('e1', 'p1', 3), meta('x1', 'e1', 9, 'Another Claude session sent a message: <cross-session-message from="x">Go on.</cross-session-message>'), reply('r1', 'x1', 12, 'end_turn')]);
  await vi.waitFor(() => expect(states.state(id(1))).toMatchObject({ state: 'idle', needs: null, turnEnd: Date.parse(at(12)) }));

  await write(id(2), [prompt('q1', null, 1), apiError('f1', 'q1', 3), meta('m1', 'f1', 20, 'Your claude.ai usage limit has reset. Continue the task.'), reply('s1', 'm1', 24, 'end_turn')]);
  await vi.waitFor(() => expect(states.state(id(2))).toMatchObject({ state: 'idle', needs: null, turnEnd: Date.parse(at(24)) }));
});

test('a Session that moves to another project folder keeps its state when the old transcript goes away', async () => {
  await write(id(1), [prompt('p1', null, 1), apiError('e1', 'p1', 3)]);
  await vi.waitFor(() => expect(states.state(id(1))).toMatchObject({ state: 'needs-you', needs: { kind: 'error' }, turnEnd: Date.parse(at(3)) }));
  const moved = path.join(tmp, 'claude', 'projects', 'C--work-other', `${id(1)}.jsonl`);
  const event = (type: 'lines' | 'gone', file: string): Promise<void> =>
    new Promise((resolve) => {
      const stop = watcher.subscribe((item) => {
        if (item.type === type && item.file.path === file) {
          stop();
          resolve();
        }
      });
    });
  const added = event('lines', moved);
  fs.mkdirSync(path.dirname(moved));
  fs.copyFileSync(fileOf(id(1)), moved);
  await added;
  const gone = event('gone', fileOf(id(1)));
  fs.rmSync(fileOf(id(1)));
  await gone;
  expect(states.state(id(1))).toMatchObject({ state: 'needs-you', needs: { kind: 'error' }, turnEnd: Date.parse(at(3)) });
});

test('a process that ends during a turn makes a cut-off, but an Esc marker before the end does not', async () => {
  setProcesses([
    { sessionId: id(1), status: 'busy' },
    { sessionId: id(2), status: 'busy' },
  ]);
  await write(id(1), [prompt('p1', null, 1), call('c1', 'p1', 2, 'Bash')]);
  await write(id(2), [prompt('p1', null, 1), prompt('i1', 'p1', 2, '[Request interrupted by user]')]);
  await vi.waitFor(() => expect(states.state(id(1)).state).toBe('running'));
  await vi.waitFor(() => expect(states.state(id(2)).turnEnd).toBe(Date.parse(at(2))));

  setProcesses([]);

  await vi.waitFor(() => expect(states.state(id(1))).toEqual({ state: 'needs-you', needs: { kind: 'cut-off', detail: null }, tasks: false, busy: false, turnEnd: null }));
  expect(states.state(id(2))).toEqual({ ...idle, turnEnd: Date.parse(at(2)) });
});

test('the registry going idle, and a new lastTurnEdgeAt in the app record, end a turn that has no end line', async () => {
  setProcesses([
    { sessionId: id(1), status: 'busy' },
    { sessionId: id(2), status: 'busy' },
  ]);
  await write(id(1), [prompt('p1', null, 1)]);
  await write(id(2), [prompt('p1', null, 1)]);
  await vi.waitFor(() => expect([states.state(id(1)).state, states.state(id(2)).state]).toEqual(['running', 'running']));

  setProcesses([
    { sessionId: id(1), status: 'idle' },
    { sessionId: id(2), status: 'busy' },
  ]);
  appFacts.set(id(2), { lastFocusedAt: null, lastTurnEdgeAt: Date.parse(at(30)), link: null, priorCliSessionIds: [], rewindEdges: [] });
  for (const listener of appListeners) listener(new Set([id(2)]));

  await vi.waitFor(() => expect(states.state(id(1)).state).toBe('idle'));
  await vi.waitFor(() => expect(states.state(id(2))).toMatchObject({ state: 'idle', tasks: true, busy: true, turnEnd: Date.parse(at(30)) }));
  expect(
    events
      .filter((event) => event.type === 'turn-finished')
      .map((event) => event.sessionId)
      .sort(),
  ).toEqual([id(1), id(2)]);
});

test('an API error line that the watcher has not given yet when the registry goes idle or the app record ends the turn gives one Error event and no Finished event', async () => {
  const live: Array<Record<string, unknown>> = [];
  states.subscribeEvents((event) => live.push(event));
  setProcesses([
    { sessionId: id(1), status: 'busy' },
    { sessionId: id(2), status: 'busy' },
  ]);
  await write(id(1), [prompt('p1', null, 1)]);
  await write(id(2), [prompt('p1', null, 1)]);
  await vi.waitFor(() => expect([states.state(id(1)).state, states.state(id(2)).state]).toEqual(['running', 'running']));
  live.length = 0;

  writeNow(id(1), [apiError('e1', 'p1', 3)]);
  writeNow(id(2), [apiError('e2', 'p1', 3)]);
  setProcesses([
    { sessionId: id(1), status: 'idle' },
    { sessionId: id(2), status: 'busy' },
  ]);
  appFacts.set(id(2), { lastFocusedAt: null, lastTurnEdgeAt: Date.parse(at(4)), link: null, priorCliSessionIds: [], rewindEdges: [] });
  for (const listener of appListeners) listener(new Set([id(2)]));

  await vi.waitFor(() => expect([states.state(id(1)).needs?.kind, states.state(id(2)).needs?.kind]).toEqual(['error', 'error']));
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(live.map((event) => [event.type, event.sessionId]).sort()).toEqual([
    ['error', id(1)],
    ['error', id(2)],
  ]);
});

test('a Session with no live process takes its state from the transcript only, so an open turn is a cut-off and not Running', async () => {
  await write(id(1), [prompt('p1', null, 1)]);
  setProcesses([{ sessionId: id(2), status: 'busy' }]);
  await write(id(2), [prompt('p1', null, 2)]);
  await vi.waitFor(() => expect(states.state(id(2)).state).toBe('running'));

  expect(states.state(id(1))).toEqual({ state: 'needs-you', needs: { kind: 'cut-off', detail: null }, tasks: false, busy: false, turnEnd: null });
});

test('at start, the tail of each transcript gives its state: an API error line is an error, and an open turn with no live process is a cut-off, with no turn event for old lines', async () => {
  writeNow(id(1), [prompt('p1', null, 1), apiError('e1', 'p1', 3)]);
  writeNow(id(2), [prompt('p1', null, 1), call('c1', 'p1', 2, 'Bash')]);
  writeNow(id(3), [prompt('p1', null, 1), call('c1', 'p1', 2, 'ExitPlanMode')]);
  processes = [{ pid: 300, procStart: '1', sessionId: id(3), kind: 'interactive', entrypoint: 'cli', status: 'waiting', waitingFor: 'permission prompt', statusUpdatedAt: null }];
  events = [];

  await openStates([id(1), id(2), id(3)].map((sessionId) => ({ sessionId, file: fileOf(sessionId) })));

  expect(states.state(id(1))).toMatchObject({ state: 'needs-you', needs: { kind: 'error', detail: null }, turnEnd: Date.parse(at(3)) });
  expect(states.state(id(2))).toMatchObject({ state: 'needs-you', needs: { kind: 'cut-off', detail: null } });
  expect(states.state(id(3))).toMatchObject({ state: 'needs-you', needs: { kind: 'plan', detail: null } });
  expect(events.filter((event) => event.type === 'turn-finished')).toEqual([]);
});

test('at a start after lines came while the Harness was off, the state comes from the tail of the transcript and not only from the new lines', async () => {
  await write(id(1), [prompt('p1', null, 1), reply('r1', 'p1', 5, 'end_turn')]);
  await write(id(2), [prompt('p1', null, 1)]);
  states.close();
  await watcher.close();
  writeNow(id(1), [{ type: 'custom-title', customTitle: 'Named while off', sessionId: id(1) }]);
  writeNow(id(2), [{ type: 'mode', mode: 'default', sessionId: id(2) }]);
  watcher = watchTranscripts({ claudeFolder: path.join(tmp, 'claude'), db: store.db });

  await openStates([id(1), id(2)].map((sessionId) => ({ sessionId, file: fileOf(sessionId) })));

  expect(states.state(id(1))).toEqual({ ...idle, turnEnd: Date.parse(at(5)) });
  expect(states.state(id(2))).toMatchObject({ state: 'needs-you', needs: { kind: 'cut-off', detail: null } });
});

test('an Engine that reports to its state before the tails are read keeps the turn end of its transcript, as after an engine server restart', async () => {
  writeNow(id(1), [prompt('p1', null, 1), reply('r1', 'p1', 5, 'end_turn')]);
  let listed: () => void = () => {};
  states.close();
  states = openSessionStates({
    transcripts: watcher,
    sessions: { ready: new Promise<void>((resolve) => (listed = resolve)), list: () => [{ sessionId: id(1), file: fileOf(id(1)) }] },
    registry: { processes: () => [], subscribe: () => () => {} },
  });
  states.harness(id(1)).tasks(1);
  listed();
  await states.ready;

  expect(states.state(id(1))).toMatchObject({ state: 'idle', tasks: true, turnEnd: Date.parse(at(5)) });
});

test('an Engine that reports its background tasks after an engine server restart does not hide the API error of its last turn, and the next Prompt clears the error', async () => {
  writeNow(id(1), [prompt('p1', null, 1), apiError('e1', 'p1', 3)]);
  let listed: () => void = () => {};
  states.close();
  states = openSessionStates({
    transcripts: watcher,
    sessions: { ready: new Promise<void>((resolve) => (listed = resolve)), list: () => [{ sessionId: id(1), file: fileOf(id(1)) }] },
    registry: { processes: () => [], subscribe: () => () => {} },
    now: () => Date.parse(at(60)),
  });
  states.harness(id(1)).tasks(0);
  listed();
  await states.ready;
  expect(states.state(id(1))).toMatchObject({ state: 'needs-you', needs: { kind: 'error' }, turnEnd: Date.parse(at(3)) });

  states.harness(id(1)).tasks(0);
  expect(states.state(id(1))).toMatchObject({ state: 'needs-you', needs: { kind: 'error' } });

  states.harness(id(1)).prompt();
  states.harness(id(1)).result('done', Date.parse(at(70)));
  expect(states.state(id(1))).toMatchObject({ state: 'idle', needs: null });
});

test('a Session that waits for the reset of a limit needs nobody, also when the last line of its transcript is an API error', async () => {
  writeNow(id(1), [prompt('p1', null, 1), apiError('e1', 'p1', 3)]);
  await openStates([{ sessionId: id(1), file: fileOf(id(1)) }]);

  states.harness(id(1)).limitWait(Date.parse(at(90)), '5-hour limit');

  expect(states.state(id(1))).toMatchObject({ state: 'idle', needs: null, limitWait: Date.parse(at(90)) });
});

test('a lines event for a Session with no tail that starts after the top of the file reads the tail first', async () => {
  await write(id(1), [prompt('p1', null, 1), reply('r1', 'p1', 5, 'end_turn')]);
  await openStates([]);

  writeNow(id(1), [{ type: 'custom-title', customTitle: 'Named later', sessionId: id(1) }]);

  await vi.waitFor(() => expect(states.state(id(1))).toEqual({ ...idle, turnEnd: Date.parse(at(5)) }));
});

test('at start, a lastTurnEdgeAt in the app record after the last line ends the open turn of the tail', async () => {
  const edge = { lastFocusedAt: null, lastTurnEdgeAt: Date.parse(at(30)), link: null, priorCliSessionIds: [], rewindEdges: [] };
  const result = (uuid: string, parentUuid: string, second: number): Line => ({ ...base(uuid, parentUuid, second), type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_c1', content: 'Done' }] } });
  writeNow(id(1), [prompt('p1', null, 1), call('c1', 'p1', 2, 'Bash'), result('t1', 'c1', 3)]);
  writeNow(id(2), [prompt('p1', null, 1), call('c1', 'p1', 2, 'Bash'), result('t1', 'c1', 3)]);
  appFacts.set(id(1), edge);
  appFacts.set(id(2), edge);
  processes = [{ pid: 300, procStart: '1', sessionId: id(2), kind: 'interactive', entrypoint: 'claude-desktop', status: 'idle', waitingFor: null, statusUpdatedAt: null }];

  await openStates([id(1), id(2)].map((sessionId) => ({ sessionId, file: fileOf(sessionId) })));

  expect(states.state(id(1))).toEqual({ ...idle, turnEnd: Date.parse(at(30)) });
  expect(states.state(id(2))).toEqual({ ...idle, turnEnd: Date.parse(at(30)) });
});

test('the lines of one message give one turn end', async () => {
  setProcesses([{ sessionId: id(1), status: 'busy' }]);
  await write(id(1), [prompt('p1', null, 1)]);

  await write(id(1), [
    { ...reply('r1', 'p1', 4, 'end_turn', [{ type: 'thinking', thinking: 'Think.' }]), message: { id: 'msg_one', role: 'assistant', content: [{ type: 'thinking', thinking: 'Think.' }], stop_reason: 'end_turn' } },
    { ...reply('r2', 'r1', 5, 'end_turn'), message: { id: 'msg_one', role: 'assistant', content: [{ type: 'text', text: 'Done.' }], stop_reason: 'end_turn' } },
  ]);

  expect(events.filter((event) => event.type === 'turn-finished')).toEqual([{ type: 'turn-finished', sessionId: id(1), at: Date.parse(at(4)) }]);
});

test('the state takes every process of the Session: an idle app process and a busy CLI process are Busy, and the CLI process that dies during the turn makes a cut-off', async () => {
  const app = { pid: 30000, procStart: '1', sessionId: id(1), kind: 'interactive', entrypoint: 'claude-desktop', status: 'idle' as const, waitingFor: null, statusUpdatedAt: null };
  const cli = { ...app, pid: 20000, entrypoint: 'cli', status: 'busy' as const };
  const other = { ...app, pid: 40000, sessionId: id(2) };
  const setAll = (next: RegistryProcess[]): void => {
    processes = next;
    for (const listener of registryListeners) listener(processes);
  };
  setAll([app, cli]);
  await write(id(1), [prompt('p1', null, 1), call('c1', 'p1', 2, 'Bash')]);
  expect(states.state(id(1))).toMatchObject({ state: 'running', busy: true });

  setAll([app, cli, other]);
  expect(states.state(id(1))).toMatchObject({ state: 'running', busy: true });

  setAll([app, other]);
  await vi.waitFor(() => expect(states.state(id(1))).toMatchObject({ state: 'needs-you', needs: { kind: 'cut-off', detail: null }, busy: false }));
});

test('the turns that end while the process goes idle and then exits give one turn end each, also when both reads of the transcript overlap', async () => {
  setProcesses([{ sessionId: id(1), status: 'busy' }]);
  await write(id(1), [prompt('p1', null, 1)]);
  events.length = 0;

  writeNow(id(1), [reply('r1', 'p1', 4, 'end_turn'), prompt('p2', 'r1', 5), reply('r2', 'p2', 5, 'end_turn')]);
  setProcesses([{ sessionId: id(1), status: 'idle' }]);
  setProcesses([{ sessionId: id(1), status: 'busy' }]);
  setProcesses([]);

  await vi.waitFor(() => expect(states.state(id(1))).toEqual({ ...idle, turnEnd: Date.parse(at(5)) }));
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(events.filter((event) => event.type === 'turn-finished')).toHaveLength(2);
});

test('at start, a turn whose last reply is more than 256 KB before the end of its transcript still runs', async () => {
  const noise = (n: number): Line => ({ ...base(`n${n}`, 'c1', 3), type: 'attachment', attachment: { type: 'hook_success', content: 'x'.repeat(100_000) } });
  writeNow(id(4), [prompt('p1', null, 1), call('c1', 'p1', 2, 'Bash'), noise(1), noise(2), noise(3), noise(4)]);
  processes = [{ pid: 20000, procStart: '1', sessionId: id(4), kind: 'interactive', entrypoint: 'cli', status: 'busy', waitingFor: null, statusUpdatedAt: null }];
  await openStates([{ sessionId: id(4), file: fileOf(id(4)) }]);
  expect(states.state(id(4))).toMatchObject({ state: 'running', tasks: false, busy: true });
});

test('at start, the turn end is the time of the first line of the last reply, also when that line, or the whole last ended turn, is before the last 32 KB of the transcript', async () => {
  const long = 'x'.repeat(20_000);
  const one = (uuid: string, parentUuid: string, second: number, content: unknown): Line => ({ ...reply(uuid, parentUuid, second, 'end_turn'), message: { id: 'msg_one', role: 'assistant', content: [content], stop_reason: 'end_turn' } });
  writeNow(id(1), [prompt('p1', null, 1), one('r1', 'p1', 4, { type: 'thinking', thinking: 'Think.' }), one('r2', 'r1', 9, { type: 'text', text: long }), one('r3', 'r2', 10, { type: 'text', text: long })]);
  writeNow(id(2), [prompt('p1', null, 1), reply('r1', 'p1', 5, 'end_turn'), prompt('p2', 'r1', 6), reply('r2', 'p2', 7, 'tool_use', [{ type: 'text', text: long }]), reply('r3', 'r2', 8, 'tool_use', [{ type: 'text', text: long }])]);
  await openStates([id(1), id(2)].map((sessionId) => ({ sessionId, file: fileOf(sessionId) })));
  expect(states.state(id(1)).turnEnd).toBe(Date.parse(at(4)));
  expect(states.state(id(2))).toMatchObject({ needs: { kind: 'cut-off' }, turnEnd: Date.parse(at(5)) });
});

test('a process that writes its end_turn reply and exits at once is not a cut-off', async () => {
  setProcesses([{ sessionId: id(1), status: 'busy' }]);
  await write(id(1), [prompt('p1', null, 1)]);

  writeNow(id(1), [reply('r1', 'p1', 5, 'end_turn')]);
  setProcesses([]);

  await vi.waitFor(() => expect(states.state(id(1))).toEqual({ ...idle, turnEnd: Date.parse(at(5)) }));
  expect(events.some((event) => event.type === 'session-state' && event.state.needs?.kind === 'cut-off')).toBe(false);
});

test('a cut-off shows as Needs you only for 7 days: an open last turn 8 days old is Idle, 6 days old is a cut-off, and a cut-off that gets older than 7 days turns Idle at the next pass', async () => {
  const day = 24 * 60 * 60 * 1000;
  let now = Date.parse(at(2)) + 6 * day;
  writeNow(id(1), [prompt('p1', null, 1), call('c1', 'p1', 2, 'Bash')]);
  writeNow(id(2), [prompt('p1', null, 1), call('c1', 'p1', 2, 'Bash')]);

  await openStates([{ sessionId: id(1), file: fileOf(id(1)) }], () => now);
  expect(states.state(id(1))).toMatchObject({ state: 'needs-you', needs: { kind: 'cut-off', detail: null } });

  now = Date.parse(at(2)) + 8 * day;
  await openStates([{ sessionId: id(2), file: fileOf(id(2)) }], () => now);
  expect(states.state(id(2))).toMatchObject({ state: 'idle', needs: null });

  now = Date.parse(at(2)) + 6 * day;
  await openStates([{ sessionId: id(1), file: fileOf(id(1)) }], () => now);
  await write(id(3), [prompt('p1', null, 1), call('c1', 'p1', 2, 'Bash')]);
  const seen: string[] = [];
  states.subscribe((event) => event.type === 'session-state' && event.sessionId === id(1) && seen.push(event.state.state));
  now = Date.parse(at(2)) + 8 * day;
  states.recheck();
  expect(seen).toEqual(['idle']);
});

test('an API error that no process holds open shows as Needs you only for 7 days', async () => {
  const day = 24 * 60 * 60 * 1000;
  let now = Date.parse(at(2)) + 6 * day;
  writeNow(id(1), [prompt('p1', null, 1), apiError('e1', 'p1', 2)]);
  await openStates([{ sessionId: id(1), file: fileOf(id(1)) }], () => now);
  expect(states.state(id(1))).toMatchObject({ state: 'needs-you', needs: { kind: 'error', detail: null } });

  now = Date.parse(at(2)) + 8 * day;
  await openStates([{ sessionId: id(1), file: fileOf(id(1)) }], () => now);
  expect(states.state(id(1))).toMatchObject({ state: 'idle', needs: null });
});

test('a cut-off that was told before the start needs you with no second Error event', async () => {
  await openStates([], () => 500);
  const told: string[] = [];
  states.subscribeEvents((event) => told.push(event.sessionId));

  states.harness('h1').stopped('cut-off');
  states.harness('h2').stopped('cut-off', undefined, true);

  expect(told).toEqual(['h1']);
  expect(states.state('h2')).toMatchObject({ state: 'needs-you', needs: { kind: 'cut-off' } });
});

test('the Harness state input gives each live event before the state that it changes, with the time of the core clock', async () => {
  await openStates([], () => 500);
  const order: string[] = [];
  states.subscribeEvents((event) => order.push(`event ${event.type}`));
  states.subscribe((event) => event.type === 'session-state' && order.push(`state ${event.state.state}`));
  const harness = states.harness('h1');

  harness.sent('Go on.');
  harness.prompt();
  harness.waiting('permission', 'Bash: npm test');
  harness.answered('Allowed');
  harness.result('done', 900, 'The tests pass.');

  expect(order).toEqual(['event prompt', 'state running', 'event wait', 'state needs-you', 'event wait-end', 'state running', 'event finished', 'state idle']);
  const live: unknown[] = [];
  states.subscribeEvents((event) => live.push(event));
  harness.sent('Again.');
  harness.stopped('cut-off', 'Claude Code stopped during the Turn.');
  harness.prompt();
  expect(live).toEqual([
    { type: 'prompt', sessionId: 'h1', at: 500, text: 'Again.' },
    { type: 'error', sessionId: 'h1', at: 500, text: 'Claude Code stopped during the Turn.' },
  ]);
});

test('a CLI Session gives live events from its new lines: the Prompt and the Finished event with their line times, and an API error; the lines that were there at start give none', async () => {
  await write(id(1), [prompt('p0', null, 1, 'Old work.'), reply('r0', 'p0', 2, 'end_turn')]);
  await openStates([{ sessionId: id(1), file: fileOf(id(1)) }]);
  const live: unknown[] = [];
  states.subscribeEvents((event) => live.push(event));

  setProcesses([{ sessionId: id(1), status: 'busy' }]);
  await write(id(1), [prompt('p1', 'r0', 3, 'New work.'), reply('r1', 'p1', 5, 'end_turn')]);
  await write(id(1), [prompt('p2', 'r1', 6, 'More.'), apiError('e2', 'p2', 7)]);

  expect(live).toEqual([
    { type: 'prompt', sessionId: id(1), at: Date.parse(at(3)), text: 'New work.', key: 'p1' },
    { type: 'finished', sessionId: id(1), at: Date.parse(at(5)), text: 'Done.', tasks: 0, start: 'prompt', key: 'r1', target: 'p1' },
    { type: 'prompt', sessionId: id(1), at: Date.parse(at(6)), text: 'More.', key: 'p2' },
    { type: 'error', sessionId: id(1), at: Date.parse(at(7)), text: 'API Error', key: 'e2' },
  ]);
});

test('a registry wait gives a wait event with the question of the open AskUserQuestion call or the tool and target of the open call, and its end gives a wait end; a process that ends during the turn gives an Error', async () => {
  const live: Array<Record<string, unknown>> = [];
  states.subscribeEvents((event) => live.push(event));
  const ask = reply('c1', 'p1', 2, 'tool_use', [{ type: 'tool_use', id: 'toolu_c1', name: 'AskUserQuestion', input: { questions: [{ question: 'Which file?' }] } }]);
  setProcesses([{ sessionId: id(1), status: 'busy' }, { sessionId: id(2), status: 'busy' }]);
  await write(id(1), [prompt('p1', null, 1), ask]);
  await write(id(2), [prompt('p1', null, 1), call('c1', 'p1', 2, 'Bash')]);
  live.length = 0;

  setProcesses([{ sessionId: id(1), status: 'waiting', waitingFor: 'input needed' }, { sessionId: id(2), status: 'waiting', waitingFor: 'permission prompt' }]);
  setProcesses([{ sessionId: id(1), status: 'busy' }, { sessionId: id(2), status: 'waiting', waitingFor: 'permission prompt' }]);
  setProcesses([{ sessionId: id(1), status: 'busy' }]);

  await vi.waitFor(() => expect(live.map(({ at: _at, ...rest }) => rest)).toEqual([
    { type: 'wait', sessionId: id(1), kind: 'question', text: 'Which file?', target: 'toolu_c1' },
    { type: 'wait', sessionId: id(2), kind: 'permission', text: 'Bash: npm test', target: 'toolu_c1' },
    { type: 'wait-end', sessionId: id(1), outcome: null },
    { type: 'wait-end', sessionId: id(2), outcome: null },
    { type: 'error', sessionId: id(2), text: 'Claude Code stopped during the Turn.' },
  ]));
});

test('a turn that you ended with a stop of its Engine is no cut-off: its Session is idle with no Error, also after a restart, and a later turn of a CLI that ends early is a cut-off', async () => {
  const live: Array<{ type: string }> = [];
  states.subscribeEvents((event) => live.push(event));
  setProcesses([{ sessionId: id(1), status: 'busy' }]);
  states.harness(id(1)).prompt();
  await write(id(1), [prompt('p1', null, 1), call('c1', 'p1', 2, 'Bash')]);
  states.harness(id(1)).result('stopped', Date.parse(at(3)));
  endedTurns.set(id(1), Date.parse(at(3)));
  live.length = 0;

  states.harness(id(1)).detach();
  setProcesses([]);
  await new Promise((resolve) => setTimeout(resolve, 100));

  expect(states.state(id(1))).toMatchObject({ state: 'idle', needs: null });
  expect(live).toEqual([]);
  await openStates([{ sessionId: id(1), file: path.join(tmp, 'claude', 'projects', 'C--work-demo', `${id(1)}.jsonl`) }]);
  expect(states.state(id(1))).toMatchObject({ state: 'idle', needs: null });

  setProcesses([{ sessionId: id(1), status: 'busy' }]);
  await write(id(1), [prompt('p2', 'c1', 20)]);
  setProcesses([]);
  await vi.waitFor(() => expect(states.state(id(1))).toMatchObject({ state: 'needs-you', needs: { kind: 'cut-off' } }));
});

test('the lines of a Harness Session give no live event from the transcript, because the Engine gives them', async () => {
  const live: unknown[] = [];
  states.subscribeEvents((event) => live.push(event));
  states.harness(id(1)).prompt();
  live.length = 0;
  await write(id(1), [prompt('p1', null, 1), reply('r1', 'p1', 2, 'end_turn')]);
  expect(live).toEqual([]);
});
