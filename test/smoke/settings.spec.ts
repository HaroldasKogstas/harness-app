import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';
import { choose } from '../helpers/controls.ts';

test('the gear opens the Settings page, a change and a Reset write only the changed value to settings.json, and Ctrl+Alt+S opens the page with Ctrl+Alt+S in its Keys section', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const file = path.join(instance.dataDir, 'settings.json');
    const saved = (): Record<string, unknown> => JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
    const handEdit = saved();

    await page.getByTestId('top-module').getByRole('button', { name: 'Settings' }).click();
    const settings = page.getByTestId('page');
    await expect(page.getByRole('tab').first()).toContainText('Settings');
    await settings.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: 'Sidebar' }).click();
    await choose(settings.getByRole('combobox', { name: 'Sessions per Project' }), '12');
    await expect.poll(saved).toEqual({ ...handEdit, sessionsPerProject: 12 });

    await settings.getByRole('button', { name: 'Reset Sessions per Project' }).click();
    await expect.poll(saved).toEqual(handEdit);

    fs.writeFileSync(file, JSON.stringify({ ...handEdit, showArchived: true }));
    await expect(settings.getByRole('switch', { name: 'Show archived' })).toBeChecked();

    await page.keyboard.press('Alt+Shift+ArrowLeft');
    await expect(settings.getByRole('heading', { name: 'Settings', level: 1 })).toHaveCount(0);
    await page.keyboard.press('Control+Alt+KeyS');
    await settings.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: 'Keys' }).click();
    await expect(settings.getByRole('table', { name: 'Whole window' }).getByRole('row', { name: /Ctrl\+Alt\+S/ })).toContainText('The Settings page');
    await page.screenshot({ path: path.join(repo, 'test-results', 'settings.png') });
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
