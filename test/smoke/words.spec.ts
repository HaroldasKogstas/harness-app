import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance, oldLook, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';
import { choose } from '../helpers/controls.ts';

const sessionId = '5e55a0f1-0000-4000-8000-000000000217';

function writeSession(claudeDir: string): void {
  const transcript = path.join(claudeDir, 'projects', 'C--work-words', `${sessionId}.jsonl`);
  fs.mkdirSync(path.dirname(transcript), { recursive: true });
  const time = Date.now() - 60_000;
  const base = { isSidechain: false, entrypoint: 'claude-desktop', cwd: 'C:\\work\\words', version: '2.1.316', sessionId };
  const reminder = '<system-reminder>\nA notice from the app that you did not write.\n</system-reminder>\n\n';
  fs.writeFileSync(
    transcript,
    [
      { ...base, type: 'user', uuid: 'p1', parentUuid: null, timestamp: new Date(time).toISOString(), message: { role: 'user', content: [{ type: 'text', text: reminder }, { type: 'text', text: 'Start all five' }] }, origin: { kind: 'human' } },
      { ...base, type: 'assistant', uuid: 'r1', parentUuid: 'p1', timestamp: new Date(time + 1000).toISOString(), message: { id: 'msg-words-1', model: 'claude-opus-5-5', role: 'assistant', content: [{ type: 'thinking', thinking: 'Not counted.', signature: 'x' }], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } } },
      { ...base, type: 'assistant', uuid: 'r2', parentUuid: 'r1', timestamp: new Date(time + 2000).toISOString(), message: { id: 'msg-words-1', model: 'claude-opus-5-5', role: 'assistant', content: [{ type: 'text', text: 'Started all five now.' }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 9 } } },
    ]
      .map((line) => `${JSON.stringify(line)}\n`)
      .join(''),
  );
}

test('Words and Characters join the status line, the Module menu picks Mine or Claude\'s and keeps it, and the Words block of the Stats page gives the same counts in words, characters, and messages', async () => {
  const instance = await createTestInstance({ settings: oldLook });
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    fs.rmSync(path.join(instance.claudeDir, 'projects', 'C--fixture-project'), { recursive: true });
    writeSession(instance.claudeDir);
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const statusLine = page.getByTestId('status-line');

    await page.getByTestId('sidebar-list').locator(`[data-session="${sessionId}"]`).click();
    await statusLine.getByRole('button', { name: 'Add a module' }).first().click();
    await page.getByRole('menuitem', { name: 'Words', exact: true }).click();
    await statusLine.getByRole('button', { name: 'Add a module' }).first().click();
    await page.getByRole('menuitem', { name: 'Characters', exact: true }).click();
    const words = statusLine.getByRole('region', { name: 'Words', exact: true });
    const characters = statusLine.getByRole('region', { name: 'Characters', exact: true });
    await expect(words).toContainText('3 · 7', { timeout: 15000 });
    await expect(characters).toContainText('14 · 35');

    await words.click({ button: 'right' });
    const menu = page.getByRole('menu', { name: 'Module menu' });
    await expect(menu.getByRole('menuitem', { name: 'Remove', exact: true })).toBeVisible();
    await menu.getByRole('menuitemcheckbox', { name: 'Total' }).click();
    await expect(words).toContainText('Words · Mine');
    await expect(words).toContainText('3 words');
    await characters.click({ button: 'right' });
    await menu.getByRole('menuitemcheckbox', { name: "Claude's" }).click();
    await characters.click({ button: 'right' });
    await menu.getByRole('menuitemcheckbox', { name: 'Mine' }).click();
    await characters.click({ button: 'right' });
    await menu.getByRole('menuitemcheckbox', { name: 'Total' }).click();
    await expect(characters).toContainText("Characters · Claude's");
    await expect(characters).toContainText('21 characters');
    await expect.poll(() => JSON.parse(fs.readFileSync(path.join(instance.dataDir, 'settings.json'), 'utf8')).moduleOptions).toEqual({ 'status-line.words': { count: 'mine' }, 'status-line.characters': { count: 'claude' } });

    await page.getByTestId('top-module').getByRole('button', { name: /^Stats/ }).click();
    const block = page.getByTestId('page').getByRole('region', { name: 'Words' });
    const totals = (): Promise<string[]> => block.getByRole('definition').allTextContents();
    await expect.poll(totals, { timeout: 15000 }).toEqual(['3', '4', '7']);
    await choose(block.getByRole('combobox', { name: 'Count' }), 'chars');
    await expect.poll(totals).toEqual(['14', '21', '35']);
    await choose(block.getByRole('combobox', { name: 'Count' }), 'messages');
    await expect.poll(totals).toEqual(['1', '1', '2']);
    await expect(block.getByTestId('words-bar')).toHaveCount(1);
    await choose(block.getByRole('combobox', { name: 'Range' }), 'all');
    await expect.poll(totals).toEqual(['1', '1', '2']);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
