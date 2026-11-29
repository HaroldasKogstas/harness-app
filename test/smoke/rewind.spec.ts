import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const fixtureId = '4e3d0000-0000-4000-8000-0000000000a1';

test('Rewind on a Prompt of a fixture Session, then Restore conversation: the Prompt is back in the box, and the next Prompt starts an Engine that resumes at the line before it', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const folder = path.join(path.dirname(instance.dataDir), 'rewind-project');
    fs.mkdirSync(folder);
    const project = path.join(instance.claudeDir, 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
    fs.mkdirSync(project, { recursive: true });
    const line = (uuid: string, parentUuid: string | null, second: number, extra: Record<string, unknown>) => ({ uuid, parentUuid, sessionId: fixtureId, entrypoint: 'cli', cwd: folder, isSidechain: false, timestamp: new Date(Date.UTC(2026, 9, 3, 10, 0, second)).toISOString(), ...extra });
    const prompt = (uuid: string, parentUuid: string | null, second: number, text: string) => line(uuid, parentUuid, second, { type: 'user', message: { role: 'user', content: text }, origin: { kind: 'human' } });
    const reply = (uuid: string, parentUuid: string, second: number, text: string) =>
      line(uuid, parentUuid, second, { type: 'assistant', message: { id: `msg-${uuid}`, role: 'assistant', model: 'claude-haiku-4-5', content: [{ type: 'text', text }], stop_reason: 'end_turn' } });
    const lines = [prompt('w-p1', null, 0, 'The first made-up Prompt.'), reply('w-r1', 'w-p1', 1, 'The first reply.'), prompt('w-p2', 'w-r1', 2, 'The second made-up Prompt.'), reply('w-r2', 'w-p2', 3, 'The second reply.')];
    fs.writeFileSync(path.join(project, `${fixtureId}.jsonl`), lines.map((item) => `${JSON.stringify(item)}\n`).join(''));
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await page.getByTestId('sidebar-list').locator(`[data-session="${fixtureId}"]`).click();
    const chat = page.getByTestId('chat-column');
    await expect(chat.getByTestId('chat-header')).toContainText('rewind-project');

    const second = chat.getByTestId('prompt').filter({ hasText: 'The second made-up Prompt.' });
    await second.hover();
    await second.getByRole('button', { name: 'Rewind' }).click();
    const menu = page.getByRole('dialog', { name: 'Rewind' });
    await menu.getByRole('menuitem', { name: 'Restore conversation' }).click();
    await expect(menu).toBeHidden();
    await expect(page.getByRole('textbox', { name: 'Prompt' })).toHaveText('The second made-up Prompt.');
    await expect(chat.getByTestId('prompt').filter({ hasText: 'The second made-up Prompt.' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Send' }).click();
    await expect
      .poll(() => {
        const file = path.join(instance.claudeDir, 'fake-engine-starts.jsonl');
        return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
      })
      .toMatch(/--resume-session-at[^\n]*w-r1/);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
