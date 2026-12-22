import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { createTestInstance, repo, type TestInstance } from '../helpers/instance.ts';
import { extraWindows, launchWindow, windowEnv, windowExe, type HarnessWindow } from '../helpers/window.ts';

const tabsOf = (page: Page) => page.getByRole('tab');

const extraTabs = async (app: ElectronApplication): Promise<string[][]> => Promise.all((await extraWindows(app)).map((page) => tabsOf(page).allTextContents()));

async function runShortcut(instance: TestInstance, args: string[]): Promise<void> {
  const second = spawn(windowExe(instance), args, { env: windowEnv(instance), stdio: 'ignore', windowsHide: true });
  expect(await new Promise((resolve) => second.once('exit', resolve))).toBe(0);
}

test('the Harness - Git shortcut opens a window with only the Git page, Move to new window makes a second window, Save window as shortcut writes a shortcut that opens the same Tabs, and the windows come back after a restart', async () => {
  test.setTimeout(240_000);
  const instance = await createTestInstance();
  instance.seedFakeEngine();
  instance.build();
  const env = { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') };
  const origin = `http://127.0.0.1:${instance.port}/`;
  const shortcuts = path.join(instance.dataDir, 'shortcuts');
  let harness: HarnessWindow = await launchWindow(instance, env);
  try {
    const { app, page } = harness;
    await page.waitForURL(origin);
    await expect(tabsOf(page)).toHaveText(['New Session']);
    await expect.poll(() => fs.existsSync(path.join(shortcuts, 'Harness - Git.lnk'))).toBe(true);
    const main = await app.evaluate(({ shell }, file) => shell.readShortcutLink(file), path.join(shortcuts, 'Harness.lnk'));
    expect(main.args ?? '').toBe('');
    const git = await app.evaluate(({ shell }, file) => shell.readShortcutLink(file), path.join(shortcuts, 'Harness - Git.lnk'));
    expect(git.args).toBe('--window=git');

    await page.getByRole('button', { name: 'New Tab' }).click();
    await page.getByRole('button', { name: 'New Tab' }).click();
    await expect(tabsOf(page)).toHaveCount(3);
    await tabsOf(page).nth(1).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Split and move' }).click();
    await page.getByRole('menuitem', { name: 'Move to new window' }).click();
    await expect.poll(async () => (await extraWindows(app)).length).toBe(1);
    await expect(tabsOf(page)).toHaveCount(2);
    const second = (await extraWindows(app))[0] as Page;
    await expect(tabsOf(second)).toHaveCount(1);
    await expect(second.getByTestId('sidebar-list')).toHaveCount(0);
    await tabsOf(second).first().click({ button: 'right' });
    await second.getByRole('menuitem', { name: 'Split and move' }).click();
    await expect(second.getByRole('menuitem', { name: 'Move to new window' })).toHaveAttribute('aria-disabled', 'true');
    await second.keyboard.press('Escape');
    await second.keyboard.press('Escape');

    await second.getByRole('button', { name: 'Tab list' }).click();
    await second.getByRole('menuitem', { name: 'Save window as shortcut…' }).click();
    const dialog = second.getByRole('dialog', { name: 'Save window as shortcut' });
    await expect(dialog.getByTestId('shortcut-folder')).toHaveText(shortcuts);
    await dialog.getByRole('textbox', { name: 'Name' }).fill('Harness - Two');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog.getByTestId('shortcut-done')).toContainText('Harness - Two.lnk');
    await dialog.getByRole('button', { name: 'Done' }).click();
    const link = await app.evaluate(({ shell }, file) => shell.readShortcutLink(file), path.join(shortcuts, 'Harness - Two.lnk'));
    expect(link.args).toMatch(/^--window=[0-9a-f]{8}$/);

    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((window) => window.webContents.getURL().includes('?window='))?.close());
    await expect.poll(async () => (await extraWindows(app)).length).toBe(0);
    await expect(tabsOf(page)).toHaveCount(2);

    await runShortcut(instance, [link.args ?? '']);
    await expect.poll(() => extraTabs(app)).toEqual([['New Session']]);
    await runShortcut(instance, ['--window=git']);
    await expect.poll(async () => (await extraTabs(app)).length).toBe(2);
    await expect.poll(async () => (await extraTabs(app)).some((labels) => labels.length === 1 && /Git/.test(labels[0] ?? ''))).toBe(true);
    await runShortcut(instance, [link.args ?? '']);
    await expect.poll(async () => (await extraWindows(app)).length).toBe(2);

    await harness.close();
    harness = await launchWindow(instance, env);
    await harness.page.waitForURL(origin);
    await expect(tabsOf(harness.page)).toHaveCount(2);
    await expect.poll(async () => (await extraTabs(harness.app)).map((labels) => labels.length).sort()).toEqual([1, 1]);

    await harness.close();
    harness = await launchWindow(instance, env, ['--window=git']);
    const shown = (): Promise<string[]> => harness.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((window) => window.isVisible()).map((window) => window.getTitle()));
    await expect.poll(shown, { timeout: 20000 }).toEqual([expect.stringMatching(/Git/)]);
  } finally {
    await harness.close();
    instance.dispose();
  }
});
