import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const ids = {
  alphaSource: 'c4a7e000-0000-4000-8000-000000000041',
  alphaFork: 'c4a7e000-0000-4000-8000-000000000042',
  betaSource: 'c4a7e000-0000-4000-8000-000000000043',
  betaFork: 'c4a7e000-0000-4000-8000-000000000044',
};

test('the Fork tree button opens the page, the Project filter hides a family, Esc goes Back, and a click on a row opens that Session', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    const at = (second: number): string => new Date(Date.UTC(2026, 9, 5, 21, 50, second)).toISOString();
    const write = (folder: string, cwd: string, sessionId: string, lines: object[]): void => {
      const project = path.join(instance.claudeDir, 'projects', folder);
      fs.mkdirSync(project, { recursive: true });
      fs.writeFileSync(path.join(project, `${sessionId}.jsonl`), lines.map((line) => JSON.stringify({ isSidechain: false, entrypoint: 'cli', cwd, version: '2.1.316', sessionId, ...line })).join('\n') + '\n');
    };
    const prompt = (uuid: string, parentUuid: string | null, second: number, text: string, extra: object = {}): object => ({ type: 'user', uuid, parentUuid, timestamp: at(second), origin: { kind: 'human' }, message: { role: 'user', content: text }, ...extra });
    const reply = (uuid: string, parentUuid: string, second: number, text: string, extra: object = {}): object => ({ type: 'assistant', uuid, parentUuid, timestamp: at(second), message: { id: `m-${uuid}`, role: 'assistant', content: [{ type: 'text', text }], stop_reason: 'end_turn' }, ...extra });
    const family = (folder: string, cwd: string, source: string, fork: string, word: string, second: number): void => {
      const from = (uuid: string): object => ({ forkedFrom: { sessionId: source, messageUuid: uuid } });
      write(folder, cwd, source, [prompt('p1', null, second, `The ${word} question.`), reply('r1', 'p1', second + 1, 'An answer.')]);
      write(folder, cwd, fork, [prompt('p1', null, second, `The ${word} question.`, from('p1')), reply('r1', 'p1', second + 1, 'An answer.', from('r1')), prompt('p2', 'r1', second + 5, `The forked ${word} question.`), reply('r2', 'p2', second + 6, `The forked ${word} answer.`), { type: 'custom-title', customTitle: `${word} fork` }]);
    };
    family('C--work-alpha', 'C:\\work\\alpha', ids.alphaSource, ids.alphaFork, 'alpha', 0);
    family('C--work-beta', 'C:\\work\\beta', ids.betaSource, ids.betaFork, 'beta', 20);
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const chat = page.getByTestId('chat-column');
    const tree = page.getByTestId('page');
    const rows = tree.getByTestId('fork-tree-row');

    await page.getByTestId('sidebar-list').locator(`[data-session="${ids.alphaSource}"]`).click();
    await expect(chat.getByTestId('prompt-text').getByText('The alpha question.')).toBeVisible();

    await page.getByRole('button', { name: 'Fork tree' }).click();
    await expect(page.getByRole('tab').first()).toHaveText('Fork tree');
    await expect(rows).toHaveCount(4);
    await expect(tree.getByRole('region', { name: 'beta' })).toBeVisible();
    await expect(rows.filter({ hasText: 'alpha fork' })).toContainText('at “The alpha question.”');

    await tree.getByRole('button', { name: 'All Projects' }).click();
    await page.getByRole('dialog', { name: 'Projects' }).getByRole('checkbox').nth(1).uncheck();
    await expect(tree.getByRole('button', { name: 'alpha', exact: true })).toBeVisible();
    await expect(rows).toHaveCount(2);
    await expect(tree.getByRole('region', { name: 'beta' })).toBeHidden();
    await tree.getByRole('heading', { name: 'Fork tree' }).click();

    await page.keyboard.press('Escape');
    await expect(chat.getByTestId('prompt-text').getByText('The alpha question.')).toBeVisible();
    await page.keyboard.press('Alt+Shift+ArrowRight');
    await expect(rows).toHaveCount(2);

    await rows.filter({ hasText: 'alpha fork' }).click();
    await expect(chat.getByText('The forked alpha answer.')).toBeVisible();
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
