import { put, type Grid, type Scene } from './grid.ts';

type Stream = { x: number; y: number; speed: number; length: number; hot: number };
type Pulse = { x: number; y: number; at: number };

const PULSE_LIFE = 1.6;

export function rain(grid: Grid): Scene {
  const { cols, rows, data, cell, scale } = grid;
  const streams: Stream[] = [];
  let pulses: Pulse[] = [];
  const spawn = (x: number, y: number, hot = 0, speed = 6 + Math.random() * 16): void => {
    streams.push({ x, y, speed, length: 5 + Math.random() * 20, hot });
  };
  for (let x = 0; x < cols; x++) if (Math.random() < 0.5) spawn(x, Math.random() * (rows + 24) - 12);
  return {
    fps: 30,
    gray: 0.3,
    step(time, dt) {
      data.fill(0);
      pulses = pulses.filter((pulse) => time - pulse.at < PULSE_LIFE);
      const fronts = pulses.map((pulse) => ({ ...pulse, radius: 900 * scale * (time - pulse.at), fade: 1 - (time - pulse.at) / PULSE_LIFE }));
      for (let i = streams.length - 1; i >= 0; i--) {
        const stream = streams[i];
        if (stream === undefined) continue;
        stream.y += stream.speed * dt * (1 + stream.hot * 1.5);
        stream.hot = Math.max(0, stream.hot - dt * 0.7);
        for (const front of fronts) {
          const dx = (stream.x - front.x) * cell[0];
          const dy = (stream.y - front.y) * cell[1];
          if (Math.abs(Math.hypot(dx, dy) - front.radius) < 40 * scale) stream.hot = Math.max(stream.hot, front.fade);
        }
        const head = Math.floor(stream.y);
        for (let k = 0; k < stream.length; k++) {
          const y = head - k;
          if (y < 0 || y >= rows) continue;
          const fade = 1 - k / stream.length;
          if (k === 0) put(grid, stream.x, y, 1, 0.55 + stream.hot * 0.45, 0, 0.5);
          else put(grid, stream.x, y, fade * fade * 0.9, stream.hot * fade, 0, k < 3 ? 0.5 : 0);
        }
        if (head - stream.length > rows) {
          streams.splice(i, 1);
          if (streams.length < cols * 0.55) spawn(Math.floor(Math.random() * cols), -Math.random() * 10);
        }
      }
      while (streams.length < cols * 0.45) spawn(Math.floor(Math.random() * cols), -Math.random() * 10);
    },
    press(x, y, time) {
      pulses.push({ x, y, at: time });
      const reach = Math.max(4, Math.round(10 * scale));
      for (let dx = -reach; dx <= reach; dx++) if (Math.random() < 0.6) spawn(Math.floor(x) + dx, y - Math.random() * 3, 1, 14 + Math.random() * 16);
    },
    busy(time) {
      return pulses.some((pulse) => time - pulse.at < PULSE_LIFE) || streams.some((stream) => stream.hot > 0.05);
    },
  };
}
