import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

test('the Engine section shows the sign-in and the Claude Code defaults, and its Sign in runs a fake claude in a Terminal on the Settings page that closes on code 0 and stays on code 1', async () => {
  const instance = await createTestInstance();
  instance.seedFakeEngine();
  fs.writeFileSync(path.join(instance.claudeDir, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'someone@example.test', organizationName: 'Made-up Org' } }));
  fs.writeFileSync(path.join(instance.claudeDir, 'settings.json'), JSON.stringify({ model: 'opus', effortLevel: 'xhigh', permissions: { defaultMode: 'auto' } }));
  instance.build();
  let harness: HarnessWindow | undefined;
  try {
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const box = page.getByRole('textbox', { name: 'Prompt' });
    await box.fill('/status');
    await box.press('Enter');
    const settings = page.getByTestId('page');
    const engine = settings.getByRole('table', { name: 'Claude Code' });
    await expect(engine.getByRole('row', { name: 'Account' })).toContainText('Signed in · someone@example.test · Made-up Org · max');
    await expect(engine.getByRole('row', { name: 'Default model' })).toContainText('opus');
    await expect(engine.getByRole('row', { name: 'Claude Code version' })).not.toContainText('Not known');

    const pane = page.getByTestId('terminal-pane');
    await settings.getByRole('button', { name: 'Sign in' }).click();
    await expect.poll(() => fs.existsSync(path.join(instance.claudeDir, 'fake-cli-calls.jsonl'))).toBe(true);
    await expect(pane.getByRole('tab')).toHaveCount(0, { timeout: 15000 });

    fs.writeFileSync(path.join(instance.claudeDir, 'fake-cli-exit.txt'), '1');
    await settings.getByRole('button', { name: 'Sign in' }).click();
    await expect(pane.getByRole('tab')).toHaveCount(1);
    await expect(pane.getByRole('status')).toHaveText('The program ended with code 1.', { timeout: 15000 });
    await expect(page.getByTestId('page')).toBeVisible();
    await page.screenshot({ path: path.join(repo, 'test-results', 'engine-section.png') });
    const calls = fs.readFileSync(path.join(instance.claudeDir, 'fake-cli-calls.jsonl'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as { args: string[]; cwd: string });
    expect(calls.map((call) => call.args)).toEqual([
      ['auth', 'login'],
      ['auth', 'login'],
    ]);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
