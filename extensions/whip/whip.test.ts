import { expect, test } from 'vitest';
import { createWhip, type Spot } from './whip.ts';

const room = { width: 2200, height: 1300 };
const hand = { x: 900, y: 500 };

const smooth = (part: number): number => (part <= 0 ? 0 : part >= 1 ? 1 : 10 * part ** 3 - 15 * part ** 4 + 6 * part ** 5);

const aimed = (x: number, y: number, ms: number) => (time: number): Spot => ({ x: hand.x + x * smooth(time / ms), y: hand.y + y * smooth(time / ms) });

const flick = (x: number, y: number, ms: number) => (time: number): Spot => {
  const part = time < ms ? smooth(time / ms) : 1 - 0.8 * smooth((time - ms) / ms);
  return { x: hand.x + x * part, y: hand.y + y * part };
};

function cracksOf(path: (time: number) => Spot, ms: number, hz: number, lash?: 1 | -1): number {
  const whip = createWhip(hand);
  const frame = 1000 / hz;
  for (let time = 0; time < 1500; time += frame) expect(whip.step(hand, frame, room)).toBeNull();
  if (lash !== undefined) whip.lash(lash);
  let cracks = 0;
  for (let time = 0; time < ms; time += frame) if (whip.step(path(time), frame, room) !== null) cracks++;
  return cracks;
}

test.each([30, 60, 144])('at %i frames per second, a flick of the mouse cracks the whip one time, and a move to a button does not crack it', (hz) => {
  for (const [x, y, ms] of [[300, 0, 130], [400, 60, 130], [-350, -80, 120], [0, 300, 130], [600, 0, 180]] as const) expect(cracksOf(flick(x, y, ms), 1500, hz), `flick ${x},${y}`).toBe(1);
  for (const [x, y, ms] of [[300, 0, 350], [600, 100, 450], [1200, 0, 600], [-700, 300, 350], [0, 600, 450]] as const) expect(cracksOf(aimed(x, y, ms), 1500, hz), `move ${x},${y}`).toBe(0);
});

test.each([1, -1] as const)('a click cracks the whip one time, to the side %i', (side) => {
  expect(cracksOf(() => hand, 1500, 60, side)).toBe(1);
});

test('a mouse that shakes without a stop cracks the whip at most two or three times each second', () => {
  const cracks = cracksOf((time) => ({ x: hand.x + Math.sin(time / 40) * 300, y: hand.y }), 4000, 60);
  expect(cracks).toBeGreaterThan(3);
  expect(cracks).toBeLessThanOrEqual(10);
});
