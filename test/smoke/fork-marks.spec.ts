import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { sendToServer } from '../helpers/client.ts';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const sourceId = 'c4a7e000-0000-4000-8000-000000000021';
const forkId = 'c4a7e000-0000-4000-8000-000000000022';

test('the mark of a Fork opens its source at the fork point, and Ctrl+click on a Fork of the list in the source opens that Fork in a new Tab', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const project = path.join(instance.claudeDir, 'projects', 'C--work-demo');
    fs.mkdirSync(project, { recursive: true });
    const at = (second: number): string => new Date(Date.UTC(2026, 9, 5, 21, 50, second)).toISOString();
    const line = (sessionId: string, uuid: string, parentUuid: string | null, second: number, type: 'user' | 'assistant', text: string, extra: object = {}): string =>
      JSON.stringify({
        isSidechain: false,
        entrypoint: 'cli',
        cwd: 'C:\work\demo',
        version: '2.1.316',
        sessionId,
        type,
        uuid,
        parentUuid,
        timestamp: at(second),
        ...(type === 'user' ? { origin: { kind: 'human' }, message: { role: 'user', content: text } } : { message: { id: `m-${uuid}`, role: 'assistant', content: [{ type: 'text', text }], stop_reason: 'end_turn' } }),
        ...extra,
      });
    const copied = (uuid: string): object => ({ forkedFrom: { sessionId: sourceId, messageUuid: uuid } });
    fs.writeFileSync(
      path.join(project, `${sourceId}.jsonl`),
      [line(sourceId, 'p1', null, 0, 'user', 'First made-up question.'), line(sourceId, 'r1', 'p1', 1, 'assistant', 'First answer.'), line(sourceId, 'p2', 'r1', 5, 'user', 'Second made-up question.'), line(sourceId, 'r2', 'p2', 6, 'assistant', 'Second answer.')].join('\n') + '\n',
    );
    fs.writeFileSync(
      path.join(project, `${forkId}.jsonl`),
      [
        line(forkId, 'p1', null, 0, 'user', 'First made-up question.', copied('p1')),
        line(forkId, 'r1', 'p1', 1, 'assistant', 'First answer.', copied('r1')),
        line(forkId, 'p3', 'r1', 9, 'user', 'A forked made-up question.'),
        line(forkId, 'r3', 'p3', 10, 'assistant', 'The forked answer.'),
        JSON.stringify({ type: 'custom-title', customTitle: 'Forked try', sessionId: forkId }),
      ].join('\n') + '\n',
    );
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const chat = page.getByTestId('chat-column');
    await sendToServer(instance, { type: 'open-session', sessionId: forkId });

    await expect(chat.getByTestId('fork-mark')).toContainText('Forked from');
    await chat.getByRole('button', { name: 'Open the source here' }).click();
    await expect(chat.getByText('Second made-up question.')).toBeVisible();

    await expect(page.getByRole('tab').first()).toBeVisible();
    const tabs = await page.getByRole('tab').count();
    await chat.getByRole('button', { name: /1 Fork from here/ }).click();
    await chat.getByRole('button', { name: 'Forked try' }).click({ modifiers: ['Control'] });
    await expect(page.getByRole('tab')).toHaveCount(tabs + 1);
    await expect(chat.getByText('A forked made-up question.')).toBeVisible();
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
