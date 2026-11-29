import { noise, put, type Grid, type Scene } from './grid.ts';

const STEP = 0.11;
const SEEDS: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  [[1, 0], [3, 1], [0, 2], [1, 2], [4, 2], [5, 2], [6, 2]],
  [[1, 0], [2, 0], [0, 1], [1, 1], [1, 2]],
  [[6, 0], [0, 1], [1, 1], [1, 2], [5, 2], [6, 2], [7, 2]],
];

export function life(grid: Grid): Scene {
  const { cols, rows } = grid;
  const width = Math.ceil(cols / 2);
  const height = rows;
  let cells = new Uint8Array(width * height);
  let next = new Uint8Array(width * height);
  const born = new Float32Array(width * height).fill(-10);
  const died = new Float32Array(width * height).fill(-10);
  let clock = 0;
  let spare = 0;
  let still = 0;
  let flash = -10;
  const at = (x: number, y: number): number => ((y + height) % height) * width + ((x + width) % width);
  const soup = (): void => {
    const offset = Math.random() * 100;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) if (noise(x / 9 + offset, y / 9) > 0.62 && Math.random() < 0.45) cells[at(x, y)] = 1;
  };
  const generation = (): void => {
    let changes = 0;
    let alive = 0;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        let around = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx !== 0 || dy !== 0) around += cells[at(x + dx, y + dy)] ?? 0;
        const i = y * width + x;
        const was = cells[i] === 1;
        const is = around === 3 || (was && around === 2);
        next[i] = is ? 1 : 0;
        if (is) alive++;
        if (is !== was) {
          changes++;
          if (is) born[i] = clock;
          else died[i] = clock;
        }
      }
    const swap = cells;
    cells = next;
    next = swap;
    still = changes < Math.max(6, alive * 0.04) ? still + 1 : 0;
    if (still > 60 || alive < width * height * 0.004) {
      soup();
      still = 0;
    }
  };
  soup();
  for (let i = 0; i < 30; i++) {
    clock += STEP;
    generation();
  }
  return {
    fps: 15,
    gray: 0.3,
    step(time, dt) {
      spare += dt;
      while (spare >= STEP) {
        spare -= STEP;
        clock += STEP;
        generation();
      }
      grid.data.fill(0);
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
          const i = y * width + x;
          const age = clock - (born[i] ?? -10);
          const gone = clock - (died[i] ?? -10);
          const hot = Math.max(0, 1 - age / 0.45) * (time - flash < 6 ? 1 : 0.35);
          const gray = cells[i] === 1 ? 0.75 : Math.max(0, 0.45 - gone * 0.9);
          if (gray <= 0) continue;
          put(grid, x * 2, y, gray, cells[i] === 1 ? hot : 0);
          put(grid, x * 2 + 1, y, gray, cells[i] === 1 ? hot : 0);
        }
    },
    press(x, y, time) {
      const seed = SEEDS[Math.floor(Math.random() * SEEDS.length)] ?? [];
      const flipX = Math.random() < 0.5 ? -1 : 1;
      const flipY = Math.random() < 0.5 ? -1 : 1;
      const cx = Math.floor(x / 2);
      const cy = Math.floor(y);
      for (const [dx, dy] of seed) {
        const i = at(cx + (dx - 3) * flipX, cy + (dy - 1) * flipY);
        cells[i] = 1;
        born[i] = clock;
      }
      flash = time;
    },
    busy(time) {
      return time - flash < 0.6;
    },
  };
}
