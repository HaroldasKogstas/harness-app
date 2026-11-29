import { hash, slant, type Grid, type Scene } from './grid.ts';

type Pole = { x: number; y: number; charge: number; born: number };

const POLE_LIFE = 7;

export function magnet(grid: Grid): Scene {
  const { cols, rows, data, cell, scale } = grid;
  const width = cols * cell[0];
  const height = rows * cell[1];
  const picks = { '-': grid.glyph('-'), '\\': grid.glyph('\\'), '|': grid.glyph('|'), '/': grid.glyph('/') };
  let dropped: Pole[] = [];
  let pointer: [number, number] | null = null;
  let moved = -10;
  let sign = 1;
  return {
    fps: 15,
    gray: 0.32,
    step(time) {
      dropped = dropped.filter((pole) => time - pole.born < POLE_LIFE);
      const poles: Pole[] = [
        { x: width * (0.5 + 0.32 * Math.sin(time * 0.071)), y: height * (0.5 + 0.3 * Math.sin(time * 0.053 + 1.3)), charge: 1, born: -99 },
        { x: width * (0.5 + 0.32 * Math.sin(time * 0.067 + 2.6)), y: height * (0.5 + 0.3 * Math.cos(time * 0.049)), charge: -1, born: -99 },
        { x: width * (0.5 + 0.4 * Math.cos(time * 0.031 + 4)), y: height * (0.5 + 0.35 * Math.sin(time * 0.043 + 0.4)), charge: 0.6, born: -99 },
        ...dropped.map((pole) => ({ ...pole, charge: pole.charge * Math.min(1, (time - pole.born) * 4) * (1 - Math.max(0, (time - pole.born - POLE_LIFE + 1.5) / 1.5)) })),
      ];
      if (pointer !== null) poles.push({ x: pointer[0] * cell[0], y: pointer[1] * cell[1], charge: 1.4, born: -99 });
      const glowReach = 160 * scale;
      for (let y = 0; y < rows; y++)
        for (let x = 0; x < cols; x++) {
          const px = (x + 0.5) * cell[0];
          const py = (y + 0.5) * cell[1];
          let ex = 0;
          let ey = 0;
          let glow = 0;
          for (const pole of poles) {
            const dx = px - pole.x;
            const dy = py - pole.y;
            const d2 = dx * dx + dy * dy + 40;
            ex += (pole.charge * dx) / d2;
            ey += (pole.charge * dy) / d2;
            if (pole.born > -99) glow = Math.max(glow, Math.max(0, 1 - Math.sqrt(d2) / glowReach) * Math.max(0, 1 - (time - pole.born) / POLE_LIFE));
          }
          const strength = Math.hypot(ex, ey) * 260 * scale;
          const level = Math.min(1, 0.18 + 0.35 * Math.log(1 + strength));
          const shown = hash(x * 1.7, y * 2.3) < 0.28 + level * 0.55;
          const at = (y * cols + x) * 4;
          data[at] = shown ? level * (0.55 + 0.45 * hash(x, y)) * 255 : 0;
          data[at + 1] = shown ? glow * 255 : 0;
          data[at + 2] = 0;
          data[at + 3] = picks[slant(ex, ey) as keyof typeof picks];
        }
    },
    press(x, y, time) {
      dropped.push({ x: x * cell[0], y: y * cell[1], charge: sign * 2.2, born: time });
      sign = -sign;
      if (dropped.length > 6) dropped.shift();
    },
    point(x, y, time) {
      pointer = Number.isNaN(x) ? null : [x, y];
      moved = time;
    },
    busy(time) {
      return (pointer !== null && time - moved < 0.4) || dropped.some((pole) => time - pole.born < 1.2);
    },
  };
}
