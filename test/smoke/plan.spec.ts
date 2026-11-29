import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow } from '../helpers/window.ts';

type RunRecord = { dir: string; line: Record<string, unknown> };

test('a fake plan docks as a plan card, and 1 approves it with auto edits', async () => {
  const instance = await createTestInstance();
  const records = fs
    .readFileSync(path.join(repo, 'test', 'fixtures', 'runs', 'hello.jsonl'), 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as RunRecord);
  const at = records.findIndex((record) => record.dir === 'out' && record.line.type === 'stream_event');
  const plan: RunRecord[] = [
    { dir: 'out', line: { type: 'control_request', request_id: 'plan-1', request: { subtype: 'can_use_tool', tool_name: 'ExitPlanMode', input: { plan: 'Fix the made-up parser.\nThen the made-up lexer.' }, tool_use_id: 'toolu_plan' } } },
    { dir: 'in', line: { type: 'control_response' } },
  ];
  fs.writeFileSync(path.join(instance.claudeDir, 'fake-engine-run.jsonl'), [...records.slice(0, at), ...plan, ...records.slice(at)].map((record) => JSON.stringify(record)).join('\n') + '\n');
  instance.build();
  const harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
  try {
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const box = page.getByRole('textbox', { name: 'Prompt' });
    await box.fill('Plan it.');
    await box.press('Enter');

    const card = page.getByRole('region', { name: 'Plan' });
    await expect(card).toContainText('Plan ready');
    await expect(page.getByTestId('plan-text')).toHaveText('Fix the made-up parser.\nThen the made-up lexer.');
    await page.screenshot({ path: path.join(repo, 'test-results', 'plan-card.png') });
    await box.press('1');
    await expect(card).toHaveCount(0);

    const answer = (): unknown =>
      fs
        .readFileSync(path.join(instance.claudeDir, 'fake-engine-input.jsonl'), 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as { type?: string; response?: { request_id?: string; response?: unknown } })
        .find((line) => line.type === 'control_response' && line.response?.request_id === 'plan-1')?.response?.response;
    await expect.poll(answer).toMatchObject({ behavior: 'allow', updatedPermissions: [{ type: 'setMode', mode: 'acceptEdits', destination: 'session' }] });
  } finally {
    await harness.close();
    instance.dispose();
  }
});
