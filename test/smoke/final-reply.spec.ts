import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { sendToServer } from '../helpers/client.ts';
import { createTestInstance, oldLook, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const sessionId = 'c4a7e000-0000-4000-8000-000000000001';

function withEffort(fixture: string): string {
  return fixture
    .split('\n')
    .map((text) => {
      if (text.trim() === '') return text;
      const line = JSON.parse(text) as { type: string; uuid: string; effort?: string; message: { usage?: Record<string, unknown> } };
      if (line.type !== 'assistant' || line.uuid === 'f-a7') return text;
      line.effort = line.uuid === 'f-a6' ? 'max' : 'high';
      if (line.uuid === 'f-a6') line.message.usage = { ...line.message.usage, speed: 'fast' };
      return JSON.stringify(line);
    })
    .join('\n');
}

test('each reply that ends a Turn has a bar and normal text: the Final reply the strong bar, an Interim reply the faint bar; the footer shows the model and the effort; Alt+PageDown and Alt+PageUp go between the Final replies', async () => {
  const instance = await createTestInstance({ settings: oldLook });
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const transcript = path.join(instance.claudeDir, 'projects', 'C--work-demo', `${sessionId}.jsonl`);
    fs.mkdirSync(path.dirname(transcript), { recursive: true });
    fs.writeFileSync(transcript, withEffort(fs.readFileSync(path.join(repo, 'test', 'fixtures', 'transcripts', 'chat', 'final-replies.jsonl'), 'utf8')));
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1280, 760));
    await sendToServer(instance, { type: 'open-session', sessionId });

    const chat = page.getByTestId('chat-column');
    const turns = chat.getByTestId('turn');
    await expect(turns).toHaveCount(6);
    await expect.poll(() => turns.evaluateAll((items) => items.map((item) => item.dataset.replyKind))).toEqual(['interim', 'interim', 'final', 'only', 'only', 'only']);
    await expect(chat.getByTestId('reply-label')).toHaveText(['Interim reply', 'Interim reply', 'Final reply']);
    await expect(chat.locator('.reply-edge-final')).toHaveCount(4);
    await expect(chat.locator('.reply-edge-final').first()).toContainText('The work is done.');
    const looks = await chat.getByTestId('reply').evaluateAll((replies) =>
      replies.map((reply) => {
        const bar = getComputedStyle(reply, '::before');
        return { bar: bar.width, glow: bar.boxShadow !== 'none', text: getComputedStyle(reply.firstElementChild as Element).color };
      }),
    );
    expect(looks.map((look) => [look.bar, look.glow])).toEqual([
      ['2px', false],
      ['2px', false],
      ['3px', true],
      ['3px', true],
      ['3px', true],
      ['3px', true],
    ]);
    expect(new Set(looks.map((look) => look.text)).size).toBe(1);

    const footers = chat.getByTestId('turn-footer');
    await expect(footers.nth(2)).toContainText('Final reply · Opus 5.5 · high · done');
    await expect(footers.nth(4)).toContainText('Opus 5.5 · max · done');
    await expect(footers.nth(4).getByTestId('reply-model')).toHaveAttribute('title', 'claude-opus-5-5 · fast mode');
    await expect(footers.nth(3).getByTestId('reply-model')).toHaveAttribute('title', 'claude-opus-5-5');
    await expect(footers.nth(5)).toContainText('Opus 5.5 · done');
    await expect(footers.nth(5).getByTestId('reply-effort')).toHaveCount(0);

    const scroll = chat.getByTestId('chat-scroll');
    const top = (row: string): Promise<number> => scroll.evaluate((element, id) => (element.querySelector(`[data-row="${id}"]`)?.getBoundingClientRect().top ?? NaN) - element.getBoundingClientRect().top, row);
    await scroll.evaluate((element) => {
      element.scrollTop = 0;
    });
    await scroll.focus();
    await page.keyboard.press('Alt+PageDown');
    await expect.poll(() => top('turn-f-n2')).toBeCloseTo(16, 0);
    await page.keyboard.press('Alt+PageDown');
    await expect(chat.locator('[data-row="turn-f-p2"]')).toBeInViewport();
    await expect.poll(() => top('turn-f-n2')).toBeLessThan(0);
    await page.keyboard.press('Alt+PageUp');
    await expect.poll(() => top('turn-f-n2')).toBeCloseTo(16, 0);

    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1280, 1300));
    await expect.poll(() => scroll.evaluate((element) => element.clientHeight)).toBeGreaterThan(800);
    await scroll.evaluate((element) => {
      element.scrollTop = 0;
    });
    await scroll.screenshot({ path: path.join(repo, 'test-results', 'ux2-final-answer.png') });
    await scroll.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    await scroll.screenshot({ path: path.join(repo, 'test-results', 'ux2-final-answer-simple.png') });
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
