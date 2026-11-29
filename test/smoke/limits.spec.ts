import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from '@playwright/test';
import type { LimitView, ServerMessage } from '@harness/protocol';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

function usageRunReadings(dataDir: string): number {
  const db = new DatabaseSync(path.join(dataDir, 'side-store.db'), { readOnly: true });
  try {
    return Number(db.prepare("SELECT COUNT(*) AS n FROM usage_limit_readings WHERE source = 'usage-run'").get()?.n);
  } finally {
    db.close();
  }
}

test('the shown window starts a /usage run, and its readings reach the UI over the WebSocket', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const resetsAt = new Date(Date.now() + 2 * 3600_000).toISOString();
    const run = fs.readFileSync(path.join(repo, 'test', 'fixtures', 'runs', 'usage.jsonl'), 'utf8').replace(/"resets_at":"[^"]+"/g, `"resets_at":"${resetsAt}"`);
    fs.writeFileSync(path.join(instance.claudeDir, 'fake-usage-run.jsonl'), run);
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);

    await expect.poll(() => usageRunReadings(instance.dataDir), { timeout: 20000 }).toBe(3);

    const snapshots: LimitView[][] = [];
    page.on('websocket', (socket) =>
      socket.on('framereceived', (frame) => {
        const message = JSON.parse(String(frame.payload)) as ServerMessage;
        if (message.type === 'snapshot') snapshots.push(message.limits);
      }),
    );
    await page.reload();

    await expect.poll(() => snapshots.at(-1)?.map((limit) => [limit.name, limit.percent, limit.source])).toEqual([
      ['5-hour limit', 47, 'usage-run'],
      ['Weekly limit', 22, 'usage-run'],
      ['Weekly limit, Fable', 0, 'usage-run'],
    ]);
    expect(fs.existsSync(path.join(instance.dataDir, 'tmp', 'usage'))).toBe(true);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
