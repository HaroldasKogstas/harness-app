import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { loadConfig } from '@harness/protocol/config';
import { pipeAnswers } from '@harness/protocol/pipe-client';
import { restart } from '../../tools/restart.ts';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

type RunRecord = { dir: string; line: Record<string, unknown>; ms?: number };

const hostLog = (dataDir: string): Array<Record<string, unknown>> =>
  fs
    .readdirSync(path.join(dataDir, 'logs'))
    .filter((file) => file.startsWith('host-'))
    .flatMap((file) => fs.readFileSync(path.join(dataDir, 'logs', file), 'utf8').split('\n'))
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as Record<string, unknown>);

test('a Full restart waits for a busy turn and shows the bar; Restart now stops every part, and the window starts them again', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    const records = fs
      .readFileSync(path.join(repo, 'test', 'fixtures', 'runs', 'hello.jsonl'), 'utf8')
      .split('\n')
      .filter((line) => line.trim() !== '')
      .map((line) => JSON.parse(line) as RunRecord);
    const at = records.findIndex((record) => record.dir === 'out' && record.line.type === 'stream_event');
    fs.writeFileSync(path.join(instance.claudeDir, 'fake-engine-run.jsonl'), [...records.slice(0, at), { dir: 'pause', line: {}, ms: 30000 }, ...records.slice(at)].map((record) => JSON.stringify(record)).join('\n') + '\n');
    instance.build();
    const config = loadConfig({ ...process.env, ...instance.env });
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const box = page.getByRole('textbox', { name: 'Prompt' });
    await box.fill('Run long.');
    await box.press('Enter');
    await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible();

    expect(await restart(config, 'all')).toContain('A Full restart waits');
    const bar = page.getByTestId('shutdown-bar');
    await expect(bar).toContainText('Full restart waits for 1 busy Session');
    await expect(bar).toContainText('(a turn)');
    const starts = hostLog(instance.dataDir).filter((line) => line.event === 'listening').length;
    await bar.getByRole('button', { name: 'Restart now' }).click();

    await expect.poll(() => hostLog(instance.dataDir).some((line) => line.event === 'full-restart'), { timeout: 15000 }).toBe(true);
    await expect.poll(() => hostLog(instance.dataDir).filter((line) => line.event === 'listening').length, { timeout: 30000 }).toBe(starts + 1);
    await expect.poll(() => hostLog(instance.dataDir).filter((line) => line.event === 'server-ready').length, { timeout: 30000 }).toBeGreaterThanOrEqual(2);
    expect(await pipeAnswers(instance.pipeName)).toBe(true);
    harness = undefined;
  } finally {
    if (harness !== undefined) await harness.close();
    else await instance.quit();
    instance.dispose();
  }
});
