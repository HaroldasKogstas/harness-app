import type { Board, Entry, StationId } from './shared.ts';

const ring = (x: number, y: number, r: number): string => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;

export const stations: ReadonlyArray<{ id: StationId; name: string; icon: string }> = [
  { id: 'you', name: 'You', icon: `${ring(0, -3.6, 3.4)}M-6.5 8c0-4 3-6.2 6.5-6.2s6.5 2.2 6.5 6.2` },
  { id: 'model', name: 'Model', icon: 'M-5 -5h10v10h-10zM-2 -8.5v3.5M2 -8.5v3.5M-2 5v3.5M2 5v3.5M-8.5 -2h3.5M-8.5 2h3.5M5 -2h3.5M5 2h3.5' },
  { id: 'memory', name: 'Memory', icon: `M-5 4.5L0 -5L6 3.5M-5 4.5L6 3.5${ring(-5, 4.5, 2.1)}${ring(0, -5, 2.1)}${ring(6, 3.5, 2.1)}` },
  { id: 'files', name: 'Files', icon: 'M-5.5 -8h7.5l3.5 3.5v12.5h-11zM2 -8v3.5h3.5' },
  { id: 'shell', name: 'Shell', icon: 'M-7.5 -5l5 5l-5 5M0 6h7.5' },
  { id: 'web', name: 'Network', icon: `${ring(0, 0, 7.8)}M-7.8 0h15.6M0 -7.8c-4.2 4.2 -4.2 11.4 0 15.6M0 -7.8c4.2 4.2 4.2 11.4 0 15.6` },
  { id: 'browser', name: 'Browser', icon: 'M-8.5 -6.5h17v13h-17zM-8.5 -2.8h17M-6.3 -4.7h.1M-3.8 -4.7h.1' },
  { id: 'agents', name: 'Agents', icon: `M0 -4v3.5M0 -.5L-6 4M0 -.5L6 4${ring(0, -6, 2.1)}${ring(-6.5, 5.5, 2.1)}${ring(6.5, 5.5, 2.1)}` },
  { id: 'skills', name: 'Skills', icon: 'M1.5 -8.5L-5.5 1h4.5l-1.5 7.5l7.5 -9.8h-4.5z' },
  { id: 'hooks', name: 'Hooks', icon: `M2.5 -5.5v8a4.2 4.2 0 1 1 -8.4 0v-1.5${ring(2.5, -7.3, 1.8)}` },
];

export const c = {
  ground: '--glass',
  raised: '--raised',
  line: '--line2',
  spoke: '--line',
  bone: '--text',
  ash: '--muted',
  dim: '--faint',
  accent: '--acc',
  hot: '--acc2',
  live: '--live',
  liveHalo: '--live-halo',
  red: '--red',
  amber: '--chart-4',
  mem: '--chart-3',
  memHot: '--green',
} as const;

export type Color = (typeof c)[keyof typeof c];
export type Colors = Record<Color, string>;

export const width = 460;
export const height = 430;
export const top = 16;
export const cx = 230;
export const cy = 212;
const rx = 176;
const ry = 164;
export const node = 22;
export const core = 40;
export const hub = core + 8;
const pulseMs = 800;
const rippleMs = 450;
const glowMs = 3200;
const alarmMs = 6000;
const switchMs = 8000;
const doneMs = 1100;
const trailStops = 7;
const lap = 7000;

type Point = { x: number; y: number };

const turn = (index: number): number => (index * 2 * Math.PI) / stations.length;
const at = (angle: number, scale = 1): Point => ({ x: cx + rx * scale * Math.sin(angle), y: cy - ry * scale * Math.cos(angle) });
export const place = (index: number): Point => at(turn(index));
const indexOf = (id: StationId): number => stations.findIndex((station) => station.id === id);
export const center: Point = { x: cx, y: cy };
const share = (age: number, span: number): number => Math.min(1, Math.max(0, age / span));

export function edge(from: Point, to: Point, r: number): Point {
  const d = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  return { x: from.x + ((to.x - from.x) * r) / d, y: from.y + ((to.y - from.y) * r) / d };
}

function aside(a: Point, b: Point, off: number): [Point, Point] {
  const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const dx = (-(b.y - a.y) * off) / d;
  const dy = ((b.x - a.x) * off) / d;
  return [
    { x: a.x + dx, y: a.y + dy },
    { x: b.x + dx, y: b.y + dy },
  ];
}

const bend = [0.5, 0.5, 0.4, 0.45, 0.55, 0.75];

function leg(i: number, j: number): { a: Point; middle: Point; b: Point } {
  const n = stations.length;
  let steps = (((j - i) % n) + n) % n;
  if (steps > n / 2) steps -= n;
  const middle = at(turn(i + steps / 2), bend[Math.abs(steps)] ?? 0.5);
  return { a: edge(place(i), middle, node + 4), middle, b: edge(place(j), middle, node + 4) };
}

function lengthOf({ a, middle, b }: { a: Point; middle: Point; b: Point }): number {
  let sum = 0;
  let last = a;
  for (let k = 1; k <= 32; k++) {
    const t = k / 32;
    const point = { x: (1 - t) ** 2 * a.x + 2 * t * (1 - t) * middle.x + t * t * b.x, y: (1 - t) ** 2 * a.y + 2 * t * (1 - t) * middle.y + t * t * b.y };
    sum += Math.hypot(point.x - last.x, point.y - last.y);
    last = point;
  }
  return sum;
}

export function routeOf(entries: readonly Entry[]): Array<{ station: StationId; at: number }> {
  const stops: Array<{ station: StationId; at: number }> = [];
  for (const entry of entries) {
    if (entry.from === 'agents' || entry.station === 'model') continue;
    const last = stops.at(-1);
    if (last !== undefined && last.station === entry.station) last.at = entry.startedAt;
    else stops.push({ station: entry.station, at: entry.startedAt });
  }
  return stops.slice(-trailStops);
}

const bad = (entry: Entry): boolean => entry.status === 'block' || entry.status === 'err';
export const tone = (station: StationId): [Color, Color] => (station === 'memory' ? [c.mem, c.memHot] : [c.accent, c.hot]);
export const recentOf = (board: Board): readonly Entry[] => board.entries.slice(-40);
export const switched = (board: Board, now: number): boolean => board.switchedAt !== undefined && now - board.switchedAt < switchMs;

export function moving(board: Board, now: number, reduced: boolean): boolean {
  if (board.entries.some((entry) => entry.status === 'run') || (!reduced && board.agents.length > 0)) return true;
  if (switched(board, now)) return true;
  return board.entries.some((entry) => now - (entry.endedAt ?? entry.startedAt) < alarmMs);
}

export type Look = { running: readonly Entry[]; lit: boolean; alarm: boolean; main: Color; hot: Color; color: Color; fade: number };

export function lookOf(id: StationId, entries: readonly Entry[], now: number): Look {
  const own = entries.filter((entry) => entry.station === id);
  const running = own.filter((entry) => entry.status === 'run');
  const latest = own.at(-1);
  const since = latest === undefined ? Infinity : now - (latest.endedAt ?? latest.startedAt);
  const fault = own.filter(bad).at(-1);
  const faultAge = fault === undefined ? Infinity : now - (fault.endedAt ?? fault.startedAt);
  const alarm = faultAge < alarmMs;
  const [main, hot] = running.length > 0 && id !== 'memory' ? [c.liveHalo, c.live] : tone(id);
  return { running, lit: running.length > 0 || since < glowMs, alarm, main, hot, color: alarm ? c.red : main, fade: 1 - share(alarm ? faultAge : since, alarm ? alarmMs : glowMs) };
}

export function stillKey(board: Board, now: number): string {
  const entries = recentOf(board);
  return [switched(board, now), ...stations.map((station) => lookOf(station.id, entries, now)).map((look) => (look.alarm ? 2 : look.lit ? 1 : 0))].join();
}

type Stroke = { width: number; opacity?: number; cap?: CanvasLineCap; dash?: readonly number[]; offset?: number };

function pen(ctx: CanvasRenderingContext2D, colors: Colors) {
  const stroke = (color: Color, { width, opacity = 1, cap = 'butt', dash = [], offset = 0 }: Stroke): void => {
    ctx.strokeStyle = colors[color];
    ctx.globalAlpha = opacity;
    ctx.lineWidth = width;
    ctx.lineCap = cap;
    ctx.setLineDash(dash as number[]);
    ctx.lineDashOffset = offset;
    ctx.stroke();
  };
  const round = (p: Point, r: number): void => {
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, 2 * Math.PI);
  };
  return {
    line(a: Point, b: Point, color: Color, look: Stroke): void {
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      stroke(color, look);
    },
    curve(a: Point, middle: Point, b: Point, color: Color, look: Stroke): void {
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(middle.x, middle.y, b.x, b.y);
      stroke(color, look);
    },
    hand(p: Point, r: number, part: number, color: Color, look: Stroke): void {
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * part);
      stroke(color, look);
    },
    circle(p: Point, r: number, color: Color, look: Stroke): void {
      round(p, r);
      stroke(color, look);
    },
    disc(p: Point, r: number, color: Color, opacity = 1): void {
      round(p, r);
      ctx.fillStyle = colors[color];
      ctx.globalAlpha = opacity;
      ctx.fill();
    },
  };
}

type Pen = ReturnType<typeof pen>;

function pulse(draw: Pen, a: Point, b: Point, color: Color, age: number, radius: number, hollow = false): void {
  for (const k of hollow ? [0] : [2, 1, 0]) {
    const part = (age - k * 45) / pulseMs;
    if (part < 0 || part > 1) continue;
    const peak = 1 - 0.36 * k;
    const opacity = part < 0.82 ? peak : (peak * (1 - part)) / 0.18;
    const point = { x: a.x + (b.x - a.x) * part, y: a.y + (b.y - a.y) * part };
    if (hollow) draw.circle(point, radius, color, { width: 1.4, opacity });
    else draw.disc(point, radius * (1 - 0.27 * k), color, opacity);
  }
}

function ripple(draw: Pen, p: Point, r: number, color: Color, age: number): void {
  const local = age - pulseMs;
  if (local < 0 || local > rippleMs) return;
  const part = local / rippleMs;
  draw.circle(p, r + 11 * part, color, { width: 1.2, opacity: 0.7 * (1 - part) });
}

function trail(draw: Pen, entries: readonly Entry[], now: number, reduced: boolean): void {
  const stops = routeOf(entries);
  stops.slice(1).forEach((to, k) => {
    const path = leg(indexOf(stops[k]!.station), indexOf(to.station));
    const head = k === stops.length - 2;
    const age = reduced ? Infinity : now - to.at;
    const part = head ? share(age, 500) : 1;
    const length = part < 1 ? lengthOf(path) : 0;
    draw.curve(path.a, path.middle, path.b, c.bone, { width: head ? 1.5 : 1.1, cap: 'round', opacity: 0.12 + (0.5 * (k + 1)) / (stops.length - 1), ...(part < 1 ? { dash: [length, length], offset: (1 - part) * length } : {}) });
    if (head && age >= 400) draw.disc(path.b, 2.4, c.bone, 0.85 * share(age - 400, 150));
  });
}

function station(draw: Pen, index: number, entries: readonly Entry[], now: number, reduced: boolean): void {
  const p = place(index);
  const { running, lit, alarm, hot, color, fade } = lookOf(stations[index]!.id, entries, now);
  const runs = running.length > 0;
  if (lit || alarm) draw.disc(p, node + 10, color, runs && !alarm ? 0.16 : 0.3 * fade);
  if (runs) {
    const elapsed = now - Math.min(...running.map((entry) => entry.startedAt));
    const beat = share(elapsed % 1400, 1400);
    if (!reduced) draw.circle(p, node + 15 * beat, color, { width: 1.3, opacity: 0.9 * (1 - beat) });
    draw.hand(p, node + 4, share(elapsed % 60_000, 60_000), hot, { width: 2.2 });
    draw.hand(p, node + 8, share(elapsed, 600_000), hot, { width: 1.2 });
  }
  draw.disc(p, node, c.raised);
  draw.circle(p, node, c.line, { width: 1.2 });
  if (lit || alarm) draw.circle(p, node, color, { width: 1.2, opacity: runs ? 1 : fade });
}

export function drawUnder(ctx: CanvasRenderingContext2D, colors: Colors, board: Board, now: number, reduced: boolean): void {
  const draw = pen(ctx, colors);
  const recent = recentOf(board);
  const fresh = (time: number, span: number): boolean => !reduced && now - time < span;
  const flights = recent.filter((entry) => fresh(entry.startedAt, pulseMs + rippleMs)).slice(-14);
  const returns = recent.filter((entry) => entry.endedAt !== undefined && entry.from !== 'inbound' && fresh(entry.endedAt, pulseMs + rippleMs)).slice(-14);
  const beams = recent.filter((entry) => fresh(entry.startedAt, glowMs / 2)).slice(-10);
  const ends = (entry: Entry): [Point, Point] => {
    const p = place(indexOf(entry.station));
    const start = entry.from === 'agents' ? place(indexOf('agents')) : center;
    return [edge(start, p, entry.from === 'agents' ? node : hub), edge(p, start, node)];
  };
  const lane = (list: readonly Entry[], entry: Entry): number => {
    const peers = list.filter((item) => item.station === entry.station && item.from === entry.from);
    return (peers.indexOf(entry) - (peers.length - 1) / 2) * 5;
  };
  trail(draw, recent, now, reduced);
  for (const entry of beams) {
    const [a, b] = ends(entry);
    draw.line(a, b, bad(entry) ? c.red : tone(entry.station)[0], { width: 1.4, opacity: 0.75 * (1 - share(now - entry.startedAt, glowMs / 2)), ...(entry.from === 'inbound' ? { dash: [3, 4] } : {}) });
  }
  for (const entry of flights) {
    const [a, b] = aside(...ends(entry), lane(flights, entry));
    const age = now - entry.startedAt;
    const color = entry.status === 'block' ? c.red : tone(entry.station)[1];
    if (entry.from === 'inbound') {
      pulse(draw, b, a, color, age, 3.8, true);
      ripple(draw, center, hub - 2, color, age);
    } else {
      pulse(draw, a, b, color, age, 3.8);
      ripple(draw, place(indexOf(entry.station)), node, color, age);
    }
  }
  for (const entry of returns) {
    const [a, b] = aside(...ends(entry), lane(returns, entry));
    pulse(draw, b, a, entry.status === 'ok' ? c.ash : c.red, now - (entry.endedAt ?? now), 2.6);
  }
  stations.forEach((_, index) => station(draw, index, recent, now, reduced));
  const runs = recent.some((entry) => entry.status === 'run');
  const breath = runs && !reduced ? Math.sin(share(now % 1600, 1600) * Math.PI) : 0.3;
  draw.disc(center, core + 3 + 10 * breath, runs ? c.liveHalo : c.accent, 0.05 + (runs ? 0.19 : 0.07) * breath);
}

export function drawOver(ctx: CanvasRenderingContext2D, colors: Colors, board: Board, now: number, reduced: boolean): void {
  const draw = pen(ctx, colors);
  const agents = place(indexOf('agents'));
  const crew = board.agents.slice(0, 6);
  crew.forEach((_, k) => {
    const angle = (((reduced ? 0 : now) + (k * lap) / crew.length) % lap) * ((2 * Math.PI) / lap);
    draw.disc({ x: agents.x + (node + 6) * Math.sin(angle), y: agents.y - (node + 6) * Math.cos(angle) }, 3, c.live);
  });
  if (reduced) return;
  if (switched(board, now) && now >= board.switchedAt!) {
    const part = share((now - board.switchedAt!) % 1600, 1600);
    draw.circle(center, core + 26 * part, c.bone, { width: 1.4, opacity: 0.7 * (1 - part) });
    draw.circle(place(indexOf('model')), node + 26 * part, c.bone, { width: 1.4, opacity: 0.7 * (1 - part) });
  }
  const done = recentOf(board).findLast((entry) => entry.mark === 'done');
  const age = done === undefined ? Infinity : now - done.startedAt;
  if (age >= 0 && age < doneMs) draw.circle(center, core + 38 * share(age, doneMs), c.bone, { width: 1.6, opacity: 0.6 * (1 - share(age, doneMs)) });
}
