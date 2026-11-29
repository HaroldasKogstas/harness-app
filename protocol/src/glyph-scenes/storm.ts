import { line, put, slant, type Grid, type Scene } from './grid.ts';

type Drop = { x: number; y: number; speed: number };
type Bolt = { points: Array<[number, number, number]>; at: number };

const BOLT_LIFE = 0.9;

function zigzag(x0: number, y0: number, x1: number, y1: number, rough: number, depth: number, out: Array<[number, number, number]>, power: number): void {
  if (depth === 0) {
    out.push([x1, y1, power]);
    return;
  }
  const mx = (x0 + x1) / 2 + (Math.random() - 0.5) * rough;
  const my = (y0 + y1) / 2 + (Math.random() - 0.5) * rough * 0.25;
  zigzag(x0, y0, mx, my, rough / 1.9, depth - 1, out, power);
  zigzag(mx, my, x1, y1, rough / 1.9, depth - 1, out, power);
}

export function storm(grid: Grid): Scene {
  const { cols, rows, data, cell, scale } = grid;
  const drops: Drop[] = Array.from({ length: Math.round((cols * rows) / 55) }, () => ({ x: Math.random() * cols * 1.3, y: Math.random() * rows, speed: 0.6 + Math.random() * 0.4 }));
  const splash = grid.glyph('/');
  const dot = grid.glyph('.');
  let bolts: Bolt[] = [];
  let nextStrike = 3 + Math.random() * 5;
  const strike = (x: number, y: number, time: number): void => {
    const points: Array<[number, number, number]> = [];
    const top = x + (Math.random() - 0.5) * cols * 0.25;
    points.push([top, 0, 1]);
    zigzag(top, 0, x, y, Math.max(8, Math.abs(y) * 0.9), 6, points, 1);
    const trunk = points.length;
    for (let b = 0; b < 3; b++) {
      const from = points[Math.floor(trunk * (0.25 + Math.random() * 0.5))];
      if (from === undefined) continue;
      const length = (8 + Math.random() * 14) * scale;
      const side = Math.random() < 0.5 ? -1 : 1;
      points.push([Number.NaN, Number.NaN, 0], [from[0], from[1], 0.55]);
      zigzag(from[0], from[1], from[0] + side * length * 1.6, from[1] + length * 0.7, length * 0.7, 4, points, 0.55);
    }
    bolts.push({ points, at: time });
  };
  return {
    fps: 30,
    gray: 0.42,
    step(time, dt) {
      data.fill(0);
      bolts = bolts.filter((bolt) => time - bolt.at < BOLT_LIFE);
      if (time > nextStrike) {
        strike(Math.random() * cols, rows * (0.45 + Math.random() * 0.5), time);
        nextStrike = time + 7 + Math.random() * 9;
      }
      const flash = bolts.reduce((most, bolt) => {
        const age = time - bolt.at;
        return Math.max(most, age < 0.07 || (age > 0.13 && age < 0.2) ? 1 : Math.max(0, 1 - age / BOLT_LIFE) * 0.45);
      }, 0);
      const fall = 520 * scale;
      for (const drop of drops) {
        drop.y += (fall * drop.speed * dt) / cell[1];
        drop.x -= (fall * 0.32 * drop.speed * dt) / cell[0];
        if (drop.y >= rows) {
          put(grid, drop.x, rows - 1, 0.35, 0, dot);
          drop.y -= rows + Math.random() * 4;
          drop.x = Math.random() * cols * 1.3;
        }
        if (drop.x < 0) drop.x += cols * 1.3;
        const gray = (0.22 + drop.speed * 0.35) * (1 + flash * 1.4);
        put(grid, drop.x, drop.y, gray, flash * 0.25, splash);
        put(grid, drop.x + 0.5, drop.y - 1, gray * 0.45, 0, splash);
      }
      for (const bolt of bolts) {
        const age = time - bolt.at;
        const strobe = age < 0.07 ? 1 : age < 0.13 ? 0.3 : age < 0.2 ? 1 : Math.max(0, 1 - (age - 0.2) / (BOLT_LIFE - 0.2));
        for (let i = 1; i < bolt.points.length; i++) {
          const [x0, y0] = bolt.points[i - 1] ?? [0, 0];
          const [x1, y1, power] = bolt.points[i] ?? [0, 0, 0];
          if (Number.isNaN(x0) || Number.isNaN(x1)) continue;
          const pick = grid.glyph(slant((x1 - x0) * cell[0], (y1 - y0) * cell[1]));
          line(x0, y0, x1, y1, (x, y) => {
            put(grid, x, y, strobe * power, strobe * power, pick);
            if (power === 1) put(grid, x + 1, y, strobe * 0.3, strobe * 0.35, pick);
          });
        }
      }
    },
    press(x, y, time) {
      strike(x, y, time);
    },
    busy(time) {
      return bolts.some((bolt) => time - bolt.at < BOLT_LIFE);
    },
  };
}
