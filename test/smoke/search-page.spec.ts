import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const fixtureId = '5ea4c000-0000-4000-8000-0000000000a1';

test('a search of all text from the filter opens the Search page, a result opens its Session, Back returns to the same query, and a reload keeps it', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    const folder = path.join(path.dirname(instance.dataDir), 'zebra-project');
    fs.mkdirSync(folder);
    const project = path.join(instance.claudeDir, 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
    fs.mkdirSync(project, { recursive: true });
    const base = { sessionId: fixtureId, entrypoint: 'cli', cwd: folder, isSidechain: false };
    const lines = [
      { ...base, type: 'user', uuid: 'z1', parentUuid: null, timestamp: '2026-10-03T10:00:00.000Z', message: { role: 'user', content: 'Feed the made-up zebra.' }, origin: { kind: 'human' } },
      { ...base, type: 'assistant', uuid: 'z2', parentUuid: 'z1', timestamp: '2026-10-03T10:00:05.000Z', message: { id: 'msg-z2', role: 'assistant', model: 'claude-haiku-4-5', content: [{ type: 'text', text: 'The zebra is fed.' }], stop_reason: 'end_turn' } },
    ];
    fs.writeFileSync(path.join(project, `${fixtureId}.jsonl`), lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
    instance.build();
    harness = await launchWindow(instance);
    let page = harness.page;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const filter = page.getByRole('textbox', { name: 'Filter Sessions' });
    await filter.fill('zebu', { timeout: 10000 });
    await expect(page.getByTestId('filter-empty')).toHaveText('No name has “zebu”.');
    await expect(page.getByTestId('search-text').locator('kbd')).toHaveText('Enter');
    await filter.fill('zebra');
    await expect(page.getByTestId('search-text').locator('kbd')).toHaveText('Ctrl+Enter');
    await filter.press('Control+Enter');
    const main = page.getByRole('searchbox', { name: 'Main box' });
    await expect(main).toHaveValue('zebra');
    await expect(main).toBeFocused();
    await filter.fill('');
    const row = page.locator(`[data-testid="search-result"][data-session="${fixtureId}"]`);
    await expect(row).toBeVisible({ timeout: 15000 });
    await expect(row.getByTestId('snippet').first()).toContainText('zebra');
    await expect(page.getByRole('tab').first()).toContainText('zebra');

    await row.click({ timeout: 10000 });
    await expect(page.getByTestId('chat-column').getByTestId('chat-header')).toContainText('zebra-project');
    await page.keyboard.press('Alt+Shift+ArrowLeft');
    await expect(main).toHaveValue('zebra');
    await expect(row).toBeVisible();

    await page.reload({ timeout: 20000 });
    page = harness.page;
    await expect(page.getByRole('searchbox', { name: 'Main box' })).toHaveValue('zebra');
    await expect(page.locator(`[data-testid="search-result"][data-session="${fixtureId}"]`)).toBeVisible();
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
