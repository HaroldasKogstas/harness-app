import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance, oldLook, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const fixtureId = '5ea4c000-0000-4000-8000-0000000000b1';

type Held = Window & { holdSearch?: boolean; releaseSearch?(): void; sawSearching?: boolean };

test('the Search page shows Searching with the spinner while an answer is late, keeps the old rows dimmed and never shows "No matches" before the answer, then the near match or "No matches", and a fast answer never shows it', async () => {
  const instance = await createTestInstance({ settings: oldLook });
  let harness: HarnessWindow | undefined;
  try {
    const folder = path.join(path.dirname(instance.dataDir), 'zebra-project');
    fs.mkdirSync(folder);
    const project = path.join(instance.claudeDir, 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
    fs.mkdirSync(project, { recursive: true });
    const base = { sessionId: fixtureId, entrypoint: 'cli', cwd: folder, isSidechain: false };
    const lines = [
      { ...base, type: 'user', uuid: 'z1', parentUuid: null, timestamp: '2026-10-03T10:00:00.000Z', message: { role: 'user', content: 'Feed the made-up zebra.' }, origin: { kind: 'human' } },
      { ...base, type: 'assistant', uuid: 'z2', parentUuid: 'z1', timestamp: '2026-10-03T10:00:05.000Z', message: { id: 'msg-z2', role: 'assistant', model: 'claude-haiku-4-5', content: [{ type: 'text', text: 'The zebra is fed.' }], stop_reason: 'end_turn' } },
    ];
    fs.writeFileSync(path.join(project, `${fixtureId}.jsonl`), lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
    instance.build();
    harness = await launchWindow(instance);
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1400, 800));
    await page.evaluate(() => {
      const held = window as Held;
      const send = WebSocket.prototype.send;
      const queue: Array<[WebSocket, string]> = [];
      WebSocket.prototype.send = function (this: WebSocket, data: string) {
        if (held.holdSearch === true && typeof data === 'string' && data.includes('"ext-call"') && data.includes('"action":"list"')) queue.push([this, data]);
        else send.call(this, data);
      };
      held.releaseSearch = () => {
        held.holdSearch = false;
        for (const [socket, data] of queue.splice(0)) send.call(socket, data);
      };
      new MutationObserver(() => {
        if (document.querySelector('[data-testid="searching"]') !== null) held.sawSearching = true;
      }).observe(document.body, { childList: true, subtree: true });
    });

    await page.getByRole('textbox', { name: 'Filter Sessions' }).fill('z', { timeout: 10000 });
    await page.keyboard.press('Control+Enter');
    const main = page.getByRole('searchbox', { name: 'Main box' });
    await expect(main).toHaveValue('z');
    const rows = page.getByTestId('search-result');
    await expect(rows).toHaveCount(1, { timeout: 15000 });
    await page.evaluate(() => {
      (window as Held).sawSearching = false;
    });
    await page.keyboard.type('ebra');
    await expect(rows.first().getByTestId('snippet').first()).toContainText('zebra');
    await page.waitForTimeout(600);
    expect(await page.evaluate(() => (window as Held).sawSearching), 'a fast answer shows no Searching').toBe(false);

    await page.evaluate(() => {
      (window as Held).holdSearch = true;
    });
    await page.keyboard.type(' quagga');
    const searching = page.getByTestId('searching');
    await expect(searching).toBeVisible();
    await expect(searching).toHaveText('Searching');
    await expect(rows).toHaveCount(1);
    await expect(page.getByTestId('search-results').locator('[aria-busy="true"]')).toHaveCount(1);
    await expect(page.getByText('No matches')).toHaveCount(0);
    const spinner = searching.getByTestId('spinner');
    expect(await spinner.evaluate((element) => [getComputedStyle(element, '::before').animationName, getComputedStyle(element, '::after').backgroundColor])).toEqual(['live-halo', 'rgb(255, 90, 54)']);
    await page.waitForTimeout(300);
    await page.getByTestId('page').screenshot({ path: path.join(repo, 'test-results', 'a5-searching.png') });
    await page.evaluate(() => (window as Held).releaseSearch?.());
    await expect(searching).toHaveCount(0);
    await expect(page.getByTestId('near-row')).toContainText('1 Session has some of the words');
    await expect(rows).toHaveCount(1);
    await expect(rows.first().getByTestId('lacks')).toHaveText('Missing: quagga');
    await expect(page.getByText('No matches')).toHaveCount(0);

    await page.evaluate(() => {
      (window as Held).holdSearch = true;
    });
    await main.fill('quagga');
    await expect(searching).toBeVisible();
    await expect(page.getByText('No matches')).toHaveCount(0);
    await page.evaluate(() => (window as Held).releaseSearch?.());
    await expect(page.getByText('No matches')).toBeVisible();
    await expect(searching).toHaveCount(0);
    await expect(rows).toHaveCount(0);

    await page.evaluate(() => {
      (window as Held).holdSearch = true;
    });
    await main.fill('zebra');
    await expect(searching).toBeVisible();
    await expect(page.getByText('No matches')).toHaveCount(0);
    await page.evaluate(() => (window as Held).releaseSearch?.());
    await expect(rows).toHaveCount(1);
    await expect(searching).toHaveCount(0);

    await page.evaluate(() => {
      (window as Held).holdSearch = true;
    });
    await page.getByRole('button', { name: 'Filters', exact: true }).click();
    const filters = page.getByRole('dialog', { name: 'Filters' });
    await filters.getByRole('checkbox', { name: 'CLI' }).click();
    await expect(searching).toBeVisible();
    await expect(rows).toHaveCount(1);
    await page.evaluate(() => (window as Held).releaseSearch?.());
    await expect(page.getByText('No matches')).toBeVisible();

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.evaluate(() => {
      (window as Held).holdSearch = true;
    });
    await filters.getByRole('checkbox', { name: 'CLI' }).click();
    await expect(searching).toBeVisible();
    expect(await searching.getByTestId('spinner').evaluate((element) => getComputedStyle(element, '::before').animationName)).toBe('none');
    await page.evaluate(() => (window as Held).releaseSearch?.());
    await expect(rows).toHaveCount(1);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
