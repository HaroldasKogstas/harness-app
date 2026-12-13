import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

test('a Limit stops the Session with the Limit notice, Enter queues the next Prompt with "waits for", and the Prompt goes out at the reset', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const resetsAt = Math.floor(Date.now() / 1000) + 20;
    const run = fs
      .readFileSync(path.join(repo, 'test', 'fixtures', 'runs', 'hello.jsonl'), 'utf8')
      .split('\n')
      .filter((line) => line.trim() !== '')
      .map((line) => JSON.parse(line) as { dir: string; line: Record<string, unknown> })
      .map((record) =>
        record.dir !== 'out'
          ? record
          : record.line.type === 'rate_limit_event'
            ? { ...record, line: { ...record.line, rate_limit_info: { ...(record.line.rate_limit_info as object), status: 'rejected', rateLimitType: 'five_hour', resetsAt } } }
            : record.line.type === 'assistant'
              ? { ...record, line: { ...record.line, error: 'rate_limit', message: { ...(record.line.message as object), model: '<synthetic>' } } }
              : record.line.type === 'result'
                ? { ...record, line: { ...record.line, is_error: true } }
                : record,
      );
    fs.writeFileSync(path.join(instance.claudeDir, 'fake-engine-run.jsonl'), run.map((record) => JSON.stringify(record)).join('\n') + '\n');
    const box = page.getByRole('textbox', { name: 'Prompt' });

    await box.fill('Hello');
    await page.getByRole('button', { name: 'Send' }).click();
    const notice = page.getByRole('region', { name: 'Limit notice' });
    await expect(notice).toContainText('5-hour limit reached');
    await expect(notice.getByRole('link', { name: 'Usage page' })).toHaveAttribute('href', 'https://claude.ai/settings/usage');

    await box.fill('Later, please.');
    await box.press('Enter');
    await expect(page.getByTestId('queue-row')).toContainText('waits for');
    await notice.getByRole('button', { name: 'Wait' }).click();
    await expect(notice).toHaveCount(0);
    expect(fs.readFileSync(path.join(instance.claudeDir, 'fake-engine-input.jsonl'), 'utf8')).not.toContain('Later, please.');

    const input = path.join(instance.claudeDir, 'fake-engine-input.jsonl');
    await expect.poll(() => fs.existsSync(input) && fs.readFileSync(input, 'utf8').includes('Later, please.'), { timeout: 40_000 }).toBe(true);
    await expect(page.getByTestId('queue-row')).toHaveCount(0);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
