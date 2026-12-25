import { expect, test } from '@playwright/test';
import { sendToServer } from '../helpers/client.ts';
import { createTestInstance, oldLook } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const sessionId = '00000000-0000-4000-8000-000000000000';

test('a drag of the rail edge sets its width, Ctrl+Shift+[ and the Sidebar button hide and show the Sidebar, and both stay after a reload', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    instance.build();
    harness = await launchWindow(instance);
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1900, 900));
    await sendToServer(instance, { type: 'open-session', sessionId });
    const rail = page.getByTestId('rail');
    await expect(rail.getByRole('region', { name: 'Environment' })).toBeVisible({ timeout: 15000 });
    const width = async (): Promise<number> => Math.round((await rail.boundingBox())?.width ?? 0);
    expect(await width()).toBe(618);

    const edge = page.getByRole('separator', { name: 'Session rail width' });
    const at = await edge.boundingBox();
    if (at === null) throw new Error('The rail edge has no box.');
    await page.mouse.move(at.x + at.width / 2, at.y + 200);
    await page.mouse.down();
    await page.mouse.move(at.x + at.width / 2 - 80, at.y + 200, { steps: 4 });
    await page.mouse.up();
    await expect.poll(width).toBe(698);

    await page.getByRole('textbox', { name: 'Prompt' }).press('Control+Shift+BracketLeft');
    await expect(page.getByTestId('sidebar')).toHaveCount(0);

    await page.reload();
    await expect(rail.getByRole('region', { name: 'Environment' })).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('sidebar')).toHaveCount(0);
    expect(await width()).toBe(698);

    await page.getByRole('button', { name: 'Show the Sidebar' }).click();
    await expect(page.getByTestId('sidebar')).toBeVisible();
    await page.getByRole('separator', { name: 'Session rail width' }).dblclick();
    await expect.poll(width).toBe(618);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});

test('in a 1600 px window the Sidebar edge drags to 1000 px and the rail edge to 900 px, each keeps 360 px for the main area, and a narrow window gives the main area its 640 px but keeps the stored width', async () => {
  const instance = await createTestInstance({ settings: oldLook });
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    instance.build();
    harness = await launchWindow(instance);
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const size = (width: number) => app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0]?.setContentSize(w, 900), width);
    await size(1600);
    await sendToServer(instance, { type: 'open-session', sessionId });
    const rail = page.getByTestId('rail');
    await expect(rail.getByRole('region', { name: 'Environment' })).toBeVisible({ timeout: 15000 });
    const width = async (testId: string): Promise<number> => Math.round((await page.getByTestId(testId).boundingBox())?.width ?? 0);
    const drag = async (name: string, by: number): Promise<void> => {
      const at = await page.getByRole('separator', { name }).boundingBox();
      if (at === null) throw new Error(`The edge ${name} has no box.`);
      await page.mouse.move(at.x + at.width / 2, at.y + 200);
      await page.mouse.down();
      await page.mouse.move(at.x + at.width / 2 + by, at.y + 200, { steps: 6 });
      await page.mouse.up();
    };

    await drag('Session rail width', -(900 - 618));
    await expect.poll(() => width('rail')).toBe(900);
    expect(await width('chat-column')).toBeGreaterThanOrEqual(360);
    await drag('Session rail width', -400);
    await expect.poll(() => width('chat-column')).toBe(360);
    await page.getByRole('separator', { name: 'Session rail width' }).dblclick();
    await expect.poll(() => width('rail')).toBe(618);

    await drag('Sidebar width', 1000 - 292);
    await expect.poll(() => width('sidebar')).toBe(1000);
    expect(await width('main-area')).toBeGreaterThanOrEqual(360);
    await expect(rail).toHaveCount(0);
    await drag('Sidebar width', 400);
    await expect.poll(() => width('main-area')).toBe(360);

    await page.reload();
    await expect.poll(() => width('main-area')).toBe(360);
    await size(1200);
    await expect.poll(() => width('main-area')).toBe(640);
    expect(await width('sidebar')).toBe(534);
    await size(1600);
    await expect.poll(() => width('sidebar')).toBe(1214);
    await page.getByRole('separator', { name: 'Sidebar width' }).dblclick();
    await expect.poll(() => width('sidebar')).toBe(292);
    await expect(rail.getByRole('region', { name: 'Environment' })).toBeVisible();
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
