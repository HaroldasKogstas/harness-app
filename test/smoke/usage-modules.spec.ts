import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance, oldLook, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const sessionId = '5e55a0f1-0000-4000-8000-000000000127';

test('Cost and Tokens of a fixture Session match the usage record, and 5-hour and Weekly show the Limit readings while the stats Extension is off', async () => {
  const instance = await createTestInstance({ settings: oldLook });
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const settingsFile = path.join(instance.dataDir, 'settings.json');
    fs.writeFileSync(settingsFile, JSON.stringify({ ...JSON.parse(fs.readFileSync(settingsFile, 'utf8')), extensions: { stats: false } }));
    const appData = path.join(instance.env.LOCALAPPDATA ?? '', 'Claude-Data', 'claude_test');
    fs.mkdirSync(path.join(appData, 'claude-code-sessions'), { recursive: true });
    fs.writeFileSync(path.join(appData, 'plan-usage-history.json'), JSON.stringify({ version: 1, samples: [{ t: Date.now() - 60_000, org: 'org-test', u: { fh: 30, sd: 55 } }] }));
    const transcript = path.join(instance.claudeDir, 'projects', 'C--work-usage', `${sessionId}.jsonl`);
    fs.mkdirSync(path.dirname(transcript), { recursive: true });
    const base = { isSidechain: false, timestamp: '2026-10-20T12:00:00.000Z', entrypoint: 'cli', cwd: 'C:\\work\\usage', version: '2.1.316', sessionId };
    const usage = (output: number) => ({ input_tokens: 1000, output_tokens: output, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 });
    fs.writeFileSync(
      transcript,
      [
        { ...base, type: 'user', uuid: 'p1', parentUuid: null, message: { role: 'user', content: 'Count my usage.' }, origin: { kind: 'human' }, promptSource: 'typed' },
        { ...base, type: 'assistant', uuid: 'r1', parentUuid: 'p1', message: { id: 'msg-1', model: 'claude-opus-5-5', role: 'assistant', content: [{ type: 'thinking', thinking: 'Hmm.' }], stop_reason: null, usage: usage(10) } },
        { ...base, type: 'assistant', uuid: 'r2', parentUuid: 'r1', message: { id: 'msg-1', model: 'claude-opus-5-5', role: 'assistant', content: [{ type: 'text', text: 'Counted.' }], stop_reason: 'end_turn', usage: usage(2000) } },
      ]
        .map((line) => `${JSON.stringify(line)}\n`)
        .join(''),
    );
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const statusLine = page.getByTestId('status-line');

    await expect(statusLine.getByRole('region', { name: '5-hour' })).toContainText('30%');
    await expect(statusLine.getByRole('region', { name: 'Weekly' })).toContainText('55%');
    await expect(statusLine.getByRole('region', { name: 'Cost' })).toContainText('—');
    await expect(page.getByTestId('top-module').getByRole('button', { name: /^Stats/ })).toHaveCount(0);

    await page.getByTestId('sidebar-list').locator(`[data-session="${sessionId}"]`).click();
    await expect(statusLine.getByRole('region', { name: 'Cost' })).toContainText('$0.04');
    await expect(statusLine.getByRole('region', { name: 'Tokens' })).toContainText('3.0k total');
    await expect(statusLine.getByRole('region', { name: 'Tokens' }).locator('[data-hover*="Tokens · in 1.0k · out 2.0k · cached 0"]')).toHaveCount(1);
    await page.screenshot({ path: path.join(repo, 'test-results', 'usage-modules.png') });

    await statusLine.getByRole('button', { name: /5-hour/ }).click();
    await expect(page.getByTestId('page')).toHaveCount(0);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
