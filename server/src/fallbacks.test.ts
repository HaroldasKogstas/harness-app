import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { RegistryProcess } from '@harness/protocol/sessions';
import { createFallbacks, launchArgs, launchChangesOf } from './fallbacks.ts';
import { migrations } from './migrations.ts';
import { moveSessionRows, openSideStore, type SideStore } from './side-store.ts';
import type { CliRun, TerminalEvent } from './terminals.ts';

let tmp: string;
let store: SideStore;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-fallbacks-'));
  store = openSideStore(tmp, migrations);
});

afterEach(() => {
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const launch = { cwd: 'C:\\work\\demo', model: 'opus', effort: 'xhigh' as const, permissionMode: 'acceptEdits' as const, additionalDirectories: ['C:\\work\\docs', 'C:\\work\\lib'], title: null };

test('the launch arguments of the CLI carry the stored model, effort, permission mode, extra folders, and grants', () => {
  expect(launchArgs('s1', launch, ['Bash(npm test:*)', 'Read'])).toEqual(['--resume', 's1', '--model', 'opus', '--effort', 'xhigh', '--permission-mode', 'acceptEdits', '--add-dir', 'C:\\work\\docs', 'C:\\work\\lib', '--allowedTools', 'Bash(npm test:*)', 'Read']);
  expect(launchArgs('s1', { ...launch, model: null, effort: null, permissionMode: null, additionalDirectories: [] }, [])).toEqual(['--resume', 's1']);
});

test('the launch arguments of the CLI carry the Auto-compact window of the Session as a plain number of tokens or auto', () => {
  const plain = { ...launch, model: null, effort: null, permissionMode: null, additionalDirectories: [] };
  expect(launchArgs('s1', plain, [], 400_000)).toEqual(['--resume', 's1', '--autocompact', '400000']);
  expect(launchArgs('s1', plain, [], 'auto')).toEqual(['--resume', 's1', '--autocompact', 'auto']);
});

test('a model or permission mode changed in the CLI is read from the transcript lines written after the move', () => {
  const file = path.join(tmp, 's1.jsonl');
  const lines = [
    { type: 'user', permissionMode: 'default', message: { content: 'old' } },
    { type: 'assistant', message: { model: 'claude-opus-made-up' } },
  ];
  fs.writeFileSync(file, lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
  const from = fs.statSync(file).size;
  fs.appendFileSync(file, [{ type: 'user', permissionMode: 'plan', message: { content: 'new' } }, { type: 'assistant', message: { model: 'claude-haiku-made-up' } }, { type: 'assistant', message: { model: '<synthetic>' } }].map((line) => `${JSON.stringify(line)}\n`).join(''));

  expect(launchChangesOf(file, from)).toEqual({ model: 'claude-haiku-made-up', permissionMode: 'plan' });
  expect(launchChangesOf(file, fs.statSync(file).size)).toEqual({});
});

describe('the Terminal fallback', () => {
  function setup(options: { hold?: 'turn' | 'task' | null; waiting?: boolean; elsewhere?: boolean } = {}) {
    const runs: Array<{ owner: string; cli: CliRun }> = [];
    const inputs: string[] = [];
    const opened: string[] = [];
    const stopped: string[] = [];
    const saved: unknown[] = [];
    const listeners = new Set<(event: TerminalEvent) => void>();
    const processes: RegistryProcess[] = [];
    const owned = new Set<number>();
    const fallbacks = createFallbacks({
      db: store.db,
      cli: { command: 'C:\\engines\\2.1.316\\claude.exe', args: [] },
      terminals: {
        run: (owner, cli) => (runs.push({ owner, cli }), `term-${runs.length}`),
        input: (id, data) => void inputs.push(`${id}:${data}`),
        setOpen: (owner) => void opened.push(owner),
        subscribe: (listener) => (listeners.add(listener), () => listeners.delete(listener)),
      },
      engines: { hold: () => options.hold ?? null, waiting: () => options.waiting === true, stop: async (sessionId) => void stopped.push(sessionId) },
      elsewhere: (sessionId) => options.elsewhere === true && sessionId === 's1',
      launchOf: () => launch,
      grantsOf: () => ['Read'],
      registry: { processes: () => processes },
      owned,
      transcriptOf: () => null,
      saveLaunch: (sessionId, change) => void saved.push([sessionId, change]),
    });
    const emit = (event: TerminalEvent): void => {
      for (const listener of listeners) listener(event);
    };
    return { fallbacks, runs, inputs, opened, stopped, processes, owned, emit, saved };
  }

  test('Move to terminal is off while the Session is busy or open elsewhere, and says why', () => {
    expect(setup({ hold: 'turn' }).fallbacks.offReason('s1')).toBe('A Turn runs.');
    expect(setup({ hold: 'task' }).fallbacks.offReason('s1')).toBe('A background task runs.');
    expect(setup({ waiting: true }).fallbacks.offReason('s1')).toBe('The Session waits for you.');
    expect(setup({ elsewhere: true }).fallbacks.offReason('s1')).toBe('Another program has this Session open.');
    expect(setup().fallbacks.offReason('s1')).toBeNull();
  });

  test('the move stops the Engine and runs claude --resume with the stored options in the folder of the Session, the pane opens, the Session host owns the CLI, and a second move is off', async () => {
    const { fallbacks, runs, opened, stopped, owned, emit } = setup();
    const changes: string[][] = [];
    fallbacks.subscribe(() => changes.push(fallbacks.all()));

    expect(await fallbacks.move('s1')).toBeNull();
    emit({ type: 'started', id: 'term-1', pid: 4242 });

    expect(stopped).toEqual(['s1']);
    expect(runs).toEqual([{ owner: 's1', cli: { command: 'C:\\engines\\2.1.316\\claude.exe', args: launchArgs('s1', launch, ['Read']), name: 'claude', folder: 'C:\\work\\demo', env: { DISABLE_AUTOUPDATER: '1' }, persist: true } }]);
    expect(opened).toEqual(['s1']);
    expect(owned.has(4242)).toBe(true);
    expect(fallbacks.all()).toEqual(['s1']);
    expect(changes).toEqual([['s1']]);
    expect(fallbacks.offReason('s1')).toBe('The Session already runs in the terminal pane.');
  });

  test('Move back is off while the CLI works or waits for you; when it is idle, the Harness types /exit; when the CLI ends, the Tab unlocks and the changes of the CLI are stored', async () => {
    const { fallbacks, inputs, processes, emit, saved } = setup();
    await fallbacks.move('s1');
    emit({ type: 'started', id: 'term-1', pid: 4242 });
    const process = (status: RegistryProcess['status']): RegistryProcess => ({ pid: 4242, procStart: null, sessionId: 's1', kind: 'interactive', entrypoint: 'cli', status, waitingFor: null, statusUpdatedAt: null });

    processes.splice(0, processes.length, process('busy'));
    expect(fallbacks.back('s1')).toBe('The CLI works. Move back when it is idle.');
    expect(fallbacks.busy('s1')).toBe('turn');
    expect(fallbacks.states()).toEqual([{ sessionId: 's1', status: 'busy' }]);
    processes.splice(0, processes.length, process('waiting'));
    expect(fallbacks.back('s1')).toBe('The CLI waits for you. Move back when it is idle.');
    processes.splice(0, processes.length, process('idle'));
    expect(fallbacks.busy('s1')).toBeNull();
    expect(fallbacks.back('s1')).toBeNull();
    expect(inputs).toEqual(['term-1:/exit\r']);

    emit({ type: 'ended', id: 'term-1', code: 0 });
    expect(fallbacks.all()).toEqual([]);
    expect(saved).toEqual([['s1', {}]]);
  });

  test('after an app rewind moves the Session to a new ID, the fallback keeps the process of its CLI under the new ID', async () => {
    const { fallbacks, processes, emit } = setup();
    await fallbacks.move('s1');
    emit({ type: 'started', id: 'term-1', pid: 4242 });
    processes.push({ pid: 9999, procStart: null, sessionId: 's2', kind: 'interactive', entrypoint: 'cli', status: 'idle', statusUpdatedAt: null, waitingFor: null });
    processes.push({ pid: 4242, procStart: null, sessionId: 's2', kind: 'interactive', entrypoint: 'cli', status: 'busy', statusUpdatedAt: null, waitingFor: null });
    moveSessionRows(store.db, [{ from: 's1', to: 's2' }]);

    fallbacks.moved([{ from: 's1', to: 's2' }]);

    expect(fallbacks.all()).toEqual(['s2']);
    expect(fallbacks.states()).toEqual([{ sessionId: 's2', status: 'busy' }]);
  });
});
