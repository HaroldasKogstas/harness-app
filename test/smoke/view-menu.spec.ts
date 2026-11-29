import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';
import { choose } from '../helpers/controls.ts';

const demoId = 'c4a7e000-0000-4000-8000-000000000001';

const regions = (page: Page): Promise<string[]> => page.getByTestId('sidebar-list').getByRole('region').evaluateAll((items) => items.map((item) => item.getAttribute('aria-label') ?? ''));
const names = (page: Page): Promise<string[]> => page.getByTestId('sidebar-list').getByTestId('row-name').allTextContents();

test('the view menu switches to None, sorts by Name, a drag orders the Projects, a Flair goes off, and a restart shows the same Sidebar', async () => {
  const instance = await createTestInstance();
  const env = { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') };
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const demo = path.join(instance.claudeDir, 'projects', 'C--work-demo', `${demoId}.jsonl`);
    fs.mkdirSync(path.dirname(demo), { recursive: true });
    fs.copyFileSync(path.join(repo, 'test', 'fixtures', 'transcripts', 'chat', 'cli.jsonl'), demo);
    instance.build();
    harness = await launchWindow(instance, env);
    let page = harness.page;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const sidebar = page.getByTestId('sidebar-list');
    await expect(sidebar.getByRole('region')).toHaveCount(2);
    const projects = await regions(page);
    const menu = page.getByRole('dialog', { name: 'View menu' });

    await page.getByRole('button', { name: 'View menu' }).click();
    await choose(menu.getByRole('combobox', { name: 'Grouping' }), 'none');
    await expect(sidebar.getByRole('region')).toHaveCount(1);
    await expect(sidebar.getByTestId('flair-project')).toHaveCount(2);
    await choose(menu.getByRole('combobox', { name: 'Grouping' }), 'project');
    await choose(menu.getByRole('combobox', { name: 'Session sort', exact: true }), 'name');
    await menu.getByRole('switch', { name: 'Origin flair' }).click();
    await expect(menu.getByRole('switch', { name: 'Origin flair' })).not.toBeChecked();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(sidebar.getByTestId('flair-origin')).toHaveCount(0);

    await sidebar.getByRole('region').nth(1).getByRole('button').first().dragTo(sidebar.getByRole('region').nth(0));
    await expect.poll(() => regions(page)).toEqual([projects[1], projects[0]]);
    await page.getByRole('button', { name: 'View menu' }).click();
    await expect(menu.getByRole('combobox', { name: 'Project sort' })).toHaveAttribute('data-value', 'drag');
    const shown = await names(page);

    await harness.close();
    harness = await launchWindow(instance, env);
    page = harness.page;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await expect(page.getByTestId('sidebar-list').getByRole('region')).toHaveCount(2);
    expect(await regions(page)).toEqual([projects[1], projects[0]]);
    expect(await names(page)).toEqual(shown);
    await expect(page.getByTestId('sidebar-list').getByTestId('flair-origin')).toHaveCount(0);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
