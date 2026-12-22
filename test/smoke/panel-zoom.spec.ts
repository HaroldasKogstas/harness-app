import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Locator } from '@playwright/test';
import { sendToServer } from '../helpers/client.ts';
import { createTestInstance, oldLook, repo } from '../helpers/instance.ts';
import { clipboardText, launchWindow, type HarnessWindow } from '../helpers/window.ts';

const demoId = 'c4a7e000-0000-4000-8000-000000000001';
const helloId = '00000000-0000-4000-8000-000000000000';

const textSize = (locator: Locator): Promise<number> => locator.evaluate((element) => parseFloat(getComputedStyle(element).fontSize) * element.currentCSSZoom);

test('Ctrl+wheel zooms only the panel under the pointer with a percent badge, the zooms stay after a reload, clicks, menus, drags, the chat scroll, and the Terminal still fit, and the reset key resets all', async () => {
  const instance = await createTestInstance({ settings: oldLook });
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const demo = path.join(instance.claudeDir, 'projects', 'C--work-demo', `${demoId}.jsonl`);
    fs.mkdirSync(path.dirname(demo), { recursive: true });
    fs.copyFileSync(path.join(repo, 'test', 'fixtures', 'transcripts', 'chat', 'cli.jsonl'), demo);
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1600, 900));
    await sendToServer(instance, { type: 'open-session', sessionId: demoId });

    const chat = page.getByTestId('chat-column');
    const reply = chat.getByTestId('reply').first();
    const rowOf = (id: string) => page.getByTestId('sidebar-list').locator(`[data-session="${id}"]`);
    const badge = page.getByRole('status', { name: 'Zoom' });
    const saved = (): unknown => (JSON.parse(fs.readFileSync(path.join(instance.dataDir, 'settings.json'), 'utf8')) as { panelZoom?: unknown }).panelZoom;
    const width = async (testId: string): Promise<number> => Math.round((await page.getByTestId(testId).boundingBox())?.width ?? 0);
    const wheel = async (over: Locator, steps: number, up = true): Promise<void> => {
      const box = await over.boundingBox();
      if (box === null) throw new Error('The wheel target has no box.');
      for (let step = 0; step < steps; step++) {
        await app.evaluate(({ BrowserWindow }, at) => BrowserWindow.getAllWindows()[0]?.webContents.sendInputEvent({ type: 'mouseWheel', x: at.x, y: at.y, deltaX: 0, deltaY: at.deltaY, modifiers: ['control'] }), { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2), deltaY: up ? 100 : -100 });
        await page.waitForTimeout(120);
      }
    };

    await expect(reply).toBeVisible({ timeout: 15000 });
    await expect(rowOf(helloId)).toBeVisible();
    const rowSize = await textSize(rowOf(helloId));
    const replySize = await textSize(reply);
    expect(await width('sidebar')).toBe(292);

    await wheel(rowOf(helloId), 3);
    await expect.poll(() => textSize(rowOf(helloId))).toBeCloseTo(rowSize * 1.5, 1);
    expect(await textSize(reply)).toBeCloseTo(replySize, 1);
    await expect(badge).toHaveText('150%');
    const panelBox = await page.locator('[data-panel="sidebar"]').boundingBox();
    const badgeBox = await badge.boundingBox();
    expect(badgeBox !== null && panelBox !== null && badgeBox.x + badgeBox.width <= panelBox.x + panelBox.width && badgeBox.x + badgeBox.width > panelBox.x + panelBox.width - 20 && Math.abs(badgeBox.y - panelBox.y - 8) < 2).toBe(true);
    await page.screenshot({ path: path.join(repo, 'test-results', 'ux2-panel-zoom.png') });
    await expect(badge).toHaveCount(0, { timeout: 3000 });
    expect(await width('sidebar')).toBe(292);
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.getZoomFactor())).toBe(1);
    await expect.poll(saved).toEqual({ sidebar: 150 });

    const helloBox = await rowOf(helloId).boundingBox();
    if (helloBox === null) throw new Error('The hello row has no box.');
    await page.mouse.click(helloBox.x + helloBox.width / 2, helloBox.y + helloBox.height / 2, { button: 'right' });
    const menu = page.getByRole('menu', { name: 'Session menu' });
    const menuBox = await menu.boundingBox();
    const viewHeight = await page.evaluate(() => window.innerHeight);
    const pointerY = helloBox.y + helloBox.height / 2;
    const menuHeight = menuBox?.height ?? 0;
    const menuY = pointerY + menuHeight <= viewHeight - 4 ? pointerY : pointerY - menuHeight >= 4 ? pointerY - menuHeight : viewHeight - 4 - menuHeight;
    expect([Math.round(menuBox?.x ?? 0), Math.round(menuBox?.y ?? 0)]).toEqual([Math.round(helloBox.x + helloBox.width / 2), Math.round(menuY)]);
    await menu.getByRole('menuitem', { name: /^Copy/ }).click();
    await page.getByRole('menuitem', { name: 'Session ID' }).click();
    await expect.poll(() => clipboardText(instance)).toBe(helloId);
    await page.mouse.click(helloBox.x + helloBox.width / 2, helloBox.y + helloBox.height / 2);
    await expect(rowOf(helloId)).toHaveClass(/edge/);
    await rowOf(demoId).click();
    await expect(rowOf(demoId)).toHaveClass(/edge/);

    const edge = await page.getByRole('separator', { name: 'Sidebar width' }).boundingBox();
    if (edge === null) throw new Error('The Sidebar edge has no box.');
    await page.mouse.move(edge.x + edge.width / 2, edge.y + 200);
    await page.mouse.down();
    await page.mouse.move(edge.x + edge.width / 2 + 40, edge.y + 200, { steps: 4 });
    await page.mouse.up();
    await expect.poll(() => width('sidebar')).toBe(332);

    await expect(reply).toBeVisible();
    const chatReply = await textSize(reply);
    await wheel(chat.getByTestId('chat-scroll'), 1);
    await expect.poll(() => textSize(reply)).toBeCloseTo(chatReply * 1.1, 1);
    expect(await textSize(rowOf(helloId))).toBeCloseTo(rowSize * 1.5, 1);
    await expect(badge).toHaveText('110%');
    const scroll = chat.getByTestId('chat-scroll');
    await scroll.evaluate((element) => {
      element.scrollTop = 0;
    });
    await chat.getByRole('button', { name: 'Latest' }).click();
    await expect.poll(() => scroll.evaluate((element) => element.scrollHeight - element.scrollTop - element.clientHeight)).toBeLessThan(2);
    await expect.poll(saved).toEqual({ sidebar: 150, main: 110 });

    await page.getByRole('textbox', { name: 'Prompt' }).press('Control+Backquote');
    const terminal = page.locator('[data-testid="terminal"]:visible');
    const rows = terminal.locator('.xterm-rows');
    await expect(rows).toHaveCount(1, { timeout: 20000 });
    const paneBox = await page.getByTestId('terminal-pane').boundingBox();
    const fontBefore = await rows.evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
    await wheel(terminal, 3);
    await expect.poll(() => rows.evaluate((element) => parseFloat(getComputedStyle(element).fontSize))).toBeCloseTo(fontBefore * 1.5, 1);
    await expect
      .poll(() => terminal.evaluate((element) => Math.round((element.querySelector('.xterm-screen')?.getBoundingClientRect().right ?? Infinity) - element.getBoundingClientRect().right)))
      .toBeLessThanOrEqual(0);
    expect(await page.getByTestId('terminal-pane').boundingBox()).toEqual(paneBox);
    await expect.poll(saved).toEqual({ sidebar: 150, main: 110, terminal: 150 });

    await page.reload();
    await expect(reply).toBeVisible({ timeout: 15000 });
    await expect.poll(() => textSize(rowOf(helloId))).toBeCloseTo(rowSize * 1.5, 1);
    expect(await textSize(reply)).toBeCloseTo(chatReply * 1.1, 1);

    await page.keyboard.press('Alt+Shift+Digit0');
    await expect.poll(() => textSize(rowOf(helloId))).toBeCloseTo(rowSize * 0.9, 1);
    expect(await textSize(reply)).toBeCloseTo(chatReply * 0.9, 1);
    await expect(badge).toHaveText('110%');
    await expect.poll(saved).toBeUndefined();
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
