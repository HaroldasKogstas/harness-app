import { frameOf, msPerPx, tallScale } from './draw.ts';

const timeSteps = [1000, 2000, 5000, 10_000, 30_000];
const columnPx = 48;

export function drawGrid(canvas: HTMLCanvasElement): void {
  const ratio = window.devicePixelRatio || 1;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (width === 0 || height === 0) return;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const context = canvas.getContext('2d');
  if (context === null) return;
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  const { pad, base } = frameOf(height);
  const rows = height >= tallScale ? 4 : 2;
  context.lineWidth = 1;
  context.strokeStyle = getComputedStyle(canvas).getPropertyValue('--line').trim();
  context.beginPath();
  for (let row = 0; row <= rows; row++) {
    const y = Math.round(base - ((base - pad) * row) / rows) + 0.5;
    context.moveTo(0, y);
    context.lineTo(width, y);
  }
  const every = (timeSteps.find((step) => step / msPerPx >= columnPx) ?? 30_000) / msPerPx;
  for (let x = width - every; x > 1; x -= every) {
    context.moveTo(Math.round(x) + 0.5, pad);
    context.lineTo(Math.round(x) + 0.5, height);
  }
  context.stroke();
}
