import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow } from '../helpers/window.ts';

test('a stash comes back after a send, the side store keeps it over a reload, and a second stash sends the first to the unsent drafts of the Ctrl+R list', async () => {
  const instance = await createTestInstance();
  instance.seedFakeEngine();
  instance.build();
  const harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
  try {
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const box = page.getByRole('textbox', { name: 'Prompt' });
    const chip = page.getByRole('button', { name: 'Stashed' });

    await box.fill('Stash me');
    await box.press('Control+s');
    await expect(box).toHaveText('');
    await expect(chip).toBeVisible();

    await box.fill('Hello');
    await box.press('Enter');
    await expect(box).toHaveText('Stash me');
    await expect(chip).toHaveCount(0);
    const input = path.join(instance.claudeDir, 'fake-engine-input.jsonl');
    await expect.poll(() => fs.existsSync(input) && fs.readFileSync(input, 'utf8').includes('"Hello"'), { timeout: 15000 }).toBe(true);
    await expect(page.getByRole('button', { name: 'Send' })).toBeVisible({ timeout: 15000 });

    await box.press('Control+s');
    await expect(chip).toBeVisible();
    await page.reload();
    await expect(chip).toBeVisible();

    await box.fill('Second');
    await box.press('Control+s');
    await expect(box).toHaveText('');
    await box.press('Control+r');
    await expect(page.getByRole('option').filter({ hasText: 'Stash me' })).toContainText('unsent');
    await page.screenshot({ path: path.join(repo, 'test-results', 'history-search.png') });
    await page.keyboard.press('Escape');
    await chip.click();
    await expect(box).toHaveText('Second');
  } finally {
    await harness.close();
    instance.dispose();
  }
});
