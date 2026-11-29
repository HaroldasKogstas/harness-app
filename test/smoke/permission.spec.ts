import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from '@playwright/test';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow } from '../helpers/window.ts';

type RunRecord = { dir: string; line: Record<string, unknown> };

const permissionRequest = (id: string, command: string): RunRecord[] => [
  {
    dir: 'out',
    line: {
      type: 'control_request',
      request_id: id,
      request: {
        subtype: 'can_use_tool',
        tool_name: 'Bash',
        input: { command },
        tool_use_id: `toolu_${id}`,
        permission_suggestions: [{ type: 'addRules', rules: [{ toolName: 'Bash', ruleContent: `${command}:*` }], behavior: 'allow', destination: 'localSettings' }],
        decision_reason: 'This command changes the remote.',
      },
    },
  },
  { dir: 'in', line: { type: 'control_response' } },
];

const tagsCommand = 'git push --tags && \\\n  git push origin --delete old-branch\nrm -rf build';

function grantRows(dataDir: string): unknown[] {
  const db = new DatabaseSync(path.join(dataDir, 'side-store.db'), { readOnly: true });
  try {
    return db.prepare('SELECT rule FROM session_grants').all().map((row) => JSON.parse(String(row.rule)));
  } finally {
    db.close();
  }
}

test('a permission prompt docks as a card, 2 allows it for this Session and the side store keeps the grant, and a card that waits comes back after a reload', async () => {
  const instance = await createTestInstance();
  const records = fs
    .readFileSync(path.join(repo, 'test', 'fixtures', 'runs', 'hello.jsonl'), 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as RunRecord);
  const at = records.findIndex((record) => record.dir === 'out' && record.line.type === 'stream_event');
  const run = [...records.slice(0, at), ...permissionRequest('p1', 'git push'), ...permissionRequest('p2', tagsCommand), ...records.slice(at)];
  fs.writeFileSync(path.join(instance.claudeDir, 'fake-engine-run.jsonl'), run.map((record) => JSON.stringify(record)).join('\n') + '\n');
  instance.build();
  const harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
  try {
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const box = page.getByRole('textbox', { name: 'Prompt' });
    await box.fill('Push the branch.');
    await box.press('Enter');

    const card = page.getByRole('region', { name: 'Permission prompt' });
    await expect(card).toContainText('git push');
    await expect(card).toContainText('This command changes the remote.');
    await expect(page.getByTestId('chat-scroll').getByText('Waiting for you', { exact: true })).toBeVisible();
    await expect(page.getByTestId('activity-line')).toContainText('Waiting for you');
    await expect(page.getByTestId('activity-text')).toHaveText('allow git push?');
    await page.screenshot({ path: path.join(repo, 'test-results', 'permission-card.png') });
    await box.press('2');

    await expect.poll(() => grantRows(instance.dataDir)).toEqual([{ type: 'addRules', rules: [{ toolName: 'Bash', ruleContent: 'git push:*' }], behavior: 'allow', destination: 'session' }]);
    await expect(card).toContainText('git push --tags');
    await expect(card.getByTestId('permission-input')).toHaveText(tagsCommand);
    await expect(card.getByTestId('permission-input')).toBeVisible();
    await page.screenshot({ path: path.join(repo, 'test-results', 'permission-card-lines.png') });

    await page.reload();
    await expect(card).toContainText('git push --tags');
    await page.getByRole('textbox', { name: 'Prompt' }).press('1');
    await expect(card).toHaveCount(0);
    await expect(page.getByTestId('reply')).toHaveText('mpor', { timeout: 15000 });
  } finally {
    await harness.close();
    instance.dispose();
  }
});
