import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { systemTool } from '@harness/protocol/config';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { reconnects } from '../helpers/reconnect.ts';
import { launchWindow } from '../helpers/window.ts';

type RunRecord = { dir: string; line: Record<string, unknown>; ms?: number };

function serverPids(dataDir: string): number[] {
  const logs = path.join(dataDir, 'logs');
  return fs
    .readdirSync(logs)
    .filter((name) => name.startsWith('host'))
    .flatMap((name) => fs.readFileSync(path.join(logs, name), 'utf8').split('\n').filter(Boolean))
    .map((line) => JSON.parse(line) as { event?: string; pid?: number })
    .flatMap((entry) => (entry.event === 'server-started' && entry.pid !== undefined ? [entry.pid] : []));
}

test('a turn that ends while the engine server restarts shows one Prompt and one Finished event in the Inbox, and the crash shows as a Harness event', async () => {
  const instance = await createTestInstance();
  const records = fs
    .readFileSync(path.join(repo, 'test', 'fixtures', 'runs', 'hello.jsonl'), 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as RunRecord);
  const at = records.findIndex((record) => record.dir === 'out' && record.line.type === 'stream_event');
  const run = [...records.slice(0, at), { dir: 'pause', line: {}, ms: 4000 }, ...records.slice(at)];
  fs.writeFileSync(path.join(instance.claudeDir, 'fake-engine-run.jsonl'), run.map((record) => JSON.stringify(record)).join('\n') + '\n');
  instance.build();
  const harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
  try {
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const box = page.getByRole('textbox', { name: 'Prompt' });
    await box.fill('Run long.');
    await box.press('Enter');
    const input = path.join(instance.claudeDir, 'fake-engine-input.jsonl');
    await expect.poll(() => fs.existsSync(input) && fs.readFileSync(input, 'utf8').includes('"type":"user"')).toBe(true);

    await reconnects(page, () => execFileSync(systemTool('taskkill.exe'), ['/PID', String(serverPids(instance.dataDir).at(-1)), '/F'], { stdio: 'ignore', windowsHide: true }));
    await expect(page.getByTestId('reconnecting')).toHaveCount(0, { timeout: 15000 });
    await expect(page.getByTestId('reply')).toHaveText('mpor', { timeout: 15000 });

    await page.getByTestId('page-buttons').getByRole('button', { name: /^Inbox/ }).click();
    const rows = page.getByRole('list', { name: 'Events' }).getByTestId('inbox-row');
    await expect(rows.filter({ hasText: 'mpor' })).toHaveCount(1);
    await page.waitForTimeout(1500);
    await expect(rows).toHaveCount(3);
    await expect(rows.filter({ hasText: 'Run long.' })).toHaveCount(1);
    await expect(rows.filter({ hasText: 'The Harness crashed and restarted.' })).toContainText('Harness');
  } finally {
    await harness.close();
    instance.dispose();
  }
});
