import type { ReactNode } from 'react';
import type { Board, Entry, StationId } from './shared.ts';
import { shortModel } from './shared.ts';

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

export const nameOf = (id: StationId): string => stations.find((station) => station.id === id)?.name ?? id;

const c = {
  ground: 'var(--glass)',
  raised: 'var(--raised)',
  line: 'var(--line2)',
  spoke: 'var(--line)',
  bone: 'var(--text)',
  ash: 'var(--muted)',
  dim: 'var(--faint)',
  accent: 'var(--acc)',
  hot: 'var(--acc2)',
  live: 'var(--live)',
  liveHalo: 'var(--live-halo)',
  red: 'var(--red)',
  amber: 'var(--chart-4)',
  mem: 'var(--chart-3)',
  memHot: 'var(--green)',
};

const width = 460;
const height = 430;
const cx = 230;
const cy = 212;
const rx = 176;
const ry = 164;
const node = 22;
const core = 40;
const hub = core + 8;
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
const place = (index: number): Point => at(turn(index));
const indexOf = (id: StationId): number => stations.findIndex((station) => station.id === id);
const center: Point = { x: cx, y: cy };
const share = (age: number, span: number): number => Math.min(1, Math.max(0, age / span));

function edge(from: Point, to: Point, r: number): Point {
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

function pulse(key: string, a: Point, b: Point, color: string, age: number, radius: number, hollow = false): ReactNode[] {
  return [2, 1, 0].slice(hollow ? 2 : 0).flatMap((k) => {
    const part = (age - k * 45) / pulseMs;
    if (part < 0 || part > 1) return [];
    const peak = 1 - 0.36 * k;
    const opacity = part < 0.82 ? peak : (peak * (1 - part)) / 0.18;
    const paint = hollow ? { fill: 'none', stroke: color, strokeWidth: 1.4 } : { fill: color };
    return [<circle key={`${key}:${k}`} cx={a.x + (b.x - a.x) * part} cy={a.y + (b.y - a.y) * part} r={radius * (1 - 0.27 * k)} style={paint} opacity={opacity} />];
  });
}

function ripple(key: string, p: Point, r: number, color: string, age: number): ReactNode {
  const local = age - pulseMs;
  if (local < 0 || local > rippleMs) return null;
  const part = local / rippleMs;
  return <circle key={key} cx={p.x} cy={p.y} r={r + 11 * part} fill="none" style={{ stroke: color }} strokeWidth={1.2} opacity={0.7 * (1 - part)} />;
}

const bend = [0.5, 0.5, 0.4, 0.45, 0.55, 0.75];

function leg(i: number, j: number): { path: string; end: Point } {
  const n = stations.length;
  let steps = (((j - i) % n) + n) % n;
  if (steps > n / 2) steps -= n;
  const middle = at(turn(i + steps / 2), bend[Math.abs(steps)] ?? 0.5);
  const a = edge(place(i), middle, node + 4);
  const b = edge(place(j), middle, node + 4);
  return { path: `M${a.x} ${a.y}Q${middle.x} ${middle.y} ${b.x} ${b.y}`, end: b };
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
const tone = (station: StationId): [string, string] => (station === 'memory' ? [c.mem, c.memHot] : [c.accent, c.hot]);
const rim = { paintOrder: 'stroke', stroke: c.ground, strokeWidth: 3.5, strokeLinejoin: 'round' } as const;

export function moving(board: Board, now: number, reduced: boolean): boolean {
  if (board.entries.some((entry) => entry.status === 'run') || (!reduced && board.agents.length > 0)) return true;
  if (board.switchedAt !== undefined && now - board.switchedAt < switchMs) return true;
  return board.entries.some((entry) => now - (entry.endedAt ?? entry.startedAt) < alarmMs);
}

function Station({ index, entries, board, now, reduced }: { index: number; entries: readonly Entry[]; board: Board; now: number; reduced: boolean }) {
  const station = stations[index]!;
  const p = place(index);
  const count = board.counts[station.id] ?? 0;
  const own = entries.filter((entry) => entry.station === station.id);
  const running = own.filter((entry) => entry.status === 'run');
  const latest = own.at(-1);
  const since = latest === undefined ? Infinity : now - (latest.endedAt ?? latest.startedAt);
  const alarm = own.filter(bad).at(-1);
  const alarmAge = alarm === undefined ? Infinity : now - (alarm.endedAt ?? alarm.startedAt);
  const isAlarm = alarmAge < alarmMs;
  const isLit = running.length > 0 || since < glowMs;
  const [main, hot] = running.length > 0 && station.id !== 'memory' ? [c.liveHalo, c.live] : tone(station.id);
  const color = isAlarm ? c.red : main;
  const fade = 1 - share(isAlarm ? alarmAge : since, isAlarm ? alarmMs : glowMs);
  const elapsed = running.length === 0 ? 0 : now - Math.min(...running.map((entry) => entry.startedAt));
  const beat = share(elapsed % 1400, 1400);
  const hand = (r: number, strokeWidth: number, part: number) => (
    <circle cx={p.x} cy={p.y} r={r} fill="none" style={{ stroke: hot }} strokeWidth={strokeWidth} pathLength={1} strokeDasharray="1 1" strokeDashoffset={1 - part} transform={`rotate(-90 ${p.x} ${p.y})`} />
  );
  const corner = node * 0.74;
  const faults = board.faults[station.id] ?? 0;
  return (
    <g data-station={station.id} data-running={running.length} data-faults={faults}>
      {(isLit || isAlarm) && <circle cx={p.x} cy={p.y} r={node + 10} style={{ fill: color }} opacity={running.length > 0 && !isAlarm ? 0.16 : 0.3 * fade} />}
      {running.length > 0 && (
        <>
          {!reduced && <circle cx={p.x} cy={p.y} r={node + 15 * beat} fill="none" style={{ stroke: color }} strokeWidth={1.3} opacity={0.9 * (1 - beat)} />}
          {hand(node + 4, 2.2, share(elapsed % 60_000, 60_000))}
          {hand(node + 8, 1.2, share(elapsed, 600_000))}
        </>
      )}
      <circle cx={p.x} cy={p.y} r={node} style={{ fill: c.raised, stroke: c.line }} strokeWidth={1.2} />
      {(running.length > 0 || isLit || isAlarm) && <circle cx={p.x} cy={p.y} r={node} fill="none" style={{ stroke: color }} strokeWidth={1.2} opacity={running.length > 0 ? 1 : fade} />}
      <path
        transform={`translate(${p.x} ${p.y})`}
        d={station.icon}
        fill="none"
        style={{ stroke: isAlarm ? c.red : isLit ? hot : station.id === 'memory' && count > 0 ? main : c.ash }}
        strokeWidth={1.25}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <text x={p.x} y={p.y + node + 16} textAnchor="middle" fontSize={13} style={{ ...rim, fill: isLit || isAlarm ? c.bone : c.ash }}>
        {station.name}
      </text>
      {count > 0 && (
        <text x={p.x} y={p.y + node + 30} textAnchor="middle" fontSize={11} style={{ ...rim, fill: station.id === 'memory' ? main : c.dim }}>
          {count}
        </text>
      )}
      {running.length > 1 && (
        <>
          <circle cx={p.x + corner} cy={p.y - corner} r={8.5} style={{ fill: c.raised, stroke: color }} strokeWidth={1} />
          <text x={p.x + corner} y={p.y - corner + 3} textAnchor="middle" fontSize={9} style={{ fill: hot }}>
            {`×${running.length}`}
          </text>
        </>
      )}
      {faults > 0 && (
        <>
          <circle cx={p.x - corner} cy={p.y - corner} r={7.5} style={{ fill: c.red }} />
          <text x={p.x - corner} y={p.y - corner + 3.1} textAnchor="middle" fontSize={9} fontWeight={700} style={{ fill: c.ground }}>
            {faults > 99 ? '99+' : faults}
          </text>
        </>
      )}
    </g>
  );
}

function Trail({ entries, now, reduced }: { entries: readonly Entry[]; now: number; reduced: boolean }) {
  const stops = routeOf(entries);
  return stops.slice(1).map((to, k) => {
    const from = stops[k]!;
    const { path, end } = leg(indexOf(from.station), indexOf(to.station));
    const head = k === stops.length - 2;
    const age = reduced ? Infinity : now - to.at;
    return (
      <g key={`${k}:${to.at}`}>
        <path d={path} fill="none" style={{ stroke: c.bone }} strokeWidth={head ? 1.5 : 1.1} strokeLinecap="round" opacity={0.12 + (0.5 * (k + 1)) / (stops.length - 1)} {...(head ? { pathLength: 1, strokeDasharray: '1 1', strokeDashoffset: 1 - share(age, 500) } : {})} />
        {head && age >= 400 && <circle cx={end.x} cy={end.y} r={2.4} style={{ fill: c.bone }} opacity={0.85 * share(age - 400, 150)} />}
      </g>
    );
  });
}

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

export function coreTitle(board: Board): string {
  const raw = board.modelName ?? board.model;
  const name = raw === undefined ? '' : capital(shortModel(raw));
  return name === '' || name.length > 12 ? 'Claude' : name;
}

export const coreEffort = (board: Board): string => (board.effort === undefined ? '' : capital(board.effort));

export function MapView({ board, now, reduced }: { board: Board; now: number; reduced: boolean }) {
  const name = coreTitle(board);
  const effort = coreEffort(board);
  const recent = board.entries.slice(-40);
  const flights = reduced ? [] : recent.filter((entry) => now - entry.startedAt < pulseMs + rippleMs).slice(-14);
  const returns = reduced ? [] : recent.filter((entry) => entry.endedAt !== undefined && entry.from !== 'inbound' && now - entry.endedAt < pulseMs + rippleMs).slice(-14);
  const beams = reduced ? [] : recent.filter((entry) => now - entry.startedAt < glowMs / 2).slice(-10);
  const anyRunning = recent.some((entry) => entry.status === 'run');
  const agentsAt = place(indexOf('agents'));
  const ends = (entry: Entry): [Point, Point] => {
    const p = place(indexOf(entry.station));
    const start = entry.from === 'agents' ? agentsAt : center;
    return [edge(start, p, entry.from === 'agents' ? node : hub), edge(p, start, node)];
  };
  const lane = (list: readonly Entry[], entry: Entry): number => {
    const peers = list.filter((item) => item.station === entry.station && item.from === entry.from);
    return (peers.indexOf(entry) - (peers.length - 1) / 2) * 5;
  };
  const coreSize = Math.min(15, 64 / (0.6 * name.length));
  const breath = anyRunning && !reduced ? Math.sin(share(now % 1600, 1600) * Math.PI) : 0.3;
  const full = board.context === undefined ? null : Math.max(0, Math.min(100, Math.round(board.context)));
  const switchAge = board.switchedAt === undefined ? Infinity : now - board.switchedAt;
  const done = recent.filter((entry) => entry.mark === 'done').at(-1);
  const doneAge = done === undefined ? Infinity : now - done.startedAt;
  const crew = board.agents.slice(0, 6);
  return (
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Work map. ${describeNow(board)}`} className="h-auto w-full font-mono">
      {[
        [66, 62],
        [104, 97],
        [142, 132],
      ].map(([x, y]) => (
        <ellipse key={x} cx={cx} cy={cy} rx={x} ry={y} fill="none" style={{ stroke: c.line }} strokeWidth={0.7} opacity={0.45} strokeDasharray="2 5" />
      ))}
      {stations.map((station, index) => {
        const p = place(index);
        const a = edge(center, p, hub);
        const b = edge(p, center, node);
        const worn = Math.min(1, Math.log2(1 + (board.counts[station.id] ?? 0)) / 7);
        const spoke = { x1: a.x, y1: a.y, x2: b.x, y2: b.y, strokeWidth: 1 + 2.6 * worn, strokeLinecap: 'round' as const };
        return (
          <g key={station.id}>
            <line {...spoke} style={{ stroke: c.spoke }} />
            {worn > 0 && <line {...spoke} style={{ stroke: tone(station.id)[0] }} opacity={worn * 0.55} />}
          </g>
        );
      })}
      <Trail entries={recent} now={now} reduced={reduced} />
      {beams.map((entry) => {
        const [a, b] = ends(entry);
        return <line key={`beam:${entry.id}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} style={{ stroke: bad(entry) ? c.red : tone(entry.station)[0] }} strokeWidth={1.4} strokeDasharray={entry.from === 'inbound' ? '3 4' : undefined} opacity={0.75 * (1 - share(now - entry.startedAt, glowMs / 2))} />;
      })}
      {flights.flatMap((entry) => {
        const [a, b] = aside(...ends(entry), lane(flights, entry));
        const age = now - entry.startedAt;
        const color = entry.status === 'block' ? c.red : tone(entry.station)[1];
        return entry.from === 'inbound'
          ? [...pulse(`in:${entry.id}`, b, a, color, age, 3.8, true), ripple(`rin:${entry.id}`, center, hub - 2, color, age)]
          : [...pulse(`out:${entry.id}`, a, b, color, age, 3.8), ripple(`rout:${entry.id}`, place(indexOf(entry.station)), node, color, age)];
      })}
      {returns.flatMap((entry) => {
        const [a, b] = aside(...ends(entry), lane(returns, entry));
        return pulse(`back:${entry.id}`, b, a, entry.status === 'ok' ? c.ash : c.red, now - (entry.endedAt ?? now), 2.6);
      })}
      {stations.map((station, index) => (
        <Station key={station.id} index={index} entries={recent} board={board} now={now} reduced={reduced} />
      ))}
      {crew.map((agent, k) => (
        <circle key={agent} data-agent={agent} cx={agentsAt.x} cy={agentsAt.y - node - 6} r={3} style={{ fill: c.live }} transform={`rotate(${((reduced ? (k * lap) / crew.length : now + (k * lap) / crew.length) % lap) * (360 / lap)} ${agentsAt.x} ${agentsAt.y})`} />
      ))}
      <circle cx={cx} cy={cy} r={core + 3 + 10 * breath} style={{ fill: anyRunning ? c.liveHalo : c.accent }} opacity={0.05 + (anyRunning ? 0.19 : 0.07) * breath} />
      <circle cx={cx} cy={cy} r={core} style={{ fill: c.raised, stroke: anyRunning ? c.live : c.line }} strokeWidth={1.3} />
      {full !== null && (
        <>
          <circle cx={cx} cy={cy} r={core + 5} fill="none" strokeWidth={2.2} style={{ stroke: c.line }} opacity={0.7} />
          <circle cx={cx} cy={cy} r={core + 5} fill="none" strokeWidth={2.2} style={{ stroke: full >= 90 ? c.red : full >= 70 ? c.amber : c.ash }} pathLength={100} strokeDasharray={`${full} 100`} transform={`rotate(-90 ${cx} ${cy})`} />
          <text x={cx} y={cy - 19} textAnchor="middle" fontSize={8} style={{ fill: c.dim }}>{`${full}%`}</text>
        </>
      )}
      <text data-testid="map-core-name" x={cx} y={effort === '' ? cy + coreSize * 0.36 : cy + 4} textAnchor="middle" fontSize={coreSize} style={{ fill: switchAge < switchMs ? c.hot : c.bone }}>
        {name}
      </text>
      {effort !== '' && (
        <text data-testid="map-core-effort" x={cx} y={cy + 18} textAnchor="middle" fontSize={9} style={{ fill: c.ash }}>
          {effort}
        </text>
      )}
      {!reduced &&
        switchAge >= 0 &&
        switchAge < switchMs &&
        ([
          [center, core],
          [place(indexOf('model')), node],
        ] as const).map(([point, r], k) => {
          const part = share(switchAge % 1600, 1600);
          return <circle key={`switch:${k}`} cx={point.x} cy={point.y} r={r + 26 * part} fill="none" style={{ stroke: c.bone }} strokeWidth={1.4} opacity={0.7 * (1 - part)} />;
        })}
      {!reduced && doneAge >= 0 && doneAge < doneMs && <circle cx={cx} cy={cy} r={core + 38 * share(doneAge, doneMs)} fill="none" style={{ stroke: c.bone }} strokeWidth={1.6} opacity={0.6 * (1 - share(doneAge, doneMs))} />}
    </svg>
  );
}

export type Row = { entry: Entry; times: number; tookMs: number };

const plain = (entry: Entry): boolean => entry.status === 'ok' && entry.mark === undefined;

export function foldRows(entries: readonly Entry[], max = 16): Row[] {
  const rows: Row[] = [];
  for (const entry of [...entries].reverse()) {
    const took = entry.endedAt === undefined ? 0 : Math.max(0, entry.endedAt - entry.startedAt);
    const last = rows.at(-1);
    if (last !== undefined && plain(entry) && plain(last.entry) && last.entry.station === entry.station && last.entry.from === entry.from) {
      last.times++;
      last.tookMs += took;
      continue;
    }
    if (rows.length === max) break;
    rows.push({ entry, times: 1, tookMs: took });
  }
  return rows;
}

export function formatMs(ms: number): string {
  return ms < 1000 ? `${Math.max(1, Math.round(ms))} ms` : ms < 60000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.floor(ms / 60000)} min ${Math.round((ms % 60000) / 1000)} s`;
}

export function describeNow(board: Board): string {
  const running = board.entries.filter((entry) => entry.status === 'run');
  const context = board.context === undefined ? '' : ` · context ${Math.round(board.context)}%`;
  const top = running.at(-1);
  if (top === undefined) return `Nothing is running.${context}`;
  return `${nameOf(top.station)}: ${top.label}${running.length > 1 ? ` and ${running.length - 1} more` : ''}${context}`;
}
