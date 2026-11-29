import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { forkAppRepos, forkAppSettingsFile, parseForkAppSettings } from './fork-app.ts';

const settings = {
  Guid: 'fixture',
  MaxCommitCount: 50000,
  RepositoryManager: { SourceDirectories: ['C:\\Users\\someone'], Repositories: [{ Id: 0, Name: 'other', Path: 'C:\\code\\other' }] },
  Workspaces: {
    All: [
      { Name: 'Home', Repositories: ['C:\\code\\home-only'], ActiveRepository: null },
      { Name: 'Work', Repositories: ['C:\\code\\game', 'C:\\code\\game-worktree-01\\', 'c:\\code\\GAME', 'relative\\folder', 42, ''], ActiveRepository: 'C:\\code\\game' },
    ],
    ActiveWorkspace: 'Work',
    ShowInTitle: false,
  },
};

const folders: string[] = [];

function localAppData(text: string | null): string {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-fork-app-'));
  folders.push(folder);
  if (text !== null) {
    fs.mkdirSync(path.join(folder, 'Fork'));
    fs.writeFileSync(forkAppSettingsFile(folder), text);
  }
  return folder;
}

afterEach(() => {
  for (const folder of folders.splice(0)) fs.rmSync(folder, { recursive: true, force: true });
});

test('the Repo tabs of the active workspace of the Fork app give the rows, once each, with absolute paths only', () => {
  expect(parseForkAppSettings(JSON.stringify(settings))).toEqual([
    { path: 'C:\\code\\game', name: 'game' },
    { path: 'C:\\code\\game-worktree-01', name: 'game-worktree-01' },
  ]);
  expect(parseForkAppSettings(`\uFEFF${JSON.stringify(settings)}`)).toHaveLength(2);
});

test('a broken file, a file of another shape, and a missing active workspace give no rows', () => {
  expect(parseForkAppSettings('{"Workspaces": {"All": [')).toEqual([]);
  expect(parseForkAppSettings('[]')).toEqual([]);
  expect(parseForkAppSettings(JSON.stringify({ Workspaces: { All: 'none' } }))).toEqual([]);
  expect(parseForkAppSettings(JSON.stringify({ ...settings, Workspaces: { ...settings.Workspaces, ActiveWorkspace: 'Gone' } }))).toEqual([]);
});

test('the reader gives the rows of the file in the LOCALAPPDATA that it gets, and a missing file gives none', async () => {
  expect(await forkAppRepos(localAppData(JSON.stringify(settings)))).toHaveLength(2);
  expect(await forkAppRepos(localAppData(null))).toEqual([]);
  expect(await forkAppRepos(localAppData('not json'))).toEqual([]);
});

test('a read never writes the settings file of the Fork app: its bytes and its time stamp stay', async () => {
  const folder = localAppData(JSON.stringify(settings));
  const file = forkAppSettingsFile(folder);
  const past = new Date('2026-01-02T03:04:05Z');
  fs.utimesSync(file, past, past);
  const before = fs.statSync(file);
  const bytes = fs.readFileSync(file);
  for (let read = 0; read < 3; read += 1) await forkAppRepos(folder);
  const after = fs.statSync(file);
  expect(after.mtimeMs).toBe(before.mtimeMs);
  expect(after.size).toBe(before.size);
  expect(fs.readFileSync(file).equals(bytes)).toBe(true);
  expect(fs.readdirSync(path.dirname(file))).toEqual(['settings.json']);
});
