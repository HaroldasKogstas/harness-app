import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const demoId = 'c4a7e000-0000-4000-8000-000000000001';
const helloId = '00000000-0000-4000-8000-000000000000';

const selected = (page: Page): Promise<string[]> => page.getByRole('tab').evaluateAll((tabs) => tabs.map((tab) => tab.getAttribute('aria-selected') ?? ''));

test('a Sidebar row opens its Session in the active Tab, Ctrl+click opens a new Tab, a row that another Tab holds moves to that Tab, and Alt+1 with Enter opens the selected row', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const demo = path.join(instance.claudeDir, 'projects', 'C--work-demo', `${demoId}.jsonl`);
    fs.mkdirSync(path.dirname(demo), { recursive: true });
    fs.copyFileSync(path.join(repo, 'test', 'fixtures', 'transcripts', 'chat', 'cli.jsonl'), demo);
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const sidebar = page.getByTestId('sidebar-list');
    const rowOf = (id: string) => sidebar.locator(`[data-session="${id}"]`);
    const chat = page.getByTestId('chat-column');

    await rowOf(demoId).click();
    await expect(chat.getByTestId('chat-header')).toContainText('demo');
    await expect(page.getByRole('tab')).toHaveCount(1);
    await expect(rowOf(demoId)).toHaveClass(/edge/);

    await rowOf(helloId).click({ modifiers: ['Control'] });
    await expect(page.getByRole('tab')).toHaveCount(2);
    await expect.poll(() => selected(page)).toEqual(['false', 'true']);

    await rowOf(demoId).click();
    await expect(page.getByRole('tab')).toHaveCount(2);
    await expect.poll(() => selected(page)).toEqual(['true', 'false']);
    await expect(rowOf(helloId).getByTestId('tab-icon')).toBeVisible();

    await page.keyboard.press('Alt+1');
    await expect(sidebar).toBeFocused();
    await expect(rowOf(demoId)).toHaveAttribute('aria-selected', 'true');
    const order = await sidebar.locator('[role="option"]').evaluateAll((rows) => rows.map((row) => row.getAttribute('data-session')));
    await page.keyboard.press(order.indexOf(helloId) > order.indexOf(demoId) ? 'ArrowDown' : 'ArrowUp');
    await page.keyboard.press('Enter');
    await expect.poll(() => selected(page)).toEqual(['false', 'true']);
    await page.screenshot({ path: path.join(repo, 'test-results', 'sidebar.png') });
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
