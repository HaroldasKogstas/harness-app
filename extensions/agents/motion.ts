import type { Edge, Placed } from './layout.ts';

type Point = { x: number; y: number };
export type MotionColors = Record<'acc' | 'line2' | 'live' | 'text', string>;

const travelSpeed = 140;
const travelLimits = { min: 1.2, max: 3 };
const trailSpacing = 2.4;
const dashSeconds = 0.9;
const blinkPeak = 0.03;
const blinkRise = 0.05;
const blinkEnd = 0.4;
const trail = [
  { r: 3, opacity: 1 },
  { r: 2.6, opacity: 0.5 },
  { r: 2.3, opacity: 0.36 },
  { r: 2, opacity: 0.25 },
  { r: 1.7, opacity: 0.16 },
  { r: 1.4, opacity: 0.09 },
  { r: 1.1, opacity: 0.04 },
];

const tau = Math.PI * 2;
const part = (value: number): number => value - Math.floor(value);

export function readMotionColors(element: Element): MotionColors {
  const style = getComputedStyle(element);
  const get = (name: string): string => style.getPropertyValue(`--${name}`).trim();
  return { acc: get('acc'), line2: get('line2'), live: get('live'), text: get('text') };
}

const cornersOf = ({ from, to, bend }: Edge): Point[] =>
  [from, { x: from.x, y: bend }, { x: to.x, y: bend }, to].filter((point, index, all) => index === 0 || point.x !== all[index - 1]!.x || point.y !== all[index - 1]!.y);

export function pointAlong(corners: readonly Point[], length: number): Point {
  let left = length;
  for (let index = 1; index < corners.length; index++) {
    const a = corners[index - 1]!;
    const b = corners[index]!;
    const span = Math.hypot(b.x - a.x, b.y - a.y);
    if (left <= span) return { x: a.x + ((b.x - a.x) * left) / span, y: a.y + ((b.y - a.y) * left) / span };
    left -= span;
  }
  return corners.at(-1)!;
}

function ease(x1: number, y1: number, x2: number, y2: number, x: number): number {
  const curve = (a: number, b: number, t: number): number => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
  let low = 0;
  let high = 1;
  for (let step = 0; step < 20; step++) {
    const middle = (low + high) / 2;
    if (curve(x1, x2, middle) < x) low = middle;
    else high = middle;
  }
  return curve(y1, y2, low);
}

function blinkAt(at: number): number {
  if (at < blinkRise) return blinkPeak * ease(0.3, 0, 0.6, 1, at / blinkRise);
  return at < blinkEnd ? blinkPeak * (1 - ease(0.2, 0, 0.3, 1, (at - blinkRise) / (blinkEnd - blinkRise))) : 0;
}

export function drawEdges(ctx: CanvasRenderingContext2D, colors: MotionColors, edges: readonly Edge[], seconds: number): void {
  for (const edge of edges) {
    const color = edge.live ? colors.acc : colors.line2;
    ctx.beginPath();
    for (const { x, y } of cornersOf(edge)) ctx.lineTo(x, y);
    ctx.strokeStyle = color;
    ctx.lineWidth = edge.live ? 1.4 : 1.2;
    ctx.globalAlpha = edge.live ? 0.8 : 1;
    ctx.setLineDash(edge.live ? [5, 4] : []);
    ctx.lineDashOffset = 18 * (1 - part(seconds / dashSeconds));
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(edge.to.x, edge.to.y, 2.5, 0, tau);
    ctx.fillStyle = color;
    ctx.fill();
  }
}

export function drawTravel(ctx: CanvasRenderingContext2D, colors: MotionColors, edges: readonly Edge[], boxes: readonly Placed[], seconds: number): void {
  for (const edge of edges) {
    if (!edge.live) continue;
    const lap = Math.min(travelLimits.max, Math.max(travelLimits.min, edge.length / travelSpeed));
    const at = seconds / lap;
    const corners = cornersOf(edge);
    ctx.fillStyle = colors.live;
    trail.forEach((ghost, index) => {
      const { x, y } = pointAlong(corners, part(at - (index * trailSpacing) / Math.max(1, edge.length)) * edge.length);
      ctx.globalAlpha = ghost.opacity;
      ctx.beginPath();
      ctx.arc(x, y, ghost.r, 0, tau);
      ctx.fill();
    });
    const target = boxes.find((box) => box.agent.id === edge.target);
    const blink = blinkAt(part(at));
    if (target === undefined || blink === 0) continue;
    ctx.globalAlpha = blink;
    ctx.fillStyle = colors.text;
    ctx.beginPath();
    ctx.roundRect(target.x, target.y, target.width, target.height, 6);
    ctx.fill();
  }
}
