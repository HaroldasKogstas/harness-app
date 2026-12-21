import { expect, test } from '@playwright/test';
import { createTestInstance } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

test('keys that you type at once after Ctrl+T or Ctrl+Shift+F go into the box of the new Tab or page, and no key is lost', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.build();
    harness = await launchWindow(instance);
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const prompt = page.getByRole('textbox', { name: 'Prompt' });
    await expect(prompt).toBeFocused({ timeout: 15000 });

    await page.keyboard.press('Control+t');
    await page.keyboard.type('Fix');
    await expect(page.getByRole('tab')).toHaveCount(2);
    await expect(prompt).toHaveText('Fix');
    await expect(prompt).toBeFocused();
    await page.getByRole('tab').first().click();
    await expect(prompt).toHaveText('');

    await page.keyboard.press('Control+Shift+F');
    await page.keyboard.type('demo');
    const main = page.getByRole('searchbox', { name: 'Main box' });
    await expect(main).toHaveValue('demo');
    await expect(main).toBeFocused();
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
