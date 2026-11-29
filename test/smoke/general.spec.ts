import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';
import { choose } from '../helpers/controls.ts';

test('the General section writes Zoom to settings.json, and its Autostart switch uses the stub entry of the test instance, never Windows', async () => {
  const instance = await createTestInstance();
  instance.seedFakeEngine();
  instance.build();
  let harness: HarnessWindow | undefined;
  try {
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await page.getByTestId('top-module').getByRole('button', { name: 'Settings' }).click();
    const settings = page.getByTestId('page');
    await expect(settings.getByRole('heading', { name: 'General' })).toBeVisible();

    const autostart = settings.getByRole('switch', { name: 'Autostart' });
    await expect(autostart).toBeChecked();
    await autostart.click();
    await expect(autostart).not.toBeChecked();
    await expect.poll(() => fs.existsSync(path.join(instance.dataDir, 'autostart-stub.json')) && fs.readFileSync(path.join(instance.dataDir, 'autostart-stub.json'), 'utf8')).toBe('{"on":false}');

    await choose(settings.getByRole('combobox', { name: 'Zoom' }), '125');
    await expect.poll(() => (JSON.parse(fs.readFileSync(path.join(instance.dataDir, 'settings.json'), 'utf8')) as { zoom?: number }).zoom).toBe(125);
    await page.screenshot({ path: path.join(repo, 'test-results', 'general-section.png') });
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
