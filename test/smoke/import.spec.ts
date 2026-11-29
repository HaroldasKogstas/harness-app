import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { strToU8, zipSync } from 'fflate';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const sessionId = 'c4a7e000-0000-4000-8000-000000000061';

test('Import Session opens a bundle from the open dialog, the target folder comes first, the Session opens in the active Tab, and a resume that fails turns it read-only with a banner', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    const target = path.join(path.dirname(instance.dataDir), 'import-target');
    fs.mkdirSync(target);
    const base = { isSidechain: false, entrypoint: 'cli', cwd: 'C:\\no-such-pc-folder\\motor', version: '2.1.316', sessionId };
    const transcript = [
      { ...base, type: 'user', uuid: 'p1', parentUuid: null, timestamp: '2026-10-05T21:50:00.000Z', origin: { kind: 'human' }, message: { role: 'user', content: 'An imported made-up question.' } },
      { ...base, type: 'assistant', uuid: 'r1', parentUuid: 'p1', timestamp: '2026-10-05T21:50:01.000Z', message: { id: 'm-r1', model: 'claude-opus-5-5', role: 'assistant', content: [{ type: 'text', text: 'An imported made-up answer.' }], stop_reason: 'end_turn' } },
    ]
      .map((line) => JSON.stringify(line))
      .join('\n');
    const manifest = { format: 1, sessionId, name: 'Imported talk', origin: 'cli', device: 'OLD-PC', link: null, exportedAt: '2026-11-01T00:00:00.000Z', engineVersion: '2.1.316' };
    const bundle = path.join(instance.dataDir, 'talk.zip');
    fs.writeFileSync(bundle, zipSync({ 'manifest.json': strToU8(JSON.stringify(manifest)), [`transcript/${sessionId}.jsonl`]: strToU8(`${transcript}\n`) }));
    fs.writeFileSync(path.join(instance.dataDir, 'dialog-stub.json'), JSON.stringify({ open: bundle }));
    fs.writeFileSync(path.join(instance.claudeDir, 'fake-resume-fails'), '');
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);

    await page.getByRole('button', { name: 'New Session', exact: true }).click();
    await page.getByRole('button', { name: 'Import Session' }).click();
    await expect(page.getByRole('heading', { name: 'Import Session' })).toBeVisible();
    await expect(page.getByText('The folder where it ran is not on this PC: C:\\no-such-pc-folder\\motor', { exact: false })).toBeVisible();
    await page.getByRole('textbox', { name: 'Target folder' }).fill(target);
    await page.getByRole('button', { name: 'Import', exact: true }).click();

    const chat = page.getByTestId('chat-column');
    await expect(chat.getByText('An imported made-up answer.')).toBeVisible({ timeout: 15000 });
    expect(fs.existsSync(path.join(instance.claudeDir, 'projects', target.replace(/[^a-zA-Z0-9]/g, '-'), `${sessionId}.jsonl`))).toBe(true);

    await page.getByRole('textbox', { name: 'Prompt' }).fill('Go on.');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(chat.getByTestId('import-banner')).toContainText('cannot resume here', { timeout: 15000 });
    await expect(chat.getByTestId('import-banner')).toContainText('Claude Code 2.1.316');
    const starts = fs.readFileSync(path.join(instance.claudeDir, 'fake-engine-starts.jsonl'), 'utf8').trim().split('\n').map((text) => JSON.parse(text) as string[]);
    expect(starts.at(-1)).toEqual(expect.arrayContaining([`--resume=${sessionId}`, '--model=claude-opus-5-5']));
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
