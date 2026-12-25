import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { newSessionStateOf } from '@harness/protocol/launch';
import { sendToServer, snapshotOf } from '../helpers/client.ts';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

test('a New Session Draft left for the Search page shows with Up in a new Tab on another folder, and Back in its Tab shows the form with the Draft again', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    const root = path.dirname(instance.dataDir);
    const first = path.join(root, 'alpha-project');
    const second = path.join(root, 'beta-project');
    for (const folder of [first, second]) fs.mkdirSync(folder);
    instance.build();
    harness = await launchWindow(instance);
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const box = page.getByRole('textbox', { name: 'Prompt' });
    const draft = 'Fix the build of the demo';

    await sendToServer(instance, { type: 'tab-new-session', folder: first });
    await expect.poll(async () => (await snapshotOf(instance)).tabs.tabs.map((tab) => newSessionStateOf(tab.page?.state).folder)).toEqual([first]);
    await box.click();
    await page.keyboard.type(draft);
    await expect(box).toHaveText(draft);
    await page.getByTestId('page-buttons').getByRole('button', { name: 'Search', exact: true }).click();
    await expect(page.getByRole('searchbox', { name: 'Main box' })).toBeVisible();

    await sendToServer(instance, { type: 'tab-new-session', folder: second, newTab: true });
    await expect(page.getByTestId('tab')).toHaveCount(2);
    await expect(page.getByTestId('tab').nth(1)).toHaveAttribute('aria-selected', 'true');
    await expect(box).toHaveText('');
    await expect(async () => {
      await box.press('ArrowUp');
      await expect(box).toHaveText(draft, { timeout: 500 });
    }).toPass({ timeout: 15000 });
    await expect(page.getByTestId('unsent-mark')).toHaveText('unsent');
    await page.screenshot({ path: path.join(repo, 'test-results', 'left-draft-up.png') });

    await page.getByTestId('tab').first().click();
    await expect(page.getByRole('searchbox', { name: 'Main box' })).toBeVisible();
    await page.keyboard.press('Alt+Shift+ArrowLeft');
    await expect(box).toHaveText(draft);
    const tabs = (await snapshotOf(instance)).tabs;
    expect(newSessionStateOf(tabs.tabs.find((tab) => tab.id === tabs.active)?.page?.state).folder).toBe(first);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
