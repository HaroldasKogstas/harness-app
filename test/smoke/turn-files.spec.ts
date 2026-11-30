import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { sendToServer } from '../helpers/client.ts';
import { createTestInstance, oldLook, repo } from '../helpers/instance.ts';
import { solidPng } from '../helpers/png.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const sessionId = 'c4a7e000-0000-4000-8000-000000000278';

test('a Claude app Turn with two sent images shows both previews after its reply, Ctrl+wheel resizes them and keeps the size, a click shows the full view, and a file link is a link', async () => {
  const instance = await createTestInstance({ settings: oldLook });
  let harness: HarnessWindow | undefined;
  try {
    const folder = path.join(path.dirname(instance.dataDir), 'work');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'first.png'), solidPng(640, 360, [217, 119, 87]));
    fs.writeFileSync(path.join(folder, 'second.png'), solidPng(360, 480, [87, 150, 217]));
    fs.writeFileSync(path.join(folder, 'notes.md'), '# Made-up notes\n');
    const at = (second: number): string => new Date(Date.UTC(2026, 10, 9, 10, 0, second)).toISOString();
    const base = (uuid: string, parentUuid: string | null, second: number) => ({ uuid, parentUuid, isSidechain: false, timestamp: at(second), sessionId, cwd: folder, entrypoint: 'claude-desktop', version: '2.1.317' });
    const send = (uuid: string, parentUuid: string, second: number, id: string, file: string, caption: string) => ({
      ...base(uuid, parentUuid, second),
      type: 'assistant',
      message: { id: `msg_${uuid}`, role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'tool_use', id, name: 'SendUserFile', input: { files: [path.join(folder, file)], caption, status: 'normal' } }], stop_reason: 'tool_use' },
    });
    const sent = (uuid: string, parentUuid: string, second: number, id: string) => ({ ...base(uuid, parentUuid, second), type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'Sent.' }] } });
    const lines = [
      { ...base('p1', null, 0), type: 'user', message: { role: 'user', content: 'Draw two made-up images.' }, origin: { kind: 'human' }, promptSource: 'sdk' },
      send('r1', 'p1', 2, 'toolu_1', 'first.png', 'The wide one.'),
      sent('t1', 'r1', 3, 'toolu_1'),
      send('r2', 't1', 4, 'toolu_2', 'second.png', 'The tall one.'),
      sent('t2', 'r2', 5, 'toolu_2'),
      {
        ...base('r3', 't2', 6),
        type: 'assistant',
        message: { id: 'msg_r3', role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: 'Both images are ready. The [notes](notes.md) list them, and [the first](first.png) is the wide one.' }], stop_reason: 'end_turn' },
      },
    ];
    const transcript = path.join(instance.claudeDir, 'projects', 'C--work', `${sessionId}.jsonl`);
    fs.mkdirSync(path.dirname(transcript), { recursive: true });
    fs.writeFileSync(transcript, lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
    instance.build();
    harness = await launchWindow(instance);
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1280, 900));
    await sendToServer(instance, { type: 'open-session', sessionId });

    const chat = page.getByTestId('chat-column');
    const previews = chat.getByTestId('image-preview');
    await expect(previews).toHaveCount(2);
    await expect(previews.locator('figcaption')).toHaveText(['The wide one.', 'The tall one.']);
    await expect.poll(() => previews.locator('img').evaluateAll((images) => images.map((image) => (image as HTMLImageElement).src.slice(0, 15)))).toEqual(['data:image/png;', 'data:image/png;']);
    await expect.poll(() => previews.locator('img').evaluateAll((images) => images.every((image) => (image as HTMLImageElement).naturalWidth > 0))).toBe(true);
    const notes = chat.getByTestId('reply').getByRole('link', { name: 'notes' });
    await expect(notes).toHaveAttribute('title', path.join(folder, 'notes.md'));
    await page.screenshot({ path: path.join(repo, 'test-results', 'turn-files.png') });

    await notes.click({ button: 'right' });
    await expect(page.getByRole('menuitem')).toHaveText(['Attach as context', 'Copy▸', 'Open in▸', 'Show in Explorer']);
    await page.keyboard.press('Escape');
    await previews.nth(0).getByRole('button').click({ button: 'right' });
    await expect(page.getByRole('menuitem')).toHaveText(['Copy image', 'Save image', 'Attach as context', 'Copy▸', 'Show in Explorer']);
    await page.getByRole('menuitem', { name: 'Copy image' }).click();
    await expect.poll(() => fs.readFileSync(path.join(instance.dataDir, 'dev-clipboard.txt'), 'utf8')).toBe(`[image] ${path.join(folder, 'first.png')}`);

    const second = previews.nth(1).locator('img');
    await expect(second).toHaveCSS('max-height', '400px');
    const zoom = await page.evaluate(() => window.devicePixelRatio);
    await second.hover();
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -100);
    await page.keyboard.up('Control');
    await expect(second).toHaveCSS('max-height', '500px');
    expect(await page.evaluate(() => window.devicePixelRatio)).toBe(zoom);
    await expect.poll(() => JSON.parse(fs.readFileSync(path.join(instance.dataDir, 'settings.json'), 'utf8')).imagePreviewHeight).toBe(500);
    expect(JSON.parse(fs.readFileSync(path.join(instance.dataDir, 'settings.json'), 'utf8')).zoom).toBe(100);

    await page.reload();
    await sendToServer(instance, { type: 'open-session', sessionId });
    await expect(chat.getByTestId('image-preview').nth(1).locator('img')).toHaveCSS('max-height', '500px');

    await chat.getByRole('button', { name: 'Show second.png at full size' }).click();
    const view = page.getByRole('dialog', { name: 'Large view' });
    await expect(view).toBeVisible();
    await expect(view.getByRole('button', { name: 'Open' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(view).toHaveCount(0);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
