import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { scratchSessionFolder } from '../../tools/scratch-sessions.ts';
import { snapshotOf } from '../helpers/client.ts';
import { createTestInstance, type TestInstance } from '../helpers/instance.ts';
import { promptNewSession } from '../helpers/new-session-prompt.ts';

test.describe.configure({ mode: 'serial' });

let instance: TestInstance;
let root: string;
let project: string;
let other: string;

test.beforeAll(async () => {
  instance = await createTestInstance();
  root = path.dirname(instance.dataDir);
  project = path.join(root, 'project');
  other = path.join(root, 'other-project');
  for (const folder of [project, other]) fs.mkdirSync(folder);
  instance.seedFakeEngine();
  const otherSessions = path.join(instance.claudeDir, 'projects', other.replace(/[^a-zA-Z0-9]/g, '-'));
  fs.mkdirSync(otherSessions);
  const sessionId = '5e55a0f1-0000-4000-8000-0000000000d1';
  const line = { type: 'user', uuid: `${sessionId}-p1`, parentUuid: null, sessionId, entrypoint: 'cli', cwd: other, timestamp: '2026-10-01T10:00:00.000Z', message: { role: 'user', content: 'The other work.' } };
  fs.writeFileSync(path.join(otherSessions, `${sessionId}.jsonl`), `${JSON.stringify(line)}\n`);
  instance.build();
  instance.startHost();
});

test.afterAll(async () => {
  await instance.quit();
  instance.dispose();
});

test('the guard sends no Prompt when the New Session page opens on a folder that is not the scratch folder', async () => {
  await expect(promptNewSession(await instance.serverPort(), instance.token(), project, 'Hello', { type: 'tab-new-session' })).rejects.toThrow(`The New Session page is on ${other}, not on the scratch folder ${project}. No Prompt was sent.`);
  expect((await snapshotOf(instance)).engines).toEqual({});
  expect(fs.existsSync(scratchSessionFolder(instance.claudeDir, root, project))).toBe(false);
});

test('a Prompt to a new Session on the scratch folder runs the Engine there and gets a reply', async () => {
  const messages = await promptNewSession(await instance.serverPort(), instance.token(), project, 'Hello');
  expect(messages.find((message) => message.type === 'engine' && message.engine?.state === 'stopped')).toBeUndefined();
  const sessions = scratchSessionFolder(instance.claudeDir, root, project);
  const files = fs.readdirSync(sessions);
  expect(files).toHaveLength(1);
  expect(fs.readFileSync(path.join(sessions, files[0] ?? ''), 'utf8')).toContain('mpor');
  const tabs = (await snapshotOf(instance)).tabs;
  expect(tabs.tabs.find((tab) => tab.id === tabs.active)?.sessionId).toBe(path.basename(files[0] ?? '', '.jsonl'));
});
