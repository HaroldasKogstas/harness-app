import os from 'node:os';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { expect, test, vi } from 'vitest';
import type { CoreServices, ExtensionStore, GitOperationView } from '@harness/extension-api';
import definition from './server.ts';
import { s2, s3, s4, shared } from './shared.ts';
import { tables } from './server/tables.ts';

vi.stubEnv('LOCALAPPDATA', path.join(os.tmpdir(), 'harness-git-test-no-local-app-data'));

function memoryStore(): ExtensionStore {
  const db = new DatabaseSync(':memory:');
  for (const step of tables) db.exec(step);
  return {
    run: async (sql, params = []) => {
      db.prepare(sql).run(...(params as SQLInputValue[]));
    },
    all: async <T>(sql: string, params: readonly unknown[] = []) => db.prepare(sql).all(...(params as SQLInputValue[])) as T[],
  };
}

const operation: GitOperationView = { id: 'op-1', folder: 'C:\\work\\demo', kind: 'fetch', title: 'Fetch', command: 'git fetch', state: 'running', waitsFor: null, failure: null, startedAt: 1, endedAt: null, code: null, progress: null, output: '', automatic: false, survives: true };

function setup(more: Record<string, unknown> = {}) {
  const listeners = new Set<() => void>();
  const cancel = vi.fn(async () => {});
  const repos = { operations: () => [operation], subscribeOperations: (listener: () => void) => (listeners.add(listener), () => listeners.delete(listener)), cancel, prompts: () => [], subscribePrompts: () => () => {}, read: async () => ({ ok: false, reason: 'not-a-repo', code: 128, stderr: '' }) };
  const changed = vi.fn();
  const half = definition.setup({ name: 'git', core: { repos, sessions: { list: () => [], get: () => undefined }, worktrees: { folders: async () => [] }, ...more } as unknown as CoreServices, store: memoryStore(), settings: { get: () => undefined as never, subscribe: () => () => {} }, changed });
  return { half, changed, cancel, listeners };
}

test('each data name and each action of slices 1 to 4 has a reader or a handler, and each stub gives a value that fits its schema', async () => {
  const { half } = setup();
  const server = await half;
  expect(Object.keys(server.data).sort()).toEqual(Object.keys(shared.data).sort());
  expect(Object.keys(server.actions).sort()).toEqual(Object.keys(shared.actions).sort());
  for (const [name, spec] of Object.entries(shared.data)) {
    const reader = server.data[name as keyof typeof server.data] as (key?: string) => unknown;
    const value = await reader(spec.scope === 'key' ? 'c:\\work\\demo' : undefined);
    expect(spec.schema.safeParse(value).success, name).toBe(true);
  }
  for (const name of [...Object.keys(s2.data), ...Object.keys(s2.actions), ...Object.keys(s3.data), ...Object.keys(s3.actions), ...Object.keys(s4.data), ...Object.keys(s4.actions)]) expect({ ...server.data, ...server.actions }, name).toHaveProperty(name);
});

test('the tables of the git Extension are the four steps of slice 1, the two of slice 2, and the three of slice 4, and no table has rows per Session', () => {
  expect(tables).toHaveLength(9);
  expect(tables.every((step) => /^CREATE TABLE ext_git_[a-z_]+ \(/.test(step))).toBe(true);
  expect(tables.some((step) => step.includes('session_id'))).toBe(false);
});

test('the list of the Repos gives each folder one time when two Projects lie in one Repo, and a worktree with its own Project is a Project', async () => {
  const project = (name: string, folder: string) => ({ project: { path: folder, name, folderGone: false } });
  const folder = (name: string, main = false) => ({ path: `C:\\work\\${name}`, branch: name, main });
  const { half } = setup({
    sessions: { list: () => [project('demo', 'C:\\work\\demo'), project('demo-tools', 'C:\\work\\demo\\tools'), project('demo-wt2', 'c:\\work\\demo-wt2')], get: () => undefined },
    worktrees: { folders: async () => [folder('demo', true), folder('demo-wt1'), folder('demo-wt2')] },
  });
  const { rows } = (await (await half).data.offers()) as { rows: Array<{ name: string; source: string }> };
  expect(rows.map(({ name, source }) => `${source} ${name}`)).toEqual(['project demo', 'worktree demo-wt1', 'project demo-tools', 'project demo-wt2']);
});

test('the operations data reads the core operations, a change of them reads it again, and cancelOperation cancels through the core', async () => {
  const { half, changed, cancel, listeners } = setup();
  const server = await half;
  expect(await server.data.operations()).toEqual([operation]);
  for (const listener of listeners) listener();
  expect(changed).toHaveBeenCalledWith('operations');
  expect(await server.actions.cancelOperation({ id: 'op-1' })).toBeNull();
  expect(cancel).toHaveBeenCalledWith('op-1');
});

test('the pane sizes of the page start empty, and a change of one size keeps the others', async () => {
  const { half, changed } = setup();
  const server = await half;
  expect(await server.data.layout()).toEqual({ sidebar: null, details: null, side: null, columns: {}, panes: {} });
  await server.actions.setLayout({ sidebar: 340 });
  await server.actions.setLayout({ details: 260 });
  expect(await server.data.layout()).toEqual({ sidebar: 340, details: 260, side: null, columns: {}, panes: {} });
  expect(changed).toHaveBeenCalledWith('layout');
  await server.actions.setPane({ key: 'changes.files', size: 400 });
  await server.actions.setPane({ key: 'changes.lists', size: 0.3 });
  await server.actions.setPane({ key: 'changes.files', size: null });
  expect((await server.data.layout()).panes).toEqual({ 'changes.lists': 0.3 });
  await server.actions.setLayout(shared.actions.setLayout.input.parse({ sidebar: 300 }));
  expect((await server.data.layout()).panes).toEqual({ 'changes.lists': 0.3 });
});
