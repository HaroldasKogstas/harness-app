import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { sendToServer } from '../helpers/client.ts';
import { createTestInstance, oldLook } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const sessionId = '00000000-0000-4000-8000-000000000000';

const railOrder = (page: Page) => page.getByTestId('rail').locator('section[data-module]').evaluateAll((sections) => sections.map((section) => section.getAttribute('data-module')));

test('a drag moves a status line Module with a ghost and a slot that Esc takes back, a rail Module goes away and comes back at the end, and both layouts stay after a restart', async () => {
  const instance = await createTestInstance({ settings: oldLook });
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    instance.build();
    harness = await launchWindow(instance);
    let { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1400, 800));
    await sendToServer(instance, { type: 'open-session', sessionId });
    await expect(page.getByTestId('rail').getByRole('region', { name: 'Environment' })).toBeVisible({ timeout: 15000 });

    const cost = page.locator('[data-module="status-line.cost"]');
    const from = await cost.boundingBox();
    const to = await page.locator('[data-module="status-line.session"]').boundingBox();
    if (from === null || to === null) throw new Error('A status line Module has no box.');
    await page.mouse.move(from.x + 20, from.y + 20);
    await page.mouse.down();
    await page.mouse.move(to.x + 30, to.y + 20, { steps: 10 });
    const ghost = await page.getByTestId('drag-ghost').locator('> *').boundingBox();
    expect(Math.abs((ghost?.x ?? 0) - (to.x + 10))).toBeLessThan(3);
    expect(Math.abs((ghost?.width ?? 0) - from.width)).toBeLessThan(3);
    await expect(cost).toBeHidden();
    await expect(page.getByTestId('drag-slot')).toHaveAttribute('data-target', '');
    expect(await page.getByTestId('drag-slot').evaluate((slot) => (slot as HTMLElement).style.gridColumn)).toBe('1 / span 1');
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(page.getByTestId('drag-ghost')).toHaveCount(0);
    await expect(page.getByTestId('drag-slot')).toHaveCount(0);
    await expect(cost).toBeVisible();

    const model = page.locator('[data-module="status-line.model"]');
    await model.dragTo(page.locator('[data-module="status-line.session"]'));
    await expect(model).toHaveAttribute('data-column', '1');

    await page.getByTestId('rail').getByRole('region', { name: 'Environment' }).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Remove' }).click();
    await expect(page.getByTestId('rail').getByRole('region', { name: 'Environment' })).toHaveCount(0);
    await page.getByTestId('rail').locator('[data-rail-column="1"]').getByRole('button', { name: 'Add module' }).click();
    await page.getByRole('menuitem', { name: 'Environment' }).click();
    const order = ['session-rail.context', 'session-rail.mcp', 'session-rail.tasks', 'session-rail.outputs', 'session-rail.environment'];
    await expect.poll(() => railOrder(page)).toEqual(order);

    const saved = (): { statusLine: string[]; railTree: unknown } => JSON.parse(fs.readFileSync(path.join(instance.dataDir, 'settings.json'), 'utf8')) as { statusLine: string[]; railTree: unknown };
    await expect.poll(() => saved().railTree).toEqual({ dir: 'row', items: [{ dir: 'column', items: ['lot-map.map', 'flame-chart.flame'], sizes: [null, null] }, { dir: 'column', items: order, sizes: order.map(() => null) }], sizes: [null, null] });
    expect(saved().statusLine.slice(0, 2)).toEqual(['status-line.model', 'status-line.session']);

    await harness.close();
    harness = await launchWindow(instance);
    ({ app, page } = harness);
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1400, 800));
    await expect(page.locator('[data-module="status-line.model"]')).toHaveAttribute('data-column', '1', { timeout: 15000 });
    await expect.poll(() => railOrder(page), { timeout: 15000 }).toEqual(order);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
