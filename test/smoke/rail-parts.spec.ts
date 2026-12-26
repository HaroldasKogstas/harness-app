import path from 'node:path';
import { expect, test } from '@playwright/test';
import { sendToServer } from '../helpers/client.ts';
import { createTestInstance, oldLook, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const sessionId = '00000000-0000-4000-8000-000000000000';

test('the Map, the Timeline, and the Modules show by default, "Add module" adds a rail part and Remove takes it out, the Tab strip button hides and shows the whole rail, and all of it stays after a reload', async () => {
  const instance = await createTestInstance({ settings: oldLook });
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    instance.build();
    harness = await launchWindow(instance);
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1700, 900));
    await sendToServer(instance, { type: 'open-session', sessionId });
    const rail = page.getByTestId('rail');
    const info = rail.getByRole('region', { name: 'Environment' });
    const map = rail.getByRole('region', { name: 'Map' });
    const pulse = rail.getByRole('region', { name: 'Pulse' });
    const hide = page.getByRole('button', { name: 'Hide the Session rail' });
    const show = page.getByRole('button', { name: 'Show the Session rail' });
    await expect(info).toBeVisible({ timeout: 15000 });
    await expect(map).toBeVisible();
    await expect(rail.getByRole('region', { name: 'Timeline' })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Rail parts' })).toHaveCount(0);
    const infoBox = await info.boundingBox();
    const mapBox = await map.boundingBox();
    expect((mapBox?.x ?? 0) + (mapBox?.width ?? 0)).toBeLessThanOrEqual(infoBox?.x ?? 0);

    await rail.locator('[data-rail-column="1"]').getByRole('button', { name: 'Add module' }).click();
    const added = page.getByRole('menu', { name: 'Add module' });
    await expect(added.getByRole('menuitem', { name: 'Flow' })).toBeVisible();
    await expect(added.getByRole('menuitem', { name: 'Radar' })).toBeVisible();
    await added.getByRole('menuitem', { name: 'Pulse' }).click();
    await expect(pulse).toBeVisible();
    expect(await pulse.evaluate((element) => element.closest<HTMLElement>('[data-rail-column]')?.dataset.railColumn)).toBe('1');
    await page.screenshot({ path: path.join(repo, 'test-results', 'rail-parts-added.png') });

    await map.getByRole('heading', { name: 'Map' }).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Remove' }).click();
    await expect(map).toHaveCount(0);

    const strip = await page.getByTestId('tab-strip').boundingBox();
    const button = await hide.boundingBox();
    const tabFilter = await page.getByTestId('tab-filter').boundingBox();
    const settings = await page.getByTestId('top-settings').boundingBox();
    const windowButtons = await page.getByTestId('window-buttons').boundingBox();
    expect((windowButtons?.x ?? 0) - (settings?.x ?? 0) - (settings?.width ?? 0)).toBeGreaterThanOrEqual(0);
    expect((windowButtons?.x ?? 0) - (settings?.x ?? 0) - (settings?.width ?? 0)).toBeLessThan(10);
    expect((settings?.x ?? 0) - (tabFilter?.x ?? 0) - (tabFilter?.width ?? 0)).toBeGreaterThanOrEqual(0);
    expect((settings?.x ?? 0) - (tabFilter?.x ?? 0) - (tabFilter?.width ?? 0)).toBeLessThan(10);
    expect((tabFilter?.x ?? 0) - (button?.x ?? 0) - (button?.width ?? 0)).toBeGreaterThanOrEqual(0);
    expect((tabFilter?.x ?? 0) - (button?.x ?? 0) - (button?.width ?? 0)).toBeLessThan(10);
    expect((settings?.y ?? 0) + (settings?.height ?? 0)).toBeLessThanOrEqual((strip?.y ?? 0) + (strip?.height ?? 0));
    expect((button?.y ?? 0) + (button?.height ?? 0)).toBeLessThanOrEqual((strip?.y ?? 0) + (strip?.height ?? 0));

    await hide.click();
    await expect(rail).toHaveCount(0);
    await page.reload();
    await expect(show).toBeVisible({ timeout: 15000 });
    await expect(rail).toHaveCount(0);
    await show.click();
    await expect(info).toBeVisible();
    await expect(pulse).toBeVisible();
    await expect(map).toHaveCount(0);

    await page.getByRole('textbox', { name: 'Prompt' }).press('Control+Shift+BracketRight');
    await expect(rail).toHaveCount(0);
    await expect(show).toBeVisible();
    await page.getByRole('textbox', { name: 'Prompt' }).press('Control+Shift+BracketRight');
    await expect(info).toBeVisible();

    await rail.getByRole('region', { name: 'Context' }).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Remove' }).click();
    await expect(rail.getByRole('region', { name: 'Context' })).toHaveCount(0);
    await hide.click();
    const box = page.getByRole('textbox', { name: 'Prompt' });
    await box.fill('/context');
    await box.press('Escape');
    await box.press('Enter');
    await expect(rail.getByRole('region', { name: 'Context' })).toBeVisible();
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
