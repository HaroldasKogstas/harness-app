import path from 'node:path';
import { expect, test } from '@playwright/test';
import { sendToServer } from '../helpers/client.ts';
import { createTestInstance, oldLook, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

test('on the New Session page the Stats summary has the same left and right edges as the form, at each window size and main zoom', async () => {
  const instance = await createTestInstance({ settings: oldLook });
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const form = page.getByRole('region', { name: 'Launch options' });
    const stats = page.getByTestId('summary-area').getByRole('region', { name: 'Stats' });
    await expect(stats).toBeVisible({ timeout: 15000 });

    for (const [width, height] of [
      [900, 600],
      [1400, 800],
    ] as const) {
      await app.evaluate(({ BrowserWindow }, size) => {
        BrowserWindow.getAllWindows()[0]?.setMinimumSize(800, 500);
        BrowserWindow.getAllWindows()[0]?.setContentSize(size.width, size.height);
      }, { width, height });
      await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width);
      for (const zoom of [67, 100, 150]) {
        await sendToServer(instance, { type: 'settings-change', key: 'panelZoom', value: zoom === 100 ? {} : { main: zoom } });
        await expect.poll(() => page.locator('[data-panel="main"]').evaluate((element) => Math.round((element.currentCSSZoom ?? 1) * 100))).toBe(zoom);
        const at = `${width}x${height} at ${zoom} %`;
        const edges = async (): Promise<number[]> => {
          const [a, b] = [await form.boundingBox(), await stats.boundingBox()];
          return a === null || b === null ? [] : [Math.round(a.x), Math.round(a.x + a.width), Math.round(b.x), Math.round(b.x + b.width)];
        };
        await expect.poll(async () => {
          const [formLeft, formRight, statsLeft, statsRight] = await edges();
          return [Math.abs((statsLeft ?? 0) - (formLeft ?? 1)) <= 1, Math.abs((statsRight ?? 0) - (formRight ?? 1)) <= 1];
        }, at).toEqual([true, true]);
        const main = await page.getByTestId('main-area').boundingBox();
        const [, , statsLeft, statsRight] = await edges();
        expect(main !== null && (statsLeft ?? 0) > main.x && (statsRight ?? Infinity) < main.x + main.width, `inside the main area at ${at}`).toBe(true);
        if (width === 1400 && zoom === 100) await page.screenshot({ path: path.join(repo, 'test-results', 'a1-new-session.png') });
        if (width === 900 && zoom === 150) await page.screenshot({ path: path.join(repo, 'test-results', 'a1-new-session-900-150.png') });
      }
    }
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
