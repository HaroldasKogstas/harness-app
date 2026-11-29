import { inkOf, line, put, slant, type Grid, type Scene } from './grid.ts';

type Star = { x: number; y: number; z: number };

const CRUISE = 0.16;

export function warp(grid: Grid): Scene {
  const { cols, rows, data, cell } = grid;
  const count = Math.round((cols * rows) / 24);
  const focal = Math.max(cols * cell[0], rows * cell[1]) * 0.5;
  const stars: Star[] = [];
  const place = (star: Star, far: boolean): void => {
    star.x = (Math.random() * 2 - 1) * 1.2;
    star.y = (Math.random() * 2 - 1) * 1.2;
    star.z = far ? 0.8 + Math.random() * 0.4 : 0.05 + Math.random();
  };
  for (let i = 0; i < count; i++) {
    const star = { x: 0, y: 0, z: 1 };
    place(star, false);
    stars.push(star);
  }
  let center = [cols / 2, rows / 2];
  let target = [cols / 2, rows / 2];
  let boost = 0;
  let hot = 0;
  let calm = -10;
  return {
    fps: 30,
    gray: 0.42,
    step(time, dt) {
      data.fill(0);
      const pull = 1 - Math.exp(-dt * 2.2);
      center = [(center[0] ?? 0) + ((target[0] ?? 0) - (center[0] ?? 0)) * pull, (center[1] ?? 0) + ((target[1] ?? 0) - (center[1] ?? 0)) * pull];
      if (time - calm > 6) target = [cols / 2, rows / 2];
      boost = Math.max(0, boost - dt * boost * 1.4 - dt * 0.05);
      hot = Math.max(0, hot - dt * 0.6);
      const speed = CRUISE + boost;
      const [cx = 0, cy = 0] = center;
      const fx = focal / cell[0];
      const fy = focal / cell[1];
      for (const star of stars) {
        star.z -= speed * dt;
        if (star.z <= 0.03) {
          place(star, true);
          continue;
        }
        const sx = cx + (star.x / star.z) * fx;
        const sy = cy + (star.y / star.z) * fy;
        if (sx < -2 || sy < -2 || sx > cols + 2 || sy > rows + 2) {
          place(star, true);
          continue;
        }
        const near = Math.min(1, 0.22 + (1 - star.z) * 0.95);
        const tailZ = Math.min(1.4, star.z + speed * (0.08 + 0.3 * Math.min(1, boost)));
        const px = cx + (star.x / tailZ) * fx;
        const py = cy + (star.y / tailZ) * fy;
        const pick = grid.glyph(slant((sx - px) * cell[0], (sy - py) * cell[1]));
        line(px, py, sx, sy, (x, y, t) => put(grid, x, y, near * (0.25 + 0.6 * t), hot * near * t, pick));
        put(grid, sx, sy, near, hot * near + (near > 0.85 ? 0.35 : 0), inkOf(grid, 0.35 + near * 0.65));
      }
    },
    press(x, y, time) {
      target = [x, y];
      boost = 2.6;
      hot = 1;
      calm = time;
    },
    busy() {
      return boost > 0.05 || hot > 0.05;
    },
  };
}
