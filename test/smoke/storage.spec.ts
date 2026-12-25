import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';
import { choose } from '../helpers/controls.ts';

const ids = ['57a6e000-0000-4000-8000-0000000000a1', '57a6e000-0000-4000-8000-0000000000a2', '57a6e000-0000-4000-8000-0000000000a3'];

test('/storage opens the Storage page; filter, select two Sessions, Delete, and confirm move them to the fake Recycle Bin', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    const folder = path.join(path.dirname(instance.dataDir), 'storage-project');
    fs.mkdirSync(folder);
    const project = path.join(instance.claudeDir, 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
    fs.mkdirSync(project, { recursive: true });
    ids.forEach((sessionId, index) => {
      const line = { sessionId, entrypoint: 'cli', cwd: folder, isSidechain: false, type: 'user', uuid: `u${index}`, parentUuid: null, timestamp: new Date(Date.now() - 45 * 86_400_000).toISOString(), message: { role: 'user', content: `Old made-up Session ${index} ${'x'.repeat(index * 300)}` }, origin: { kind: 'human' } };
      fs.writeFileSync(path.join(project, `${sessionId}.jsonl`), `${JSON.stringify(line)}\n`);
    });
    instance.build();
    harness = await launchWindow(instance, { HARNESS_RECYCLE_BIN_HELPER: path.join(repo, 'tools', 'fake-recycle-bin.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await expect(page.getByTestId('page-buttons').getByRole('button', { name: /^Storage/ })).toBeVisible();
    await page.getByRole('textbox', { name: 'Prompt' }).fill('/storage');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Storage' })).toBeVisible();
    await expect(page.getByRole('tab').first()).toContainText('Storage');
    const rows = page.getByTestId('storage-row');
    await expect(rows).toHaveCount(3, { timeout: 15000 });
    await expect.poll(() => rows.evaluateAll((items) => items.map((item) => item.getAttribute('data-session')))).toEqual([ids[2], ids[1], ids[0]]);

    await choose(page.getByRole('combobox', { name: 'Activity' }), '90');
    await expect(rows).toHaveCount(0);
    await choose(page.getByRole('combobox', { name: 'Activity' }), '30');
    await expect(rows).toHaveCount(3);
    await rows.nth(0).getByRole('checkbox').check();
    await rows.nth(1).getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Delete 2 Sessions', exact: true }).click();
    const confirm = page.getByRole('dialog', { name: 'Delete' });
    await expect(confirm.getByRole('heading')).toHaveText('Delete 2 Sessions?');
    await confirm.getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByTestId('page').getByRole('status')).toContainText('Moved 2 Sessions');
    await expect(rows).toHaveCount(1, { timeout: 15000 });
    expect(fs.existsSync(path.join(project, `${ids[0]}.jsonl`))).toBe(true);
    expect(fs.existsSync(path.join(project, `${ids[2]}.jsonl`))).toBe(false);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});

test('the Disk use section shows the two sizes of a Project after Refresh, the row opens into its folders, and Harness data shows its parts', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    const folder = path.join(path.dirname(instance.dataDir), 'disk-project');
    fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder, 'code.txt'), 'x'.repeat(3000));
    const project = path.join(instance.claudeDir, 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
    fs.mkdirSync(project, { recursive: true });
    const line = { sessionId: ids[0], entrypoint: 'cli', cwd: folder, isSidechain: false, type: 'user', uuid: 'u0', parentUuid: null, timestamp: '2026-09-03T10:00:00.000Z', message: { role: 'user', content: 'A made-up Session for disk use.' }, origin: { kind: 'human' } };
    fs.writeFileSync(path.join(project, `${ids[0]}.jsonl`), `${JSON.stringify(line)}\n`);
    instance.build();
    harness = await launchWindow(instance, { HARNESS_RECYCLE_BIN_HELPER: path.join(repo, 'tools', 'fake-recycle-bin.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await expect(page.getByTestId('page-buttons').getByRole('button', { name: /^Storage/ })).toBeVisible();
    await page.getByRole('textbox', { name: 'Prompt' }).fill('/storage');
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Disk use', exact: true }).click();

    await page.getByRole('button', { name: 'Refresh' }).click();
    await expect(page.getByTestId('last-walk')).toContainText(/^Measured \d/, { timeout: 15000 });
    const row = page.getByTestId('disk-row').filter({ hasText: 'disk-project' });
    await expect(row.getByRole('cell').nth(1)).toHaveText('2.9 KB');
    await expect(row.getByRole('cell').nth(2)).not.toHaveText('0 B');
    await row.getByRole('button').click();
    await expect(page.getByTestId('folder-row')).toContainText('Main folder');

    await page.getByRole('button', { name: 'Harness data' }).click();
    await expect(page.getByTestId('harness-part')).toHaveCount(7);
    await expect(page.getByTestId('harness-part').filter({ hasText: 'Builds' })).toHaveText(/\d [KMG]B$/);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
