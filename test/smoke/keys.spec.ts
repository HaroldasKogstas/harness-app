import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance, oldLook, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

type Press = { keyCode: string; modifiers: Array<'control' | 'alt' | 'shift'> };

test('the keys of the key map: the Electron default keys do nothing, a key row of the sample Extension runs its command, and Ctrl+Alt+I opens DevTools also when the UI page fails', async () => {
  const instance = await createTestInstance({ settings: oldLook });
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    instance.build({ extensions: [path.join(repo, 'test', 'extensions')] });
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await expect(page.getByTestId('sidebar').getByRole('region', { name: 'Sample' })).toBeVisible();
    const press = (key: Press) => app.evaluate(({ BrowserWindow }, input) => BrowserWindow.fromId(1)?.webContents.sendInputEvent({ type: 'keyDown', ...input }), key);
    const windowState = () =>
      app.evaluate(({ BrowserWindow }) => {
        const window = BrowserWindow.fromId(1);
        return { windows: BrowserWindow.getAllWindows().length, fullScreen: window?.isFullScreen(), zoom: window?.webContents.getZoomLevel(), devTools: (window?.webContents.devToolsWebContents ?? null) !== null };
      });

    await page.evaluate(() => {
      (globalThis as { kept?: boolean }).kept = true;
    });
    for (const key of [
      { keyCode: 'R', modifiers: ['control'] },
      { keyCode: 'I', modifiers: ['control', 'shift'] },
      { keyCode: '0', modifiers: ['control'] },
      { keyCode: '-', modifiers: ['control'] },
      { keyCode: 'W', modifiers: ['control'] },
      { keyCode: 'F11', modifiers: [] },
    ] satisfies Press[]) {
      await press(key);
    }
    await page.waitForTimeout(1000);
    expect(await page.evaluate(() => (globalThis as { kept?: boolean }).kept)).toBe(true);
    expect(await windowState()).toEqual({ windows: 1, fullScreen: false, zoom: 0, devTools: false });

    await press({ keyCode: 'K', modifiers: ['control', 'alt'] });
    const samplePage = page.getByTestId('page');
    await expect(samplePage.getByRole('heading', { name: 'The sample page' })).toBeVisible();
    await press({ keyCode: 'F', modifiers: ['control'] });
    await expect(samplePage.getByRole('searchbox', { name: 'Filter the sample' })).toBeFocused();

    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.loadURL('data:text/html,<script>throw new Error("The UI failed.")</script>'));
    await press({ keyCode: 'I', modifiers: ['control', 'alt'] });
    await expect.poll(async () => (await windowState()).devTools).toBe(true);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});

test('a burst of small Ctrl+wheel events over the chat, as from a touchpad pinch, moves its panel zoom one step for each 100 units, not one step for each event', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await expect(page.getByRole('textbox', { name: 'Prompt' })).toBeVisible();
    const zoom = (): number => (JSON.parse(fs.readFileSync(path.join(instance.dataDir, 'settings.json'), 'utf8')) as { panelZoom?: { main?: number } }).panelZoom?.main ?? 100;

    await app.evaluate(({ BrowserWindow }) => {
      const contents = BrowserWindow.fromId(1)?.webContents;
      for (let index = 0; index < 40; index++) contents?.sendInputEvent({ type: 'mouseWheel', x: 600, y: 400, deltaX: 0, deltaY: 10, modifiers: ['control'] });
    });
    await expect.poll(zoom, { timeout: 15000 }).not.toBe(100);
    await page.waitForTimeout(1000);
    expect([110, 125, 150, 175]).toContain(zoom());
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
