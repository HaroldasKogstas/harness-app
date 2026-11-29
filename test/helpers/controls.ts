import { expect, type Locator } from '@playwright/test';

export async function choose(select: Locator, value: string): Promise<void> {
  await select.click();
  await expect(select).toHaveAttribute('aria-expanded', 'true');
  const list = select.page().locator(`[id="${await select.getAttribute('aria-controls')}"]`);
  await list.locator(`[role="option"][data-value=${JSON.stringify(value)}]`).click();
  await expect(select).toHaveAttribute('data-value', value);
}

export async function optionTexts(select: Locator): Promise<string[]> {
  await select.click();
  await expect(select).toHaveAttribute('aria-expanded', 'true');
  const texts = await select.page().locator(`[id="${await select.getAttribute('aria-controls')}"] [role="option"]`).allTextContents();
  await select.click();
  return texts;
}
