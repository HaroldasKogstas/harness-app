import { inkOf, type Grid, type Scene } from './grid.ts';

const STEP = 1 / 120;
const SPEED = 0.45;
const DAMP = 0.9965;

export function ripples(grid: Grid): Scene {
  const { cols, rows, data, cell, scale } = grid;
  const size = cols * rows;
  let before = new Float32Array(size);
  let now = new Float32Array(size);
  const ky = (cell[0] / cell[1]) ** 2;
  let spare = 0;
  let big = -10;
  const drop = (x: number, y: number, radius: number, amount: number): void => {
    const reachX = Math.ceil((radius * 2.5) / cell[0]);
    const reachY = Math.ceil((radius * 2.5) / cell[1]);
    for (let cy = Math.max(1, Math.floor(y) - reachY); cy <= Math.min(rows - 2, Math.floor(y) + reachY); cy++)
      for (let cx = Math.max(1, Math.floor(x) - reachX); cx <= Math.min(cols - 2, Math.floor(x) + reachX); cx++) {
        const d2 = ((cx - x) * cell[0]) ** 2 + ((cy - y) * cell[1]) ** 2;
        const bump = amount * Math.exp(-d2 / (radius * radius));
        now[cy * cols + cx] = (now[cy * cols + cx] ?? 0) + bump;
        before[cy * cols + cx] = (before[cy * cols + cx] ?? 0) + bump;
      }
  };
  const simulate = (): void => {
    for (let y = 1; y < rows - 1; y++) {
      const row = y * cols;
      for (let x = 1; x < cols - 1; x++) {
        const i = row + x;
        const h = now[i] ?? 0;
        const lap = (now[i - 1] ?? 0) + (now[i + 1] ?? 0) - 2 * h + ky * ((now[i - cols] ?? 0) + (now[i + cols] ?? 0) - 2 * h);
        before[i] = (2 * h - (before[i] ?? 0) + SPEED * lap) * DAMP;
      }
    }
    const swap = before;
    before = now;
    now = swap;
  };
  for (let i = 0; i < 6; i++) drop(Math.random() * cols, Math.random() * rows, 14 * scale, 0.5);
  for (let i = 0; i < 90; i++) simulate();
  return {
    fps: 30,
    gray: 0.4,
    step(time, dt) {
      spare += dt;
      while (spare >= STEP) {
        spare -= STEP;
        if (Math.random() < STEP * 2.4) drop(Math.random() * cols, Math.random() * rows, (9 + Math.random() * 10) * scale, 0.5 + Math.random() * 0.5);
        simulate();
      }
      for (let i = 0; i < size; i++) {
        const h = now[i] ?? 0;
        const slope = (now[i + 1] ?? h) - (now[i - 1] ?? h);
        const level = Math.min(1, Math.abs(h) * 2.2 + Math.abs(slope) * 2.6);
        const at = i * 4;
        data[at] = level * 255;
        data[at + 1] = Math.max(0, h * 1.8 - 0.3) * 255;
        data[at + 2] = 0;
        data[at + 3] = level > 0.08 ? inkOf(grid, level) : 0;
      }
    },
    press(x, y, time) {
      drop(x, y, 22 * scale, 2.4);
      big = time;
    },
    busy(time) {
      return time - big < 3.5;
    },
  };
}
