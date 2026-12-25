import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const sessionId = '3a17e000-0000-4000-8000-0000000000b1';

test('with a slow engine server, the Storage page, the Stats page, and the Search page show a wait with its text until their data comes', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    const folder = path.join(path.dirname(instance.dataDir), 'waits-project');
    fs.mkdirSync(folder);
    const project = path.join(instance.claudeDir, 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
    fs.mkdirSync(project, { recursive: true });
    const line = { sessionId, entrypoint: 'cli', cwd: folder, isSidechain: false, type: 'user', uuid: 'u0', parentUuid: null, timestamp: '2026-09-03T10:00:00.000Z', message: { role: 'user', content: 'A made-up Session for the waits.' }, origin: { kind: 'human' } };
    fs.writeFileSync(path.join(project, `${sessionId}.jsonl`), `${JSON.stringify(line)}\n`);
    instance.build();
    harness = await launchWindow(instance, { HARNESS_TEST_SLOW_MS: '2500' });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const main = page.getByTestId('main-area');
    const pageButton = (name: string) => page.getByTestId('page-buttons').getByRole('button', { name: new RegExp(`^${name}`) });

    await pageButton('Storage').click();
    await expect(main.getByRole('status').filter({ hasText: 'Reading the Session files…' })).toBeVisible();
    await expect(main.getByRole('status').filter({ hasText: 'Reading the Session files…' }).getByTestId('spinner')).toBeVisible();
    await expect(main.getByTestId('storage-row')).toHaveCount(1, { timeout: 15000 });
    await expect(main.getByRole('status').filter({ hasText: 'Reading the Session files…' })).toHaveCount(0);
    await main.getByRole('button', { name: 'Disk use' }).click();
    await expect(main.getByRole('status').filter({ hasText: 'Reading the Project folders…' })).toBeVisible();
    await expect(main.getByTestId('disk-row')).toHaveCount(1, { timeout: 15000 });

    await pageButton('Stats').click();
    await expect(main.getByRole('region', { name: 'Limits' }).getByRole('status').filter({ hasText: 'Reading the Limit readings…' })).toBeVisible();
    await expect(main.getByRole('region', { name: 'Usage and Cost' }).getByRole('status').filter({ hasText: 'Reading the usage…' })).toBeVisible();
    await expect(main.getByRole('region', { name: 'Other stats' }).getByRole('status').filter({ hasText: 'Reading the stats…' })).toBeVisible();
    await expect(main.getByRole('region', { name: 'Totals' })).not.toContainText('No data');
    await expect(main.getByRole('region', { name: 'Usage and Cost' }).getByRole('status')).toHaveCount(0, { timeout: 15000 });

    await page.getByRole('textbox', { name: 'Filter Sessions' }).fill('made');
    await page.keyboard.press('Control+Enter');
    await expect(main.getByTestId('searching')).toBeVisible();
    await expect(main.getByTestId('searching').getByTestId('spinner')).toBeVisible();
    await expect(main).not.toContainText('No matches');
    await expect(main.getByTestId('searching')).toHaveCount(0, { timeout: 15000 });
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
