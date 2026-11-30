import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { sendToServer } from '../helpers/client.ts';
import { createTestInstance, oldLook, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const sessionId = 'c4a7e000-0000-4000-8000-0000000000e1';
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function transcript(): string {
  const base = { isSidechain: false, userType: 'external', cwd: 'C:\\work\\demo', sessionId, version: '2.1.290', entrypoint: 'cli' };
  let parent: string | null = null;
  let minute = 0;
  const lines: object[] = [];
  const add = (uuid: string, type: 'user' | 'assistant', message: object, extra: object = {}): void => {
    lines.push({ ...base, parentUuid: parent, uuid, timestamp: `2026-11-03T09:${String(minute++).padStart(2, '0')}:00.000Z`, type, message, ...extra });
    parent = uuid;
  };
  const human = { origin: { kind: 'human' }, promptSource: 'typed' };
  const say = (uuid: string, text: string): void => add(uuid, 'assistant', { id: `msg_${uuid}`, type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 40 } });
  add('e-p1', 'user', { role: 'user', content: 'Check the build.' }, human);
  add('e-a1', 'assistant', { id: 'msg_e-a1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'tool_use', id: 'toolu_e1', name: 'Bash', input: { command: 'npm run build' } }], stop_reason: 'tool_use', usage: { input_tokens: 10, output_tokens: 40 } });
  add('e-r1', 'user', { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_e1', content: 'The build passed.', is_error: false }] });
  add('e-p2', 'user', { role: 'user', content: 'Also run the tests while you are at it.' }, human);
  say('e-a2', 'The build passed, and the tests pass too.');
  add('e-p3', 'user', { role: 'user', content: 'Now make the made-up report.\nPut the numbers first.\nThen the list of the slow tests.\nThen the list of the flaky tests.\nKeep each line short.\nEnd with the next steps.' }, human);
  say('e-a3', 'I wait for the made-up numbers.');
  add('e-n3', 'user', { role: 'user', content: '<task-notification><task-id>b1</task-id><status>completed</status><summary>Background command "count the tests" completed</summary></task-notification>' }, { origin: { kind: 'task-notification' } });
  say('e-a3b', 'The made-up report is done. The numbers come first.');
  add('e-p4', 'user', { role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: png } }, { type: 'text', text: 'What is in this made-up screenshot?' }] }, human);
  say('e-a4', 'A made-up chart with one bar.');
  add('e-p5', 'user', { role: 'user', content: 'Five short lines.\nThe second line.\nThe third line.\nThe fourth line.\nmade-up pasted text' }, { ...human, inline_pastes: ['made-up pasted text'] });
  say('e-a5', 'All five lines show.');
  return lines.map((line) => `${JSON.stringify(line)}\n`).join('');
}

test('each sent Prompt has the accent edge of the Final reply, mirrored on its right, whole at each window size and main zoom', async () => {
  const instance = await createTestInstance({ settings: oldLook });
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const file = path.join(instance.claudeDir, 'projects', 'C--work-demo', `${sessionId}.jsonl`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, transcript());
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await sendToServer(instance, { type: 'open-session', sessionId });
    const chat = page.getByTestId('chat-column');
    await expect(chat.getByTestId('prompt')).toHaveCount(5, { timeout: 15000 });
    await expect(chat.getByTestId('prompt').nth(4).locator('.paste-chip')).toHaveCount(1);
    await expect(chat.locator('.reply-edge-final')).not.toHaveCount(0);

    for (const [width, height] of [
      [900, 600],
      [1400, 800],
    ] as const) {
      await app.evaluate(({ BrowserWindow }, size) => {
        BrowserWindow.getAllWindows()[0]?.setMinimumSize(800, 500);
        BrowserWindow.getAllWindows()[0]?.setContentSize(size.width, size.height);
      }, { width, height });
      await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width);
      for (const zoom of [67, 100, 150]) {
        await sendToServer(instance, { type: 'settings-change', key: 'panelZoom', value: zoom === 100 ? {} : { main: zoom } });
        await expect.poll(() => chat.getByTestId('chat-scroll').evaluate((element) => Math.round(element.currentCSSZoom * 100))).toBe(zoom);
        const at = `${width}x${height} at ${zoom} %`;
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        const facts = await chat.evaluate((element) => {
          const final = getComputedStyle(element.querySelector('.reply-edge-final') as Element, '::before');
          const scroll = element.querySelector('[data-testid="chat-scroll"]') as HTMLElement;
          const scrollRight = scroll.getBoundingClientRect().left + scroll.clientWidth * scroll.currentCSSZoom;
          return [...element.querySelectorAll<HTMLElement>('[data-testid="prompt"]')].map((prompt) => {
            const body = prompt.querySelector<HTMLElement>('[data-testid="prompt-body"]') as HTMLElement;
            const text = prompt.querySelector<HTMLElement>('[data-testid="prompt-text"]') as HTMLElement;
            const edge = getComputedStyle(body, '::before');
            const box = body.getBoundingClientRect();
            return {
              look: [edge.width, edge.backgroundColor, edge.boxShadow, edge.top, edge.bottom].join(' | ') === [final.width, final.backgroundColor, final.boxShadow, final.top, final.bottom].join(' | '),
              mirrored: edge.right === final.left,
              whole: box.right + (parseFloat(edge.width) - parseFloat(edge.right)) * body.currentCSSZoom <= scrollRight,
              holdsText: body.contains(prompt.querySelector('[data-testid="prompt-text"]')) && !body.contains(prompt.querySelector('[data-testid="prompt-actions"]')),
              fold: [...prompt.querySelectorAll('button')].some((button) => button.textContent === 'Show the full Prompt') === (text.scrollHeight > text.clientHeight + 1),
            };
          });
        });
        for (const [index, fact] of facts.entries()) expect(fact, `Prompt ${index + 1} at ${at}`).toEqual({ look: true, mirrored: true, whole: true, holdsText: true, fold: true });
        if (width === 1400 && zoom === 100) await expect(chat.getByTestId('prompt').nth(4).getByRole('button', { name: 'Show the full Prompt' })).toHaveCount(0);
      }
    }

    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1400, 800));
    await sendToServer(instance, { type: 'settings-change', key: 'panelZoom', value: {} });
    await chat.getByTestId('prompt').nth(2).evaluate((element) => element.scrollIntoView({ block: 'start' }));
    await chat.getByTestId('chat-scroll').screenshot({ path: path.join(repo, 'test-results', 'a4-prompt-edge-long.png') });
    await chat.getByTestId('chat-scroll').evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    await chat.getByTestId('chat-scroll').screenshot({ path: path.join(repo, 'test-results', 'a4-prompt-edge.png') });
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
