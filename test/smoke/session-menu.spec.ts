import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { clipboardText, launchWindow, type HarnessWindow } from '../helpers/window.ts';

const demoId = 'c4a7e000-0000-4000-8000-000000000001';
const helloId = '00000000-0000-4000-8000-000000000000';

test('a right-click on a row gives Copy and Session ID, Alt+Enter opens the menu of the active Tab, and the Tab menu closes the other Tabs', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const demo = path.join(instance.claudeDir, 'projects', 'C--work-demo', `${demoId}.jsonl`);
    fs.mkdirSync(path.dirname(demo), { recursive: true });
    fs.copyFileSync(path.join(repo, 'test', 'fixtures', 'transcripts', 'chat', 'cli.jsonl'), demo);
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const rowOf = (id: string) => page.getByTestId('sidebar-list').locator(`[data-session="${id}"]`);
    const menu = page.getByRole('menu', { name: 'Session menu' });

    await rowOf(demoId).click({ button: 'right' });
    await menu.getByRole('menuitem', { name: 'Copy', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Session ID' }).click();
    await expect(menu).toBeHidden();
    await expect.poll(() => clipboardText(instance)).toBe(demoId);
    await rowOf(demoId).click({ button: 'right' });
    await menu.getByRole('menuitem', { name: 'Info' }).click();
    const info = page.getByRole('dialog', { name: 'Session info' });
    await expect(info).toContainText(/You: [\d,]+\swords, [\d,]+\scharacters/);
    await expect(info).toContainText(/Claude: [1-9][\d,]*\swords/);
    await info.getByRole('button', { name: 'Close' }).click();

    await rowOf(demoId).click();
    await rowOf(helloId).click({ modifiers: ['Control'] });
    await page.getByRole('button', { name: 'New Tab' }).click();
    await expect(page.getByRole('tab')).toHaveCount(3);
    await page.getByRole('tab').first().click();
    await expect(page.getByRole('tab').first()).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Alt+Enter');
    await expect(menu.getByRole('menuitem', { name: 'Open in new Tab' })).toBeVisible();
    await page.screenshot({ path: path.join(repo, 'test-results', 'session-menu.png') });
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();

    await page.getByRole('tab').nth(1).click({ button: 'right' });
    await menu.getByRole('menuitem', { name: 'Close other Tabs' }).click();
    await expect(page.getByRole('tab')).toHaveCount(1);
    await expect(rowOf(helloId)).toHaveClass(/edge/);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});

test('a Session menu opened near the bottom edge stays inside the window, takes clicks over the title bar, and the arrow keys, a first letter, and Enter run an item', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const demo = path.join(instance.claudeDir, 'projects', 'C--work-demo', `${demoId}.jsonl`);
    fs.mkdirSync(path.dirname(demo), { recursive: true });
    fs.copyFileSync(path.join(repo, 'test', 'fixtures', 'transcripts', 'chat', 'cli.jsonl'), demo);
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const row = page.getByTestId('sidebar-list').locator(`[data-session="${demoId}"]`);
    const menu = page.getByRole('menu', { name: 'Session menu' });
    const view = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));

    await page.getByRole('textbox', { name: 'Prompt' }).click();
    await row.evaluate(
      (element, clientY) => element.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY, button: 2 })),
      view.height - 10,
    );
    await expect(menu).toBeVisible();
    const box = await menu.boundingBox();
    expect(box).not.toBeNull();
    expect(box?.y ?? -1).toBeGreaterThanOrEqual(0);
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(view.height);
    await expect(menu.getByRole('menuitem', { name: 'Delete' })).toBeInViewport();
    expect(await menu.evaluate((element) => getComputedStyle(element).getPropertyValue('app-region'))).toBe('no-drag');

    await expect(menu.getByRole('menuitem', { name: 'Open in new Tab' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(menu.getByRole('menuitem', { name: 'Rename' })).toBeFocused();
    await page.keyboard.press('End');
    await expect(menu.getByRole('menuitem', { name: 'Delete' })).toBeFocused();
    await page.keyboard.press('c');
    await expect(menu.getByRole('menuitem', { name: 'Copy', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('menuitem', { name: 'Session ID' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(menu).toBeHidden();
    await expect.poll(() => clipboardText(instance)).toBe(demoId);

    await harness.app.evaluate(({ BrowserWindow }) => {
      const shell = globalThis as { nativeMenus?: number };
      shell.nativeMenus = 0;
      BrowserWindow.fromId(1)?.webContents.on('context-menu', () => (shell.nativeMenus = (shell.nativeMenus ?? 0) + 1));
    });
    const nativeMenus = () => harness?.app.evaluate(() => (globalThis as { nativeMenus?: number }).nativeMenus);
    await row.click({ button: 'right' });
    await expect(menu).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByTestId('top-settings').click({ button: 'right' });
    await expect.poll(nativeMenus).toBe(1);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
