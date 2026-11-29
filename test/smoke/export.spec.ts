import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { unzipSync } from 'fflate';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const sessionId = 'c4a7e000-0000-4000-8000-000000000051';

test('Export as Markdown and Export as bundle in the Session menu write the files that the stubbed save dialog gives', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    const project = path.join(instance.claudeDir, 'projects', 'C--work-demo');
    fs.mkdirSync(project, { recursive: true });
    const at = (second: number): string => new Date(Date.UTC(2026, 9, 5, 21, 50, second)).toISOString();
    const base = { isSidechain: false, entrypoint: 'cli', cwd: 'C:\\work\\demo', version: '2.1.316', sessionId };
    fs.writeFileSync(
      path.join(project, `${sessionId}.jsonl`),
      [
        { ...base, type: 'user', uuid: 'p1', parentUuid: null, timestamp: at(0), origin: { kind: 'human' }, message: { role: 'user', content: 'A made-up export question.' } },
        { ...base, type: 'assistant', uuid: 'r1', parentUuid: 'p1', timestamp: at(1), message: { id: 'm-r1', model: 'claude-opus-5-5', role: 'assistant', content: [{ type: 'text', text: 'A made-up export answer.' }], stop_reason: 'end_turn' } },
      ]
        .map((line) => JSON.stringify(line))
        .join('\n') + '\n',
    );
    const target = path.join(instance.dataDir, 'exports', 'talk.md');
    fs.writeFileSync(path.join(instance.dataDir, 'dialog-stub.json'), JSON.stringify({ save: target }));
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);

    await page.getByTestId('sidebar-list').locator(`[data-session="${sessionId}"]`).click({ button: 'right' });
    const menu = page.getByRole('menu', { name: 'Session menu' });
    await menu.getByRole('menuitem', { name: /^Export/ }).click();
    await menu.getByRole('menuitem', { name: 'Export as Markdown' }).click();
    await expect.poll(() => fs.existsSync(target) && fs.readFileSync(target, 'utf8'), { timeout: 15000 }).toContain('A made-up export answer.');
    const text = fs.readFileSync(target, 'utf8');
    expect(text).toContain(`session_id: ${sessionId}`);
    expect(text).toContain('## You\n\nA made-up export question.');

    const bundle = path.join(instance.dataDir, 'exports', 'talk.zip');
    fs.writeFileSync(path.join(instance.dataDir, 'dialog-stub.json'), JSON.stringify({ save: bundle }));
    await page.getByTestId('sidebar-list').locator(`[data-session="${sessionId}"]`).click({ button: 'right' });
    await menu.getByRole('menuitem', { name: /^Export/ }).click();
    await menu.getByRole('menuitem', { name: 'Export as bundle' }).click();
    await expect.poll(() => fs.existsSync(bundle), { timeout: 15000 }).toBe(true);
    expect(Object.keys(unzipSync(fs.readFileSync(bundle))).sort()).toEqual(['export.md', 'manifest.json', `transcript/${sessionId}.jsonl`]);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
