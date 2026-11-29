import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { clipboardText, launchWindow } from '../helpers/window.ts';

type RunRecord = { dir: string; line: Record<string, unknown>; ms?: number };

test('the slash menu: an Engine command waits for the end of the Turn, /copy copies the reply to the dev-only clipboard file, as Ctrl+C on a selection does, /help shows every command, and /export with a file writes the Markdown export', async () => {
  const instance = await createTestInstance();
  const records = fs
    .readFileSync(path.join(repo, 'test', 'fixtures', 'runs', 'hello.jsonl'), 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as RunRecord);
  const at = records.findIndex((record) => record.dir === 'out' && record.line.type === 'stream_event');
  fs.writeFileSync(path.join(instance.claudeDir, 'fake-engine-run.jsonl'), [...records.slice(0, at), { dir: 'pause', line: {}, ms: 4000 }, ...records.slice(at)].map((record) => JSON.stringify(record)).join('\n') + '\n');
  instance.build();
  const harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
  try {
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const box = page.getByRole('textbox', { name: 'Prompt' });
    await box.fill('Hello');
    await box.press('Enter');
    await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible();
    await expect.poll(() => fs.existsSync(path.join(instance.claudeDir, 'fake-engine-input.jsonl')) && fs.readFileSync(path.join(instance.claudeDir, 'fake-engine-input.jsonl'), 'utf8').includes('"type":"user"')).toBe(true);

    await box.pressSequentially('/co');
    await expect(page.getByRole('listbox', { name: 'Commands' })).toBeVisible();
    await box.press('Escape');
    await box.press('Enter');
    await expect(page.getByTestId('queue-row').filter({ hasText: '/co' })).toBeVisible();
    await expect(page.getByTestId('reply')).toHaveText('mpor', { timeout: 15000 });
    await expect(page.getByTestId('queue-row')).toHaveCount(0, { timeout: 15000 });
    await expect.poll(() => fs.readFileSync(path.join(instance.claudeDir, 'fake-engine-input.jsonl'), 'utf8').includes('"content":"/co"')).toBe(true);

    await box.fill('/copy');
    await box.press('Escape');
    await box.press('Enter');
    await expect(page.getByTestId('local-notice').filter({ hasText: 'Copied the Markdown of reply 1.' })).toBeVisible();
    await expect.poll(() => clipboardText(instance)).toBe('mpor');
    const prompt = page.getByTestId('prompt-text').first();
    await prompt.selectText();
    await page.keyboard.press('Control+c');
    await expect.poll(() => clipboardText(instance)).toBe(await prompt.textContent());

    const exported = path.join(instance.dataDir, 'exports', 'talk');
    await box.fill(`/export ${exported}`);
    await box.press('Enter');
    await expect(page.getByTestId('local-notice').filter({ hasText: 'Saved the Markdown export to' })).toBeVisible();
    expect(fs.readFileSync(`${exported}.md`, 'utf8')).toContain('session_id:');

    await box.fill('/help');
    await box.press('Escape');
    await box.press('Enter');
    await expect(page.getByRole('listbox', { name: 'Commands' })).toContainText('/rate-limit-options');
    await page.screenshot({ path: path.join(repo, 'test-results', 'slash-help.png') });
  } finally {
    await harness.close();
    instance.dispose();
  }
});
