import { afterEach, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { directGl, type GlSurface } from '@harness/protocol/gl-calls';
import { agentsSheet, startWater, waterLooks, type GlyphLook } from '@harness/protocol/glyph-water';
import agents from './assets/agents.webp';
import { openGl } from './glCanvas.ts';

const looks: GlyphLook[] = [...waterLooks, 'video'];
const random = Math.random;
const ends: Array<() => void> = [];

afterEach(() => {
  Math.random = random;
  for (const end of ends.splice(0)) end();
});

function start(look: GlyphLook, open: (canvas: HTMLCanvasElement) => GlSurface | null): HTMLCanvasElement {
  const host = document.createElement('div');
  host.style.cssText = 'position: relative; width: 420px; height: 260px; --acc: #ff6633; --bg: #101010';
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position: absolute; inset: 0; width: 100%; height: 100%';
  host.append(canvas);
  document.body.replaceChildren(host);
  let seed = 7;
  Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  ends.push(startWater(canvas, { still: true, look, open, ...(look === 'video' ? { video: { src: agents, ...agentsSheet } } : {}) }));
  return canvas;
}

async function picture(canvas: HTMLCanvasElement): Promise<{ colors: number; url: string }> {
  const url = `data:image/png;base64,${await page.screenshot({ element: canvas, base64: true, save: false })}`;
  const image = new Image();
  image.src = url;
  await image.decode();
  const pen = new OffscreenCanvas(image.width, image.height).getContext('2d');
  pen?.drawImage(image, 0, 0);
  return { colors: new Set(new Uint32Array(pen?.getImageData(0, 0, image.width, image.height).data.buffer ?? new ArrayBuffer(0))).size, url };
}

test.each(looks)('the worker draws the same picture as the page itself: %s', async (look) => {
  const direct = start(look, directGl);
  await expect.poll(async () => (await picture(direct)).colors).toBeGreaterThan(8);
  const { url } = await picture(direct);
  const moved = start(look, openGl);
  await expect.poll(async () => (await picture(moved)).url === url).toBe(true);
});
