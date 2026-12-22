import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const fixtureId = '4e3d0000-0000-4000-8000-0000000000b1';

test('Esc stops a fake run, Up brings the Prompt back with the conversation rewound, and an edit of it sends again', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    fs.copyFileSync(path.join(repo, 'test', 'fixtures', 'runs', 'running.jsonl'), path.join(instance.claudeDir, 'fake-engine-run.jsonl'));
    const folder = path.join(path.dirname(instance.dataDir), 'edit-project');
    fs.mkdirSync(folder);
    const project = path.join(instance.claudeDir, 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
    fs.mkdirSync(project, { recursive: true });
    const line = (uuid: string, parentUuid: string | null, second: number, extra: Record<string, unknown>) => ({ uuid, parentUuid, sessionId: fixtureId, entrypoint: 'cli', cwd: folder, isSidechain: false, timestamp: new Date(Date.UTC(2026, 9, 3, 10, 0, second)).toISOString(), ...extra });
    const prompt = (uuid: string, parentUuid: string | null, second: number, text: string) => line(uuid, parentUuid, second, { type: 'user', message: { role: 'user', content: text }, origin: { kind: 'human' } });
    const reply = (uuid: string, parentUuid: string, second: number, text: string) =>
      line(uuid, parentUuid, second, { type: 'assistant', message: { id: `msg-${uuid}`, role: 'assistant', model: 'claude-haiku-4-5', content: [{ type: 'text', text }], stop_reason: 'end_turn' } });
    const lines = [prompt('e-p1', null, 0, 'The first made-up Prompt.'), reply('e-r1', 'e-p1', 1, 'The first reply.'), prompt('e-p2', 'e-r1', 2, 'The second made-up Prompt.'), reply('e-r2', 'e-p2', 3, 'The second reply.')];
    fs.writeFileSync(path.join(project, `${fixtureId}.jsonl`), lines.map((item) => `${JSON.stringify(item)}\n`).join(''));
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await page.getByTestId('sidebar-list').locator(`[data-session="${fixtureId}"]`).click();
    const chat = page.getByTestId('chat-column');
    await expect(chat.getByTestId('chat-header')).toContainText('edit-project');
    const box = page.getByRole('textbox', { name: 'Prompt' });
    await box.fill('Build it.');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(chat.getByRole('button', { name: /^Working/ })).toBeVisible();
    await box.press('Escape');
    await page.getByRole('dialog', { name: 'Stop Claude?' }).getByRole('button', { name: 'Stop' }).click();
    await expect(chat.getByRole('button', { name: /^Stopped by you/ })).toBeVisible();
    await expect(page.getByTestId('up-hint')).toHaveText('Press Up to edit your last Prompt');
    await box.press('ArrowUp');
    await expect(box).toHaveText('Build it.');
    await box.press('End');
    await box.pressSequentially(' Again.');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(chat.getByTestId('prompt').filter({ hasText: 'Build it. Again.' })).toHaveCount(1);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
