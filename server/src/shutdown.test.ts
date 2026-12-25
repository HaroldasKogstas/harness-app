import { expect, test, vi } from 'vitest';
import type { PipeMessage } from '@harness/protocol/pipe';
import { createShutdown, handsOffMs, recheckMs, type ShutdownState } from './shutdown.ts';

function fakeEngines(holds: Record<string, 'turn' | 'task' | null>, waits: string[] = []) {
  const listeners = new Set<(sessionId: string) => void>();
  const stopped: string[] = [];
  return {
    holds,
    stopped,
    ids: () => Object.keys(holds).filter((id) => !stopped.includes(id)),
    hold: (id: string) => holds[id] ?? null,
    waiting: (id: string) => waits.includes(id),
    async stop(id: string) {
      stopped.push(id);
      for (const listener of listeners) listener(id);
    },
    subscribe(listener: (sessionId: string) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    change(id: string, hold: 'turn' | 'task' | null) {
      holds[id] = hold;
      for (const listener of listeners) listener(id);
    },
  };
}

test('a Quit stops idle Engines at once, waits for the busy Sessions with what keeps each busy, and quits with no cut when none is busy', async () => {
  const engines = fakeEngines({ idle: null, turn: 'turn', task: 'task' });
  const sent: PipeMessage[] = [];
  const shutdown = createShutdown({ engines, toHost: (message) => sent.push(message) });
  const states: Array<ShutdownState | null> = [];
  shutdown.subscribe((state) => states.push(state));

  shutdown.start('quit', false);
  expect(engines.stopped).toEqual(['idle']);
  expect(shutdown.state()).toEqual({ kind: 'quit', busy: [{ sessionId: 'turn', hold: 'turn' }, { sessionId: 'task', hold: 'task' }] });
  expect(shutdown.active()).toBe(true);
  expect(sent).toEqual([]);

  engines.change('turn', null);
  expect(engines.stopped).toEqual(['idle', 'turn']);
  expect(shutdown.state()?.busy).toEqual([{ sessionId: 'task', hold: 'task' }]);
  engines.change('task', null);
  expect(sent).toEqual([{ __host: 'quit', cut: [] }]);
  expect(states.at(-1)).toEqual({ kind: 'quit', busy: [] });
});

test('an Engine that stopped by itself keeps the reason that its chat shows while a restart waits, and it holds nothing up', () => {
  const sent: PipeMessage[] = [];
  const engines = { ...fakeEngines({ crashed: null, idle: null, turn: 'turn' }), over: (id: string) => id === 'crashed' };
  const shutdown = createShutdown({ engines, toHost: (message) => sent.push(message) });
  shutdown.start('restart', true);
  expect(engines.stopped).toEqual(['idle']);
  engines.change('turn', null);
  expect(engines.stopped).toEqual(['idle', 'turn']);
  expect(sent).toEqual([{ __host: 'full-restart', cut: [] }]);
});

test('Restart now cuts the busy Sessions with a Full restart that names them, Cancel ends the wait, and a quiet wait shows no bar', () => {
  const engines = fakeEngines({ turn: 'turn' });
  const sent: PipeMessage[] = [];
  const shutdown = createShutdown({ engines, toHost: (message) => sent.push(message) });
  shutdown.start('restart', false);
  shutdown.cancel();
  expect([shutdown.active(), shutdown.state(), sent]).toEqual([false, null, []]);

  shutdown.start('restart', true);
  expect(shutdown.state()).toBeNull();
  expect(shutdown.active()).toBe(true);
  shutdown.now();
  expect(sent).toEqual([{ __host: 'full-restart', cut: ['turn'] }]);
});

test('a Quit and a Full restart do not wait for a shell command, but list the Terminals that run one and wait for one confirm', async () => {
  const engines = fakeEngines({ idle: null });
  const sent: PipeMessage[] = [];
  const shutdown = createShutdown({ engines, toHost: (message) => sent.push(message), commands: async () => [{ id: 't1', sessionId: 's1', name: 'npm run dev' }] });

  shutdown.start('restart', false);
  await Promise.resolve();

  expect(shutdown.state()).toEqual({ kind: 'restart', busy: [], commands: [{ id: 't1', sessionId: 's1', name: 'npm run dev' }] });
  expect(sent).toEqual([]);
  shutdown.now();
  expect(sent).toEqual([{ __host: 'full-restart', cut: [] }]);
});

test('with no Terminal that runs a command, the wait ends when no Session is busy', async () => {
  const engines = fakeEngines({ idle: null });
  const sent: PipeMessage[] = [];
  const shutdown = createShutdown({ engines, toHost: (message) => sent.push(message), commands: async () => [] });

  shutdown.start('quit', false);
  await Promise.resolve();

  expect(sent).toEqual([{ __host: 'quit', cut: [] }]);
});

test('a Session that waits for a permission, a question, or a plan neither blocks the wait nor stops at once; the end stops it with the busy ones and names both in the cut list', () => {
  const engines = fakeEngines({ idle: null, asks: null, turn: 'turn' }, ['asks']);
  const sent: PipeMessage[] = [];
  const shutdown = createShutdown({ engines, toHost: (message) => sent.push(message) });

  shutdown.start('restart', false);
  expect(engines.stopped).toEqual(['idle']);
  expect(shutdown.state()?.busy).toEqual([{ sessionId: 'turn', hold: 'turn' }]);

  shutdown.now();
  expect(engines.stopped).toEqual(['idle', 'asks', 'turn']);
  expect(sent).toEqual([{ __host: 'full-restart', cut: ['asks', 'turn'] }]);
});

test('a wait checks the Engines again on a timer, so a hold that ends with no event of the Engine, such as the wait for a Turn after a background task ends, lets the restart go on', () => {
  vi.useFakeTimers();
  try {
    const engines = fakeEngines({ woken: 'turn' });
    const sent: PipeMessage[] = [];
    const shutdown = createShutdown({ engines, toHost: (message) => sent.push(message) });
    shutdown.start('restart', true);
    expect(engines.stopped).toEqual([]);
    engines.holds.woken = null;
    vi.advanceTimersByTime(recheckMs);
    expect(engines.stopped).toEqual(['woken']);
    expect(sent).toEqual([{ __host: 'full-restart', cut: [] }]);
    vi.advanceTimersByTime(3 * recheckMs);
    expect(sent).toHaveLength(1);
  } finally {
    vi.useRealTimers();
  }
});

test('a quiet wait does not close the window while you type: it ends 15 seconds after your last key, and a Full restart that you start does not wait for that', () => {
  vi.useFakeTimers();
  try {
    let input = Date.now();
    const sent: PipeMessage[] = [];
    const shutdown = createShutdown({ engines: fakeEngines({ idle: null }), toHost: (message) => sent.push(message), lastInput: () => input });
    shutdown.start('restart', true);
    vi.advanceTimersByTime(handsOffMs - 1000);
    input = Date.now();
    vi.advanceTimersByTime(handsOffMs - 1);
    expect(sent).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(sent).toEqual([{ __host: 'full-restart', cut: [] }]);

    input = Date.now();
    const asked: PipeMessage[] = [];
    createShutdown({ engines: fakeEngines({}), toHost: (message) => asked.push(message), lastInput: () => input }).start('restart', false);
    expect(asked).toHaveLength(1);
  } finally {
    vi.useRealTimers();
  }
});
