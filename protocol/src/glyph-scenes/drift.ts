import { inkOf, noise, type Grid, type Scene } from './grid.ts';

type Mote = { x: number; y: number; vx: number; vy: number; hot: number };

export function drift(grid: Grid): Scene {
  const { cols, rows, data, cell, scale } = grid;
  const trail = new Float32Array(cols * rows);
  const glow = new Float32Array(cols * rows);
  const motes: Mote[] = Array.from({ length: Math.round((cols * rows) / 60) }, () => ({ x: Math.random() * cols, y: Math.random() * rows, vx: 0, vy: 0, hot: 0 }));
  let pointer: [number, number] | null = null;
  let moved = -10;
  let blast = -10;
  const unit = 210 * scale;
  const potential = (x: number, y: number, t: number): number => noise(x / unit + t * 0.05, y / unit - t * 0.03) + 0.5 * noise(x / (unit * 0.45) - t * 0.04, y / (unit * 0.45) + 9.1);
  const flow = (px: number, py: number, t: number): [number, number] => {
    const h = unit * 0.05;
    const dx = (potential(px + h, py, t) - potential(px - h, py, t)) / (2 * h);
    const dy = (potential(px, py + h, t) - potential(px, py - h, t)) / (2 * h);
    return [dy * unit * 320, -dx * unit * 320];
  };
  return {
    fps: 30,
    gray: 0.36,
    step(time, dt) {
      const fade = Math.exp(-dt * 0.55);
      const cool = Math.exp(-dt * 1.6);
      for (let i = 0; i < trail.length; i++) {
        trail[i] = (trail[i] ?? 0) * fade;
        glow[i] = (glow[i] ?? 0) * cool;
      }
      const reach = 130 * scale;
      for (const mote of motes) {
        const px = mote.x * cell[0];
        const py = mote.y * cell[1];
        const [fx, fy] = flow(px, py, time);
        let ax = 0;
        let ay = 0;
        if (pointer !== null && time - moved < 4) {
          const dx = px - pointer[0] * cell[0];
          const dy = py - pointer[1] * cell[1];
          const d = Math.hypot(dx, dy);
          if (d < reach && d > 1) {
            const push = (1 - d / reach) ** 2 * 1400 * scale;
            ax += (dx / d) * push * 0.5 - (dy / d) * push;
            ay += (dy / d) * push * 0.5 + (dx / d) * push;
          }
        }
        mote.vx = (mote.vx + ax * dt) * Math.exp(-dt * 1.8);
        mote.vy = (mote.vy + ay * dt) * Math.exp(-dt * 1.8);
        mote.x += ((fx + mote.vx) * dt) / cell[0];
        mote.y += ((fy + mote.vy) * dt) / cell[1];
        mote.hot = Math.max(0, mote.hot - dt * 0.5);
        if (mote.x < 0 || mote.x >= cols || mote.y < 0 || mote.y >= rows) {
          mote.x = Math.random() * cols;
          mote.y = Math.random() * rows;
          mote.vx = 0;
          mote.vy = 0;
          mote.hot = 0;
          continue;
        }
        const i = Math.floor(mote.y) * cols + Math.floor(mote.x);
        trail[i] = 1;
        glow[i] = Math.max(glow[i] ?? 0, mote.hot);
      }
      for (let i = 0; i < trail.length; i++) {
        const level = Math.min(1, trail[i] ?? 0);
        const at = i * 4;
        data[at] = level * 210;
        data[at + 1] = Math.min(1, glow[i] ?? 0) * 255;
        data[at + 2] = 0;
        data[at + 3] = level > 0.06 ? inkOf(grid, level ** 1.6) : 0;
      }
    },
    press(x, y, time) {
      blast = time;
      const reach = 260 * scale;
      for (const mote of motes) {
        const dx = (mote.x - x) * cell[0];
        const dy = (mote.y - y) * cell[1];
        const d = Math.hypot(dx, dy);
        if (d > reach || d < 0.5) continue;
        const kick = (1 - d / reach) * 900 * scale;
        mote.vx += (dx / d) * kick;
        mote.vy += (dy / d) * kick;
        mote.hot = Math.max(mote.hot, 1 - d / reach);
      }
    },
    point(x, y, time) {
      pointer = Number.isNaN(x) ? null : [x, y];
      moved = time;
    },
    busy(time) {
      return time - blast < 2 || (pointer !== null && time - moved < 0.6);
    },
  };
}
