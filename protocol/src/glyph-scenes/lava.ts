import { inkOf, type Grid, type Scene } from './grid.ts';

type Blob = { x: number; y: number; radius: number; speed: number; phase: number; born: number; drift: number };

const MAX_BLOBS = 11;

export function lava(grid: Grid): Scene {
  const { cols, rows, data, cell, scale } = grid;
  const width = cols * cell[0];
  const height = rows * cell[1];
  const blobs: Blob[] = Array.from({ length: 6 }, (_, i) => ({
    x: width * (0.12 + 0.76 * Math.random()),
    y: height * Math.random(),
    radius: (60 + Math.random() * 50) * scale,
    speed: 0.05 + Math.random() * 0.05,
    phase: i * 1.7 + Math.random(),
    born: -99,
    drift: (Math.random() - 0.5) * 18 * scale,
  }));
  return {
    fps: 20,
    gray: 0.34,
    step(time, dt) {
      for (const blob of blobs) {
        const climb = blob.born > -99 && time - blob.born < 2.5 ? -90 * scale : Math.cos(time * blob.speed * 2 + blob.phase) * 38 * scale;
        blob.y += climb * dt;
        blob.x += Math.sin(time * 0.13 + blob.phase) * blob.drift * dt;
        if (blob.y < -blob.radius) blob.y = height + blob.radius;
        if (blob.y > height + blob.radius) blob.y = -blob.radius;
        blob.x = Math.min(width - blob.radius * 0.3, Math.max(blob.radius * 0.3, blob.x));
      }
      for (let y = 0; y < rows; y++)
        for (let x = 0; x < cols; x++) {
          const px = (x + 0.5) * cell[0];
          const py = (y + 0.5) * cell[1];
          let sum = 0;
          let heat = 0;
          for (const blob of blobs) {
            const grow = blob.born > -99 ? Math.min(1, (time - blob.born) * 2.2) : 1;
            const r = blob.radius * grow;
            const d2 = (px - blob.x) ** 2 + (py - blob.y) ** 2 + 1;
            const part = (r * r) / d2;
            sum += part;
            if (blob.born > -99) heat = Math.max(heat, Math.min(1, part) * Math.max(0, 1 - (time - blob.born) / 4));
          }
          const edge = Math.exp(-(((sum - 1) / 0.14) ** 2));
          const inside = sum >= 1 ? Math.min(0.75, 0.3 + (sum - 1) * 0.22) : 0;
          const level = Math.max(inside, edge * 0.9, sum > 0.45 ? (sum - 0.45) * 0.35 : 0);
          const at = (y * cols + x) * 4;
          data[at] = level * 200;
          data[at + 1] = Math.min(1, edge * 0.55 + heat * 0.9 * (sum >= 0.9 ? 1 : edge)) * 255;
          data[at + 2] = 0;
          data[at + 3] = level > 0.06 ? inkOf(grid, Math.min(1, level)) : 0;
        }
    },
    press(x, y, time) {
      blobs.push({ x: x * cell[0], y: y * cell[1], radius: (45 + Math.random() * 35) * scale, speed: 0.05 + Math.random() * 0.05, phase: Math.random() * 6, born: time, drift: (Math.random() - 0.5) * 18 * scale });
      const extra = blobs.findIndex((blob) => blob.born > -99);
      if (blobs.length > MAX_BLOBS && extra >= 0) blobs.splice(extra, 1);
    },
    busy(time) {
      return blobs.some((blob) => blob.born > -99 && time - blob.born < 2.5);
    },
  };
}
