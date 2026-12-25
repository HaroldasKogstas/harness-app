import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow } from '../helpers/window.ts';

test('the sample Extension shows its Modules and its page, its action runs, the broken Extension shows its error, and an off switch hides the sample', async () => {
  const instance = await createTestInstance();
  instance.seedFakeEngine();
  instance.build({ extensions: [path.join(repo, 'test', 'extensions')] });
  const env = { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') };
  const origin = `http://127.0.0.1:${instance.port}`;
  const settingsFile = path.join(instance.dataDir, 'settings.json');
  fs.writeFileSync(settingsFile, JSON.stringify({ ...JSON.parse(fs.readFileSync(settingsFile, 'utf8')), statusLine: ['sample.count', 'broken.state'], railLayout: ['sample.greeting'] }));
  let harness = await launchWindow(instance, env);
  try {
    const { page } = harness;
    await page.waitForURL(`${origin}/`);
    const sidebar = page.getByTestId('sidebar');
    const statusLine = page.getByTestId('status-line');
    const counter = sidebar.getByRole('region', { name: 'Sample' });

    await expect(counter).toContainText('0');
    await expect(statusLine.getByRole('region', { name: 'Sample count' })).toContainText('0');
    await expect(sidebar.getByRole('region', { name: 'Broken' }).getByRole('alert')).toHaveText(
      'The Extension broken has an error: The broken sample fails to render.',
    );
    await expect(statusLine.getByRole('region', { name: 'Broken state' }).getByRole('alert')).toHaveText(
      'The Extension broken has an error: Its server half failed to start: The broken sample fails at start.',
    );

    await counter.getByRole('button', { name: 'Bump' }).click();
    const pageButton = page.getByTestId('top-module').getByRole('button', { name: /^Sample/ });
    await expect(counter).toContainText('1');
    await expect(pageButton).toContainText('1');

    await page.getByRole('textbox', { name: 'Prompt' }).fill('Hello');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByTestId('reply')).toHaveText('mpor');
    await expect(page.getByTestId('rail').getByRole('region', { name: 'Sample greeting' })).toContainText(/Hello from Session [0-9a-f-]{36}/);
    await harness.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1280, 800));
    await page.screenshot({ path: path.join(repo, 'test-results', 'extensions.png') });

    await pageButton.click();
    await expect(page.getByTestId('page').getByRole('heading', { name: 'The sample page' })).toBeVisible();
    await page.screenshot({ path: path.join(repo, 'test-results', 'extensions-page.png') });

    await harness.close();
    fs.writeFileSync(settingsFile, JSON.stringify({ ...JSON.parse(fs.readFileSync(settingsFile, 'utf8')), extensions: { sample: false } }));
    harness = await launchWindow(instance, env);
    await harness.page.waitForURL(`${origin}/`);

    await expect(harness.page.getByTestId('sidebar').getByRole('region', { name: 'Broken' })).toBeVisible();
    await expect(harness.page.getByRole('region', { name: /^Sample/ })).toHaveCount(0);
    await expect(harness.page.getByTestId('page-buttons').getByRole('button')).toHaveText(['Session', 'Git', /^Inbox/, 'Search', 'Prompts', 'Agents', 'Fork tree', 'Stats', 'Storage', 'Broken', 'Devices', 'Settings']);
  } finally {
    await harness.close();
    instance.dispose();
  }
});
