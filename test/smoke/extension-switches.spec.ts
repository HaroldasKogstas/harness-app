import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { createTestInstance, type TestInstance } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

async function openExtensions(page: Page): Promise<void> {
  await page.getByTestId('top-module').getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: 'Extensions' }).click();
}

async function relaunch(harness: HarnessWindow, instance: TestInstance): Promise<HarnessWindow> {
  await harness.close();
  const next = await launchWindow(instance);
  await next.page.waitForURL(`http://127.0.0.1:${instance.port}/`);
  return next;
}

test('the Extensions switch of stats hides its Sidebar button and its section after a reload, and brings them back when it is on again', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    instance.build();
    harness = await launchWindow(instance);
    await harness.page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const stats = (page: Page) => page.getByTestId('top-module').getByRole('button', { name: 'Stats' });
    await expect(stats(harness.page)).toBeVisible();

    await openExtensions(harness.page);
    await harness.page.getByRole('switch', { name: 'Stats' }).click();
    await expect(harness.page.getByTestId('page').getByRole('status')).toContainText('short restart');
    const saved = () => JSON.parse(fs.readFileSync(path.join(instance.dataDir, 'settings.json'), 'utf8')).extensions;
    await expect.poll(saved).toEqual({ stats: false });

    harness = await relaunch(harness, instance);
    await expect(harness.page.getByTestId('top-module').getByRole('button', { name: 'Settings' })).toBeVisible();
    await expect(stats(harness.page)).toHaveCount(0);
    await openExtensions(harness.page);
    await expect(harness.page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: 'Stats' })).toHaveCount(0);
    await harness.page.getByRole('switch', { name: 'Stats' }).click();
    await expect.poll(saved).toBeUndefined();

    harness = await relaunch(harness, instance);
    await expect(stats(harness.page)).toBeVisible();
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
