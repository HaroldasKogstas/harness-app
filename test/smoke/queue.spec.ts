import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { loadConfig } from '@harness/protocol/config';
import { restart } from '../../tools/restart.ts';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { reconnects } from '../helpers/reconnect.ts';
import { launchWindow } from '../helpers/window.ts';

type RunRecord = { dir: string; line: Record<string, unknown>; ms?: number };

test('three Prompts queued during a turn keep a new order and a removal over an engine server restart', async () => {
  const instance = await createTestInstance();
  const records = fs
    .readFileSync(path.join(repo, 'test', 'fixtures', 'runs', 'hello.jsonl'), 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as RunRecord);
  const at = records.findIndex((record) => record.dir === 'out' && record.line.type === 'stream_event');
  fs.writeFileSync(path.join(instance.claudeDir, 'fake-engine-run.jsonl'), [...records.slice(0, at), { dir: 'pause', line: {}, ms: 30000 }, ...records.slice(at)].map((record) => JSON.stringify(record)).join('\n') + '\n');
  instance.build();
  const harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
  try {
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const box = page.getByRole('textbox', { name: 'Prompt' });
    await box.fill('Work long.');
    await box.press('Enter');
    await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible();
    await expect.poll(() => fs.existsSync(path.join(instance.claudeDir, 'fake-engine-input.jsonl')) && fs.readFileSync(path.join(instance.claudeDir, 'fake-engine-input.jsonl'), 'utf8').includes('"type":"user"')).toBe(true);

    for (const text of ['Alpha', 'Beta', 'Gamma']) {
      await box.fill(text);
      await box.press('Enter');
      await expect(page.getByTestId('queue-row').filter({ hasText: text })).toBeVisible();
    }
    const rows = page.getByTestId('queue-row');
    await rows.filter({ hasText: 'Gamma' }).getByLabel('Drag to change the order').dragTo(rows.filter({ hasText: 'Alpha' }));
    await expect(rows).toHaveText([/Gamma/, /Alpha/, /Beta/]);
    await rows.filter({ hasText: 'Alpha' }).getByRole('button', { name: 'Remove' }).click();
    await expect(rows).toHaveText([/Gamma/, /Beta/]);
    await page.screenshot({ path: path.join(repo, 'test-results', 'queue-rows.png') });

    await reconnects(page, () => restart(loadConfig({ ...process.env, ...instance.env }), 'server'));
    await expect(page.getByTestId('reconnecting')).toHaveCount(0, { timeout: 15000 });
    await expect(page.getByTestId('queue-row')).toHaveText([/Gamma/, /Beta/]);
  } finally {
    await harness.close();
    instance.dispose();
  }
});
