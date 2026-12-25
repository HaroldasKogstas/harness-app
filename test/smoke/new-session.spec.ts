import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { createTestInstance, repo, type TestInstance } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';
import { choose, optionTexts } from '../helpers/controls.ts';

const oldId = '5e55a0f1-0000-4000-8000-0000000000c1';
const newId = '5e55a0f1-0000-4000-8000-0000000000c2';

function writeSession(instance: TestInstance, sessionId: string, folder: string, text: string, time: string): void {
  const project = path.join(instance.claudeDir, 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
  fs.mkdirSync(project, { recursive: true });
  const line = { type: 'user', uuid: `${sessionId}-p1`, parentUuid: null, sessionId, entrypoint: 'cli', cwd: folder, timestamp: time, message: { role: 'user', content: text }, origin: { kind: 'human' } };
  fs.writeFileSync(path.join(project, `${sessionId}.jsonl`), `${JSON.stringify(line)}\n`);
}

const options = (page: Page) => page.getByRole('region', { name: 'Launch options' });

test('pick a folder, a name, and an extra folder, keep them over a quit and a start with Keep going, while the Admin mode shows that its rights ended, turn it on again, send, see the Tab hold the new Session with both modes on, and go Back to the page before', async () => {
  const instance = await createTestInstance();
  const root = path.dirname(instance.dataDir);
  const alpha = path.join(root, 'alpha-project');
  const beta = path.join(root, 'beta-project');
  const shared = path.join(root, 'shared-folder');
  for (const folder of [alpha, beta, shared]) fs.mkdirSync(folder);
  instance.seedFakeEngine();
  fs.rmSync(path.join(instance.claudeDir, 'projects', 'C--fixture-project'), { recursive: true, force: true });
  writeSession(instance, oldId, alpha, 'The alpha work.', '2026-10-01T10:00:00.000Z');
  writeSession(instance, newId, beta, 'The beta work.', '2026-10-02T10:00:00.000Z');
  instance.build();
  const env = { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts'), HARNESS_TEST_ADMIN: 'serve' };
  const origin = `http://127.0.0.1:${instance.port}/`;
  let harness: HarnessWindow = await launchWindow(instance, env);
  try {
    let page = harness.page;
    await page.waitForURL(origin);
    await page.getByTestId('sidebar-list').locator(`[data-session="${oldId}"]`).click();
    await expect(page.getByTestId('chat-column').getByTestId('chat-header')).toContainText('alpha-project');

    await page.getByRole('button', { name: 'New Session', exact: true }).click();
    const folder = options(page).getByRole('combobox', { name: 'Folder' });
    await expect(folder).toHaveAttribute('data-value', alpha);
    expect(await optionTexts(folder)).toEqual([`beta-project${beta}`, `alpha-project${alpha}`]);
    await choose(folder, beta);
    await options(page).getByRole('button', { name: '+ Name' }).click();
    await options(page).getByRole('textbox', { name: 'Name' }).fill('Made-up beta task');
    await options(page).getByRole('button', { name: '+ Extra folder' }).click();
    await options(page).getByRole('textbox', { name: 'Extra folder' }).fill(shared);
    await options(page).getByRole('button', { name: 'Add' }).click();
    await expect(options(page)).toContainText(shared);
    await expect(page.getByRole('tab').first()).toHaveText('beta-projectNew Session');
    await page.getByTestId('keep-going-toggle').click();
    await page.getByTestId('admin-toggle').click();
    await expect(page.getByTestId('admin-toggle')).toHaveAttribute('data-state', 'on', { timeout: 30000 });

    await harness.close();
    harness = await launchWindow(instance, env);
    page = harness.page;
    await page.waitForURL(origin);
    await expect(options(page).getByRole('combobox', { name: 'Folder' })).toHaveAttribute('data-value', beta);
    await expect(options(page).getByRole('textbox', { name: 'Name' })).toHaveValue('Made-up beta task');
    await expect(options(page)).toContainText(shared);
    await expect(page.getByTestId('keep-going-toggle')).toHaveAttribute('data-on', 'true');
    await expect(page.getByTestId('admin-toggle')).toHaveAttribute('data-state', 'ended');
    await page.getByTestId('admin-toggle').click();
    await expect(page.getByTestId('admin-toggle')).toHaveAttribute('data-state', 'on', { timeout: 30000 });

    await page.getByRole('textbox', { name: 'Prompt' }).fill('Hello');
    await page.getByRole('button', { name: 'Send' }).click();
    const chat = page.getByTestId('chat-column');
    await expect(chat.getByTestId('reply')).toHaveText('mpor', { timeout: 15000 });
    await expect(chat.getByTestId('chat-header')).toContainText('beta-project');
    await expect(page.getByRole('tab').first()).toContainText('beta-project');
    await expect(page.getByTestId('keep-going-toggle')).toHaveAttribute('data-on', 'true');
    await expect(page.getByTestId('admin-toggle')).toHaveAttribute('data-state', 'on');
    expect(fs.readdirSync(path.join(instance.claudeDir, 'projects')).filter((name) => name.includes('beta-project'))).toHaveLength(1);

    await page.keyboard.press('Alt+Shift+ArrowLeft');
    await expect(chat.getByTestId('chat-header')).toContainText('alpha-project');
    await page.screenshot({ path: path.join(repo, 'test-results', 'new-session.png') });
  } finally {
    await harness.close();
    instance.dispose();
  }
});
