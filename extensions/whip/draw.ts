import { handleLength, type Whip } from './whip.ts';

export type WhipColors = { edge: string; leather: string; plait: string; metal: string; shade: string };

const pieces = 4;
const butt = 30;
const thick = 8.5;
const thin = 1.5;
const outline = 2.4;
const shadeShift = { x: 7, y: 11 };

type Line = { x: number[]; y: number[]; sideX: number[]; sideY: number[]; wide: number[] };

const bend = (a: number, b: number, c: number, d: number, part: number): number => 0.5 * (2 * b + (c - a) * part + (2 * a - 5 * b + 4 * c - d) * part ** 2 + (3 * b - a - 3 * c + d) * part ** 3);

function thongOf({ x, y }: Whip): Line {
  const line: Line = { x: [], y: [], sideX: [], sideY: [], wide: [] };
  const last = x.length - 1;
  const at = (list: Float64Array, joint: number): number => list[Math.min(last, Math.max(0, joint))] as number;
  const count = (last - 1) * pieces;
  for (let step = 0; step <= count; step++) {
    const joint = 1 + Math.floor(step / pieces);
    const part = (step % pieces) / pieces;
    line.x.push(bend(at(x, joint - 1), at(x, joint), at(x, joint + 1), at(x, joint + 2), part));
    line.y.push(bend(at(y, joint - 1), at(y, joint), at(y, joint + 1), at(y, joint + 2), part));
    line.wide.push(thin + (thick - thin) * (1 - step / count) ** 1.15);
  }
  for (let step = 0; step <= count; step++) {
    const from = Math.max(0, step - 1);
    const to = Math.min(count, step + 1);
    const dx = (line.x[to] as number) - (line.x[from] as number);
    const dy = (line.y[to] as number) - (line.y[from] as number);
    const long = Math.hypot(dx, dy) || 1;
    line.sideX.push(-dy / long);
    line.sideY.push(dx / long);
  }
  return line;
}

function ribbon(context: CanvasRenderingContext2D, line: Line, more: number): void {
  context.beginPath();
  const edge = (step: number, side: number): void => {
    const half = (((line.wide[step] as number) + more) / 2) * side;
    context.lineTo((line.x[step] as number) + (line.sideX[step] as number) * half, (line.y[step] as number) + (line.sideY[step] as number) * half);
  };
  for (let step = 0; step < line.x.length; step++) edge(step, 1);
  for (let step = line.x.length - 1; step >= 0; step--) edge(step, -1);
  context.closePath();
}

function handleShape(context: CanvasRenderingContext2D, more: number): void {
  context.beginPath();
  context.roundRect(-butt - more, -5 - more, butt + handleLength + 2 * more, 10 + 2 * more, 4 + more);
  context.roundRect(-butt - 8 - more, -7 - more, 14 + 2 * more, 14 + 2 * more, 6 + more);
}

export function drawWhip(context: CanvasRenderingContext2D, whip: Whip, colors: WhipColors): void {
  const line = thongOf(whip);
  const [handX, endX] = whip.x as unknown as [number, number];
  const [handY, endY] = whip.y as unknown as [number, number];
  const turn = Math.atan2(endY - handY, endX - handX);
  const inHand = (draw: () => void): void => {
    context.save();
    context.translate(handX, handY);
    context.rotate(turn);
    draw();
    context.restore();
  };
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.save();
  context.translate(shadeShift.x, shadeShift.y);
  context.fillStyle = colors.shade;
  ribbon(context, line, 2);
  context.fill();
  inHand(() => {
    handleShape(context, 1);
    context.fill();
  });
  context.restore();
  context.fillStyle = colors.edge;
  ribbon(context, line, outline);
  context.fill();
  context.fillStyle = colors.leather;
  ribbon(context, line, 0);
  context.fill();
  context.strokeStyle = colors.plait;
  context.lineWidth = 1.1;
  context.beginPath();
  for (let step = 0; step < line.x.length - 1; step += 2) {
    const half = (line.wide[step] as number) / 2 - 0.4;
    if (half < 0.9) break;
    context.moveTo((line.x[step] as number) + (line.sideX[step] as number) * half, (line.y[step] as number) + (line.sideY[step] as number) * half);
    context.lineTo(line.x[step + 1] as number, line.y[step + 1] as number);
    context.lineTo((line.x[step] as number) - (line.sideX[step] as number) * half, (line.y[step] as number) - (line.sideY[step] as number) * half);
  }
  context.stroke();
  const end = line.x.length - 1;
  const from = end - 2 * pieces;
  context.strokeStyle = colors.metal;
  context.lineWidth = 1.3;
  context.beginPath();
  for (const spread of [-1, 0, 1]) {
    context.moveTo(line.x[from] as number, line.y[from] as number);
    context.quadraticCurveTo(line.x[end - pieces] as number, line.y[end - pieces] as number, (line.x[end] as number) + (line.sideX[end] as number) * spread * 4, (line.y[end] as number) + (line.sideY[end] as number) * spread * 4);
  }
  context.stroke();
  inHand(() => {
    context.fillStyle = colors.edge;
    handleShape(context, 1.3);
    context.fill();
    context.fillStyle = colors.leather;
    context.beginPath();
    context.roundRect(-butt, -5, butt + handleLength, 10, 3);
    context.roundRect(-butt - 8, -7, 14, 14, 6);
    context.fill();
    context.strokeStyle = colors.plait;
    context.lineWidth = 1.2;
    context.beginPath();
    for (let place = -butt + 9; place < handleLength - 10; place += 6) {
      context.moveTo(place, -4.2);
      context.lineTo(place + 6, 4.2);
      context.moveTo(place + 6, -4.2);
      context.lineTo(place, 4.2);
    }
    context.stroke();
    context.fillStyle = colors.metal;
    context.beginPath();
    context.roundRect(-butt + 5, -6.5, 3.5, 13, 1.5);
    context.roundRect(handleLength - 5, -6, 3.5, 12, 1.5);
    context.fill();
  });
}

export function whipColors(element: Element): WhipColors {
  const style = getComputedStyle(element);
  const color = (name: keyof WhipColors): string => style.getPropertyValue(`--whip-${name}`);
  return { edge: color('edge'), leather: color('leather'), plait: color('plait'), metal: color('metal'), shade: color('shade') };
}
