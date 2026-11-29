import { expect, test, type Locator, type Page } from '@playwright/test';
import { createTestInstance } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';
import { makeRepo } from '../helpers/git-repo.ts';

async function drag(page: Page, edge: Locator, by: { x?: number; y?: number }): Promise<void> {
  const at = await edge.boundingBox();
  if (at === null) throw new Error('The edge does not show.');
  const start = { x: at.x + at.width / 2, y: at.y + at.height / 2 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + (by.x ?? 0), start.y + (by.y ?? 0), { steps: 6 });
  await page.mouse.up();
}

const hasFocus = (region: Locator): Promise<boolean> => region.evaluate((element) => element.contains(document.activeElement));

test('the Git button opens the Git page, a Repo opens from the open page and shows the five regions, the two edges drag and keep their size, Tab moves between the regions, Esc keeps the Git page, and Back leaves it', async () => {
  const instance = await createTestInstance();
  const repo = makeRepo({ commits: 3 });
  let harness: HarnessWindow | undefined;
  try {
    instance.build();
    harness = await launchWindow(instance);
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const buttons = page.getByTestId('page-buttons').getByRole('button');
    await expect(buttons.nth(1)).toHaveText('Git');

    await page.getByTestId('page-buttons').getByRole('button', { name: 'Git', exact: true }).click();
    const git = page.getByTestId('git-page');
    await expect(git.getByRole('region', { name: 'Details pane' })).toHaveCount(0);
    const box = git.getByLabel('Filter the repositories, or type the path of a folder');
    await box.fill(repo.path);
    await box.press('Enter');
    await expect(git.getByTestId('commit-row').first()).toBeVisible();
    await expect(git.getByRole('toolbar', { name: 'Git toolbar' })).toBeVisible();
    for (const name of ['Repo tabs', 'Git sidebar', 'Main view', 'Details pane']) await expect(git.getByRole('region', { name })).toBeVisible();
    await expect(page.getByRole('tab').first()).toContainText('Git');

    const sidebar = git.getByRole('region', { name: 'Git sidebar' });
    const details = git.getByRole('region', { name: 'Details pane' });
    const width = async (): Promise<number> => Math.round((await sidebar.boundingBox())?.width ?? 0);
    const height = async (): Promise<number> => Math.round((await details.boundingBox())?.height ?? 0);
    const sidebarBefore = await width();
    const detailsBefore = await height();
    await drag(page, git.getByTestId('git-sidebar-edge'), { x: 80 });
    await expect.poll(width).toBeGreaterThan(sidebarBefore + 60);
    await drag(page, git.getByTestId('git-details-edge'), { y: -60 });
    await expect.poll(height).toBeGreaterThan(detailsBefore + 40);
    const kept = { sidebar: await width(), details: await height() };

    await page.reload();
    await expect(git.getByRole('region', { name: 'Git sidebar' })).toBeVisible();
    await expect.poll(width).toBe(kept.sidebar);
    await expect.poll(height).toBe(kept.details);
    await git.getByTestId('git-sidebar-edge').dblclick();
    await expect.poll(width).toBe(sidebarBefore);

    await sidebar.focus();
    await page.keyboard.press('Tab');
    await expect.poll(() => hasFocus(git.getByRole('region', { name: 'Main view' }))).toBe(true);
    await page.keyboard.press('Tab');
    await expect.poll(() => hasFocus(details)).toBe(true);
    await page.keyboard.press('Shift+Tab');
    await expect.poll(() => hasFocus(git.getByRole('region', { name: 'Main view' }))).toBe(true);

    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    await expect(git.getByTestId('commit-row').first()).toBeVisible();
    for (let step = 0; step < 4 && (await git.count()) > 0; step++) {
      await page.keyboard.press('Alt+Shift+ArrowLeft');
      await page.waitForTimeout(300);
    }
    await expect(git).toHaveCount(0);
    await expect(page.getByRole('tab').first()).toHaveText('New Session');
  } finally {
    await harness?.close();
    instance.dispose();
    repo.dispose();
  }
});
