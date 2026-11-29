import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { loadConfig } from '@harness/protocol/config';
import { restart } from '../../tools/restart.ts';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow } from '../helpers/window.ts';

test('plan mode from Shift+Tab and a model from /model stay with the Session over an engine server restart, and the next Engine gets both', async () => {
  const instance = await createTestInstance();
  instance.seedFakeEngine();
  instance.build();
  const harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
  try {
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const box = page.getByRole('textbox', { name: 'Prompt' });
    await box.fill('Hello');
    await box.press('Enter');
    await expect(page.getByTestId('reply')).toHaveText('mpor', { timeout: 15000 });
    await expect(page.getByTestId('prompt-row')).toBeVisible();

    const mode = page.getByRole('button', { name: /^Permission mode:/ });
    for (const next of ['acceptEdits', 'bypassPermissions', 'plan']) {
      await box.press('Shift+Tab');
      await expect(mode).toHaveText(next);
    }
    await box.fill('/model haiku');
    await box.press('Escape');
    await box.press('Enter');
    await expect(page.getByRole('button', { name: /^Model:/ })).toHaveText('Haiku 5.5');
    await page.screenshot({ path: path.join(repo, 'test-results', 'prompt-row.png') });

    await restart(loadConfig({ ...process.env, ...instance.env }), 'server');
    await expect(page.getByTestId('reconnecting')).toBeVisible();
    await expect(page.getByTestId('reconnecting')).toHaveCount(0, { timeout: 15000 });
    await expect(page.getByRole('button', { name: /^Model:/ })).toHaveText('Haiku 5.5');

    await box.fill('/stop');
    await box.press('Escape');
    await box.press('Enter');
    await box.fill('Again');
    await box.press('Enter');
    const starts = (): string[][] =>
      fs
        .readFileSync(path.join(instance.claudeDir, 'fake-engine-starts.jsonl'), 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as string[]);
    await expect.poll(() => starts().length, { timeout: 15000 }).toBe(2);
    expect(starts().at(-1)?.join(' ')).toContain('--permission-mode=plan');
    expect(starts().at(-1)?.join(' ')).toContain('--model=haiku');
  } finally {
    await harness.close();
    instance.dispose();
  }
});
