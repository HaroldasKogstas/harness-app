import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow } from '../helpers/window.ts';

type RunRecord = { dir: string; line: Record<string, unknown> };

const questions = [
  { question: 'Which file?', header: 'File', options: [{ label: 'a.ts (Recommended)', description: 'The parser' }, { label: 'b.ts', description: 'The lexer' }], multiSelect: false },
  { question: 'Which checks?', header: 'Checks', options: [{ label: 'lint', description: 'The style rules' }, { label: 'types', description: 'tsc' }], multiSelect: true },
];

test('a card of 2 questions takes its answers from the number keys, Other with the typed text, and Send answers, and the answers go to the Engine', async () => {
  const instance = await createTestInstance();
  const records = fs
    .readFileSync(path.join(repo, 'test', 'fixtures', 'runs', 'hello.jsonl'), 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as RunRecord);
  const at = records.findIndex((record) => record.dir === 'out' && record.line.type === 'stream_event');
  const ask: RunRecord[] = [
    { dir: 'out', line: { type: 'control_request', request_id: 'q-1', request: { subtype: 'can_use_tool', tool_name: 'AskUserQuestion', input: { questions }, tool_use_id: 'toolu_q' } } },
    { dir: 'in', line: { type: 'control_response' } },
  ];
  fs.writeFileSync(path.join(instance.claudeDir, 'fake-engine-run.jsonl'), [...records.slice(0, at), ...ask, ...records.slice(at)].map((record) => JSON.stringify(record)).join('\n') + '\n');
  instance.build();
  const harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
  try {
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const box = page.getByRole('textbox', { name: 'Prompt' });
    await box.fill('Ask me.');
    await box.press('Enter');

    const card = page.getByRole('region', { name: 'Question' });
    await expect(card).toContainText('Claude asks 2 questions');
    await expect(page.getByTestId('step-count')).toHaveText('1 of 2');
    expect(await card.evaluate((element) => getComputedStyle(element).boxShadow)).toBe('none');
    await page.screenshot({ path: path.join(repo, 'test-results', 'question-card.png') });
    await box.press('1');
    await expect(page.getByTestId('step-count')).toHaveText('2 of 2');
    await expect(page.getByTestId('step-bar').locator('[data-done]')).toHaveText('File');
    await box.press('1');
    await box.press('2');
    await box.press('3');
    const other = card.getByRole('option', { name: /^Other/ });
    await expect(other).toHaveAttribute('aria-checked', 'true');
    await expect(other).toContainText('Type your answer in the Prompt box');
    await box.pressSequentially('coverage');
    await expect(card.getByTestId('other-text')).toHaveText('coverage');
    await card.getByRole('button', { name: /Send answers/ }).click();
    await expect(card).toHaveCount(0);

    const answer = (): unknown =>
      fs
        .readFileSync(path.join(instance.claudeDir, 'fake-engine-input.jsonl'), 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as { type?: string; response?: { request_id?: string; response?: { updatedInput?: { answers?: unknown } } } })
        .find((line) => line.type === 'control_response' && line.response?.request_id === 'q-1')?.response?.response?.updatedInput?.answers;
    await expect.poll(answer).toEqual({ 'Which file?': 'a.ts (Recommended)', 'Which checks?': 'lint, types, coverage' });
    await expect(page.getByTestId('reply')).toHaveText('mpor', { timeout: 15000 });
  } finally {
    await harness.close();
    instance.dispose();
  }
});
