import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const fixtureId = '5ee70000-0000-4000-8000-0000000000a1';

test('a turn that ends while the window has no focus leaves the Session Unread; the focus makes it seen, and the Session menu marks it unread and read', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const folder = path.join(path.dirname(instance.dataDir), 'seen-project');
    fs.mkdirSync(folder);
    const project = path.join(instance.claudeDir, 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
    fs.mkdirSync(project, { recursive: true });
    const lines = [
      { type: 'user', uuid: 's-p1', parentUuid: null, sessionId: fixtureId, entrypoint: 'cli', cwd: folder, timestamp: '2026-10-03T10:00:00.000Z', message: { role: 'user', content: 'The made-up start.' }, origin: { kind: 'human' } },
      { type: 'assistant', uuid: 's-r1', parentUuid: 's-p1', sessionId: fixtureId, entrypoint: 'cli', cwd: folder, timestamp: '2026-10-03T10:00:05.000Z', message: { role: 'assistant', model: 'claude-haiku-4-5', content: [{ type: 'text', text: 'A made-up reply.' }], stop_reason: 'end_turn' } },
    ];
    fs.writeFileSync(path.join(project, `${fixtureId}.jsonl`), lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page, app } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const row = page.getByTestId('sidebar-list').locator(`[data-session="${fixtureId}"]`);
    const dot = row.getByTestId('state-dot');
    const menu = page.getByRole('menu', { name: 'Session menu' });
    await expect(row).toBeVisible();
    await expect(dot).toHaveCount(0);

    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.send('away', false));
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await row.click();
    await expect(page.getByTestId('chat-column').getByTestId('chat-header')).toContainText('seen-project');
    await page.getByRole('textbox', { name: 'Prompt' }).fill('Go on.');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByTestId('chat-column').getByTestId('reply').last()).toHaveText('mpor', { timeout: 15000 });
    await expect(dot).toHaveClass(/dot-unread/);

    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(dot).toHaveCount(0);

    await row.click({ button: 'right' });
    await menu.getByRole('menuitem', { name: 'Mark as unread' }).click();
    await expect(dot).toHaveClass(/dot-unread/);
    await row.click({ button: 'right' });
    await menu.getByRole('menuitem', { name: 'Mark as read' }).click();
    await expect(dot).toHaveCount(0);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
