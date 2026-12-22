import type { Ref } from 'react';
import { cssColor } from '@harness/extension-api';
import { c, center, core, cx, cy, edge, height, hub, lookOf, node, place, recentOf, stations, switched, tone, top, width, type Color } from './draw.ts';
import type { Board, Entry, StationId } from './shared.ts';
import { shortModel } from './shared.ts';

const css = (color: Color): string => cssColor(color);
const dial = (x: number, y: number, r: number): string => `M${x} ${y - r}a${r} ${r} 0 1 1 0 ${2 * r}a${r} ${r} 0 1 1 0 ${-2 * r}`;
const rim = { paintOrder: 'stroke', stroke: css(c.ground), strokeWidth: 3.5, strokeLinejoin: 'round' } as const;
const box = `0 ${-top} ${width} ${height + top}`;

export const nameOf = (id: StationId): string => stations.find((station) => station.id === id)?.name ?? id;

function Station({ index, entries, board, now }: { index: number; entries: readonly Entry[]; board: Board; now: number }) {
  const station = stations[index]!;
  const p = place(index);
  const count = board.counts[station.id] ?? 0;
  const { running, lit, alarm, main, hot, color } = lookOf(station.id, entries, now);
  const corner = node * 0.74;
  const faults = board.faults[station.id] ?? 0;
  return (
    <g data-station={station.id} data-running={running.length} data-faults={faults}>
      <path
        transform={`translate(${p.x} ${p.y})`}
        d={station.icon}
        fill="none"
        style={{ stroke: css(alarm ? c.red : lit ? hot : station.id === 'memory' && count > 0 ? main : c.ash) }}
        strokeWidth={1.25}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <text x={p.x} y={index === 0 ? p.y - node - (count > 0 ? 28 : 14) : p.y + node + 16} textAnchor="middle" fontSize={13} style={{ ...rim, fill: css(lit || alarm ? c.bone : c.ash) }}>
        {station.name}
      </text>
      {count > 0 && (
        <text x={p.x} y={index === 0 ? p.y - node - 14 : p.y + node + 30} textAnchor="middle" fontSize={11} style={{ ...rim, fill: css(station.id === 'memory' ? main : c.dim) }}>
          {count}
        </text>
      )}
      {running.length > 1 && (
        <>
          <circle cx={p.x + corner} cy={p.y - corner} r={8.5} style={{ fill: css(c.raised), stroke: css(color) }} strokeWidth={1} />
          <text x={p.x + corner} y={p.y - corner + 3} textAnchor="middle" fontSize={9} style={{ fill: css(hot) }}>
            {`×${running.length}`}
          </text>
        </>
      )}
      {faults > 0 && (
        <>
          <circle cx={p.x - corner} cy={p.y - corner} r={7.5} style={{ fill: css(c.red) }} />
          <text x={p.x - corner} y={p.y - corner + 3.1} textAnchor="middle" fontSize={9} fontWeight={700} style={{ fill: css(c.ground) }}>
            {faults > 99 ? '99+' : faults}
          </text>
        </>
      )}
    </g>
  );
}

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

export function coreTitle(board: Board): string {
  const raw = board.modelName ?? board.model;
  const name = raw === undefined ? '' : capital(shortModel(raw));
  return name === '' || name.length > 12 ? 'Claude' : name;
}

export const coreEffort = (board: Board): string => (board.effort === undefined ? '' : capital(board.effort));

export function MapGround({ board }: { board: Board }) {
  return (
    <svg viewBox={box} aria-hidden="true" className="absolute inset-0 h-full w-full">
      {[
        [66, 62],
        [104, 97],
        [142, 132],
      ].map(([x, y]) => (
        <ellipse key={x} cx={cx} cy={cy} rx={x} ry={y} fill="none" style={{ stroke: css(c.line) }} strokeWidth={0.7} strokeOpacity={0.45} strokeDasharray="2 5" />
      ))}
      {stations.map((station, index) => {
        const p = place(index);
        const a = edge(center, p, hub);
        const b = edge(p, center, node);
        const worn = Math.min(1, Math.log2(1 + (board.counts[station.id] ?? 0)) / 7);
        const spoke = { x1: a.x, y1: a.y, x2: b.x, y2: b.y, strokeWidth: 1 + 2.6 * worn, strokeLinecap: 'round' as const };
        return (
          <g key={station.id}>
            <line {...spoke} style={{ stroke: css(c.spoke) }} />
            {worn > 0 && <line {...spoke} style={{ stroke: css(tone(station.id)[0]) }} strokeOpacity={worn * 0.55} />}
          </g>
        );
      })}
    </svg>
  );
}

export function MapSigns({ ref, board, now }: { ref: Ref<SVGSVGElement>; board: Board; now: number }) {
  const name = coreTitle(board);
  const effort = coreEffort(board);
  const recent = recentOf(board);
  const runs = recent.some((entry) => entry.status === 'run');
  const coreSize = Math.min(15, 64 / (0.6 * name.length));
  const full = board.context === undefined ? null : Math.max(0, Math.min(100, Math.round(board.context)));
  return (
    <svg ref={ref} viewBox={box} role="img" aria-label={`Work map. ${describeNow(board)}`} className="relative h-auto w-full font-mono">
      {stations.map((station, index) => (
        <Station key={station.id} index={index} entries={recent} board={board} now={now} />
      ))}
      <circle cx={cx} cy={cy} r={core} style={{ fill: css(c.raised), stroke: css(runs ? c.live : c.line) }} strokeWidth={1.3} />
      {full !== null && (
        <>
          <circle cx={cx} cy={cy} r={core + 5} fill="none" strokeWidth={2.2} style={{ stroke: css(c.line) }} strokeOpacity={0.7} />
          <path d={dial(cx, cy, core + 5)} fill="none" strokeWidth={2.2} style={{ stroke: css(full >= 90 ? c.red : full >= 70 ? c.amber : c.ash) }} pathLength={100} strokeDasharray={`${full} 100`} />
          <text x={cx} y={cy - 19} textAnchor="middle" fontSize={8} style={{ fill: css(c.dim) }}>{`${full}%`}</text>
        </>
      )}
      <text data-testid="map-core-name" x={cx} y={effort === '' ? cy + coreSize * 0.36 : cy + 4} textAnchor="middle" fontSize={coreSize} style={{ fill: css(switched(board, now) ? c.hot : c.bone) }}>
        {name}
      </text>
      {effort !== '' && (
        <text data-testid="map-core-effort" x={cx} y={cy + 18} textAnchor="middle" fontSize={9} style={{ fill: css(c.ash) }}>
          {effort}
        </text>
      )}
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

export function describeNow(board: Board): string {
  const running = board.entries.filter((entry) => entry.status === 'run');
  const context = board.context === undefined ? '' : ` · context ${Math.round(board.context)}%`;
  const top = running.at(-1);
  if (top === undefined) return `Nothing runs now${context}`;
  return `${nameOf(top.station)}: ${top.label}${running.length > 1 ? ` and ${running.length - 1} more` : ''}${context}`;
}
