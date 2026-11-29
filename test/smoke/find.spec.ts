import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Locator } from '@playwright/test';
import { sendToServer } from '../helpers/client.ts';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { longTranscriptLines } from '../helpers/long-transcript.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const longId = 'c4a7e000-0000-4000-8000-000000000014';

test('Find in the long Session goes to a word in a part that is not loaded, a word in a side path, and a word in command output', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const project = path.join(instance.claudeDir, 'projects', 'C--work-long');
    fs.mkdirSync(project, { recursive: true });
    const lines = longTranscriptLines(258, longId);
    const base = { isSidechain: false, cwd: 'C:\\work\\long', sessionId: longId, version: '2.1.290', gitBranch: 'main', entrypoint: 'cli', timestamp: '2026-09-02T08:00:00.000Z' };
    const user = (uuid: string, parentUuid: string, content: string, human = true): Record<string, unknown> => ({ ...base, uuid, parentUuid, type: 'user', message: { role: 'user', content }, ...(human ? { origin: { kind: 'human' }, promptSource: 'typed' } : {}) });
    lines.push(
      user('S1', 'L256-d', 'A made-up quagga idea.'),
      { ...base, uuid: 'S2', parentUuid: 'S1', type: 'assistant', message: { id: 'msg-S2', role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: 'The side idea.' }], stop_reason: 'end_turn' } },
      user('C1', 'L257-d', '<command-name>/doctor</command-name>\n<command-message>doctor</command-message>\n<command-args></command-args>', false),
      user('O1', 'C1', '<local-command-stdout>All checks pass.\nThe okapi check is fine.</local-command-stdout>', false),
    );
    fs.writeFileSync(path.join(project, `${longId}.jsonl`), lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page, app } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1280, 800));
    await sendToServer(instance, { type: 'open-session', sessionId: longId });
    const chat = page.getByTestId('chat-column');
    await expect(chat.getByTestId('gap')).toContainText('not loaded yet');

    await chat.getByTestId('chat-scroll').focus();
    await page.keyboard.press('Control+F');
    const field = chat.getByRole('textbox', { name: 'Find in this Session' });
    await expect(field).toBeFocused();
    const count = chat.getByTestId('find-count');
    const find = async (query: string, expected: string): Promise<void> => {
      await expect
        .poll(async () => {
          await field.fill('');
          await field.fill(query);
          await page.waitForTimeout(500);
          return count.textContent();
        })
        .toBe(expected);
    };
    const visible = (locator: Locator): Promise<void> => expect(locator).toBeInViewport();

    await find('"Question 5 of"', '1 of 1');
    await visible(chat.getByText('Question 5 of the long Session.'));

    await find('QUAGGA', '1 of 1');
    await visible(chat.getByText('A made-up quagga idea.'));

    await find('okapi', '1 of 1');
    await visible(chat.getByText('The okapi check is fine.'));

    await find('"Answer 25 of" "Question 25 of"', '1 of 2');
    await page.keyboard.press('Enter');
    await expect(count).toHaveText('2 of 2');
    await page.keyboard.press('Shift+F3');
    await expect(count).toHaveText('1 of 2');

    await page.keyboard.press('Escape');
    await expect(chat.getByTestId('find-bar')).toHaveCount(0);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
