import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { dialogFile, launchWindow } from '../helpers/window.ts';

type Line = Record<string, unknown>;

const linesOf = (file: string): Line[] =>
  fs.existsSync(file)
    ? fs
        .readFileSync(file, 'utf8')
        .split('\n')
        .filter((line) => line !== '')
        .map((line) => JSON.parse(line) as Line)
    : [];

const offer = { message: 'The Harness window does not respond. Your Sessions go on.', buttons: ['Reload the window', 'Wait'] };

test('a page that does not answer writes its cause into the window log and gets an offer to reload; the reload keeps the Tab and the Draft, and Quit asks without the page', async () => {
  test.setTimeout(240_000);
  const instance = await createTestInstance();
  const records = linesOf(path.join(repo, 'test', 'fixtures', 'runs', 'hello.jsonl'));
  const at = records.findIndex((record) => record.dir === 'out' && (record.line as Line).type === 'stream_event');
  fs.writeFileSync(path.join(instance.claudeDir, 'fake-engine-run.jsonl'), `${[...records.slice(0, at), { dir: 'pause', line: {}, ms: 600_000 }, ...records.slice(at)].map((record) => JSON.stringify(record)).join('\n')}\n`);
  instance.build();
  const logs = path.join(instance.dataDir, 'logs');
  const logged = (event: string): Line[] =>
    fs
      .readdirSync(logs)
      .filter((name) => name.startsWith('window-'))
      .flatMap((name) => linesOf(path.join(logs, name)))
      .filter((line) => line.event === event);
  const answer = (button: string): void => fs.writeFileSync(path.join(instance.dataDir, 'dialog-stub.json'), JSON.stringify({ box: button }));
  const { app, page } = await launchWindow(instance);
  let closed = false;
  void app.waitForEvent('close', { timeout: 0 }).then(() => (closed = true));
  const inPage = (script: string): Promise<unknown> => app.evaluate(({ BrowserWindow }, code) => BrowserWindow.getAllWindows().find((window) => window.isVisible())?.webContents.executeJavaScript(code), script);
  try {
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await app.evaluate(({ Menu }) => {
      const make = Menu.buildFromTemplate.bind(Menu);
      Menu.buildFromTemplate = (template) => {
        Object.assign(globalThis, { trayMenu: template });
        return make(template);
      };
    });
    const box = page.getByRole('textbox', { name: 'Prompt' });
    await box.fill('Run long.');
    await box.press('Enter');
    await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible();
    await page.keyboard.press('Control+T');
    await expect(page.getByRole('tab')).toHaveCount(2);
    await box.fill('Fix the build');
    await page.waitForTimeout(1000);

    await inPage('setTimeout(function busyLoop() { for (const end = Date.now() + 20000; Date.now() < end; ); }, 0); 0');
    await expect.poll(() => logged('page-frozen'), { timeout: 20_000 }).toMatchObject([{ window: 'main', cause: 'works', stack: expect.stringContaining('busyLoop') }]);
    expect(JSON.stringify(logged('page-frozen'))).not.toContain('Fix the build');
    await expect.poll(() => linesOf(dialogFile(instance)), { timeout: 40_000 }).toEqual([{ action: 'show', ...offer }, { action: 'close', message: offer.message }]);
    expect(logged('page-back')).toHaveLength(1);

    answer('Reload the window');
    await inPage('setTimeout(() => { for (;;); }, 0); 0');
    await expect.poll(() => logged('page-reload').length, { timeout: 40_000 }).toBe(1);
    await expect.poll(() => inPage("document.querySelector('[role=textbox][aria-label=Prompt]')?.textContent ?? null"), { timeout: 30_000 }).toBe('Fix the build');
    expect(await inPage("[...document.querySelectorAll('[role=tab]')].map((tab) => tab.getAttribute('aria-selected'))")).toEqual(['false', 'true']);

    answer('Quit now');
    await inPage('setTimeout(() => { for (;;); }, 0); 0');
    await app.evaluate(() => {
      const { trayMenu } = globalThis as unknown as { trayMenu: Array<{ label?: string; click?: () => void }> };
      trayMenu.find((item) => item.label === 'Quit Harness')?.click?.();
    });
    await expect.poll(() => logged('shutdown-question'), { timeout: 20_000 }).toMatchObject([{ kind: 'quit', busy: 1 }]);
    await expect.poll(() => closed, { timeout: 30_000 }).toBe(true);
    expect(linesOf(dialogFile(instance)).filter((line) => line.message === 'Quit now?')).toEqual([{ action: 'show', message: 'Quit now?', detail: 'The Harness window does not respond. 1 Session is at work.', buttons: ['Quit now', 'Cancel'] }]);
  } finally {
    await instance.quit();
    if (!closed) await app.close();
    instance.dispose();
  }
});
