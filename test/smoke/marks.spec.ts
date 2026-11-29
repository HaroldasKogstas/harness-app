import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { createTestInstance, type TestInstance } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const ids = { a1: '3a4b0000-0000-4000-8000-0000000000a1', a2: '3a4b0000-0000-4000-8000-0000000000a2', b1: '3a4b0000-0000-4000-8000-0000000000b1' };

function writeSession(instance: TestInstance, sessionId: string, folder: string, text: string, time: string): void {
  const project = path.join(instance.claudeDir, 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
  fs.mkdirSync(project, { recursive: true });
  const line = { type: 'user', uuid: `${sessionId}-p1`, parentUuid: null, sessionId, entrypoint: 'cli', cwd: folder, timestamp: time, message: { role: 'user', content: text }, origin: { kind: 'human' } };
  fs.writeFileSync(path.join(project, `${sessionId}.jsonl`), `${JSON.stringify(line)}\n`);
}

const names = (page: Page, region: string): Promise<string[]> => page.getByTestId('sidebar-list').getByRole('region', { name: region }).getByTestId('row-name').allTextContents();
const regions = (page: Page): Promise<string[]> => page.getByTestId('sidebar-list').getByRole('region').evaluateAll((items) => items.map((item) => item.getAttribute('aria-label') ?? ''));

test('pin two Sessions and drag them in the Pinned Module, mark a Project unimportant, archive a Session, show the archived, and use New Session here', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    const root = path.dirname(instance.dataDir);
    const alpha = path.join(root, 'alpha-project');
    const beta = path.join(root, 'beta-project');
    for (const folder of [alpha, beta]) fs.mkdirSync(folder);
    writeSession(instance, ids.a1, alpha, 'First alpha', '2026-10-03T10:00:00.000Z');
    writeSession(instance, ids.a2, alpha, 'Second alpha', '2026-10-03T11:00:00.000Z');
    writeSession(instance, ids.b1, beta, 'Only beta', '2026-10-03T12:00:00.000Z');
    instance.build();
    harness = await launchWindow(instance);
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const sidebar = page.getByTestId('sidebar-list');
    const rowOf = (id: string) => sidebar.locator(`[data-session="${id}"]`);
    const sessionMenu = page.getByRole('menu', { name: 'Session menu' });
    const projectMenu = page.getByRole('menu', { name: 'Project menu' });
    const markRow = async (id: string, item: string): Promise<void> => {
      await rowOf(id).click({ button: 'right' });
      await sessionMenu.getByRole('menuitemcheckbox', { name: item }).click();
      await expect(sessionMenu).toBeHidden();
    };
    await expect(sidebar.getByRole('region')).toHaveCount(2);

    await markRow(ids.a1, 'Pin');
    await markRow(ids.b1, 'Pin');
    await expect.poll(() => names(page, 'Pinned')).toEqual(['First alpha', 'Only beta']);
    expect((await regions(page))[0]).toBe('Pinned');
    await rowOf(ids.b1).dragTo(rowOf(ids.a1));
    await expect.poll(() => names(page, 'Pinned')).toEqual(['Only beta', 'First alpha']);
    await markRow(ids.b1, 'Pin');
    await expect.poll(() => names(page, 'Pinned')).toEqual(['First alpha']);

    await sidebar.getByRole('region', { name: 'beta-project' }).getByRole('button').first().click({ button: 'right' });
    await projectMenu.getByRole('menuitemcheckbox', { name: 'Unimportant' }).click();
    await expect.poll(() => regions(page)).toEqual(['Pinned', 'alpha-project', 'beta-project']);
    await expect(rowOf(ids.b1)).toHaveCount(0);

    await markRow(ids.a1, 'Archive');
    await expect(rowOf(ids.a1)).toHaveCount(0);
    await page.getByRole('button', { name: 'View menu' }).click();
    await page.getByRole('dialog', { name: 'View menu' }).getByRole('switch', { name: 'Show archived' }).click();
    await page.keyboard.press('Escape');
    await expect.poll(() => names(page, 'Archived')).toEqual(['First alpha']);

    await sidebar.getByRole('region', { name: 'beta-project' }).getByRole('button').first().click({ button: 'right' });
    await projectMenu.getByRole('menuitem', { name: 'New Session here' }).click();
    await expect(page.getByRole('combobox', { name: 'Folder' })).toHaveAttribute('data-value', beta);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
