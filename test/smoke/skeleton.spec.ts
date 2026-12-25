import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { appUserModelId, startMenuShortcut, toastActivatorClsid } from '../../window/src/identity.ts';
import { createTestInstance, oldLook, repo, type TestInstance } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

function logEvent(instance: TestInstance, part: string, event: string): Record<string, unknown> | undefined {
  const logs = path.join(instance.dataDir, 'logs');
  return fs
    .readdirSync(logs)
    .filter((name) => new RegExp(`^${part}-\\d`).test(name))
    .flatMap((name) => fs.readFileSync(path.join(logs, name), 'utf8').split('\n'))
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as Record<string, unknown>)
    .find((line) => line.event === event);
}

test('the Harness window runs from a numbered build: send a Prompt and see the streamed reply', async () => {
  const instance = await createTestInstance({ settings: oldLook });
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { app, page } = harness;
    const origin = `http://127.0.0.1:${instance.port}`;
    await page.waitForURL(`${origin}/`);

    await page.getByRole('textbox', { name: 'Prompt' }).fill('Hello');
    await page.getByRole('button', { name: 'Send' }).click();

    const chat = page.getByTestId('chat-column');
    await expect(chat.getByTestId('prompt')).toHaveCount(1);
    await expect(chat.getByTestId('reply')).toHaveText('mpor');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1280, 800));
    await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight])).toEqual([1280, 800]);
    await page.screenshot({ path: path.join(repo, 'test-results', 'skeleton.png') });

    await page.reload();
    await expect(page.getByTestId('reply')).toHaveText('mpor');

    const build = path.join(instance.dataDir, 'builds', '1');
    const nodeCopy = path.join(instance.dataDir, 'runtime', `node-${process.versions.node}`, 'node.exe');
    expect(logEvent(instance, 'host', 'listening')).toMatchObject({ exe: nodeCopy, main: path.join(build, 'host', 'main.js') });
    expect(logEvent(instance, 'server', 'ready')).toMatchObject({ exe: nodeCopy, main: path.join(build, 'server', 'main.js') });
    await expect.poll(() => logEvent(instance, 'server', 'transcripts-ready')).toMatchObject({ folder: path.join(instance.claudeDir, 'projects') });
    const harnessExe = path.join(instance.dataDir, 'window', 'Harness.exe');
    expect(await app.evaluate(() => process.execPath)).toBe(harnessExe);
    expect(fs.readFileSync(path.join(instance.dataDir, 'window', 'resources', 'app', 'main.js'), 'utf8')).toBe(
      fs.readFileSync(path.join(build, 'window', 'main.js'), 'utf8'),
    );

    expect(await app.evaluate(({ shell }, file) => shell.readShortcutLink(file), startMenuShortcut(instance.env))).toMatchObject({
      target: harnessExe,
      appUserModelId,
      toastActivatorClsid,
    });
    expect(await app.evaluate(({ app }) => app.toastActivatorCLSID)).toBe(toastActivatorClsid);

    expect(await app.evaluate(({ Menu }) => Menu.getApplicationMenu())).toBeNull();
    const preferences = app.evaluate(({ BrowserWindow }) => {
      const contents = BrowserWindow.getAllWindows()[0]?.webContents as unknown as { getLastWebPreferences(): unknown } | undefined;
      return contents?.getLastWebPreferences();
    });
    expect(await preferences).toMatchObject({
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    });
    expect(await page.evaluate(() => [typeof (globalThis as { require?: unknown }).require, typeof (globalThis as { process?: unknown }).process])).toEqual([
      'undefined',
      'undefined',
    ]);

    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]?.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'I', modifiers: ['control', 'alt'] }),
    );
    await expect.poll(() => app.evaluate(({ BrowserWindow }) => (BrowserWindow.fromId(1)?.webContents.devToolsWebContents ?? null) !== null)).toBe(true);

    await app.evaluate(({ shell }) => {
      shell.openExternal = async (url: string) => {
        (globalThis as { opened?: string }).opened = url;
      };
    });
    await page.evaluate(() => {
      location.href = 'https://example.com/';
    });
    await expect.poll(() => app.evaluate(() => (globalThis as { opened?: string }).opened)).toBe('https://example.com/');
    expect(page.url()).toBe(`${origin}/`);

    expect(logEvent(instance, 'window', 'started')).toBeDefined();
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
