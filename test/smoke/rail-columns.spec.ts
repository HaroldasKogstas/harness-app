import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { sendToServer } from '../helpers/client.ts';
import { createTestInstance, oldLook, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const sessionId = '00000000-0000-4000-8000-000000000000';

type Box = { x: number; y: number; width: number; height: number };

type Tree = string | { dir: 'row' | 'column'; items: Tree[]; sizes: Array<number | null> };

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  if (box === null) throw new Error('The element has no box.');
  return box;
}

const columnOf = (page: Page, name: string): Promise<string | null> =>
  page.getByTestId('rail').getByRole('region', { name }).evaluate((element) => element.closest<HTMLElement>('[data-rail-column]')?.dataset.railColumn ?? null);

const shownColumns = (page: Page): Promise<string[]> => page.getByTestId('rail').locator('[data-rail-column]').evaluateAll((columns) => columns.map((column) => (column as HTMLElement).dataset.railColumn ?? ''));

const leaves = (tree: Tree): string[] => (typeof tree === 'string' ? [tree] : tree.items.flatMap(leaves));

const columnsOf = (tree: Tree | undefined): string[][] => (tree === undefined || typeof tree === 'string' || tree.dir !== 'row' ? [] : tree.items.map(leaves));

async function expectGhostFollows(page: Page, source: Box, grip: Box, to: { x: number; y: number }): Promise<void> {
  const start = { x: grip.x + 30, y: grip.y + grip.height / 2 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x - 20, start.y + 10, { steps: 4 });
  const ghost = page.getByTestId('drag-ghost').locator('> *');
  for (const step of [0.3, 0.6, 1]) {
    const at = { x: start.x + (to.x - start.x) * step, y: start.y + (to.y - start.y) * step };
    await page.mouse.move(at.x, at.y, { steps: 3 });
    const box = await boxOf(ghost);
    expect(Math.abs(box.x - (source.x + at.x - start.x))).toBeLessThan(3);
    expect(Math.abs(box.y - (source.y + at.y - start.y))).toBeLessThan(3);
    expect(Math.abs(box.width - source.width)).toBeLessThan(3);
  }
}

test('the rail is a tree of rows and columns: a drag puts a Module under another, makes a new column at an edge and a full-width row at the bottom, a border drag sets the widths, all of it stays after a reload, and the ghost follows the pointer at any rail zoom', async () => {
  const instance = await createTestInstance({ settings: oldLook });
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
    const map = rail.getByRole('region', { name: 'Map' });
    const context = rail.getByRole('region', { name: 'Context' });
    const contextTitle = context.getByRole('button').first();
    const settings = (): Tree | undefined => (JSON.parse(fs.readFileSync(path.join(instance.dataDir, 'settings.json'), 'utf8')) as { railTree?: Tree }).railTree;
    const shot = (name: string) => page.screenshot({ path: path.join(repo, 'test-results', name) });

    await expect(rail.getByRole('region', { name: 'Environment' })).toContainText('PC', { timeout: 15000 });
    await expect(map.getByRole('group')).toBeVisible();
    expect(await shownColumns(page)).toEqual(['0', '1']);
    expect(await columnOf(page, 'Map')).toBe('0');
    for (const name of ['Context', 'Environment', 'MCP servers', 'Background tasks', 'Outputs']) expect(await columnOf(page, name)).toBe('1');
    expect((await boxOf(map)).width).toBeGreaterThan(250);
    await shot('ux3-rail-two-columns.png');

    const mapBox = await boxOf(map);
    await expectGhostFollows(page, await boxOf(context), await boxOf(contextTitle), { x: mapBox.x + mapBox.width / 2, y: mapBox.y + mapBox.height - 20 });
    await expect(page.getByTestId('drop-preview')).toHaveAttribute('data-zone', 'bottom');
    await expect(context).toBeVisible();
    await page.waitForTimeout(300);
    await shot('ux3-rail-drag.png');
    await page.mouse.up();
    await expect(page.getByTestId('drag-ghost')).toHaveCount(0);
    await expect(page.getByTestId('drop-preview')).toHaveCount(0);
    await expect.poll(() => columnsOf(settings())).toEqual([['lot-map.map', 'session-rail.context', 'flame-chart.flame'], ['session-rail.environment', 'session-rail.mcp', 'session-rail.tasks', 'session-rail.outputs']]);
    expect(await columnOf(page, 'Context')).toBe('0');

    const frame = await boxOf(rail.getByTestId('rail-columns'));
    const title = await boxOf(contextTitle);
    await page.mouse.move(title.x + 30, title.y + title.height / 2);
    await page.mouse.down();
    await page.mouse.move(frame.x + frame.width - 8, frame.y + frame.height / 2, { steps: 12 });
    await expect(rail.locator('[data-drop-edge="right"]')).toHaveAttribute('data-target', '');
    await page.mouse.up();
    await expect.poll(() => columnsOf(settings())).toEqual([['lot-map.map', 'flame-chart.flame'], ['session-rail.environment', 'session-rail.mcp', 'session-rail.tasks', 'session-rail.outputs'], ['session-rail.context']]);
    expect(await shownColumns(page)).toEqual(['0', '1', '2']);

    const edge = page.getByRole('separator', { name: 'Width of rail column 2' });
    const left = rail.locator('[data-rail-column="0"]');
    const before = (await boxOf(left)).width;
    const at = await boxOf(edge);
    await page.mouse.move(at.x + at.width / 2, at.y + 200);
    await page.mouse.down();
    await page.mouse.move(at.x + at.width / 2 + 60, at.y + 200, { steps: 6 });
    await page.mouse.up();
    await expect.poll(async () => Math.abs((await boxOf(left)).width - before - 60)).toBeLessThan(2);
    await shot('ux3-rail-three-columns.png');

    const environment = rail.getByRole('region', { name: 'Environment' });
    const envTitle = await boxOf(environment.getByRole('button').first());
    const whole = await boxOf(rail.getByTestId('rail-columns'));
    await page.mouse.move(envTitle.x + 30, envTitle.y + envTitle.height / 2);
    await page.mouse.down();
    await page.mouse.move(whole.x + whole.width / 2, whole.y + whole.height - 6, { steps: 12 });
    await expect(rail.locator('[data-drop-edge="bottom"]')).toHaveAttribute('data-target', '');
    await page.mouse.up();
    await expect.poll(() => settings()).toMatchObject({ dir: 'column', items: [{ dir: 'row' }, 'session-rail.environment'] });
    await expect.poll(async () => (await boxOf(environment)).width).toBeGreaterThan(whole.width - 30);
    const widths = await rail.locator('[data-rail-column]').evaluateAll((columns) => columns.map((column) => Math.round(column.getBoundingClientRect().width)));
    await shot('ux3-rail-bottom-row.png');

    await page.reload();
    await expect(environment).toBeVisible({ timeout: 15000 });
    expect(await columnOf(page, 'Context')).toBe('0.2');
    expect((await boxOf(environment)).width).toBeGreaterThan(whole.width - 30);
    await expect.poll(() => rail.locator('[data-rail-column]').evaluateAll((columns) => columns.map((column) => Math.round(column.getBoundingClientRect().width)))).toEqual(widths);

    const remove = async (name: string): Promise<void> => {
      await rail.getByRole('region', { name }).getByRole('heading', { name }).click({ button: 'right' });
      await page.getByRole('menuitem', { name: 'Remove' }).click();
    };
    await remove('Environment');
    await expect(environment).toHaveCount(0);
    await expect.poll(() => shownColumns(page)).toEqual(['0', '1', '2']);
    await remove('Map');
    await expect(map).toHaveCount(0);
    await remove('Timeline');
    await expect.poll(() => shownColumns(page)).toEqual(['0', '1']);
    await rail.locator('[data-rail-column="0"]').getByRole('button', { name: 'Add module' }).click();
    await page.getByRole('menu', { name: 'Add module' }).getByRole('menuitem', { name: 'Map' }).click();
    await expect.poll(() => columnOf(page, 'Map')).toBe('0');
    await expect.poll(() => columnsOf(settings())).toEqual([['session-rail.mcp', 'session-rail.tasks', 'session-rail.outputs', 'lot-map.map'], ['session-rail.context']]);

    await sendToServer(instance, { type: 'settings-change', key: 'panelZoom', value: { rail: 150 } });
    await expect.poll(() => rail.locator('[data-panel="rail"]').first().evaluate((element) => element.currentCSSZoom)).toBe(1.5);
    await contextTitle.scrollIntoViewIfNeeded();
    const zoomed = await boxOf(rail);
    await expectGhostFollows(page, await boxOf(context), await boxOf(contextTitle), { x: zoomed.x + zoomed.width / 2, y: zoomed.y + 40 });
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('drag-ghost')).toHaveCount(0);
    await page.mouse.up();
    expect(await columnOf(page, 'Context')).toBe('1');
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
