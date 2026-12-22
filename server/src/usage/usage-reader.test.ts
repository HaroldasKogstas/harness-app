import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { migrations } from '../migrations.ts';
import { openSideStore } from '../side-store.ts';
import { createUsageReads } from './reads.ts';
import { openUsageReader } from './usage-reader.ts';

test('the worker thread gives the same sums as a read on the main thread, sees each new version, and starts again after it stopped', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-usage-reader-'));
  const store = openSideStore(path.join(tmp, 'data'), migrations);
  const reply = store.db.prepare(
    "INSERT INTO usage_replies (message_id, session_id, device, time, model, input_tokens, output_tokens, cache_read_tokens, cache_write_5m_tokens, cache_write_1h_tokens, web_searches) VALUES (?, 's-a', 'PC-1', ?, 'claude-opus-5-6', 1000, 10, 0, 0, 0, 0)",
  );
  const now = Date.now();
  let version = 1;
  const reader = openUsageReader({ file: path.join(tmp, 'data', 'side-store.db'), version: () => version });
  const query = { from: now - 60_000, to: now + 60_000, per: 'day', stackBy: 'model' } as const;
  try {
    reply.run('m-1', now);
    const direct = createUsageReads(store.db, () => version);
    expect(await reader.sums(query)).toEqual(direct.sums(query));
    expect((await reader.heatmap()).map((day) => day.tokens)).toEqual([1010]);
    reply.run('m-2', now);
    version = 2;
    expect((await reader.heatmap()).map((day) => day.tokens)).toEqual([2020]);
    await reader.close();
    expect(await reader.ranks()).toEqual({ models: ['claude-opus-5-6'], projects: ['unknown'] });
  } finally {
    await reader.close();
    store.close();
    await fs.promises.rm(tmp, { recursive: true, force: true });
  }
});
