import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { buildFolder, processHelper, readCurrent } from '@harness/protocol/builds';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const sourceId = '5e55a0f1-0000-4000-8000-0000000000ea';

test('a Session that the Claude app has open locks its Tab with a banner and Send off; banner Fork opens a Fork with the Draft; the end of the app unlocks the source', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  let sleeper: ChildProcess | undefined;
  try {
    instance.seedFakeEngine();
    const folder = path.join(path.dirname(instance.dataDir), 'elsewhere-project');
    fs.mkdirSync(folder);
    const project = path.join(instance.claudeDir, 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
    fs.mkdirSync(project, { recursive: true });
    const base = { isSidechain: false, entrypoint: 'claude-desktop', cwd: folder, sessionId: sourceId, timestamp: '2026-10-06T10:00:00.000Z' };
    const lines = [
      { ...base, type: 'user', uuid: 's1', parentUuid: null, message: { role: 'user', content: 'The made-up app work.' }, origin: { kind: 'human' } },
      { ...base, type: 'assistant', uuid: 's2', parentUuid: 's1', message: { id: 'msg_s2', role: 'assistant', content: [{ type: 'text', text: 'The made-up app answer.' }], stop_reason: 'end_turn' } },
      { type: 'custom-title', customTitle: 'Made-up app work', sessionId: sourceId },
    ];
    fs.writeFileSync(path.join(project, `${sourceId}.jsonl`), lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
    instance.build();

    sleeper = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 600000)'], { stdio: 'ignore', windowsHide: true });
    const pid = sleeper.pid as number;
    const table = execFileSync(processHelper(buildFolder(instance.dataDir, readCurrent(instance.dataDir)?.current ?? 0)), { encoding: 'utf8', windowsHide: true });
    const procStart = table
      .split('\n')
      .filter((row) => row !== '')
      .map((row) => JSON.parse(row) as { pid: number; start: string | null })
      .find((row) => row.pid === pid)?.start;
    const registry = path.join(instance.claudeDir, 'sessions');
    fs.mkdirSync(registry);
    const record = path.join(registry, `${pid}.json`);
    fs.writeFileSync(record, JSON.stringify({ pid, sessionId: sourceId, procStart, kind: 'interactive', entrypoint: 'claude-desktop', status: 'busy', statusUpdatedAt: 1793534564151 }));

    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await page.getByTestId('sidebar-list').locator(`[data-session="${sourceId}"]`).click();
    const tab = page.getByRole('tab').first();
    await expect(tab).toContainText('Made-up app work');
    const banner = page.getByTestId('elsewhere-banner');
    await expect(banner).toContainText('Open in the Claude app · it runs a turn now.');
    await expect(tab.getByTestId('tab-lock')).toBeVisible();

    const box = page.getByRole('textbox', { name: 'Prompt' });
    await box.click();
    await page.keyboard.type('Carry on in the fork.');
    await expect(page.getByText('Send is off while the Claude app has this Session open')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Send' })).toBeDisabled();
    await page.waitForTimeout(1000);

    await banner.getByRole('button', { name: 'Fork' }).click();
    await expect(tab).toContainText('Made-up app work (fork)');
    await expect(banner).toHaveCount(0);
    await expect(box).toHaveText('Carry on in the fork.');
    await expect(page.getByRole('button', { name: 'Send' })).toBeEnabled();

    await page.keyboard.press('Alt+Shift+ArrowLeft');
    await expect(tab).not.toContainText('(fork)');
    await expect(banner).toBeVisible();
    await expect(box).toHaveText('');
    sleeper.kill();
    fs.rmSync(record);
    await expect(banner).toHaveCount(0);
    await expect(tab.getByTestId('tab-lock')).toHaveCount(0);
  } finally {
    sleeper?.kill();
    await harness?.close();
    instance.dispose();
  }
});
