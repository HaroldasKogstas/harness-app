import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

test('the Stats summary shows on a new Tab and opens the Stats page, the monthly plan fee goes to settings.json and into the plan value, and /usage shows a local notice and leaves the transcript as it was', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const project = path.join(instance.claudeDir, 'projects', 'C--work-app');
    fs.mkdirSync(project, { recursive: true });
    const transcript = path.join(project, '5e55a0f1-0000-4000-8000-000000000001.jsonl');
    fs.copyFileSync(path.join(repo, 'test', 'fixtures', 'transcripts', 'sessions', 'app.jsonl'), transcript);
    const before = fs.readFileSync(transcript, 'utf8');
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);

    const summary = page.getByTestId('summary-area').getByRole('region', { name: 'Stats' });
    await expect(summary.getByRole('group', { name: 'Today' })).toBeVisible();
    await expect(summary.getByTestId('heat-cell')).not.toHaveCount(0);
    await summary.getByRole('button', { name: 'Open the Stats page' }).click();
    await expect(page.getByTestId('page').getByRole('heading', { name: 'Stats', level: 1 })).toBeVisible();

    await page.getByTestId('top-module').getByRole('button', { name: 'Settings' }).click();
    const settings = page.getByTestId('page');
    await settings.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: 'Stats' }).click();
    await settings.getByRole('textbox', { name: 'Monthly plan fee (USD)' }).fill('20');
    const saved = (): unknown => (JSON.parse(fs.readFileSync(path.join(instance.dataDir, 'settings.json'), 'utf8')) as { extensionSettings?: unknown }).extensionSettings;
    await expect.poll(saved).toEqual({ stats: { monthlyPlanFee: 20 } });

    await page.getByTestId('top-module').getByRole('button', { name: /^Stats/ }).click();
    await expect(page.getByTestId('page').getByRole('group', { name: 'Plan value' })).toContainText('Plan fee $20.00', { timeout: 15000 });

    await page.getByTestId('sidebar-list').getByRole('option').first().click();
    const box = page.getByRole('textbox', { name: 'Prompt' });
    await box.fill('/usage');
    await box.press('Escape');
    await box.press('Enter');
    await expect(page.getByTestId('local-notice')).toContainText('Usage of this Session:');
    await expect(page.getByTestId('local-notice')).toContainText('Cost at API prices:');
    await page.screenshot({ path: path.join(repo, 'test-results', 'stats-summary.png') });
    expect(fs.readFileSync(transcript, 'utf8')).toBe(before);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
