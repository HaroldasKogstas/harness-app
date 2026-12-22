import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const shownScreen = (page: Page) => page.locator('[data-testid="terminal"]:visible .xterm-rows');

test('Move to terminal runs claude --resume in the pane with a locked Tab and Move back; Move back waits while the CLI works, then ends it, and the Tab unlocks', async () => {
  const instance = await createTestInstance();
  instance.seedFakeEngine();
  fs.mkdirSync(path.join(instance.claudeDir, 'sessions'), { recursive: true });
  instance.build();
  let harness: HarnessWindow | undefined;
  try {
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await page.getByRole('textbox', { name: 'Prompt' }).fill('Hello');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByTestId('chat-column').getByTestId('reply')).toHaveText('mpor', { timeout: 15000 });

    await page.getByRole('textbox', { name: 'Prompt' }).press('Alt+Enter');
    await page.getByRole('menu', { name: 'Session menu' }).getByRole('menuitem', { name: 'Open in', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Terminal pane' }).click();

    await expect(page.getByTestId('fallback-banner')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('tab-lock')).toBeVisible();
    await expect(shownScreen(page)).toContainText('fake cli resumed', { timeout: 15000 });
    const call = fs
      .readFileSync(path.join(instance.claudeDir, 'fake-cli-calls.jsonl'), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { args: string[]; noUpdates: boolean })
      .at(-1);
    expect(call?.args[0]).toBe('--resume');
    expect(call?.noUpdates).toBe(true);
    await expect(page.getByTestId('sidebar-list').getByTestId('terminal-icon')).toHaveCount(1);
    await page.screenshot({ path: path.join(repo, 'test-results', 'terminal-fallback.png') });

    const back = page.getByRole('button', { name: 'Move back' });
    await page.locator('[data-testid="terminal"]:visible').click();
    await page.keyboard.type('busy');
    await page.keyboard.press('Enter');
    await expect(back).toBeDisabled({ timeout: 15000 });
    await page.keyboard.type('idle');
    await page.keyboard.press('Enter');
    await expect(back).toBeEnabled({ timeout: 15000 });
    await back.click();

    await expect(page.getByTestId('fallback-banner')).toHaveCount(0, { timeout: 15000 });
    await expect(page.getByTestId('tab-lock')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Send' })).toBeVisible();
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
