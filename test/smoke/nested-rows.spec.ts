import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const sourceId = '4e57e000-0000-4000-8000-0000000000a1';
const forkId = '4e57e000-0000-4000-8000-0000000000f1';

test('a Fork folds under its source, the fold opens and closes, an Unread Fork opens the fold by itself, and a click on the nested row opens it', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    const folder = path.join(path.dirname(instance.dataDir), 'nest-project');
    fs.mkdirSync(folder);
    const project = path.join(instance.claudeDir, 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
    fs.mkdirSync(project, { recursive: true });
    const line = (sessionId: string, uuid: string, parentUuid: string | null, time: string, extra: Record<string, unknown>) => ({ uuid, parentUuid, sessionId, entrypoint: 'cli', cwd: folder, timestamp: time, isSidechain: false, ...extra });
    const prompt = (sessionId: string, uuid: string, parentUuid: string | null, time: string, text: string, extra: Record<string, unknown> = {}) =>
      line(sessionId, uuid, parentUuid, time, { type: 'user', message: { role: 'user', content: text }, origin: { kind: 'human' }, ...extra });
    const reply = (sessionId: string, uuid: string, parentUuid: string, time: string, text: string, extra: Record<string, unknown> = {}) =>
      line(sessionId, uuid, parentUuid, time, { type: 'assistant', message: { id: `msg-${uuid}`, role: 'assistant', model: 'claude-haiku-4-5', content: [{ type: 'text', text }], stop_reason: 'end_turn' }, ...extra });
    const write = (sessionId: string, lines: object[]): void => fs.appendFileSync(path.join(project, `${sessionId}.jsonl`), lines.map((item) => `${JSON.stringify(item)}\n`).join(''));
    write(sourceId, [prompt(sourceId, 's-p1', null, '2026-10-03T10:00:00.000Z', 'Start the source.'), reply(sourceId, 's-r1', 's-p1', '2026-10-03T10:00:05.000Z', 'Source done.')]);
    const forked = { forkedFrom: { sessionId: sourceId, messageUuid: 's-r1' } };
    write(forkId, [prompt(forkId, 's-p1', null, '2026-10-03T10:00:00.000Z', 'Start the source.', forked), reply(forkId, 's-r1', 's-p1', '2026-10-03T10:00:05.000Z', 'Source done.', forked)]);
    instance.build();
    harness = await launchWindow(instance);
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const sidebar = page.getByTestId('sidebar-list');
    const forkRow = sidebar.locator(`[data-session="${forkId}"]`);
    await expect(sidebar.locator(`[data-session="${sourceId}"]`)).toBeVisible();
    await expect(forkRow).toHaveCount(0);

    const fold = sidebar.getByRole('button', { name: '1 Fork' });
    await fold.click();
    await expect(forkRow.getByTestId('nest-arrow')).toBeVisible();
    await expect(fold).toHaveAttribute('aria-expanded', 'true');
    await fold.click();
    await expect(forkRow).toHaveCount(0);

    const now = Date.now();
    write(forkId, [prompt(forkId, 'f-p2', 's-r1', new Date(now).toISOString(), 'Go on in the fork.'), reply(forkId, 'f-r2', 'f-p2', new Date(now + 500).toISOString(), 'Fork done.')]);
    await expect(forkRow.getByTestId('state-dot')).toHaveClass(/dot-unread/);
    await forkRow.click();
    await expect(page.getByTestId('chat-column').getByTestId('chat-header')).toContainText('nest-project');
    await expect(forkRow).toHaveClass(/edge/);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
