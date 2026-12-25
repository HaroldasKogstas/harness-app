import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const nativeControls = (page: Page): Promise<number> => page.locator('select, input[type="radio"], input[type="checkbox"], input[type="range"], input[type="date"]').evaluateAll((items) => items.filter((item) => !item.parentElement?.classList.contains('toggle') && !item.classList.contains('range')).length);

const fill = (page: Page, selector: string): Promise<string> => page.locator(selector).first().evaluate((element) => getComputedStyle(element).backgroundColor);

test('the Stats page and the Inbox show the shared controls in the colors of the app: the Range list is a dark popup with the tinted chosen row that the keys drive, and a checked box has the accent fill', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);

    await page.getByTestId('top-module').getByRole('button', { name: /^Stats/ }).click();
    const usage = page.getByTestId('page').getByRole('region', { name: 'Usage and Cost' });
    const range = usage.getByRole('combobox', { name: 'Range' });
    await expect(range).toBeVisible();
    expect(await nativeControls(page)).toBe(0);
    await range.focus();
    await page.keyboard.press('ArrowDown');
    const list = page.getByRole('listbox', { name: 'Range' });
    await expect(list).toBeVisible();
    expect(await list.evaluate((element) => getComputedStyle(element.parentElement as HTMLElement).backgroundColor)).toBe('rgb(27, 27, 27)');
    expect(await fill(page, '[role="option"][aria-selected="true"]')).toBe('rgba(245, 115, 59, 0.12)');
    await page.keyboard.press('Home');
    await page.keyboard.press('Enter');
    await expect(list).toBeHidden();
    await expect(range).toHaveAttribute('data-value', 'today');
    await range.click();
    await page.keyboard.press('Escape');
    await expect(list).toBeHidden();
    await expect(range).toHaveAttribute('data-value', 'today');
    await usage.getByRole('button', { name: 'Cost' }).click();
    await expect(usage.getByRole('group', { name: 'The chart shows' }).locator('[aria-pressed="true"]')).toHaveText('Cost');

    await page.getByTestId('page-buttons').getByRole('button', { name: /^Inbox/ }).click();
    const unread = page.getByRole('checkbox', { name: 'Unread only' });
    await unread.check();
    await page.mouse.move(0, 400);
    expect(await nativeControls(page)).toBe(0);
    await expect.poll(() => fill(page, '.check-mark[data-on]')).toBe('rgb(245, 115, 59)');
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
