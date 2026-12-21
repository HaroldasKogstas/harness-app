export type Grid = {
  readonly cols: number;
  readonly rows: number;
  readonly cell: readonly [number, number];
  readonly scale: number;
  readonly data: Uint8ClampedArray;
  readonly ramp: readonly number[];
  glyph(char: string): number;
};

export type Scene = {
  step(time: number, dt: number): void;
  press(x: number, y: number, time: number): void;
  point?(x: number, y: number, time: number): void;
  hold?(x: number, y: number, time: number): void;
  busy(time: number): boolean;
  fps?: number;
  gray?: number;
};

export type SceneMaker = (grid: Grid) => Scene;

export function put(grid: Grid, x: number, y: number, gray: number, lit = 0, pick = 0, wake = 0): void {
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  if (cx < 0 || cy < 0 || cx >= grid.cols || cy >= grid.rows) return;
  const at = (cy * grid.cols + cx) * 4;
  const data = grid.data;
  data[at] = Math.max(data[at] ?? 0, gray * 255);
  data[at + 1] = Math.max(data[at + 1] ?? 0, lit * 255);
  data[at + 2] = Math.max(data[at + 2] ?? 0, wake * 255);
  if (pick > 0) data[at + 3] = pick;
}

export function inkOf(grid: Grid, level: number): number {
  const ramp = grid.ramp;
  return ramp[Math.max(0, Math.min(ramp.length - 1, Math.round(level * (ramp.length - 1))))] ?? 0;
}

export function hash(x: number, y: number): number {
  const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return h - Math.floor(h);
}

export function noise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const top = hash(ix, iy) + (hash(ix + 1, iy) - hash(ix, iy)) * ux;
  const bottom = hash(ix, iy + 1) + (hash(ix + 1, iy + 1) - hash(ix, iy + 1)) * ux;
  return top + (bottom - top) * uy;
}

export function smooth(edge0: number, edge1: number, value: number): number {
  const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function slant(dx: number, dy: number): string {
  const angle = ((Math.atan2(dy, dx) * 180) / Math.PI + 180) % 180;
  if (angle < 22.5 || angle >= 157.5) return '-';
  if (angle < 67.5) return '\\';
  if (angle < 112.5) return '|';
  return '/';
}

export function line(x0: number, y0: number, x1: number, y1: number, visit: (x: number, y: number, t: number) => void): void {
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    visit(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, t);
  }
}
