import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import '../index.css';
import { keyMap } from '@harness/protocol/keys';
import { KeyMap } from '../keys.tsx';
import { AudioPlayer } from './AudioPlayer.tsx';
import { FileStrip } from './FileStrip.tsx';
import { PictureGroup } from './PictureGroup.tsx';
import { LargeViewHost, openImages } from './previews.tsx';
import { GroupedThumb } from './ThumbButton.tsx';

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
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <FileStrip files={[image('one.png'), image('two.png')]} />
      <LargeViewHost />
    </KeyMap>,
  );

  await userEvent.click(screen.getByRole('button', { name: 'Open two.png' }));
  const view = screen.getByRole('dialog', { name: 'Large view' });
  const place = (): string => `${within(view).getByTestId('picture-name').textContent} ${within(view).getByTestId('picture-place').textContent}`;
  expect(place()).toBe('two.png 2 of 2');
  expect(view.querySelector('img:not([aria-hidden])')?.getAttribute('src')).toBe(`/attachment?path=${encodeURIComponent(image('two.png').path)}`);
  await userEvent.click(screen.getByRole('button', { name: 'Next image' }));
  expect(place()).toBe('one.png 1 of 2');
  await userEvent.keyboard('{ArrowLeft}');
  expect(place()).toBe('two.png 2 of 2');
  await userEvent.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).toBeNull();
});

async function largePicture(width: number, height: number): Promise<string> {
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext('2d')?.fillRect(0, 0, width, height);
  return URL.createObjectURL(await canvas.convertToBlob({ type: 'image/png' }));
}

test('the bar of the large view stays at its place for each picture and each zoom, a drag never closes the view, and a click next to the picture closes it', async () => {
  const images = [
    { src: await largePicture(3000, 400), name: 'wide.png' },
    { src: await largePicture(60, 90), name: 'a small picture.png' },
  ];
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <LargeViewHost />
    </KeyMap>,
  );
  act(() => openImages(images, 0));
  const view = screen.getByRole('dialog', { name: 'Large view' });
  const next = within(view).getByRole('button', { name: 'Next image' });
  const zoom = within(view).getByTestId('picture-zoom');
  await expect.poll(() => zoom.textContent).toMatch(/%$/);
  const at = next.getBoundingClientRect();
  const same = (): void => expect([next.getBoundingClientRect().x, next.getBoundingClientRect().y]).toEqual([at.x, at.y]);
  const stage = within(view).getByTestId('picture-stage');
  await userEvent.click(within(view).getByRole('button', { name: '100%' }));
  expect(zoom.textContent).toBe('100%');
  same();
  const press = (type: string, x: number, y: number): boolean => fireEvent(stage, new PointerEvent(type, { pointerId: 1, button: 0, clientX: x, clientY: y, bubbles: true }));
  vi.spyOn(stage, 'setPointerCapture').mockImplementation(() => {});
  press('pointerdown', 10, 10);
  press('pointermove', 60, 30);
  press('pointerup', 60, 30);
  fireEvent.click(stage, { detail: 1 });
  expect(screen.queryByRole('dialog', { name: 'Large view' })).not.toBeNull();
  await userEvent.click(next);
  await expect.poll(() => within(view).getByTestId('picture-name').textContent).toBe('a small picture.png');
  same();
  await userEvent.click(within(view).getByRole('button', { name: 'Previous image' }));
  expect(within(view).getByRole('button', { name: 'Fit' }).getAttribute('aria-pressed')).toBe('true');
  await userEvent.click(stage, { position: { x: 4, y: 4 } });
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('a click on one of the pictures of a part opens all of them in the order of the page, and a picture that shows two times counts one time', async () => {
  const src = await largePicture(300, 200);
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <PictureGroup>
        <FileStrip files={[image('first.png')]} />
        <GroupedThumb src={src} name="second.png" height={56} path="C:/work/demo/second.png" />
        <GroupedThumb src={`${src}#again`} name="second again.png" height={56} path="c:\work\demo\SECOND.png" />
        <GroupedThumb src={`${src}#last`} name="last.png" height={56} />
      </PictureGroup>
      <GroupedThumb src={`${src}#alone`} name="alone.png" height={56} />
      <LargeViewHost />
    </KeyMap>,
  );
  await userEvent.click(screen.getByRole('button', { name: 'Open last.png' }));
  const view = screen.getByRole('dialog', { name: 'Large view' });
  const name = (): string | null => within(view).getByTestId('picture-name').textContent;
  expect([name(), within(view).getByTestId('picture-place').textContent]).toEqual(['last.png', '3 of 3']);
  await userEvent.keyboard('{ArrowRight}');
  expect(name()).toBe('first.png');
  await userEvent.keyboard('{ArrowRight}');
  expect(name()).toBe('second.png');
  await userEvent.keyboard('{Escape}');
  await userEvent.click(screen.getByRole('button', { name: 'Open alone.png' }));
  expect(screen.queryByTestId('picture-place')).toBeNull();
  await userEvent.keyboard('{Escape}');
});

test('a thumbnail draws its own pixels: the canvas has the size of its box on the screen', async () => {
  render(<GroupedThumb src={await largePicture(3200, 1200)} name="wide.png" height={56} />);
  const canvas = screen.getByRole('img', { name: 'wide.png' }) as HTMLCanvasElement;
  await expect.poll(() => canvas.width).toBe(Math.round(Math.round(54 * window.devicePixelRatio) * (16 / 9)));
  expect(canvas.height).toBe(Math.round(54 * window.devicePixelRatio));
  expect(canvas.clientWidth * window.devicePixelRatio).toBeCloseTo(canvas.width, 0);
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
