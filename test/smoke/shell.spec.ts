import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { loadConfig } from '@harness/protocol/config';
import { restart } from '../../tools/restart.ts';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow } from '../helpers/window.ts';

test('! shell mode: echo hi runs in the folder of the Session and Claude replies to the CLI form; a slow command keeps running through an engine server restart and its output finishes', async () => {
  const instance = await createTestInstance();
  instance.seedFakeEngine();
  instance.build();
  const harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
  try {
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const box = page.getByRole('textbox', { name: 'Prompt' });
    const input = path.join(instance.claudeDir, 'fake-engine-input.jsonl');
    const inputs = (): string => (fs.existsSync(input) ? fs.readFileSync(input, 'utf8') : '');
    await box.fill('Alpha');
    await box.press('Enter');
    await expect.poll(() => inputs().includes('"Alpha"'), { timeout: 15000 }).toBe(true);
    await expect(page.getByRole('button', { name: 'Send' })).toBeVisible({ timeout: 15000 });
    await box.fill('/stop');
    await box.press('Escape');
    await box.press('Enter');

    await box.pressSequentially('!');
    await expect(page.getByTestId('shell-label')).toBeVisible();
    await box.pressSequentially('echo hi');
    await box.press('Enter');
    await expect.poll(() => inputs().includes('<bash-input>echo hi</bash-input>'), { timeout: 15000 }).toBe(true);
    await expect.poll(() => inputs().includes('<bash-stdout>hi</bash-stdout><bash-stderr></bash-stderr>'), { timeout: 15000 }).toBe(true);
    await expect(page.getByTestId('shell').filter({ hasText: 'echo hi' }).last()).toContainText('hi', { timeout: 15000 });
    await expect(page.getByTestId('reply').last()).toHaveText('mpor', { timeout: 15000 });
    await expect(page.getByTestId('prompt-text').filter({ hasText: 'bash-stdout' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Send' })).toBeVisible({ timeout: 15000 });

    fs.writeFileSync(path.join(instance.claudeDir, 'settings.json'), JSON.stringify({ respondToBashCommands: false }));
    await box.pressSequentially('!echo one; sleep 4; echo two');
    await box.press('Enter');
    const live = page.getByTestId('shell').filter({ hasText: 'running' });
    await expect(live).toContainText('one', { timeout: 15000 });
    expect(await restart(loadConfig({ ...process.env, ...instance.env }), 'server')).toBe('The engine server restarts. The Engines keep running.');
    await expect(page.getByTestId('reconnecting')).toHaveCount(0, { timeout: 15000 });
    await expect.poll(() => inputs().includes('<bash-stdout>one\\ntwo</bash-stdout>'), { timeout: 20000 }).toBe(true);
    await expect(live).toHaveCount(0, { timeout: 15000 });
    await expect(page.getByTestId('shell').filter({ hasText: 'echo one' }).last()).toContainText('two', { timeout: 15000 });
    await page.screenshot({ path: path.join(repo, 'test-results', 'shell-mode.png') });
  } finally {
    await harness.close();
    instance.dispose();
  }
});
