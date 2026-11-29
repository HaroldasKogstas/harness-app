import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { userEvent } from 'vitest/browser';
import '../index.css';
import { AudioPlayer } from './AudioPlayer.tsx';
import { FileStrip } from './FileStrip.tsx';
import { LargeViewHost } from './previews.tsx';

afterEach(cleanup);

function quietWav(seconds: number): string {
  const rate = 8000;
  const count = rate * seconds;
  const view = new DataView(new ArrayBuffer(44 + count * 2));
  const text = (at: number, value: string): void => [...value].forEach((char, index) => view.setUint8(at + index, char.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + count * 2, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, count * 2, true);
  for (let at = 0; at < count; at++) view.setInt16(44 + at * 2, Math.round(Math.sin(at / 20) * (at / count) * 4), true);
  return URL.createObjectURL(new Blob([view.buffer], { type: 'audio/wav' }));
}

const image = (name: string) => ({ kind: 'file' as const, text: '' as const, name, path: `C:\data\attachments\s1\ab-${name}`, size: 10, mime: 'image/png' });

test('a click on a thumbnail opens the large view of that image, the arrows and the arrow keys move between the images of the strip, and Esc closes it', async () => {
  render(
    <>
      <FileStrip files={[image('one.png'), image('two.png')]} />
      <LargeViewHost />
    </>,
  );

  await userEvent.click(screen.getByRole('button', { name: 'Open two.png' }));
  const view = screen.getByRole('dialog', { name: 'Large view' });
  expect(view.textContent).toContain('two.png · 2 of 2');
  expect(view.querySelector('img')?.getAttribute('src')).toBe(`/attachment?path=${encodeURIComponent(image('two.png').path)}`);
  await userEvent.click(screen.getByRole('button', { name: 'Next image' }));
  expect(view.textContent).toContain('one.png · 1 of 2');
  await userEvent.keyboard('{ArrowLeft}');
  expect(view.textContent).toContain('two.png · 2 of 2');
  await userEvent.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('the Close button of the large view sits under the image, away from the window buttons, and a click on the backdrop closes the view', async () => {
  render(
    <>
      <FileStrip files={[image('one.png')]} />
      <LargeViewHost />
    </>,
  );
  await userEvent.click(screen.getByRole('button', { name: 'Open one.png' }));
  const close = screen.getByRole('button', { name: 'Close' });
  expect(close.getBoundingClientRect().top).toBeGreaterThan(within(screen.getByRole('dialog', { name: 'Large view' })).getByRole('img').getBoundingClientRect().bottom);
  expect(close.getBoundingClientRect().top).toBeGreaterThan(100);
  const backdrop = screen.getByRole('dialog', { name: 'Large view' }).lastElementChild as HTMLElement;
  await userEvent.click(backdrop, { position: { x: 4, y: 4 } });
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('the audio player shows the waveform of the file and its length; the full player sets the speed and the volume, and only one file plays at a time', async () => {
  const src = quietWav(2);
  render(
    <>
      <AudioPlayer src={src} name="memo.wav" full={false} />
      <AudioPlayer src={src} name="reply.wav" full />
    </>,
  );
  const [small, large] = screen.getAllByTestId('audio-player');
  await expect.poll(() => small?.querySelector('[data-testid="audio-length"]')?.textContent).toBe('0:02');
  await expect.poll(() => [...(small?.querySelectorAll('[data-testid="waveform"] > span') ?? [])].map((bar) => (bar as HTMLElement).style.height).at(-1)).toBe('100%');
  expect(small?.querySelector('[aria-label="Speed"]')).toBeNull();

  await userEvent.click(screen.getAllByRole('button', { name: 'Play' })[0] as HTMLElement);
  await expect.poll(() => (small?.querySelector('audio') as HTMLAudioElement).paused).toBe(false);
  await userEvent.click(screen.getByRole('button', { name: 'Speed' }));
  await userEvent.click(screen.getByRole('button', { name: 'Speed' }));
  expect(screen.getByRole('button', { name: 'Speed' }).textContent).toBe('2x');
  await userEvent.click(screen.getByRole('button', { name: 'Play' }));
  const second = large?.querySelector('audio') as HTMLAudioElement;
  await expect.poll(() => second.paused).toBe(false);
  expect(second.playbackRate).toBe(2);
  expect((small?.querySelector('audio') as HTMLAudioElement).paused).toBe(true);
  await userEvent.fill(screen.getByRole('slider', { name: 'Volume' }), '0.5');
  expect(second.volume).toBe(0.5);
  second.pause();
});
