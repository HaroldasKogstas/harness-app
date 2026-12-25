import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import type { OpenAt } from '@harness/protocol/chat';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const sessionId = '5e55a0f1-0000-4000-8000-000000000003';

test('open a Session at a target: a search hit fills the Find bar, a side path hit and a Subagent hit open their folds, and a message, a Turn, a Prompt, a tool call, and a card open at their place', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const fixtures = path.join(repo, 'test', 'fixtures', 'transcripts', 'search');
    const project = path.join(instance.claudeDir, 'projects', 'C--work-cache');
    fs.mkdirSync(project, { recursive: true });
    fs.copyFileSync(path.join(fixtures, 'find.jsonl'), path.join(project, `${sessionId}.jsonl`));
    fs.cpSync(path.join(fixtures, 'find'), path.join(project, sessionId), { recursive: true });
    instance.build({ extensions: [path.join(repo, 'test', 'extensions')] });
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const chat = page.getByTestId('chat-column');
    const open = async (at: OpenAt, newTab = false): Promise<void> => {
      await page.getByTestId('top-module').getByRole('button', { name: /^Sample/ }).click();
      const field = page.getByRole('textbox', { name: 'Open a Session at' });
      await field.fill(JSON.stringify({ sessionId, at, newTab }));
      await field.press('Enter');
      await expect(chat.getByTestId('chat-header')).toContainText('cache');
    };
    const findField = chat.getByRole('textbox', { name: 'Find in this Session' });

    await expect(page.getByRole('tab').first()).toBeVisible();
    const tabs = await page.getByRole('tab').count();
    await open({ kind: 'hit', query: '"cache test"' }, true);
    await expect(page.getByRole('tab')).toHaveCount(tabs + 1);
    await expect(findField).toHaveValue('"cache test"');
    await expect(chat.getByTestId('find-count')).toHaveText('1 of 7');

    await open({ kind: 'hit', query: '"Fix the cache"' });
    await expect(chat.getByTestId('find-count')).toHaveText('1 of 1');
    await expect(chat.getByText('Fix the cache test.')).toBeInViewport();

    await open({ kind: 'hit', query: '"Searching for each"' });
    await expect(chat.getByTestId('find-count')).toHaveText('1 of 1');
    await expect(chat.getByTestId('tool-label').filter({ hasText: 'Grep' })).toBeInViewport();

    await open({ kind: 'message', uuid: 'r1' });
    await expect(chat.getByText('The cache test races the clock.')).toBeInViewport();
    await open({ kind: 'prompt', uuid: 'p1' });
    await expect(chat.getByTestId('prompt-text').getByText('Why is the cache test flaky?')).toBeInViewport();
    await open({ kind: 'turn', uuid: 'p3' });
    await expect(chat.getByText('There are two cache tests.')).toBeInViewport();
    await open({ kind: 'tool', toolUseId: 'toolu_13' });
    await expect(chat.getByTestId('tool-label').filter({ hasText: 'Grep' })).toBeInViewport();
    await open({ kind: 'card' });
    await expect(chat.getByText('There are two cache tests.')).toBeInViewport();

    await open({ kind: 'prompt', uuid: 'p1' }, true);
    await expect(page.getByRole('tab')).toHaveCount(tabs + 1);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
