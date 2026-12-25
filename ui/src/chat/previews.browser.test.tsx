import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, onTestFinished, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import '../index.css';
import '../compact/phone.css';
import '../compact/chat.css';
import { keyMap } from '@harness/protocol/keys';
import { KeyMap } from '../keys.tsx';
import { AudioPlayer } from './AudioPlayer.tsx';
import { ChatContext, noChat } from './context.ts';
import { FileStrip } from './FileStrip.tsx';
import { PictureGroup } from './PictureGroup.tsx';
import { LargeViewHost, openImages } from './previews.tsx';
import { GroupedThumb } from './ThumbButton.tsx';
import { TurnFiles } from './TurnFiles.tsx';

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

test('on the phone, a tap in the middle of a picture in the Prompt box opens it, and only its corner takes it out', async () => {
  const before = { width: window.innerWidth, height: window.innerHeight };
  const real = window.matchMedia.bind(window);
  const media = vi.spyOn(window, 'matchMedia').mockImplementation((query) => (query === '(pointer: coarse)' ? ({ matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {} } as unknown as MediaQueryList) : real(query)));
  document.documentElement.dataset['phone'] = '';
  onTestFinished(async () => {
    media.mockRestore();
    delete document.documentElement.dataset['phone'];
    await page.viewport(before.width, before.height);
  });
  await page.viewport(360, 800);
  render(
    <div className="prompt-frame w-[360px]">
      <FileStrip files={[image('one.png')]} onRemove={() => {}} row />
    </div>,
  );
  const picture = screen.getByTestId('file-thumb').getBoundingClientRect();
  const under = (x: number, y: number) => document.elementFromPoint(picture.left + picture.width * x, picture.top + picture.height * y)?.closest('button')?.getAttribute('aria-label');
  expect(under(0.5, 0.5)).toBe('Open one.png');
  expect(under(0.5, 0.9)).toBe('Open one.png');
  expect(under(0.75, 0.25)).toBe('Take out one.png');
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

test('two fingers make the picture smaller only while they hold it: at their end it has the size of the screen again', async () => {
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <LargeViewHost />
    </KeyMap>,
  );
  const src = await largePicture(3000, 400);
  act(() => openImages([{ src, name: 'wide.png' }], 0));
  const zoom = screen.getByTestId('picture-zoom');
  const stage = screen.getByTestId('picture-stage');
  vi.spyOn(stage, 'setPointerCapture').mockImplementation(() => {});
  await expect.poll(() => zoom.textContent).toMatch(/%$/);
  await expect.poll(() => screen.getByRole('button', { name: 'Fit' }).getAttribute('aria-pressed')).toBe('true');
  const fit = zoom.textContent;
  const finger = (type: string, pointerId: number, x: number): boolean => fireEvent(stage, new PointerEvent(type, { pointerId, pointerType: 'touch', button: 0, clientX: x, clientY: 60, bubbles: true }));
  finger('pointerdown', 1, 40);
  finger('pointerdown', 2, 240);
  finger('pointermove', 1, 90);
  finger('pointermove', 1, 100);
  finger('pointermove', 2, 150);
  expect(parseInt(zoom.textContent ?? '', 10)).toBeLessThan(parseInt(fit ?? '', 10));
  finger('pointerup', 1, 100);
  finger('pointerup', 2, 150);
  expect(zoom.textContent).toBe(fit);
  await userEvent.keyboard('{Escape}');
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

test('a picture that does not load keeps the box that it had while it loaded, so the text under it stays', async () => {
  const file = { path: 'C:/work/demo/gone.png', name: 'gone.png', size: 10, image: true, exists: true, caption: null, mtime: null, width: 300, height: 700 };
  render(
    <ChatContext.Provider value={{ ...noChat, sessionId: 's1' }}>
      <TurnFiles files={[file]} />
      <p>The text under it</p>
    </ChatContext.Provider>,
  );
  const top = (): number => screen.getByText('The text under it').getBoundingClientRect().top;
  const before = top();
  expect(before).toBeGreaterThan(300);
  await screen.findByTestId('image-broken');
  expect(top()).toBe(before);
});

test('a picture in a scroll box loads before it comes into view', async () => {
  const src = await largePicture(320, 200);
  render(
    <div style={{ height: 300, overflowY: 'auto' }}>
      <div style={{ height: 700 }} />
      <GroupedThumb src={src} name="next.png" height={56} />
      <div style={{ height: 2000 }} />
      <GroupedThumb src={`${src}#far`} name="far.png" height={56} />
    </div>,
  );
  await expect.poll(() => screen.getByRole('img', { name: 'next.png' }).hasAttribute('data-drawn')).toBe(true);
  expect(screen.getByRole('img', { name: 'far.png' }).hasAttribute('data-drawn')).toBe(false);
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
