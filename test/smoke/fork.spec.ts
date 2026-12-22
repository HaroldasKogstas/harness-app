import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const sourceId = '5e55a0f1-0000-4000-8000-0000000000e9';

test('Fork from the Session menu opens the Fork in the same Tab, and Back returns to the source', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const folder = path.join(path.dirname(instance.dataDir), 'fork-project');
    fs.mkdirSync(folder);
    const project = path.join(instance.claudeDir, 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
    fs.mkdirSync(project, { recursive: true });
    const base = { isSidechain: false, entrypoint: 'cli', cwd: folder, sessionId: sourceId, timestamp: '2026-10-06T10:00:00.000Z' };
    const lines = [
      { ...base, type: 'user', uuid: 's1', parentUuid: null, message: { role: 'user', content: 'The made-up source work.' }, origin: { kind: 'human' } },
      { ...base, type: 'assistant', uuid: 's2', parentUuid: 's1', message: { id: 'msg_s2', role: 'assistant', content: [{ type: 'text', text: 'The made-up answer.' }], stop_reason: 'end_turn' } },
      { type: 'custom-title', customTitle: 'Made-up source', sessionId: sourceId },
    ];
    fs.writeFileSync(path.join(project, `${sourceId}.jsonl`), lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const row = page.getByTestId('sidebar-list').locator(`[data-session="${sourceId}"]`);
    await row.click();
    const tab = page.getByRole('tab').first();
    await expect(tab).toContainText('Made-up source');

    await row.click({ button: 'right' });
    await page.getByRole('menu', { name: 'Session menu' }).getByRole('menuitem', { name: 'Fork', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Fork in the same folder' }).click();
    await expect(tab).toContainText('Made-up source (fork)');
    await expect(page.getByRole('tab')).toHaveCount(1);
    await expect(page.getByTestId('chat-column').getByTestId('reply')).toHaveText('The made-up answer.');
    expect(fs.readdirSync(project)).toHaveLength(2);

    await page.keyboard.press('Alt+Shift+ArrowLeft');
    await expect(tab).not.toContainText('(fork)');
    await expect(tab).toContainText('Made-up source');
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
