import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Locator } from '@playwright/test';
import { sendToServer } from '../helpers/client.ts';
import { createTestInstance, oldLook, repo, type TestInstance } from '../helpers/instance.ts';
import { solidPng } from '../helpers/png.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const shots = path.join(repo, 'test-results', 'round4');
const at = (second: number): string => new Date(Date.UTC(2026, 10, 11, 10, 0, second)).toISOString();

function writeSession(instance: TestInstance, sessionId: string, folder: string, lines: ReadonlyArray<Record<string, unknown>>): void {
  const base = { isSidechain: false, sessionId, cwd: folder, entrypoint: 'claude-desktop', version: '2.1.317' };
  let parentUuid: string | null = null;
  const full = lines.map((line, index) => {
    const item = { ...base, parentUuid, timestamp: at(index), ...line };
    parentUuid = String(line.uuid);
    return item;
  });
  const transcript = path.join(instance.claudeDir, 'projects', 'C--work', `${sessionId}.jsonl`);
  fs.mkdirSync(path.dirname(transcript), { recursive: true });
  fs.writeFileSync(transcript, full.map((line) => `${JSON.stringify(line)}\n`).join(''));
}

const reply = (uuid: string, content: unknown[], stop: string | null): Record<string, unknown> => ({ uuid, type: 'assistant', message: { id: `msg_${uuid}`, role: 'assistant', model: 'claude-opus-5-5', content, stop_reason: stop } });

test('a reply that names a screenshot in inline code shows its thumbnail, and the path is a link: a click, a double-click, and Enter open the Large view, a right-click opens the Path menu, and a missing path stays plain code', async () => {
  const instance = await createTestInstance({ settings: oldLook });
  let harness: HarnessWindow | undefined;
  try {
    fs.mkdirSync(shots, { recursive: true });
    const folder = path.join(path.dirname(instance.dataDir), 'ReadingList');
    fs.mkdirSync(path.join(folder, '.playwright-mcp'), { recursive: true });
    const shot = path.join(folder, 'start-page.png');
    fs.writeFileSync(shot, solidPng(1280, 720, [217, 119, 87]));
    const gone = path.join(folder, 'gone.png');
    const sessionId = 'c4a7e000-0000-4000-8000-000000000401';
    writeSession(instance, sessionId, folder, [
      { uuid: 'p1', type: 'user', message: { role: 'user', content: 'Send a screenshot of the start page.' }, origin: { kind: 'human' }, promptSource: 'sdk' },
      reply('r1', [{ type: 'text', text: `I took the screenshot and saved it as \`${shot}\`. The browser added a page-snapshot file in a new \`.playwright-mcp\` folder beside it. An older copy at \`${gone}\` is not there.` }], 'end_turn'),
    ]);
    instance.build();
    harness = await launchWindow(instance);
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1400, 800));
    await sendToServer(instance, { type: 'open-session', sessionId });

    const chat = page.getByTestId('chat-column');
    const text = chat.getByTestId('reply');
    const thumb = chat.getByTestId('image-preview').getByRole('img');
    await expect(thumb).toBeVisible();
    const exact = (image: Locator): Promise<number> => image.evaluate((canvas: HTMLCanvasElement) => Math.abs(canvas.width - canvas.clientWidth * window.devicePixelRatio));
    await expect.poll(() => exact(thumb)).toBeLessThan(2);
    const links = text.getByTestId('file-link');
    await expect(links).toHaveCount(2);
    const link = links.nth(0);
    await expect(link).toHaveText(shot);
    await expect(link).toHaveAttribute('title', shot);
    await expect(links.nth(1)).toHaveText('.playwright-mcp');
    await expect(text.locator('code', { hasText: gone })).toBeVisible();
    await expect(text.locator('a code', { hasText: gone })).toHaveCount(0);
    await page.mouse.move(0, 0);
    await page.screenshot({ path: path.join(shots, 'd2-reply-image.png') });

    const view = page.getByRole('dialog', { name: 'Large view' });
    const closes = async (): Promise<void> => {
      await page.keyboard.press('Escape');
      await expect(view).toHaveCount(0);
    };
    await thumb.click();
    await expect(view).toBeVisible();
    await expect.poll(() => view.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(1280);
    await page.screenshot({ path: path.join(shots, 'd2-large-view.png') });
    await closes();

    await link.click();
    await expect(view).toBeVisible();
    await closes();
    await link.dblclick();
    await expect(view).toBeVisible();
    expect(await page.evaluate(() => window.getSelection()?.toString() ?? '')).toBe('');
    await closes();
    await link.focus();
    await page.keyboard.press('Enter');
    await expect(view).toBeVisible();
    await closes();

    await link.click({ button: 'right' });
    await expect(page.getByRole('menuitem')).toHaveText(['Attach as context', 'Copy▸', 'Open in▸', 'Show in Explorer']);
    await page.getByRole('menuitem', { name: 'Open in' }).hover();
    await page.screenshot({ path: path.join(shots, 'd2-path-menu.png') });
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menuitem')).toHaveCount(0);
    await page.mouse.move(0, 0);
    await link.focus();
    await page.keyboard.press('Shift+F10');
    await expect(page.getByRole('menuitem')).toHaveText(['Attach as context', 'Copy▸', 'Open in▸', 'Show in Explorer']);
    await page.keyboard.press('Escape');

    const zoom = async (over: Locator, steps: number, up: boolean): Promise<void> => {
      for (let step = 0; step < steps; step++) {
        await over.scrollIntoViewIfNeeded();
        const box = await over.boundingBox();
        if (box === null) throw new Error('The wheel target has no box.');
        await app.evaluate(({ BrowserWindow }, point) => BrowserWindow.getAllWindows()[0]?.webContents.sendInputEvent({ type: 'mouseWheel', x: point.x, y: point.y, deltaX: 0, deltaY: point.deltaY, modifiers: ['control'] }), { x: Math.round(box.x + 20), y: Math.round(box.y + 8), deltaY: up ? 100 : -100 });
        await page.waitForTimeout(120);
      }
    };
    const fits = async (): Promise<void> => {
      const column = await chat.boundingBox();
      for (const part of [link, thumb]) {
        const box = await part.boundingBox();
        expect(box !== null && column !== null && box.x >= column.x - 1 && box.x + box.width <= column.x + column.width + 1).toBe(true);
      }
    };
    await zoom(text, 4, false);
    await expect.poll(() => text.evaluate((element) => element.currentCSSZoom)).toBeCloseTo(0.67, 2);
    await fits();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.screenshot({ path: path.join(shots, 'd2-reply-image-zoom67.png') });
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(900, 600));
    await zoom(text, 7, true);
    await expect.poll(() => text.evaluate((element) => element.currentCSSZoom)).toBeCloseTo(1.5, 2);
    await link.scrollIntoViewIfNeeded();
    await fits();
    await link.evaluate((element) => element.scrollIntoView({ block: 'start' }));
    await page.mouse.move(0, 0);
    await page.screenshot({ path: path.join(shots, 'd2-reply-image-900x600-zoom150.png') });
    await link.click();
    await expect(view).toBeVisible();
    await closes();
  } finally {
    await harness?.close();
    instance.dispose();
  }
});

test('a Read of an image file shows the picture as a thumbnail in the open Work line', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    fs.mkdirSync(shots, { recursive: true });
    const folder = path.join(path.dirname(instance.dataDir), 'ReadingList');
    fs.mkdirSync(folder, { recursive: true });
    const shot = path.join(folder, 'start-page.png');
    const png = solidPng(320, 180, [87, 150, 217]);
    fs.writeFileSync(shot, png);
    const sessionId = 'c4a7e000-0000-4000-8000-000000000402';
    writeSession(instance, sessionId, folder, [
      { uuid: 'p1', type: 'user', message: { role: 'user', content: 'Check the screenshot.' }, origin: { kind: 'human' }, promptSource: 'sdk' },
      reply('a1', [{ type: 'tool_use', id: 'toolu_read', name: 'Read', input: { file_path: shot } }], 'tool_use'),
      { uuid: 't1', type: 'user', toolUseResult: { type: 'image', file: { type: 'image/png' } }, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_read', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: png.toString('base64') } }] }] } },
      reply('r1', [{ type: 'text', text: 'The screenshot shows the full page.' }], 'end_turn'),
    ]);
    instance.build();
    harness = await launchWindow(instance);
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1400, 800));
    await sendToServer(instance, { type: 'open-session', sessionId });

    const chat = page.getByTestId('chat-column');
    await chat.getByRole('button', { name: /^Worked/ }).click();
    const image = chat.getByTestId('tool-images').getByRole('img');
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate((canvas: HTMLCanvasElement) => canvas.height - Math.round(78 * window.devicePixelRatio * canvas.currentCSSZoom))).toBe(0);
    await page.mouse.move(0, 0);
    await page.screenshot({ path: path.join(shots, 'd2-tool-image.png') });
    await chat.getByTestId('tool-images').getByRole('button').click();
    await expect(page.getByRole('dialog', { name: 'Large view' })).toBeVisible();
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
