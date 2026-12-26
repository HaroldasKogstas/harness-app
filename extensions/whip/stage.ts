import { drawSoon } from '@harness/extension-api';
import { drawWhip, whipColors } from './draw.ts';
import { createWhip, type Spot } from './whip.ts';

const firstMs = 16;

export type Stage = { enter(to: Spot): void; leave(): void; move(to: Spot): void; lash(side: 1 | -1): void; stop(): void };

export function createStage(canvas: HTMLCanvasElement, start: Spot, onCrack: (place: Spot) => void): Stage {
  const context = canvas.getContext('2d') as CanvasRenderingContext2D;
  const colors = whipColors(canvas);
  const whip = createWhip(start);
  let hand = start;
  let inside = true;
  let last: number | null = null;
  let cancel: (() => void) | null = null;

  function draw(time: number): void {
    cancel = null;
    if (time === last) return wake();
    const room = { width: window.innerWidth, height: window.innerHeight };
    const place = whip.step(hand, last === null ? firstMs : time - last, room);
    last = time;
    const ratio = window.devicePixelRatio;
    const width = Math.round(room.width * ratio);
    const height = Math.round(room.height * ratio);
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, room.width, room.height);
    drawWhip(context, whip, colors);
    if (whip.still) last = null;
    else wake();
    if (place !== null && inside) onCrack(place);
  }

  function wake(): void {
    cancel ??= drawSoon(draw);
  }

  window.addEventListener('resize', wake);
  wake();
  return {
    enter(to) {
      inside = true;
      whip.carry(to);
      hand = to;
      wake();
    },
    leave() {
      inside = false;
    },
    move(to) {
      hand = to;
      wake();
    },
    lash(side) {
      whip.lash(side);
      wake();
    },
    stop() {
      window.removeEventListener('resize', wake);
      cancel?.();
    },
  };
}
