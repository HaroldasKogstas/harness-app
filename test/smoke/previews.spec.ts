import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Locator } from '@playwright/test';
import { sendToServer } from '../helpers/client.ts';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow } from '../helpers/window.ts';

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('the images of a CLI Prompt show as thumbnails that load, and a click opens the large view', async () => {
  const instance = await createTestInstance();
  const imageId = 'c4a7e000-0000-4000-8000-000000000006';
  instance.seedFakeEngine();
  const project = path.join(instance.claudeDir, 'projects', 'C--work-demo');
  fs.mkdirSync(project, { recursive: true });
  fs.copyFileSync(path.join(repo, 'test', 'fixtures', 'transcripts', 'chat', 'prompt-image.jsonl'), path.join(project, `${imageId}.jsonl`));
  instance.build();
  const harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
  try {
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await sendToServer(instance, { type: 'open-session', sessionId: imageId });

    const chat = page.getByTestId('chat-column');
    const [first, only] = [chat.getByTestId('prompt').first(), chat.getByTestId('prompt').last()];
    await expect(first.getByTestId('prompt-text')).toHaveText('What is in this made-up screenshot?');
    await expect(only.getByTestId('prompt-text')).toBeHidden();
    const drawn = (prompt: Locator): Promise<number> => prompt.getByRole('img', { name: 'Image 1' }).evaluate((thumb: HTMLCanvasElement) => thumb.height - Math.round(54 * window.devicePixelRatio * thumb.currentCSSZoom));
    await expect.poll(() => drawn(first)).toBe(0);
    await expect.poll(() => drawn(only)).toBe(0);
    await first.screenshot({ path: path.join(repo, 'test-results', 'parity-prompt-image.png') });

    await first.getByRole('button', { name: 'Open Image 1' }).click();
    const view = page.getByRole('dialog', { name: 'Large view' });
    await expect(view).toContainText('Image 1');
    const backdrop = await view.evaluate((element) => {
      const context = document.createElement('canvas').getContext('2d') as CanvasRenderingContext2D;
      const shade = getComputedStyle(element, '::before');
      context.fillStyle = shade.backgroundColor;
      context.fillRect(0, 0, 1, 1);
      return ((context.getImageData(0, 0, 1, 1).data[3] ?? 0) / 255) * Number(shade.opacity);
    });
    expect(backdrop, 'the backdrop hides the window behind it').toBeGreaterThanOrEqual(0.9);
    expect(await view.evaluate((element) => element.classList.contains('no-drag')), 'the view is not a drag region of the window').toBe(true);
    await expect.poll(() => view.getByRole('img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(48);
    await page.keyboard.press('Escape');
    await expect(view).toHaveCount(0);
  } finally {
    await harness.close();
    instance.dispose();
  }
});

test('two images and an audio file: the large view moves with the arrows, and the audio of the sent Prompt plays at 2x', async () => {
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
      const rate = 8000;
      const view = new DataView(new ArrayBuffer(44 + rate * 2));
      const text = (at: number, value: string): void => [...value].forEach((char, index) => view.setUint8(at + index, char.charCodeAt(0)));
      text(0, 'RIFF');
      view.setUint32(4, 36 + rate * 2, true);
      text(8, 'WAVEfmt ');
      view.setUint32(16, 16, true);
      view.setUint16(20, 1, true);
      view.setUint16(22, 1, true);
      view.setUint32(24, rate, true);
      view.setUint32(28, rate * 2, true);
      view.setUint16(32, 2, true);
      view.setUint16(34, 16, true);
      text(36, 'data');
      view.setUint32(40, rate * 2, true);
      for (let at = 0; at < rate; at++) view.setInt16(44 + at * 2, Math.round(Math.sin(at / 20) * 3), true);
      const pasted = new DataTransfer();
      pasted.items.add(new File([bytes], 'one.png', { type: 'image/png' }));
      pasted.items.add(new File([bytes], 'two.png', { type: 'image/png' }));
      pasted.items.add(new File([view.buffer], 'memo.wav', { type: 'audio/wav' }));
      element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: pasted, bubbles: true, cancelable: true }));
    }, png);
    await expect(page.getByTestId('file-thumb')).toHaveCount(2);
    await expect(page.getByTestId('audio-player')).toHaveCount(1);

    await page.getByRole('button', { name: 'Open one.png' }).click();
    const view = page.getByRole('dialog', { name: 'Large view' });
    await expect(view.getByTestId('picture-name')).toHaveText('one.png');
    await expect(view.getByTestId('picture-place')).toHaveText('1 of 2');
    await view.getByRole('button', { name: 'Next image' }).click();
    await expect(view.getByTestId('picture-name')).toHaveText('two.png');
    await expect(view.getByTestId('picture-place')).toHaveText('2 of 2');
    await page.keyboard.press('Escape');
    await expect(view).toHaveCount(0);

    await box.pressSequentially('Listen');
    await box.press('Enter');
    const player = page.getByTestId('prompt').last().getByTestId('audio-player');
    await expect(player).toHaveCount(1, { timeout: 15000 });
    await expect(player.getByTestId('audio-length')).toHaveText('0:01');
    await player.getByRole('button', { name: 'Speed' }).click();
    await player.getByRole('button', { name: 'Speed' }).click();
    await expect(player.getByRole('button', { name: 'Speed' })).toHaveText('2x');
    await player.getByRole('button', { name: 'Play' }).click();
    await expect.poll(() => player.locator('audio').evaluate((audio: HTMLAudioElement) => [audio.paused, audio.playbackRate])).toEqual([false, 2]);
    await page.screenshot({ path: path.join(repo, 'test-results', 'previews.png') });
  } finally {
    await harness.close();
    instance.dispose();
  }
});
