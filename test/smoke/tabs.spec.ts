import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const tabsOf = (page: Page) => page.getByRole('tab');

const selected = (page: Page): Promise<string[]> => tabsOf(page).evaluateAll((tabs) => tabs.map((tab) => tab.getAttribute('aria-selected') ?? ''));

async function send(page: Page, text: string): Promise<void> {
  await page.getByRole('textbox', { name: 'Prompt' }).fill(text);
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByTestId('chat-column').getByTestId('reply')).toHaveText('mpor', { timeout: 15000 });
}

test('open three Tabs, send a Prompt in two, switch with the keys, close one, reopen it from the Tab list, get the same Tabs after a restart, and Ctrl+Shift+T reopens three closed Tabs at their places after a reload', async () => {
  const instance = await createTestInstance();
  instance.seedFakeEngine();
  instance.build();
  const env = { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') };
  const origin = `http://127.0.0.1:${instance.port}/`;
  let harness: HarnessWindow = await launchWindow(instance, env);
  try {
    const { page } = harness;
    await page.waitForURL(origin);
    await expect(tabsOf(page)).toHaveText(['New Session']);

    await send(page, 'Hello');
    await page.getByRole('button', { name: 'New Tab' }).click();
    await expect(tabsOf(page)).toHaveCount(2);
    await expect(tabsOf(page).nth(1)).toHaveText(/New Session$/);
    await expect(page.getByRole('textbox', { name: 'Prompt' })).toBeFocused();
    await send(page, 'Hello');
    await page.keyboard.press('Control+t');
    await expect(tabsOf(page)).toHaveCount(3);
    await expect.poll(() => selected(page)).toEqual(['false', 'false', 'true']);
    await expect(tabsOf(page).nth(2)).toHaveText(/New Session$/);

    await page.keyboard.press('Control+Tab');
    await expect.poll(() => selected(page)).toEqual(['true', 'false', 'false']);
    await page.keyboard.press('Control+2');
    await expect.poll(() => selected(page)).toEqual(['false', 'true', 'false']);
    const second = await tabsOf(page).nth(1).textContent();
    expect(second).not.toBe('New Session');

    await page.keyboard.press('Control+W');
    await expect(tabsOf(page)).toHaveCount(2);
    await page.getByRole('button', { name: 'Tab list' }).click();
    await page.getByRole('menu').getByRole('menuitem').nth(-2).click();
    await expect(tabsOf(page)).toHaveCount(3);
    await expect(tabsOf(page).nth(1)).toHaveText(second ?? '');
    await expect.poll(() => selected(page)).toEqual(['false', 'true', 'false']);
    await expect(page.getByTestId('chat-column').getByTestId('reply')).toHaveText('mpor');
    await page.screenshot({ path: path.join(repo, 'test-results', 'tabs.png') });
    const labels = await tabsOf(page).allTextContents();

    await harness.close();
    harness = await launchWindow(instance, env);
    await harness.page.waitForURL(origin);
    await expect(tabsOf(harness.page)).toHaveText(labels);
    await expect.poll(() => selected(harness.page)).toEqual(['false', 'true', 'false']);
    await expect(harness.page.getByTestId('chat-column').getByTestId('reply')).toHaveText('mpor');
    await expect(harness.page.getByRole('button', { name: 'Send' })).toBeVisible();
    await expect(harness.page.getByText(/until the Harness can resume/)).toHaveCount(0);

    const again = harness.page;
    await again.keyboard.press('Control+t');
    await expect(tabsOf(again)).toHaveCount(4);
    const all = await tabsOf(again).allTextContents();
    await again.keyboard.press('Control+2');
    await expect.poll(() => selected(again)).toEqual(['false', 'true', 'false', 'false']);
    await again.keyboard.press('Control+W');
    await expect(tabsOf(again)).toHaveCount(3);
    await again.keyboard.press('Control+W');
    await expect(tabsOf(again)).toHaveCount(2);
    await again.keyboard.press('Control+1');
    await expect.poll(() => selected(again)).toEqual(['true', 'false']);
    await again.keyboard.press('Control+W');
    await expect(tabsOf(again)).toHaveCount(1);
    await again.reload();
    await expect(tabsOf(again)).toHaveCount(1);
    for (let count = 2; count <= 4; count++) {
      await again.keyboard.press('Control+Shift+T');
      await expect(tabsOf(again)).toHaveCount(count);
    }
    await expect(tabsOf(again)).toHaveText(all);
    await expect.poll(() => selected(again)).toEqual(['false', 'true', 'false', 'false']);
  } finally {
    await harness.close();
    instance.dispose();
  }
});

test('a full Tab row hides its scrollbar, the wheel scrolls it, and the active Tab scrolls into view after a Tab key', async () => {
  const instance = await createTestInstance();
  instance.seedFakeEngine();
  instance.build();
  const harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
  try {
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    for (let count = 2; count <= 24; count++) {
      await page.getByRole('button', { name: 'New Tab' }).click();
      await expect(tabsOf(page)).toHaveCount(count);
    }
    const row = page.getByRole('tablist', { name: 'Tabs' });
    const shown = (index: number): Promise<boolean> =>
      row.evaluate((element, at) => {
        const tab = element.querySelectorAll('[role="tab"]')[at]?.getBoundingClientRect();
        const box = element.getBoundingClientRect();
        return tab !== undefined && tab.left >= box.left - 1 && tab.right <= box.right + 1;
      }, index);
    expect(await row.evaluate((element: HTMLElement) => ({ overflows: element.scrollWidth > element.clientWidth, bar: element.offsetHeight - element.clientHeight }))).toEqual({ overflows: true, bar: 0 });
    await expect.poll(() => shown(23)).toBe(true);
    await page.keyboard.press('Control+1');
    await expect.poll(() => shown(0)).toBe(true);
    expect(await shown(23)).toBe(false);
    await page.keyboard.press('Control+Shift+Tab');
    await expect.poll(() => shown(23)).toBe(true);
    await row.hover();
    await page.mouse.wheel(0, -2000);
    await expect.poll(() => row.evaluate((element) => element.scrollLeft)).toBe(0);
  } finally {
    await harness.close();
    instance.dispose();
  }
});
