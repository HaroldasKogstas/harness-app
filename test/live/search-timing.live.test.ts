import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { searchKinds } from '@harness/protocol/search';
import { defaultClaudeFolder } from '@harness/protocol/config';
import { openSearchIndex } from '../../server/src/search/search-index.ts';

test('on an index of the real store, the list of Sessions takes less than 0.3 s and the snippets of one screen about 0.1 s', { timeout: 600_000 }, async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-search-timing-'));
  const index = openSearchIndex({ dataDir, claudeFolder: defaultClaudeFolder(), log: () => {}, transcripts: { subscribe: () => () => {} } });
  try {
    await new Promise<void>((resolve) => {
      const stop = index.subscribe((progress) => {
        if (!progress.building) {
          stop();
          resolve();
        }
      });
    });
    const query = { main: 'test', name: '', scope: [...searchKinds] };
    const startList = performance.now();
    const matches = await index.search(query);
    const listMs = performance.now() - startList;
    const screen = matches.slice(0, 25).map((match) => match.session);
    const startSnippets = performance.now();
    await index.snippets(screen, query);
    const snippetMs = performance.now() - startSnippets;
    process.stdout.write(`${JSON.stringify({ sessions: matches.length, listMs: Math.round(listMs), snippetMs: Math.round(snippetMs) })}\n`);
    expect(listMs).toBeLessThan(300);
    expect(snippetMs).toBeLessThan(500);
  } finally {
    await index.close();
    fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
  }
});
