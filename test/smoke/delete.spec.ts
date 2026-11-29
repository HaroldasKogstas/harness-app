import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const fixtureId = 'de1e7e00-0000-4000-8000-0000000000a1';

test('Delete from the Session menu moves the Session files to the fake Recycle Bin, the Session leaves the list, and its Tab goes Back', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    const folder = path.join(path.dirname(instance.dataDir), 'delete-project');
    fs.mkdirSync(folder);
    const project = path.join(instance.claudeDir, 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
    const base = { sessionId: fixtureId, entrypoint: 'cli', cwd: folder, isSidechain: false };
    const lines = [
      { ...base, type: 'user', uuid: 'd1', parentUuid: null, timestamp: '2026-10-03T10:00:00.000Z', message: { role: 'user', content: 'A made-up Session to delete.' }, origin: { kind: 'human' } },
      { ...base, type: 'assistant', uuid: 'd2', parentUuid: 'd1', timestamp: '2026-10-03T10:00:05.000Z', message: { id: 'msg-d2', role: 'assistant', model: 'claude-haiku-4-5', content: [{ type: 'text', text: 'Done.' }], stop_reason: 'end_turn' } },
    ];
    fs.mkdirSync(path.join(project, fixtureId, 'tool-results'), { recursive: true });
    fs.writeFileSync(path.join(project, fixtureId, 'tool-results', 'call-1.txt'), 'made-up output');
    fs.mkdirSync(path.join(instance.claudeDir, 'file-history', fixtureId), { recursive: true });
    fs.writeFileSync(path.join(instance.claudeDir, 'file-history', fixtureId, 'f@v1'), 'old');
    fs.writeFileSync(path.join(project, `${fixtureId}.jsonl`), lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
    instance.build();
    harness = await launchWindow(instance, { HARNESS_RECYCLE_BIN_HELPER: path.join(repo, 'tools', 'fake-recycle-bin.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const row = page.getByTestId('sidebar-list').locator(`[data-session="${fixtureId}"]`);
    await row.click();
    await expect(page.getByTestId('chat-column').getByTestId('chat-header')).toContainText('delete-project');

    await row.click({ button: 'right' });
    await page.getByRole('menu', { name: 'Session menu' }).getByRole('menuitem', { name: 'Delete' }).click();
    const confirm = page.getByRole('dialog', { name: 'Delete' });
    await expect(confirm.getByRole('heading')).toContainText('Move 1 Session');
    await confirm.getByRole('button', { name: 'Delete' }).click();
    await expect(confirm).toBeHidden();

    await expect(row).toHaveCount(0, { timeout: 15000 });
    await expect(page.getByTestId('chat-column').getByTestId('new-session-page')).toBeVisible();
    await expect(page.getByTestId('chat-header')).toHaveCount(0);
    expect(fs.existsSync(path.join(project, `${fixtureId}.jsonl`))).toBe(false);
    expect(fs.existsSync(path.join(instance.claudeDir, 'file-history', fixtureId))).toBe(false);
    const binned = fs.readdirSync(path.join(instance.dataDir, 'fake-recycle-bin')).map((name) => name.replace(/^[0-9a-f-]{37}/, '')).sort();
    expect(binned).toEqual([fixtureId, fixtureId, `${fixtureId}.jsonl`].sort());
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
