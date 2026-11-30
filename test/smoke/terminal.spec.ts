import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { createTestInstance, oldLook, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const shownScreen = (page: Page) => page.locator('[data-testid="terminal"]:visible .xterm-rows');

async function run(page: Page, command: string): Promise<void> {
  await expect(shownScreen(page)).toContainText('PS ', { timeout: 20000 });
  await page.keyboard.type(command);
  await page.keyboard.press('Enter');
}

test('Ctrl+` opens the terminal pane with a PowerShell with no security policy error, echo runs in two Terminals, and both screens come back after a Tab switch and a reload', async () => {
  const instance = await createTestInstance({ settings: oldLook });
  instance.seedFakeEngine();
  instance.build();
  let harness: HarnessWindow | undefined;
  try {
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    const policyErrors: string[] = [];
    page.on('console', (message) => {
      if (message.text().includes('Content Security Policy')) policyErrors.push(message.text());
    });
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await page.getByRole('textbox', { name: 'Prompt' }).fill('Hello');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByTestId('chat-column').getByTestId('reply')).toHaveText('mpor', { timeout: 15000 });

    await page.getByRole('textbox', { name: 'Prompt' }).press('Control+Backquote');
    const pane = page.getByTestId('terminal-pane');
    await expect(pane).toBeVisible();
    await run(page, "echo ('first'+'-screen')");
    await expect(shownScreen(page)).toContainText('first-screen');
    await page.screenshot({ path: path.join(repo, 'test-results', 'terminal-pane-first.png') });
    expect(policyErrors).toEqual([]);

    await pane.getByRole('button', { name: 'New Terminal', exact: true }).click();
    await expect(pane.getByRole('tab')).toHaveCount(2);
    await run(page, "echo ('second'+'-screen')");
    await expect(shownScreen(page)).toContainText('second-screen');
    await page.screenshot({ path: path.join(repo, 'test-results', 'terminal-pane.png') });

    await page.keyboard.press('Control+Backquote');
    await expect(pane).toHaveCount(0);
    await expect(page.getByRole('textbox', { name: 'Prompt' })).toBeFocused();
    await page.keyboard.press('Control+Backquote');
    await expect(pane).toBeVisible();

    await page.getByRole('button', { name: 'New Tab' }).click();
    await expect(pane).toHaveCount(0);
    await page.keyboard.press('Control+1');
    await expect(shownScreen(page)).toContainText('second-screen');

    await page.reload();
    await expect(shownScreen(page)).toContainText('second-screen', { timeout: 15000 });
    await pane.getByRole('tab').first().click();
    await expect(shownScreen(page)).toContainText('first-screen');
    await pane.getByRole('tab').first().click();
    await page.keyboard.press('Control+F');
    const find = pane.getByRole('textbox', { name: 'Find in the output' });
    await expect(find).toBeFocused();
    await find.fill('first');
    await page.keyboard.press('F3');
    await page.keyboard.press('Shift+F3');
    await page.keyboard.press('Escape');
    await expect(find).toHaveCount(0);
    await page.keyboard.type("echo ('still'+'-alive')");
    await page.keyboard.press('Enter');
    await expect(shownScreen(page)).toContainText('still-alive');
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
