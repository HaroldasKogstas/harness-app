import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { sendToServer } from '../helpers/client.ts';
import { createTestInstance, oldLook, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const sessionId = '00000000-0000-4000-8000-000000000000';

const boxOf = async (page: Page, testId: string) => (await page.getByTestId(testId).boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };

async function chatLeft(page: Page): Promise<number> {
  const main = await boxOf(page, 'main-area');
  const overlay = await boxOf(page, 'rail-overlay');
  return Math.round(overlay.x - main.x);
}

test('in a narrow window the rail button opens the Session rail over the chat, the button and Esc close it, and the Sidebar button and the terminal pane still work', async () => {
  const instance = await createTestInstance({ settings: oldLook });
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    instance.build();
    harness = await launchWindow(instance);
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await sendToServer(instance, { type: 'open-session', sessionId });
    const prompt = page.getByRole('textbox', { name: 'Prompt' });
    await expect(prompt).toBeVisible({ timeout: 15000 });
    const rail = page.getByTestId('rail');
    const box = (testId: string) => boxOf(page, testId);

    for (const [width, height] of [
      [1079, 1869],
      [800, 900],
    ] as const) {
      await app.evaluate(({ BrowserWindow }, size) => {
        const window = BrowserWindow.getAllWindows()[0];
        window?.setMinimumSize(640, 480);
        window?.setContentSize(size.width, size.height);
      }, { width, height });
      await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width);

      await expect(rail).toHaveCount(0);
      const show = page.getByRole('button', { name: 'Show the Session rail' });
      await expect(show).toHaveAttribute('aria-pressed', 'false');
      const chat = await box('chat-column');
      await show.click();
      await expect(rail.getByRole('region', { name: 'Environment' })).toBeVisible();
      const main = await box('main-area');
      const shown = await box('rail');
      expect(Math.round(shown.x + shown.width)).toBe(Math.round(main.x + main.width));
      expect(shown.width).toBeLessThanOrEqual(main.width);
      expect(await box('chat-column')).toEqual(chat);
      await expect(page.getByRole('button', { name: 'Hide the Session rail' })).toHaveAttribute('aria-pressed', 'true');
      expect(await chatLeft(page)).toBeGreaterThanOrEqual(Math.max(200, 0.4 * main.width));
      await expect(page.getByTestId('rail-columns')).toHaveAttribute('data-stacked', '');
      const map = await rail.getByRole('region', { name: 'Map' }).boundingBox();
      const environment = await rail.getByRole('region', { name: 'Environment' }).boundingBox();
      expect(map?.x).toBe(environment?.x);
      expect(map?.width).toBe(environment?.width);

      await page.waitForTimeout(350);
      await page.getByRole('button', { name: 'Hide the Session rail' }).click();
      await expect(rail).toHaveCount(0);
      await page.waitForTimeout(350);
      await page.getByRole('button', { name: 'Show the Session rail' }).click();
      await expect(rail).toBeVisible();
      await prompt.focus();
      await page.keyboard.press('Escape');
      await expect(rail).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Show the Session rail' })).toHaveAttribute('aria-pressed', 'false');

      await page.getByRole('button', { name: 'Hide the Sidebar' }).click();
      await expect(page.getByTestId('sidebar')).toHaveCount(0);
      await page.getByRole('button', { name: 'Show the Sidebar' }).click();
      await expect(page.getByTestId('sidebar')).toBeVisible();

      await page.getByRole('button', { name: 'Terminal', exact: true }).click();
      await expect(page.getByTestId('terminal-pane')).toBeVisible();
      await page.getByRole('button', { name: 'Terminal', exact: true }).click();
      await expect(page.getByTestId('terminal-pane')).toHaveCount(0);
    }

    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1600, 900));
    await expect(rail.getByRole('region', { name: 'Environment' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Hide the Session rail' })).toHaveAttribute('aria-pressed', 'true');
  } finally {
    await harness?.close();
    instance.dispose();
  }
});

test('a drag of the overlay edge widens the rail until the chat keeps 200 px, the overlay keeps its own width after a reload, the rail button works at a small, a large, and the default window zoom, and at a zoom that gives the phone layout the rail is the Session panel', async () => {
  const instance = await createTestInstance({ settings: oldLook });
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    instance.build();
    harness = await launchWindow(instance);
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await sendToServer(instance, { type: 'open-session', sessionId });
    await expect(page.getByRole('textbox', { name: 'Prompt' })).toBeVisible({ timeout: 15000 });
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1079, 1869));
    await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(1079);
    const rail = page.getByTestId('rail');
    await page.getByRole('button', { name: 'Show the Session rail' }).click();
    await expect(rail.getByRole('region', { name: 'Environment' })).toBeVisible();
    const narrow = (await boxOf(page, 'rail')).width;
    expect(narrow).toBe(304);

    const edge = page.getByRole('separator', { name: 'Session rail width' });
    const at = await edge.boundingBox();
    if (at === null) throw new Error('The overlay edge has no box.');
    await page.mouse.move(at.x + at.width / 2, at.y + 300);
    await page.mouse.down();
    await page.mouse.move(0, at.y + 300, { steps: 6 });
    await page.mouse.up();
    await expect.poll(() => chatLeft(page)).toBe(200);
    await expect(page.getByTestId('rail-columns')).not.toHaveAttribute('data-stacked', '');
    const wide = (await boxOf(page, 'rail')).width;

    await page.reload();
    await page.getByRole('button', { name: 'Show the Session rail' }).click();
    await expect(rail.getByRole('region', { name: 'Environment' })).toBeVisible({ timeout: 15000 });
    expect((await boxOf(page, 'rail')).width).toBe(wide);
    await page.getByRole('separator', { name: 'Session rail width' }).dblclick();
    await expect.poll(async () => (await boxOf(page, 'rail')).width).toBe(narrow);
    await page.getByRole('button', { name: 'Hide the Session rail' }).click();

    const zoomTo = async (zoom: number): Promise<void> => {
      await sendToServer(instance, { type: 'settings-change', key: 'zoom', value: zoom });
      await expect.poll(() => app.evaluate(({ BrowserWindow }) => Math.round((BrowserWindow.getAllWindows()[0]?.webContents.getZoomFactor() ?? 0) * 100))).toBe(zoom);
    };
    await zoomTo(300);
    await expect(page.locator('html')).toHaveAttribute('data-layout', 'one');
    await page.getByTestId('main-area').getByRole('button', { name: 'More actions' }).click();
    await page.getByRole('menuitem', { name: 'Session panel' }).click();
    await expect(rail.getByRole('region', { name: 'Environment' })).toBeVisible();
    await page.getByTestId('main-area').getByRole('button', { name: 'Back', exact: true }).click();
    await expect(rail).toHaveCount(0);

    for (const zoom of [25, 150, 100]) {
      await zoomTo(zoom);
      const button = page.getByRole('button', { name: /the Session rail$/ });
      for (let step = 0; step < 2; step++) {
        const open = (await button.getAttribute('aria-pressed')) === 'true';
        await expect(rail).toHaveCount(open ? 1 : 0);
        await page.waitForTimeout(350);
        await button.click();
        await expect(button).toHaveAttribute('aria-pressed', open ? 'false' : 'true');
        await expect(rail).toHaveCount(open ? 0 : 1);
        if (open) continue;
        const main = await boxOf(page, 'main-area');
        const shown = await boxOf(page, 'rail');
        expect(shown.x).toBeGreaterThanOrEqual(main.x);
        expect(Math.round(shown.x + shown.width)).toBeLessThanOrEqual(Math.round(main.x + main.width));
        await page.screenshot({ path: path.join(repo, 'test-results', `rail-zoom-${zoom}.png`) });
      }
    }
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
