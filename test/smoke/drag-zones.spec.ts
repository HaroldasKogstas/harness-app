import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { expect, test, type Page } from '@playwright/test';
import type { SplitNode } from '@harness/protocol/tab-groups';
import { sendToServer, snapshotOf } from '../helpers/client.ts';
import { createTestInstance, oldLook, repo, type TestInstance } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const run = promisify(execFile);

const sessionId = '00000000-0000-4000-8000-000000000000';

type Point = { x: number; y: number; control: boolean; label: string };

function topRow(page: Page, rows: number[]): Promise<Point[]> {
  return page.evaluate((ys) => {
    const area = (navigator as Navigator & { windowControlsOverlay?: { getTitlebarAreaRect(): DOMRect } }).windowControlsOverlay?.getTitlebarAreaRect();
    const end = area !== undefined && area.width > 0 ? area.width : innerWidth;
    const look = (x: number, y: number) => {
      const element = document.elementFromPoint(x, y);
      return { element, control: element?.closest('button, [role="tab"], [role="tablist"], input, textarea, a[href], select') ?? null };
    };
    const points: Point[] = [];
    for (const y of ys) {
      for (let x = 2; x < end - 2; x += 4) {
        const here = look(x, y);
        const before = look(x - 2.5, y);
        const after = look(x + 2.5, y);
        if (before.control !== here.control || after.control !== here.control) continue;
        const label = here.control?.getAttribute('aria-label') ?? here.element?.getAttribute('data-testid') ?? here.element?.tagName ?? 'none';
        points.push({ x, y, control: here.control !== null, label });
      }
    }
    return points;
  }, rows);
}

async function hits(harness: HarnessWindow, points: Point[]): Promise<number[]> {
  const answers: number[] = [];
  for (let at = 0; at < points.length; at += 250) {
    const part = points.slice(at, at + 250);
    const target = await harness.app.evaluate(({ BrowserWindow, screen }, list) => {
      const window = BrowserWindow.getAllWindows().find((item) => !item.webContents.getURL().includes('window=')) ?? BrowserWindow.getAllWindows()[0];
      if (window === undefined) throw new Error('The Harness has no window.');
      const bounds = window.getContentBounds();
      const zoom = window.webContents.getZoomFactor();
      return { handle: window.getNativeWindowHandle().readBigUInt64LE(0).toString(), points: list.map(({ x, y }) => screen.dipToScreenPoint({ x: bounds.x + x * zoom, y: bounds.y + y * zoom })) };
    }, part);
    const list = target.points.map((point) => `${Math.round(point.x)},${Math.round(point.y)}`).join(';');
    const { stdout } = await run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(repo, 'test', 'helpers', 'hit-test.ps1'), '-Handle', target.handle, `-Points:${list}`], { windowsHide: true });
    answers.push(...stdout.trim().split(',').map(Number));
  }
  return answers;
}

async function deadSpots(harness: HarnessWindow): Promise<string[]> {
  await harness.page.waitForTimeout(700);
  const points = await topRow(harness.page, [12, 25, 38]);
  const answers = await hits(harness, points);
  const border = (answer: number): boolean => answer >= 10 && answer <= 17;
  return points.flatMap((point, index) => {
    const answer = answers[index] ?? 0;
    const wanted = point.control ? 1 : 2;
    return answer === wanted || border(answer) ? [] : [`${point.label} at ${point.x},${point.y}: ${answer === 1 ? 'takes the click' : 'drags the window'}`];
  });
}

async function layoutOf(instance: TestInstance): Promise<SplitNode> {
  const layout = (await snapshotOf(instance)).tabs.layout;
  if (layout === undefined) throw new Error('The Tabs have no layout.');
  return layout;
}

test('each empty spot of the top row drags the window and each control there takes its click, in each layout, each Tab design, and a narrow window with its overlays', async () => {
  test.setTimeout(300_000);
  const instance = await createTestInstance({ settings: oldLook });
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    instance.build();
    harness = await launchWindow(instance);
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const resize = async (width: number, height: number): Promise<void> => {
      await app.evaluate(({ BrowserWindow }, size) => {
        BrowserWindow.getAllWindows()[0]?.setMinimumSize(800, 500);
        BrowserWindow.getAllWindows()[0]?.setContentSize(size.width, size.height);
      }, { width, height });
      await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width);
    };
    await resize(1400, 900);
    await sendToServer(instance, { type: 'open-session', sessionId });
    for (let count = 0; count < 9; count++) await sendToServer(instance, { type: 'tab-new' });
    await expect(page.getByRole('tab')).toHaveCount(10, { timeout: 15000 });
    const found: Record<string, string[]> = {};
    const check = async (name: string): Promise<void> => {
      found[name] = await deadSpots(harness as HarnessWindow);
    };

    await check('one group');
    await sendToServer(instance, { type: 'rail', hidden: true, sidebarHidden: true });
    await check('one group, no rail, no Sidebar');
    await sendToServer(instance, { type: 'rail', hidden: false, sidebarHidden: false });

    const one = await layoutOf(instance);
    const tabs = (await snapshotOf(instance)).tabs.tabs.map((tab) => tab.id);
    await sendToServer(instance, { type: 'tab-place', tab: tabs.at(-1) ?? '', group: one.id, side: 'right' });
    await expect.poll(async () => ({ server: (await layoutOf(instance)).kind, page: await page.getByTestId('tab-group').count() })).toEqual({ server: 'split', page: 2 });
    await check('two groups');
    for (const design of ['top-row', 'icon-row', 'one-line', 'marks-first', 'edge', 'classic']) {
      await sendToServer(instance, { type: 'settings-change', key: 'tabDesign', value: design });
      await check(`two groups, design ${design}`);
    }
    await sendToServer(instance, { type: 'rail', sidebarHidden: true });
    await check('two groups, no Sidebar');
    await sendToServer(instance, { type: 'rail', sidebarHidden: false, hidden: true });
    await check('two groups, no rail');
    await sendToServer(instance, { type: 'rail', hidden: false });
    await sendToServer(instance, { type: 'settings-change', key: 'mergeTopBar', value: false });
    await check('two groups, merge off');
    await sendToServer(instance, { type: 'settings-change', key: 'mergeTopBar', value: true });

    const two = await layoutOf(instance);
    if (two.kind !== 'split') throw new Error('The layout has no split.');
    await sendToServer(instance, { type: 'tab-place', tab: two.first.kind === 'group' ? (two.first.tabs.at(-1) ?? '') : '', group: two.first.id, side: 'bottom' });
    await sendToServer(instance, { type: 'tab-place', tab: tabs.at(-3) ?? '', group: two.second.id, side: 'bottom' });
    await expect(page.getByTestId('tab-group')).toHaveCount(4);
    await check('four groups');

    await resize(1024, 800);
    await sendToServer(instance, { type: 'settings-change', key: 'zoom', value: 110 });
    await expect.poll(async () => Math.abs((await page.evaluate(() => window.innerWidth)) - 1024 / 1.1) < 2).toBe(true);
    await check('four groups, narrow');
    await page.getByRole('button', { name: 'Show the Sidebar' }).click();
    await expect(page.getByTestId('sidebar-overlay')).toBeVisible();
    await check('four groups, narrow, Sidebar overlay');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Show the Session rail' }).click();
    await expect(page.getByTestId('rail-overlay')).toBeVisible();
    await check('four groups, narrow, rail overlay');

    expect(Object.fromEntries(Object.entries(found).filter(([, spots]) => spots.length > 0))).toEqual({});
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
