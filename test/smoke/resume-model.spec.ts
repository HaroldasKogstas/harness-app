import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const fixtureId = '5e55a0f1-0000-4000-8000-0000000000f9';

test('a Session whose last reply used Fable 5.2 at max, with a large image line after it, shows those chips at once and resumes on that model and effort', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    fs.writeFileSync(path.join(instance.claudeDir, 'settings.json'), JSON.stringify({ model: 'opus', effortLevel: 'xhigh' }));
    const folder = path.join(path.dirname(instance.dataDir), 'fable-project');
    fs.mkdirSync(folder);
    const project = path.join(instance.claudeDir, 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
    fs.mkdirSync(project, { recursive: true });
    const base = { sessionId: fixtureId, entrypoint: 'cli', cwd: folder, isSidechain: false };
    const lines = [
      { ...base, type: 'user', uuid: 'f-p1', parentUuid: null, timestamp: '2026-11-10T10:00:00.000Z', message: { role: 'user', content: 'The made-up start.' }, origin: { kind: 'human' } },
      {
        ...base,
        type: 'assistant',
        uuid: 'f-r1',
        parentUuid: 'f-p1',
        timestamp: '2026-11-10T10:00:05.000Z',
        requestedModel: 'claude-fable-5-2',
        effort: 'max',
        perTurnEffort: 'max',
        message: { id: 'msg-f-r1', role: 'assistant', model: 'claude-fable-5-2', content: [{ type: 'text', text: 'The made-up reply.' }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } },
      },
      { ...base, type: 'user', uuid: 'f-p2', parentUuid: 'f-r1', timestamp: '2026-11-10T10:01:00.000Z', message: { role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'A'.repeat(1024 * 1024) } }, { type: 'text', text: 'Look at this.' }] }, origin: { kind: 'human' } },
    ];
    fs.writeFileSync(path.join(project, `${fixtureId}.jsonl`), lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1400, 800));
    const model = page.getByRole('button', { name: /^Model:/ });
    const effort = page.getByRole('button', { name: /^Effort:/ });
    const seen: string[] = [];
    await page.exposeFunction('chipSeen', (text: string) => seen.push(text));
    await page.evaluate(() => {
      const record = (): void => {
        if (document.querySelector('[data-testid="chat-header"]')?.textContent?.includes('fable-project') !== true) return;
        for (const chip of document.querySelectorAll('button[aria-label^="Model:"], button[aria-label^="Effort:"]')) if (chip.closest('.invisible') === null) void (window as unknown as { chipSeen(text: string): void }).chipSeen(chip.getAttribute('aria-label') ?? '');
      };
      new MutationObserver(record).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    });

    await page.getByTestId('sidebar-list').locator(`[data-session="${fixtureId}"]`).click();
    await expect(page.getByTestId('chat-column').getByTestId('chat-header')).toContainText('fable-project');
    await expect(model).toHaveText('Fable 5.2');
    await expect(effort).toHaveText('max');
    expect(seen.filter((text) => text.includes('Opus') || text.includes('opus') || text.includes('xhigh'))).toEqual([]);
    await page.screenshot({ path: path.join(repo, 'test-results', 'round3', 'b9-resume-chips.png') });

    await page.getByRole('textbox', { name: 'Prompt' }).fill('Go on.');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByTestId('chat-column').getByTestId('reply').last()).toHaveText('mpor', { timeout: 15000 });
    const starts = fs.readFileSync(path.join(instance.claudeDir, 'fake-engine-starts.jsonl'), 'utf8').trim().split('\n').map((text) => JSON.parse(text) as string[]);
    expect(starts.at(-1)).toEqual(expect.arrayContaining([`--resume=${fixtureId}`, '--model=claude-fable-5-2', '--effort=max']));
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
