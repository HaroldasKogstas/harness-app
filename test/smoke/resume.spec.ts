import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { sendToServer, snapshotOf } from '../helpers/client.ts';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const fixtureId = '5e55a0f1-0000-4000-8000-0000000000f1';

test('a Prompt to a fixture Session starts the fake Engine with resume and the stored permission mode', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const folder = path.join(path.dirname(instance.dataDir), 'resume-project');
    fs.mkdirSync(folder);
    const project = path.join(instance.claudeDir, 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
    fs.mkdirSync(project, { recursive: true });
    const line = { type: 'user', uuid: 'f-p1', parentUuid: null, sessionId: fixtureId, entrypoint: 'cli', cwd: folder, timestamp: '2026-10-03T10:00:00.000Z', message: { role: 'user', content: 'The made-up start.' }, origin: { kind: 'human' } };
    fs.writeFileSync(path.join(project, `${fixtureId}.jsonl`), `${JSON.stringify(line)}\n`);
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await page.getByTestId('sidebar-list').locator(`[data-session="${fixtureId}"]`).click();
    await expect(page.getByTestId('chat-column').getByTestId('chat-header')).toContainText('resume-project');
    await sendToServer(instance, { type: 'launch-change', sessionId: fixtureId, change: { permissionMode: 'acceptEdits' } });

    await page.getByRole('textbox', { name: 'Prompt' }).fill('Go on.');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByTestId('chat-column').getByTestId('reply')).toHaveText('mpor', { timeout: 15000 });

    const starts = fs.readFileSync(path.join(instance.claudeDir, 'fake-engine-starts.jsonl'), 'utf8').trim().split('\n').map((text) => JSON.parse(text) as string[]);
    expect(starts.at(-1)).toEqual(expect.arrayContaining([`--resume=${fixtureId}`, '--permission-mode=acceptEdits']));
    expect(fs.readdirSync(project)).toEqual([`${fixtureId}.jsonl`]);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});

test('an Engine that ends by itself after its reply leaves the Prompt box open, and the next Prompt resumes the Session in a new Engine', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    fs.appendFileSync(path.join(instance.claudeDir, 'fake-engine-run.jsonl'), `${JSON.stringify({ dir: 'exit', line: {} })}\n`);
    const folder = path.join(path.dirname(instance.dataDir), 'resume-project');
    fs.mkdirSync(folder);
    const project = path.join(instance.claudeDir, 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
    fs.mkdirSync(project, { recursive: true });
    const line = { type: 'user', uuid: 'f-p1', parentUuid: null, sessionId: fixtureId, entrypoint: 'cli', cwd: folder, timestamp: '2026-10-03T10:00:00.000Z', message: { role: 'user', content: 'The made-up start.' }, origin: { kind: 'human' } };
    fs.writeFileSync(path.join(project, `${fixtureId}.jsonl`), `${JSON.stringify(line)}\n`);
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await page.getByTestId('sidebar-list').locator(`[data-session="${fixtureId}"]`).click();
    await expect(page.getByTestId('chat-column').getByTestId('chat-header')).toContainText('resume-project');
    const box = page.getByRole('textbox', { name: 'Prompt' });

    await box.fill('Go on.');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByTestId('chat-column').getByTestId('reply')).toHaveText('mpor', { timeout: 15000 });
    await expect.poll(async () => (await snapshotOf(instance)).engines[fixtureId], { timeout: 15000 }).toBeUndefined();

    await box.fill('Once more.');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByTestId('chat-column').getByTestId('reply')).toHaveText(['mpor', 'mpor'], { timeout: 15000 });
    const starts = fs.readFileSync(path.join(instance.claudeDir, 'fake-engine-starts.jsonl'), 'utf8').trim().split('\n').map((text) => JSON.parse(text) as string[]);
    expect(starts.filter((args) => args.includes(`--resume=${fixtureId}`))).toHaveLength(2);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
