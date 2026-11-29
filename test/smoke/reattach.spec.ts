import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { loadConfig, systemTool } from '@harness/protocol/config';
import { restart } from '../../tools/restart.ts';
import { createTestInstance, repo } from '../helpers/instance.ts';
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

test('a killed engine server comes back at once, the window shows Reconnecting, and the turn ends after the reattach; npm run restart restarts the engine server', async () => {
  const instance = await createTestInstance();
  const records = fs
    .readFileSync(path.join(repo, 'test', 'fixtures', 'runs', 'hello.jsonl'), 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as RunRecord);
  const at = records.findIndex((record) => record.dir === 'out' && record.line.type === 'stream_event');
  const run = [...records.slice(0, at), { dir: 'pause', line: {}, ms: 6000 }, ...records.slice(at)];
  fs.writeFileSync(path.join(instance.claudeDir, 'fake-engine-run.jsonl'), run.map((record) => JSON.stringify(record)).join('\n') + '\n');
  instance.build();
  const harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
  try {
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const box = page.getByRole('textbox', { name: 'Prompt' });
    await box.fill('Run long.');
    await box.press('Enter');
    await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible();
    const input = path.join(instance.claudeDir, 'fake-engine-input.jsonl');
    await expect.poll(() => fs.existsSync(input) && fs.readFileSync(input, 'utf8').includes('"type":"user"')).toBe(true);

    const pid = serverPids(instance.dataDir).at(-1);
    execFileSync(systemTool('taskkill.exe'), ['/PID', String(pid), '/F'], { stdio: 'ignore', windowsHide: true });

    await expect(page.getByTestId('reconnecting')).toBeVisible();
    await page.screenshot({ path: path.join(repo, 'test-results', 'reconnecting.png') });
    await expect(page.getByTestId('reconnecting')).toHaveCount(0, { timeout: 15000 });
    expect(serverPids(instance.dataDir)).toHaveLength(2);
    await expect(page.getByTestId('reply')).toHaveText('mpor', { timeout: 15000 });
    await expect(page.getByRole('button', { name: 'Send' })).toBeVisible();

    expect(await restart(loadConfig({ ...process.env, ...instance.env }), 'server')).toBe('The engine server restarts. The Engines keep running.');
    await expect.poll(() => serverPids(instance.dataDir).length, { timeout: 15000 }).toBe(3);
    await expect(page.getByTestId('reconnecting')).toHaveCount(0, { timeout: 15000 });
  } finally {
    await harness.close();
    instance.dispose();
  }
});
