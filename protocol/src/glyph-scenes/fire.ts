import { inkOf, noise, type Grid, type Scene } from './grid.ts';

type Ember = { x: number; y: number; vx: number; vy: number; life: number };

const STEP = 1 / 30;

export function fire(grid: Grid): Scene {
  const { cols, rows, data, cell, scale } = grid;
  const heat = new Float32Array(cols * rows);
  const embers: Ember[] = [];
  const tall = Math.max(6, rows * 0.32);
  let flare = 0;
  let clock = 0;
  let spare = 0;
  const burn = (x: number, y: number, amount: number): void => {
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    if (cx < 0 || cy < 0 || cx >= cols || cy >= rows) return;
    const i = cy * cols + cx;
    heat[i] = Math.max(heat[i] ?? 0, amount);
  };
  const simulate = (): void => {
    clock += STEP;
    const base = (rows - 1) * cols;
    for (let x = 0; x < cols; x++) heat[base + x] = Math.min(1, Math.max(0, 0.2 + 1.1 * noise(x * 0.09, clock * 1.3) - 0.25 * noise(x * 0.5, clock * 4)) + flare * 0.4);
    const decay = (1.15 / tall) * (1 - flare * 0.45);
    for (let y = 0; y < rows - 1; y++)
      for (let x = 0; x < cols; x++) {
        const from = Math.min(cols - 1, Math.max(0, x + Math.floor(Math.random() * 3) - 1));
        const below = heat[(y + 1) * cols + from] ?? 0;
        heat[y * cols + x] = Math.max(0, below - Math.random() * decay * 2);
      }
    for (let i = embers.length - 1; i >= 0; i--) {
      const ember = embers[i];
      if (ember === undefined) continue;
      ember.vy -= 9 * STEP;
      ember.vx *= 0.97;
      ember.x += ember.vx * STEP;
      ember.y += ember.vy * STEP;
      ember.life -= STEP * 0.55;
      if (ember.life <= 0 || ember.y < 0) embers.splice(i, 1);
      else burn(ember.x, ember.y, Math.min(1, ember.life * 1.2));
    }
    flare = Math.max(0, flare - STEP * 0.8);
  };
  for (let i = 0; i < rows * 2; i++) simulate();
  return {
    fps: 24,
    gray: 0.32,
    step(_time, dt) {
      spare += dt;
      while (spare >= STEP) {
        spare -= STEP;
        simulate();
      }
      for (let i = 0; i < heat.length; i++) {
        const h = heat[i] ?? 0;
        const at = i * 4;
        data[at] = Math.min(1, h * 1.8) * 200;
        data[at + 1] = Math.max(0, (h - 0.38) / 0.62) * 255;
        data[at + 2] = h > 0.2 ? 60 : 0;
        data[at + 3] = h > 0.05 ? inkOf(grid, Math.min(0.92, h ** 1.2)) : 0;
      }
    },
    press(x, y) {
      flare = 1;
      const count = Math.round(26 + 14 * scale);
      for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = (60 + Math.random() * 260) * scale;
        embers.push({ x, y, vx: (Math.cos(angle) * speed) / cell[0], vy: (Math.sin(angle) * speed * 0.7 - 120 * scale) / cell[1], life: 0.7 + Math.random() * 0.6 });
      }
      for (let dy = -2; dy <= 2; dy++) for (let dx = -4; dx <= 4; dx++) if (dx * dx + dy * dy * 4 <= 18) burn(x + dx, y + dy, 1);
    },
    busy() {
      return embers.length > 0 || flare > 0.05;
    },
  };
}
