import { expect, test } from '@playwright/test';
import { sendToServer } from '../helpers/client.ts';
import { createTestInstance } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const sessionId = '00000000-0000-4000-8000-000000000000';

test('the lock button locks a Tab, a page button and New Session then open new Tabs, Back does nothing there, and the lock stays after a reload and a reopen', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    instance.build();
    harness = await launchWindow(instance);
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await sendToServer(instance, { type: 'open-session', sessionId });
    const prompt = page.getByRole('textbox', { name: 'Prompt' });
    await expect(prompt).toBeVisible({ timeout: 15000 });
    const tabs = page.getByRole('tab');
    const locked = tabs.first();

    await locked.hover();
    await locked.getByRole('button', { name: 'Lock Tab' }).click();
    await expect(locked.getByRole('button', { name: 'Unlock Tab' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Stats', exact: true }).click();
    await expect(tabs).toHaveCount(2);
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');

    await locked.click();
    await page.getByRole('button', { name: 'New Session', exact: true }).click();
    await expect(tabs).toHaveCount(3);
    await locked.click();
    await page.keyboard.press('Alt+Shift+ArrowLeft');
    await expect(locked).toHaveAttribute('aria-selected', 'true');
    await expect(prompt).toBeVisible();

    await page.reload();
    await expect(tabs.first().getByRole('button', { name: 'Unlock Tab' })).toBeVisible({ timeout: 15000 });
    await tabs.first().click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Close', exact: true }).click();
    await expect(tabs).toHaveCount(2);
    await tabs.first().click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Reopen closed Tab' }).click();
    await expect(tabs).toHaveCount(3);
    await expect(tabs.first().getByRole('button', { name: 'Unlock Tab' })).toBeVisible();
    await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
