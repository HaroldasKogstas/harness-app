import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { clipboardText, launchWindow } from '../helpers/window.ts';

test('the folder of the Session Module opens the Path menu: Copy path copies the folder, a folder has no Open in editor, and Attach as context puts it in the Draft as a pill', async () => {
  const instance = await createTestInstance();
  instance.seedFakeEngine();
  instance.build();
  const harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
  try {
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const box = page.getByRole('textbox', { name: 'Prompt' });
    const input = path.join(instance.claudeDir, 'fake-engine-input.jsonl');
    await box.fill('Alpha');
    await box.press('Enter');
    await expect.poll(() => fs.existsSync(input) && fs.readFileSync(input, 'utf8').includes('"Alpha"'), { timeout: 15000 }).toBe(true);
    await expect(page.getByRole('button', { name: 'Send' })).toBeVisible({ timeout: 15000 });

    const folderButton = page.getByRole('button', { name: 'Path menu of the Session folder' });
    const folder = (await folderButton.textContent()) ?? '';
    expect(folder).toContain('harness-scratch');
    await folderButton.click();
    await expect(page.getByRole('menuitem')).toHaveText(['Attach as context', 'Show in Explorer', 'Copy path']);
    await page.getByRole('menuitem', { name: 'Copy path' }).click();
    await expect.poll(() => clipboardText(instance)).toBe(folder);

    await folderButton.click();
    await page.getByRole('menuitem', { name: 'Attach as context' }).click();
    await expect(box.locator('[data-mention]')).toHaveText(`@${folder.replaceAll(path.sep, '/')}`);
  } finally {
    await harness.close();
    instance.dispose();
  }
});
