import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow } from '../helpers/window.ts';

test('F2 and a double-click on the Tab label rename the Session of the active Tab, and F2 on the selected Sidebar row renames it too', async () => {
  const instance = await createTestInstance();
  instance.seedFakeEngine();
  instance.build();
  const harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
  try {
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const box = page.getByRole('textbox', { name: 'Prompt' });
    await box.fill('Hello');
    await box.press('Enter');
    await expect(page.getByTestId('reply')).toHaveText('mpor', { timeout: 15000 });

    await box.press('F2');
    const field = page.getByRole('textbox', { name: 'Session name' });
    await field.fill('Release notes');
    await field.press('Enter');
    await expect(page.getByRole('tab', { name: /Release notes/ })).toBeVisible({ timeout: 15000 });

    await page.getByRole('tab', { name: /Release notes/ }).getByText('Release notes').dblclick();
    await field.fill('Changelog');
    await field.press('Enter');
    await expect(page.getByRole('tab', { name: /Changelog/ })).toBeVisible({ timeout: 15000 });

    await page.getByRole('option', { name: /Changelog/ }).click();
    await page.keyboard.press('F2');
    await field.fill('Roadmap');
    await field.press('Enter');
    await expect(page.getByRole('option', { name: /Roadmap/ })).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('tab', { name: /Roadmap/ })).toBeVisible();
  } finally {
    await harness.close();
    instance.dispose();
  }
});
