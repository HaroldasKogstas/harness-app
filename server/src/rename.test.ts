import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { ListedSession } from '@harness/protocol/sessions';
import { createRenames } from './rename.ts';

const id = '5e55a0f1-0000-4000-8000-0000000000c1';
let tmp: string;
let claudeFolder: string;
let workFolder: string;
let file: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-rename-'));
  claudeFolder = path.join(tmp, 'claude');
  workFolder = path.join(tmp, 'work');
  fs.mkdirSync(workFolder, { recursive: true });
  const project = path.join(claudeFolder, 'projects', workFolder.replace(/[^a-zA-Z0-9]/g, '-'));
  fs.mkdirSync(project, { recursive: true });
  file = path.join(project, `${id}.jsonl`);
  const base = { isSidechain: false, entrypoint: 'cli', cwd: workFolder, sessionId: id, timestamp: '2026-10-09T10:00:00.000Z' };
  fs.writeFileSync(file, `${JSON.stringify({ ...base, type: 'user', uuid: 'r1', parentUuid: null, message: { role: 'user', content: 'The made-up start.' }, origin: { kind: 'human' } })}\n`);
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

const listed = (): ListedSession => ({ sessionId: id, file, name: 'The made-up start.', project: { path: workFolder, name: 'work', folderGone: false }, folder: workFolder, worktree: null, origin: 'cli', device: null, created: null, lastActivity: null, length: 1, link: null });

test('a rename appends one custom-title line with the trimmed name to the transcript in the given Claude folder, and leaves CLAUDE_CONFIG_DIR as it was', async () => {
  const before = process.env.CLAUDE_CONFIG_DIR;
  const renames = createRenames({ claudeFolder, sessions: { list: () => [listed()], get: (sessionId: string) => [listed()].find((item) => item.sessionId === sessionId) } });
  await renames.rename(id, '  Made-up new name  ');
  const lines = fs.readFileSync(file, 'utf8').trim().split('\n').map((text) => JSON.parse(text) as Record<string, unknown>);
  expect(lines).toHaveLength(2);
  expect(lines[1]).toMatchObject({ type: 'custom-title', customTitle: 'Made-up new name', sessionId: id });
  expect(process.env.CLAUDE_CONFIG_DIR).toBe(before);
});

test('a blank name and a Session that is not in the list give an error and write nothing', async () => {
  const renames = createRenames({ claudeFolder, sessions: { list: () => [listed()], get: (sessionId: string) => [listed()].find((item) => item.sessionId === sessionId) } });
  await expect(renames.rename(id, '   ')).rejects.toThrow('The name is empty.');
  await expect(renames.rename('5e55a0f1-0000-4000-8000-0000000000c2', 'Name')).rejects.toThrow('is not in the Session list');
  expect(fs.readFileSync(file, 'utf8').trim().split('\n')).toHaveLength(1);
});
