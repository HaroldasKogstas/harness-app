import { expect, test, vi } from 'vitest';
import type { ServerApi } from '@harness/extension-api';
import type { shared } from './shared.ts';
import definition from './server.ts';

function setup() {
  const listeners: Record<string, (event: never) => void> = {};
  const on = (name: string) => (listener: (event: never) => void) => ((listeners[name] = listener), () => {});
  const folders = new Map<string, string>();
  const stops: string[] = [];
  const watch = vi.fn((folder: string) => () => void stops.push(folder));
  const detail = vi.fn(async () => null);
  const changed = vi.fn();
  const core = {
    git: { watch, facts: async () => null },
    place: { of: async () => ({ extraFolders: [], engine: null }), subscribe: on('place') },
    context: { get: async () => null, detail, subscribe: on('context') },
    mcp: { subscribe: on('mcp') },
    tasks: { subscribe: on('tasks') },
    states: { subscribe: on('states') },
    sessions: { get: (sessionId: string) => (folders.has(sessionId) ? { folder: folders.get(sessionId), worktree: null, project: null } : undefined), subscribe: on('sessions') },
  };
  const api = { name: 'session-rail', core, changed } as unknown as ServerApi<typeof shared>;
  const emit = (name: string, event: unknown) => listeners[name]?.(event as never);
  return { api, folders, watch, stops, detail, changed, emit };
}

test('the rail keeps at most 4 git watches, and a changed folder gets a new watch', async () => {
  const { api, folders, watch, stops } = setup();
  const half = await definition.setup(api);
  for (let index = 0; index < 10; index++) {
    folders.set(`s${index}`, `C:\\work\\p${index}`);
    await half.data.environment(`s${index}`);
  }
  expect(watch).toHaveBeenCalledTimes(10);
  expect(stops).toHaveLength(6);

  folders.set('s9', 'C:\\work\\other');
  await half.data.environment('s9');
  expect(watch).toHaveBeenLastCalledWith('C:\\work\\other', expect.any(Function));
  expect(stops.at(-1)).toBe('C:\\work\\p9');
});

test('reply lines change only the context summary, and the full breakdown is read again at the Turn end', async () => {
  const { api, detail, changed, emit } = setup();
  const half = await definition.setup(api);
  for (let index = 0; index < 20; index++) emit('context', 's1');
  emit('place', 's1');
  await half.data.context('s1');
  expect(changed).toHaveBeenCalledWith('context', 's1');
  expect(changed).not.toHaveBeenCalledWith('contextDetail', 's1');
  expect(detail).not.toHaveBeenCalled();

  emit('states', { type: 'turn-finished', sessionId: 's1', at: 1 });
  expect(changed.mock.calls.filter(([name]) => name === 'contextDetail')).toEqual([['contextDetail', 's1']]);
  await half.data.contextDetail('s1');
  expect(detail).toHaveBeenCalledTimes(1);
});
