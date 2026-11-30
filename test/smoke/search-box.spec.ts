import { expect, test, type Page } from '@playwright/test';
import { sendToServer } from '../helpers/client.ts';
import { createTestInstance, oldLook } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const facts = (page: Page) =>
  page.getByRole('searchbox', { name: 'Search Sessions' }).evaluate((element) => {
    const input = element as HTMLInputElement;
    const style = getComputedStyle(input);
    const probe = document.createElement('span');
    probe.textContent = input.placeholder;
    probe.style.font = style.font;
    probe.style.letterSpacing = style.letterSpacing;
    probe.style.position = 'absolute';
    probe.style.visibility = 'hidden';
    probe.style.whiteSpace = 'nowrap';
    input.parentElement?.appendChild(probe);
    const text = probe.getBoundingClientRect().width;
    probe.remove();
    const hint = input.parentElement?.querySelector('kbd');
    return { whole: text <= input.getBoundingClientRect().width + 0.5, hint: hint != null && hint.getBoundingClientRect().width > 0, overflow: style.textOverflow };
  });

test('the placeholder of the Sidebar search box shows whole at the default width, and the key hint goes away before it cuts the placeholder', async () => {
  const instance = await createTestInstance({ settings: oldLook });
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    instance.build();
    harness = await launchWindow(instance);
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1400, 800));
    await expect(page.getByRole('searchbox', { name: 'Search Sessions' })).toBeVisible({ timeout: 15000 });

    expect((await facts(page)).whole, 'whole at the default width').toBe(true);
    expect((await facts(page)).overflow).toBe('ellipsis');

    for (const [zoom, width] of [67, 100, 150].flatMap((zoom) => [220, 320, 480].map((width) => [zoom, width] as const))) {
      if (width === 220) {
        await sendToServer(instance, { type: 'settings-change', key: 'panelZoom', value: zoom === 100 ? {} : { sidebar: zoom } });
        await expect.poll(() => page.locator('[data-panel="sidebar"]').evaluate((element) => Math.round((element.currentCSSZoom ?? 1) * 100))).toBe(zoom);
      }
      await sendToServer(instance, { type: 'rail', sidebarWidth: width });
      await expect.poll(async () => Math.round((await page.getByTestId('sidebar').boundingBox())?.width ?? 0)).toBeGreaterThanOrEqual(width - 1);
      const now = await facts(page);
      if (now.hint) expect(now.whole, `whole beside the hint at ${width} px and ${zoom} %`).toBe(true);
      if (width === 480 && zoom <= 100) expect(now, `hint and whole text at ${width} px and ${zoom} %`).toMatchObject({ hint: true, whole: true });
    }
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
