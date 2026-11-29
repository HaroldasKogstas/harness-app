import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow } from '../helpers/window.ts';

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('a pasted image and a dropped PDF survive a reload, go to the Engine as an image block and an @path of the copy, and the sent Prompt shows them', async () => {
  const instance = await createTestInstance();
  instance.seedFakeEngine();
  instance.build();
  const harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
  try {
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    const box = page.getByRole('textbox', { name: 'Prompt' });
    await box.click();
    await box.evaluate((element, data) => {
      const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
      const pasted = new DataTransfer();
      pasted.items.add(new File([bytes], 'shot.png', { type: 'image/png' }));
      element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: pasted, bubbles: true, cancelable: true }));
      const dropped = new DataTransfer();
      dropped.items.add(new File(['%PDF-1.4 made up'], 'spec.pdf', { type: 'application/pdf' }));
      element.dispatchEvent(new DragEvent('drop', { dataTransfer: dropped, bubbles: true, cancelable: true }));
    }, png);
    await expect(page.getByTestId('file-thumb')).toHaveCount(1);
    await expect(page.getByTestId('file-chip')).toContainText('spec.pdf');
    await box.pressSequentially('Read these');
    await page.waitForTimeout(800);

    await page.reload();
    await expect(page.getByTestId('file-thumb')).toHaveCount(1, { timeout: 15000 });
    await expect(page.getByTestId('file-chip')).toContainText('spec.pdf');
    await page.getByRole('textbox', { name: 'Prompt' }).press('Enter');

    const input = path.join(instance.claudeDir, 'fake-engine-input.jsonl');
    const sent = async (): Promise<{ message: { content: Array<{ type: string; text?: string; source?: { data: string } }> } } | undefined> =>
      fs.existsSync(input) ? fs.readFileSync(input, 'utf8').split('\n').filter((line) => line.includes('"type":"user"')).map((line) => JSON.parse(line))[0] : undefined;
    await expect.poll(async () => (await sent()) !== undefined, { timeout: 15000 }).toBe(true);
    const content = (await sent())?.message.content ?? [];
    expect(content[0]).toEqual({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: png } });
    const text = content[1]?.text ?? '';
    expect(text).toMatch(/^Read these\n\n@.+\/attachments\/[0-9a-f-]{36}\/[0-9a-f]{8}-spec\.pdf$/);
    const folder = path.dirname(text.slice(text.indexOf('@') + 1));
    expect(fs.readdirSync(folder).map((name) => name.slice(9)).sort()).toEqual(['shot.png', 'spec.pdf']);
    expect(fs.readdirSync(path.join(instance.dataDir, 'attachments')).filter((name) => name.startsWith('new-'))).toEqual([]);

    const prompt = page.getByTestId('prompt').last();
    await expect(prompt.getByTestId('file-thumb')).toHaveCount(1, { timeout: 15000 });
    await expect(prompt.getByTestId('file-chip')).toContainText('spec.pdf');
    await expect(page.getByTestId('prompt-text').last()).toHaveText('Read these');
  } finally {
    await harness.close();
    instance.dispose();
  }
});
