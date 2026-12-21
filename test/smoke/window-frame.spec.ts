import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { expect, test } from '@playwright/test';
import { createTestInstance, oldLook, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const run = promisify(execFile);

const hit = { client: 1, caption: 2, minimize: 8, maximize: 9, close: 20 };

async function hitTest(harness: HarnessWindow, points: Array<[number, number]>): Promise<number[]> {
  const target = await harness.app.evaluate(({ BrowserWindow, screen }, dips) => {
    const window = BrowserWindow.getAllWindows()[0];
    if (window === undefined) throw new Error('The Harness has no window.');
    const bounds = window.getContentBounds();
    return {
      handle: window.getNativeWindowHandle().readBigUInt64LE(0).toString(),
      points: dips.map(([x, y]) => screen.dipToScreenPoint({ x: bounds.x + x, y: bounds.y + y })),
    };
  }, points);
  const script = path.join(repo, 'test', 'helpers', 'hit-test.ps1');
  const list = target.points.map((point) => `${Math.round(point.x)},${Math.round(point.y)}`).join(';');
  const { stdout } = await run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-Handle', target.handle, `-Points:${list}`], { windowsHide: true });
  return stdout.trim().split(',').map(Number);
}

const zoomOf = (harness: HarnessWindow): Promise<number> =>
  harness.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.getZoomFactor() ?? 0);

function overlayOf(harness: HarnessWindow): Promise<{ visible: boolean; start: number; end: number; height: number; buttons: number }> {
  return harness.page.evaluate(() => {
    const overlay = (navigator as Navigator & { windowControlsOverlay: { visible: boolean; getTitlebarAreaRect(): DOMRect } }).windowControlsOverlay;
    const area = overlay.getTitlebarAreaRect();
    const buttons = document.querySelector('[data-testid="window-buttons"]')?.getBoundingClientRect();
    return { visible: overlay.visible, start: area.width, end: innerWidth, height: area.height, buttons: buttons?.x ?? -1 };
  });
}

test('the Tab strip is the title bar with the window buttons, the window has no menu and a smallest size, and the zoom keys move the zoom, which stays after a reload and a restart', async () => {
  const instance = await createTestInstance({ settings: oldLook });
  instance.seedFakeEngine();
  instance.build();
  const env = { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') };
  const origin = `http://127.0.0.1:${instance.port}`;
  const savedZoom = (): unknown => (JSON.parse(fs.readFileSync(path.join(instance.dataDir, 'settings.json'), 'utf8')) as { zoom?: number }).zoom;
  let harness = await launchWindow(instance, env);
  try {
    const { app, page } = harness;
    await page.waitForURL(`${origin}/`);

    expect(await app.evaluate(({ BrowserWindow, Menu }) => [Menu.getApplicationMenu(), BrowserWindow.getAllWindows()[0]?.isMenuBarVisible()])).toEqual([null, false]);

    const overlay = await overlayOf(harness);
    expect(overlay).toMatchObject({ visible: true, height: 50 });
    expect(Math.abs(overlay.buttons - overlay.start)).toBeLessThan(0.5);
    const button = (overlay.end - overlay.start) / 3;
    const list = await page.getByRole('button', { name: 'Tab list' }).boundingBox();
    const empty = Math.round((list?.x ?? 0) + (list?.width ?? 0) + 60);
    await expect
      .poll(() => hitTest(harness, [[empty, 25], [300, 300], [overlay.start + button * 0.5, 25], [overlay.start + button * 1.5, 25], [overlay.start + button * 2.5, 25]]))
      .toEqual([hit.caption, hit.client, hit.minimize, hit.maximize, hit.close]);
    const railButton = await page.getByRole('button', { name: 'Hide the Session rail' }).boundingBox();
    if (railButton === null) throw new Error('The rail button has no box.');
    expect(railButton.x + railButton.width).toBeLessThan(overlay.start + 0.5);
    expect(await hitTest(harness, [[railButton.x + railButton.width / 2, railButton.y + railButton.height / 2]])).toEqual([hit.client]);
    await page.screenshot({ path: path.join(repo, 'test-results', 'window-frame.png') });

    await page.keyboard.press('Control+Shift+Period');
    await expect.poll(() => zoomOf(harness)).toBeCloseTo(1.1, 5);
    await expect.poll(savedZoom).toBe(110);

    await page.keyboard.press('Control+Minus');
    await page.waitForTimeout(500);
    expect(await zoomOf(harness)).toBeCloseTo(1.1, 5);
    expect(savedZoom()).toBe(110);

    await page.keyboard.press('Control+Shift+Comma');
    await expect.poll(() => zoomOf(harness)).toBeCloseTo(1, 5);
    expect(savedZoom()).toBe(100);

    await page.mouse.move(640, (await page.evaluate(() => window.innerHeight)) - 3);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -100);
    await page.keyboard.up('Control');
    await expect.poll(() => zoomOf(harness)).toBeCloseTo(1.1, 5);
    await expect.poll(savedZoom).toBe(110);

    await page.keyboard.press('Alt+Shift+Digit0');
    await expect.poll(() => zoomOf(harness)).toBeCloseTo(1.1, 5);
    await expect.poll(savedZoom).toBeUndefined();

    await page.keyboard.press('Control+Shift+Period');
    await expect.poll(() => zoomOf(harness)).toBeCloseTo(1.25, 5);
    expect(savedZoom()).toBe(125);
    await expect.poll(async () => Math.abs((await overlayOf(harness)).height - 50)).toBeLessThanOrEqual(1);

    await page.reload();
    expect(await zoomOf(harness)).toBeCloseTo(1.25, 5);

    const [minimum, size] = await app.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0];
      window?.setSize(800, 500);
      return [window?.getMinimumSize() ?? [], window?.getSize() ?? []];
    });
    expect(minimum).toEqual([1024, 640]);
    for (const [index, value] of size.entries()) {
      const extra = value - (minimum[index] ?? 0);
      expect(extra).toBeGreaterThanOrEqual(0);
      expect(extra).toBeLessThanOrEqual(2);
    }

    await harness.close();
    harness = await launchWindow(instance, env);
    await harness.page.waitForURL(`${origin}/`);
    expect(await zoomOf(harness)).toBeCloseTo(1.25, 5);
  } finally {
    await harness.close();
    instance.dispose();
  }
});
