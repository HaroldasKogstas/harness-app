import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const shownScreen = (page: Page) => page.locator('[data-testid="terminal"]:visible .xterm-rows');

async function slash(page: Page, command: string): Promise<void> {
  const box = page.getByRole('textbox', { name: 'Prompt' });
  await box.fill(command);
  await box.press('Enter');
}

test('/login runs claude auth login in its own Terminal, which closes on success and stays open on a failure; /plugin makes a dialog run that the Sidebar hides', async () => {
  const instance = await createTestInstance();
  instance.seedFakeEngine();
  instance.build();
  let harness: HarnessWindow | undefined;
  try {
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await page.getByRole('textbox', { name: 'Prompt' }).fill('Hello');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByTestId('chat-column').getByTestId('reply')).toHaveText('mpor', { timeout: 15000 });
    const pane = page.getByTestId('terminal-pane');
    const calls = (): Array<{ args: string[]; noUpdates: boolean }> => {
      const file = path.join(instance.claudeDir, 'fake-cli-calls.jsonl');
      return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as { args: string[]; noUpdates: boolean }) : [];
    };

    await slash(page, '/login');
    await expect.poll(() => calls().map((call) => call.args)).toEqual([['auth', 'login']]);
    expect(calls()[0]?.noUpdates).toBe(true);
    await expect(pane.getByRole('tab')).toHaveCount(0, { timeout: 15000 });

    fs.writeFileSync(path.join(instance.claudeDir, 'fake-cli-exit.txt'), '1');
    await slash(page, '/login');
    await expect(pane.getByRole('tab')).toHaveCount(1);
    await expect(pane.getByRole('status')).toHaveText('The program ended with code 1.', { timeout: 15000 });
    await expect(shownScreen(page)).toContainText('fake claude auth login ends with code 1');
    await pane.getByRole('button', { name: /^Close / }).click();
    await expect(pane.getByRole('tab')).toHaveCount(0);

    await slash(page, '/plugin');
    await expect(pane.getByRole('tab')).toHaveCount(1);
    await expect(shownScreen(page)).toContainText('fake dialog /plugin');
    const dialog = calls().at(-1)?.args ?? [];
    expect(dialog.slice(0, 1).concat(dialog.slice(2))).toEqual(['--session-id', '/plugin']);
    await page.waitForTimeout(1500);
    await expect(page.getByTestId('sidebar-list').locator(`[data-session="${dialog[1]}"]`)).toHaveCount(0);
    await page.screenshot({ path: path.join(repo, 'test-results', 'dialog-run.png') });
    await page.keyboard.type('/exit');
    await page.keyboard.press('Enter');
    await expect(pane.getByRole('tab')).toHaveCount(0, { timeout: 15000 });
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
