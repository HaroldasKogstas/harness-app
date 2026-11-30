import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { createTestInstance, oldLook, repo, type TestInstance } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

function addProject(instance: TestInstance, name: string, sessionId: string): string {
  const folder = path.join(path.dirname(instance.dataDir), name);
  fs.mkdirSync(folder);
  const project = path.join(instance.claudeDir, 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
  fs.mkdirSync(project, { recursive: true });
  const line = { type: 'user', uuid: `${sessionId}-p1`, parentUuid: null, sessionId, entrypoint: 'cli', cwd: folder, timestamp: new Date().toISOString(), message: { role: 'user', content: `The made-up start of ${name}.` }, origin: { kind: 'human' } };
  fs.writeFileSync(path.join(project, `${sessionId}.jsonl`), `${JSON.stringify(line)}\n`);
  return folder;
}

async function projectMenu(page: Page, name: string, item: string): Promise<void> {
  await page.getByTestId('sidebar-list').getByRole('region', { name }).getByRole('button', { expanded: true }).click({ button: 'right' });
  await page.getByRole('menu', { name: 'Project menu' }).getByRole('menuitem', { name: item }).click();
}

async function pick(scope: ReturnType<Page['getByTestId']>, label: string, option: string): Promise<void> {
  await scope.getByRole('combobox', { name: label, exact: true }).click();
  await scope.getByRole('listbox', { name: `${label} choices` }).getByRole('option', { name: option, exact: true }).click();
}

test('a global default and a Project default set the Prompt row of the New Session page for each Project, and "Last used" follows a change in the Prompt row of a Session', async () => {
  const instance = await createTestInstance({ settings: oldLook });
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    addProject(instance, 'motor', '5e55a0f1-0000-4000-8000-0000000000e1');
    addProject(instance, 'demo', '5e55a0f1-0000-4000-8000-0000000000e2');
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const saved = (): Record<string, unknown> => JSON.parse(fs.readFileSync(path.join(instance.dataDir, 'settings.json'), 'utf8')) as Record<string, unknown>;

    await page.getByTestId('top-module').getByRole('button', { name: 'Settings' }).click();
    const settings = page.getByTestId('page');
    await settings.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: 'New Session' }).click();
    await expect(settings.getByRole('combobox', { name: 'Default model', exact: true })).toHaveText(/Claude Code setting/);
    await pick(settings, 'Default model', 'Haiku 5.5');
    await pick(settings, 'Default effort', 'Last used');
    await pick(settings, 'Default permission mode', 'plan');
    await expect.poll(saved).toMatchObject({ defaultModel: 'claude-haiku-5-5', defaultPermissionMode: 'plan' });

    await projectMenu(page, 'motor', 'Project settings...');
    const dialog = page.getByRole('dialog', { name: 'Project settings' });
    await expect(dialog.getByRole('combobox', { name: 'Default model', exact: true })).toHaveText(/Global default/);
    await pick(dialog, 'Default model', 'Sonnet 5.5');
    await pick(dialog, 'Default effort', 'high');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toHaveCount(0);

    const model = page.getByRole('button', { name: /^Model:/ });
    const effort = page.getByRole('button', { name: /^Effort:/ });
    const mode = page.getByRole('button', { name: /^Permission mode:/ });
    await projectMenu(page, 'motor', 'New Session here');
    await expect(model).toHaveText('Sonnet 5.5');
    await expect(effort).toHaveText('high');
    await expect(mode).toHaveText('plan');
    await expect(page.getByTestId('engine-defaults')).toHaveText('model Sonnet 5.5 · effort high · mode plan');

    await projectMenu(page, 'demo', 'New Session here');
    await expect(model).toHaveText('Haiku 5.5');
    await expect(mode).toHaveText('plan');
    const box = page.getByRole('textbox', { name: 'Prompt' });
    await box.fill('Hello');
    await box.press('Enter');
    await expect(page.getByTestId('reply')).toHaveText('mpor', { timeout: 15000 });
    await effort.click();
    await page.getByRole('listbox', { name: 'Effort levels' }).getByRole('option', { name: 'low', exact: true }).click();
    await expect(effort).toHaveText('low');

    await projectMenu(page, 'demo', 'New Session here');
    await expect(model).toHaveText('Haiku 5.5');
    await expect(effort).toHaveText('low');
    await projectMenu(page, 'motor', 'New Session here');
    await expect(model).toHaveText('Sonnet 5.5');
    await expect(effort).toHaveText('high');
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
