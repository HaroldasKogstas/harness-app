import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { sendToServer } from '../helpers/client.ts';
import { createTestInstance, oldLook, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const idOf = (index: number): string => `5e55a0f1-0000-4000-8000-0000000007${String(index).padStart(2, '0')}`;
const longNames = Array.from({ length: 15 }, (_, index) => `The made-up Session number ${index + 1} with a long name for the Tab strip`);
const shortId = idOf(50);
const descenderId = idOf(51);

type TabFacts = { width: number; cut: boolean; textInside: boolean };

const tabFacts = (page: Page): Promise<TabFacts[]> =>
  page.getByRole('tablist', { name: 'Tabs' }).evaluate((list) =>
    [...list.querySelectorAll<HTMLElement>('[role="tab"]')].map((tab) => {
      const name = tab.querySelector<HTMLElement>('.tab-name') as HTMLElement;
      const range = document.createRange();
      range.selectNodeContents(name);
      const text = range.getBoundingClientRect();
      const box = name.getBoundingClientRect();
      return { width: tab.getBoundingClientRect().width, cut: name.scrollWidth > name.clientWidth + 1, textInside: text.bottom <= box.bottom + 0.5 && text.top >= box.top - 0.5 };
    }),
  );

const stripParts = (page: Page): Promise<{ inside: boolean; plusAfterTabs: boolean }> =>
  page.getByTestId('tab-strip').evaluate((strip) => {
    const list = strip.querySelector('[role="tablist"]') as HTMLElement;
    const parts = ['New Tab', 'Tab list', 'Hide the status line', 'Show the status line', 'Hide the Session rail', 'Show the Session rail'].flatMap((name) => [...strip.querySelectorAll<HTMLElement>(`button[aria-label="${name}"]`)]);
    const buttons = strip.querySelector('[data-testid="window-buttons"]') as HTMLElement;
    const plus = strip.querySelector('button[aria-label="New Tab"]') as HTMLElement;
    return {
      inside: [...parts, buttons].every((part) => part.getBoundingClientRect().left >= 0 && part.getBoundingClientRect().right <= window.innerWidth + 0.5),
      plusAfterTabs: Math.abs(plus.getBoundingClientRect().left - 6 - list.getBoundingClientRect().right) <= 1,
    };
  });

test('a Tab is as wide as its whole name while all Tabs fit, the widest shrink first down to 140 px when they do not, a short name keeps its whole Tab, then the row scrolls, the strip buttons stay, and the name letters show whole at each zoom', async () => {
  const instance = await createTestInstance({ settings: oldLook });
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const project = path.join(instance.claudeDir, 'projects', 'C--work-tabs');
    fs.mkdirSync(project, { recursive: true });
    const names: Array<[string, string]> = [...longNames.map((name, index) => [idOf(index), name] as [string, string]), [shortId, 'Fix it'], [descenderId, 'g p y j gap jumpy query']];
    for (const [sessionId, name] of names) {
      const base = { sessionId, cwd: 'C:\\work\\tabs', entrypoint: 'cli', timestamp: '2026-11-08T10:00:00.000Z' };
      const lines = [
        { ...base, type: 'user', uuid: `${sessionId}-p1`, parentUuid: null, message: { role: 'user', content: 'Do the made-up work.' }, origin: { kind: 'human' } },
        { type: 'custom-title', customTitle: name, sessionId },
      ];
      fs.writeFileSync(path.join(project, `${sessionId}.jsonl`), lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
    }
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const resize = async (width: number, height: number): Promise<void> => {
      await app.evaluate(({ BrowserWindow }, size) => {
        BrowserWindow.getAllWindows()[0]?.setMinimumSize(800, 500);
        BrowserWindow.getAllWindows()[0]?.setContentSize(size.width, size.height);
      }, { width, height });
      await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width);
    };
    await resize(1400, 800);
    const tabs = page.getByRole('tablist', { name: 'Tabs' }).getByRole('tab');
    const open = async (sessionId: string, count: number): Promise<void> => {
      await sendToServer(instance, { type: 'open-session', sessionId, newTab: count > 1 });
      await expect(tabs).toHaveCount(count);
    };

    await open(idOf(0), 1);
    await expect(tabs.first()).toContainText(longNames[0] as string, { timeout: 15000 });
    expect((await tabFacts(page))[0]?.cut, 'one long Tab').toBe(false);

    await open(idOf(1), 2);
    await expect(tabs.nth(1)).toContainText(longNames[1] as string);
    for (const [width, height] of [
      [1400, 800],
      [900, 600],
    ] as const) {
      await resize(width, height);
      await expect.poll(async () => (await tabFacts(page)).map((tab) => tab.cut), `two long Tabs at ${width}`).toEqual(width === 1400 ? [false, false] : [true, true]);
      expect(await stripParts(page), `strip at ${width}`).toEqual({ inside: true, plusAfterTabs: true });
    }
    await resize(1400, 800);
    await page.getByTestId('tab-strip').screenshot({ path: path.join(repo, 'test-results', 'a7-tabs-two.png') });

    await open(descenderId, 3);
    await expect(tabs.nth(2)).toContainText('g p y j gap jumpy query');
    for (const zoom of [67, 80, 90, 100, 110, 125, 150]) {
      await sendToServer(instance, { type: 'settings-change', key: 'zoom', value: zoom });
      await expect.poll(() => app.evaluate(({ BrowserWindow }) => Math.round((BrowserWindow.getAllWindows()[0]?.webContents.getZoomFactor() ?? 0) * 100))).toBe(zoom);
      await expect.poll(async () => (await tabFacts(page)).map((tab) => tab.textInside), `name letters at window zoom ${zoom} %`).toEqual([true, true, true]);
    }
    await sendToServer(instance, { type: 'settings-change', key: 'zoom', value: 100 });
    await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.getZoomFactor())).toBe(1);
    await tabs.nth(2).screenshot({ path: path.join(repo, 'test-results', 'a7-tabs-descenders.png') });

    await open(shortId, 4);
    await open(idOf(2), 5);
    await open(idOf(3), 6);
    await expect.poll(async () => {
      const facts = await tabFacts(page);
      const long = [0, 1, 4, 5].map((index) => facts[index] as TabFacts);
      const widths = long.map((tab) => tab.width);
      return { shortWhole: facts[3]?.cut === false, longCut: long.every((tab) => tab.cut), sameWidth: Math.max(...widths) - Math.min(...widths) <= 1, floor: long.every((tab) => tab.width >= 139.5) };
    }, 'widest Tabs shrink first').toEqual({ shortWhole: true, longCut: true, sameWidth: true, floor: true });

    for (let index = 4; index < 15; index++) await open(idOf(index), index + 3);
    for (const [width, height] of [
      [1400, 800],
      [900, 600],
    ] as const) {
      await resize(width, height);
      await expect.poll(async () => {
        const facts = await tabFacts(page);
        const long = facts.filter((_, index) => index !== 3 && index !== 2);
        return { longCut: long.every((tab) => tab.cut), floor: long.every((tab) => tab.width >= 139.5 && tab.width <= 141), shortWhole: facts[3]?.cut === false && (facts[3]?.width ?? 0) < 139 };
      }, `many Tabs at ${width}`).toEqual({ longCut: true, floor: true, shortWhole: true });
      expect((await stripParts(page)).inside, `strip buttons at ${width}`).toBe(true);
      expect(await page.getByTestId('logo').evaluate((element) => [element.getBoundingClientRect().left >= 0, Math.round(element.getBoundingClientRect().width)]), `logo at ${width}`).toEqual([true, 28]);
      expect(await page.getByRole('tablist', { name: 'Tabs' }).evaluate((element) => element.scrollWidth > element.clientWidth), `row scrolls at ${width}`).toBe(true);
    }
    await resize(1400, 800);
    await page.getByTestId('tab-strip').screenshot({ path: path.join(repo, 'test-results', 'a7-tabs-many.png') });
    await tabs.nth(3).hover();
    await expect.poll(() => tabs.nth(3).evaluate((tab) => {
      const box = tab.getBoundingClientRect();
      return [...tab.querySelectorAll('.tab-buttons > *')].every((button) => button.getBoundingClientRect().left >= box.left + box.width / 2 - 0.5);
    }), 'the buttons lie over the right half of a short Tab').toBe(true);
    await tabs.nth(3).click();
    await expect(tabs.nth(3)).toHaveAttribute('aria-selected', 'true');
    await expect(tabs).toHaveCount(17);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
