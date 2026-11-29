import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const demoId = 'c4a7e000-0000-4000-8000-000000000001';

test('the sample page opens in the Tab, Esc and Alt+Shift+Left go Back, Ctrl+click opens it in a new Tab, and a Tab whose transcript disappears goes Back', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const demo = path.join(instance.claudeDir, 'projects', 'C--work-demo', `${demoId}.jsonl`);
    fs.mkdirSync(path.dirname(demo), { recursive: true });
    fs.copyFileSync(path.join(repo, 'test', 'fixtures', 'transcripts', 'chat', 'cli.jsonl'), demo);
    instance.build({ extensions: [path.join(repo, 'test', 'extensions')] });
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const chat = page.getByTestId('chat-column');
    const samplePage = page.getByTestId('page');
    const sampleButton = page.getByTestId('page-buttons').getByRole('button', { name: /^Sample/ });
    const tabs = page.getByRole('tab');

    await page.getByTestId('sidebar-list').locator(`[data-session="${demoId}"]`).click();
    await expect(chat.getByTestId('chat-header')).toContainText('demo');

    await sampleButton.click();
    await expect(samplePage.getByRole('heading', { name: 'The sample page' })).toBeVisible();
    await samplePage.getByRole('searchbox', { name: 'Filter the sample' }).fill('made up');
    await expect(tabs.first()).toHaveText('Samplemade up');
    await page.keyboard.press('Escape');
    await expect(chat.getByTestId('chat-header')).toContainText('demo');
    await page.keyboard.press('Alt+Shift+ArrowRight');
    await expect(samplePage.getByRole('searchbox', { name: 'Filter the sample' })).toHaveValue('made up');
    await page.keyboard.press('Alt+Shift+ArrowLeft');
    await expect(chat.getByTestId('chat-header')).toContainText('demo');

    await sampleButton.click({ modifiers: ['Control'] });
    await expect(tabs).toHaveCount(2);
    await expect(tabs.nth(1)).toHaveText('Sample');
    await tabs.first().click();
    await expect(chat.getByTestId('chat-header')).toContainText('demo');

    fs.renameSync(demo, path.join(instance.dataDir, '..', 'moved-away.jsonl'));
    await expect(tabs.first()).toHaveText('New Session', { timeout: 15000 });
    await expect(page.getByRole('textbox', { name: 'Prompt' })).toBeEnabled();
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
