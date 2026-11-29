import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow } from '../helpers/window.ts';

test('Up and Down browse the Prompts of the Session, and an edited recalled Prompt cleared with Ctrl+C comes back as unsent', async () => {
  const instance = await createTestInstance();
  instance.seedFakeEngine();
  instance.build();
  const harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
  try {
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const box = page.getByRole('textbox', { name: 'Prompt' });
    const send = async (text: string): Promise<void> => {
      await box.fill(text);
      await box.press('Enter');
      const input = path.join(instance.claudeDir, 'fake-engine-input.jsonl');
      await expect.poll(() => fs.existsSync(input) && fs.readFileSync(input, 'utf8').includes(JSON.stringify(text)), { timeout: 15000 }).toBe(true);
      await expect(page.getByRole('button', { name: 'Send' })).toBeVisible({ timeout: 15000 });
      await box.fill('/stop');
      await box.press('Escape');
      await box.press('Enter');
    };
    await send('Alpha');
    await send('Beta');
    await send('Gamma');

    await box.fill('My draft');
    await page.waitForTimeout(700);
    await box.press('ArrowUp');
    await expect(box).toHaveText('Gamma');
    await box.press('ArrowUp');
    await expect(box).toHaveText('Beta');
    await box.press('ArrowUp');
    await expect(box).toHaveText('Alpha');
    await box.press('ArrowDown');
    await expect(box).toHaveText('Beta');

    await box.press('End');
    await box.pressSequentially(' edited');
    await box.press('Control+c');
    await expect(box).toHaveText('My draft');

    await box.press('Home');
    await box.press('ArrowUp');
    await expect(box).toHaveText('Beta edited');
    await expect(page.getByTestId('unsent-mark')).toHaveText('unsent');
    await page.screenshot({ path: path.join(repo, 'test-results', 'history-unsent.png') });
  } finally {
    await harness.close();
    instance.dispose();
  }
});
