import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { sendToServer } from '../helpers/client.ts';
import { createTestInstance, oldLook, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const sessions = [
  ['5e55a0f1-0000-4000-8000-0000000000f0', 0, 0],
  ['5e55a0f1-0000-4000-8000-0000000000f1', 500_000, 50],
  ['5e55a0f1-0000-4000-8000-0000000000f2', 950_000, 95],
  ['5e55a0f1-0000-4000-8000-0000000000f3', 1_200_000, 120],
] as const;

test('the Context Module shows a thin gradient bar across its width, filled to the used percent and full above 100 %, and is far shorter than the old ring, at each rail zoom', async () => {
  const instance = await createTestInstance({ settings: oldLook });
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const project = path.join(instance.claudeDir, 'projects', 'C--work-context');
    fs.mkdirSync(project, { recursive: true });
    for (const [sessionId, input] of sessions) {
      const base = { sessionId, cwd: 'C:\\work\\context', entrypoint: 'cli', timestamp: '2026-11-08T10:00:00.000Z' };
      const lines = [
        { ...base, type: 'user', uuid: `${sessionId}-p1`, parentUuid: null, message: { role: 'user', content: 'Read the made-up files.' }, origin: { kind: 'human' } },
        { ...base, type: 'assistant', uuid: `${sessionId}-a1`, parentUuid: `${sessionId}-p1`, message: { role: 'assistant', model: 'claude-opus-5-5[1m]', content: [{ type: 'text', text: 'Done.' }], stop_reason: 'end_turn', usage: { input_tokens: input, output_tokens: 10 } } },
      ];
      fs.writeFileSync(path.join(project, `${sessionId}.jsonl`), lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
    }
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1400, 800));
    const context = page.getByTestId('rail').getByRole('region', { name: 'Context' });

    for (const [sessionId, , percent] of sessions) {
      await sendToServer(instance, { type: 'open-session', sessionId });
      const bar = context.getByRole('img', { name: `${percent}% used` });
      await expect(bar).toBeVisible({ timeout: 15000 });
      for (const zoom of [67, 100, 150]) {
        await sendToServer(instance, { type: 'settings-change', key: 'panelZoom', value: zoom === 100 ? {} : { rail: zoom } });
        await expect.poll(() => context.evaluate((element) => Math.round(element.currentCSSZoom * 100))).toBe(zoom);
        const at = `${percent} % at ${zoom} %`;
        await expect.poll(() => bar.evaluate((element) => Math.round(((element.firstElementChild as HTMLElement).getBoundingClientRect().width / element.getBoundingClientRect().width) * 100)), `fill settles at ${at}`).toBe(Math.min(percent, 100));
        const facts = await bar.evaluate((element) => {
          const box = element.getBoundingClientRect();
          const fill = (element.firstElementChild as HTMLElement).getBoundingClientRect();
          const parent = (element.parentElement as HTMLElement).getBoundingClientRect();
          return {
            height: box.height / element.currentCSSZoom,
            fullWidth: Math.abs(box.width - parent.width) <= 1,
            filled: Math.round((fill.width / box.width) * 100),
            gradient: getComputedStyle(element.firstElementChild as HTMLElement).backgroundImage,
            sendGradient: getComputedStyle(document.querySelector('.btn-primary') ?? document.body).backgroundImage,
            topHeight: parent.height / element.currentCSSZoom,
          };
        });
        expect(facts.height, `bar height at ${at}`).toBeCloseTo(8, 0);
        expect(facts.fullWidth, `bar width at ${at}`).toBe(true);
        expect(facts.filled, `fill at ${at}`).toBe(Math.min(percent, 100));
        expect(facts.gradient, `gradient at ${at}`).toContain('linear-gradient');
        expect(facts.gradient, `gradient at ${at}`).toBe(facts.sendGradient);
        expect(facts.topHeight, `bar and numbers at ${at}`).toBeLessThan(40);
        if (percent === 50 && zoom === 100) await page.getByTestId('rail').screenshot({ path: path.join(repo, 'test-results', 'a6-context-bar.png') });
        if (percent === 120 && zoom === 150) await page.getByTestId('rail').screenshot({ path: path.join(repo, 'test-results', 'a6-context-bar-120-150.png') });
      }
      await sendToServer(instance, { type: 'settings-change', key: 'panelZoom', value: {} });
    }
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
