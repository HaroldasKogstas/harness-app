import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { afterEach, expect, test } from 'vitest';
import { compareText } from '@harness/extension-api';
import type { GitServer } from '../server.ts';
import { createScan, findRepos } from './scan.ts';
import { tables } from './tables.ts';

const roots: string[] = [];

function tree(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-scan-'));
  roots.push(root);
  const make = (folder: string, gitFile = false): void => {
    fs.mkdirSync(path.join(root, folder), { recursive: true });
    if (gitFile) fs.writeFileSync(path.join(root, folder, '.git'), 'gitdir: elsewhere');
    else fs.mkdirSync(path.join(root, folder, '.git'));
  };
  make('one');
  make(path.join('two', 'linked'), true);
  make(path.join('deep', 'er', 'est'));
  make(path.join('node_modules', 'package'));
  make(path.join('.hidden', 'repo'));
  make(path.join('one', 'nested'));
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

test('the scan finds each folder with a .git folder or file down to the depth, also inside a repository, and skips hidden and package folders', async () => {
  const root = tree();
  const names = (found: string[]) => found.map((folder) => path.relative(root, folder));
  expect(names(await findRepos([root], 2))).toEqual(['one', path.join('one', 'nested'), path.join('two', 'linked')].sort(compareText));
  expect(names(await findRepos([root], 3))).toContain(path.join('deep', 'er', 'est'));
  expect(names(await findRepos([root], 1))).toEqual(['one']);
});

test('Remove from the list hides the row and deletes no folder, and an open of the Repo shows it again', async () => {
  const root = tree();
  const db = new DatabaseSync(':memory:');
  for (const step of tables) db.exec(step);
  const changed: string[] = [];
  const git = {
    api: {
      store: { run: async (sql: string, params: unknown[] = []) => void db.prepare(sql).run(...(params as SQLInputValue[])), all: async (sql: string, params: unknown[] = []) => db.prepare(sql).all(...(params as SQLInputValue[])) },
      settings: { get: (name: string) => (name === 'repoSourceFolders' ? [root] : name === 'repoScanDepth' ? 2 : undefined) },
      changed: (name: string) => changed.push(name),
    },
    repos: { known: async () => [], mark: async () => {} },
  } as unknown as GitServer;
  const scan = createScan(git);
  const { job } = await scan.actions.scan({});
  await expect.poll(async () => (await scan.data.scanRows(job))?.done).toBe(true);
  const one = path.join(root, 'one');
  expect((await scan.data.scanRows(job))?.rows.map((row) => row.path)).toContain(one);
  await scan.actions.managerEdit({ path: one, remove: true });
  expect((await scan.data.scanRows(job))?.rows.map((row) => row.path)).not.toContain(one);
  expect(fs.existsSync(path.join(one, '.git'))).toBe(true);
  await scan.opened(one.toLowerCase());
  expect((await scan.data.scanRows(job))?.rows.map((row) => row.path)).toContain(one);
});
