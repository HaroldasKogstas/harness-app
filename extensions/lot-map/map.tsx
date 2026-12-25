import { useState, type CSSProperties } from 'react';
import { cssColor } from '@harness/extension-api';
import { c, center, core, cx, cy, edge, height, hub, lookOf, node, place, recentOf, stations, switched, tone, top, width, type Color } from './draw.ts';
import type { Board, Entry, StationId } from './shared.ts';
import { shortModel } from './shared.ts';

const css = (color: Color): string => cssColor(color);
const dial = (x: number, y: number, r: number): string => `M${x} ${y - r}a${r} ${r} 0 1 1 0 ${2 * r}a${r} ${r} 0 1 1 0 ${-2 * r}`;
const rim: CSSProperties = { paintOrder: 'stroke', WebkitTextStroke: `3px ${css(c.ground)}` };
const box = `0 ${-top} ${width} ${height + top}`;
const iconScale = 1.5;
const across = (units: number): string => `${(units / width) * 100}%`;
const down = (y: number): string => `${((y + top) / (height + top)) * 100}%`;
const units = (count: number): string => `${(count / width) * 100}cqw`;
const grown = (step: string, share: number, most: number): CSSProperties => ({ fontSize: `min(max(var(${step}), ${share}cqw), ${most}cqw)`, lineHeight: 1.25 });
const badgeSize: CSSProperties = { fontSize: 'min(var(--t-2xs), 5cqw)' };

export const nameOf = (id: StationId): string => stations.find((station) => station.id === id)?.name ?? id;

const times = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`;

export function hintOf(board: Board, id: StationId, running: number): string {
  const count = board.counts[id] ?? 0;
  const faults = board.faults[id] ?? 0;
  const what = count === 0 ? 'not used yet' : id === 'you' ? times(count, 'message') : id === 'model' ? times(count, 'step') : times(count, 'call');
  return [`${nameOf(id)}: ${what}`, running > 0 ? `${running} at work now` : null, faults > 0 ? `${faults} failed since your last Prompt` : null].filter((line) => line !== null).join('\n');
}

const short = (count: number): string => (count < 1000 ? String(count) : `${Number((count / 1000).toFixed(1))}k`);

function StationIcon({ index, entries, board, now, only }: { index: number; entries: readonly Entry[]; board: Board; now: number; only: boolean }) {
  const station = stations[index]!;
  const p = place(index);
  const { lit, alarm, main, hot } = lookOf(station.id, entries, now);
  return (
    <g transform={`translate(${p.x} ${p.y})`}>
      {only && <circle r={node} fill="none" style={{ stroke: css(c.accent) }} strokeWidth={2} />}
      <path transform={`scale(${iconScale})`} d={station.icon} fill="none" style={{ stroke: css(alarm ? c.red : lit ? hot : station.id === 'memory' && (board.counts.memory ?? 0) > 0 ? main : c.ash) }} strokeWidth={1.15} strokeLinecap="round" strokeLinejoin="round" />
    </g>
  );
}

const badge = 'absolute flex h-[1.6em] min-w-[1.6em] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full px-[0.4em] leading-none';

function Station({ index, entries, board, now, only, onOnly }: { index: number; entries: readonly Entry[]; board: Board; now: number; only: boolean; onOnly(id: StationId): void }) {
  const station = stations[index]!;
  const p = place(index);
  const count = board.counts[station.id] ?? 0;
  const { running, lit, alarm, main, hot, color } = lookOf(station.id, entries, now);
  const faults = board.faults[station.id] ?? 0;
  const above = index === 0;
  return (
    <button
      type="button"
      data-station={station.id}
      data-running={running.length}
      data-faults={faults}
      aria-label={`${station.name} ${count}`}
      aria-pressed={only}
      data-hover={hintOf(board, station.id, running.length)}
      disabled={count === 0}
      onClick={() => onOnly(station.id)}
      className={`absolute flex -translate-x-1/2 items-center ${above ? '-translate-y-full flex-col-reverse' : 'flex-col'}`}
      style={{ left: across(p.x), top: down(above ? p.y + node : p.y - node) }}
    >
      <span className="relative block" style={{ width: units(2 * node), height: units(2 * node) }}>
        {running.length > 1 && (
          <span className={`${badge} border bg-raised`} style={{ ...badgeSize, left: '87%', top: '13%', borderColor: css(color), color: css(hot) }}>
            {`×${running.length}`}
          </span>
        )}
        {faults > 0 && (
          <span className={`${badge} font-bold`} style={{ ...badgeSize, left: '13%', top: '13%', background: css(c.red), color: css(c.ground) }}>
            {faults > 99 ? '99+' : faults}
          </span>
        )}
      </span>
      <span className="text-rim py-0.5 whitespace-nowrap" style={{ ...rim, ...grown('--t-xs', 2.6, 5.5), marginBlock: units(6), color: css(lit || alarm ? c.bone : c.ash) }}>
        {station.name}
        {count > 0 && <span style={{ color: css(station.id === 'memory' ? main : c.dim) }}>{` ${short(count)}`}</span>}
      </span>
    </button>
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

export function MapSigns({ board, now, only }: { board: Board; now: number; only: StationId | null }) {
  const recent = recentOf(board);
  const runs = recent.some((entry) => entry.status === 'run');
  const full = contextOf(board);
  return (
    <svg viewBox={box} aria-hidden="true" className="relative h-auto w-full">
      {stations.map((station, index) => (
        <StationIcon key={station.id} index={index} entries={recent} board={board} now={now} only={only === station.id} />
      ))}
      <circle cx={cx} cy={cy} r={core} style={{ fill: css(c.raised), stroke: css(runs ? c.live : c.line) }} strokeWidth={1.3} />
      {full !== null && (
        <>
          <circle cx={cx} cy={cy} r={core + 5} fill="none" strokeWidth={2.2} style={{ stroke: css(c.line) }} strokeOpacity={0.7} />
          <path d={dial(cx, cy, core + 5)} fill="none" strokeWidth={2.2} style={{ stroke: css(full >= 90 ? c.red : full >= 70 ? c.amber : c.ash) }} pathLength={100} strokeDasharray={`${full} 100`} />
        </>
      )}
    </svg>
  );
}

const contextOf = (board: Board): number | null => (board.context === undefined ? null : Math.max(0, Math.min(100, Math.round(board.context))));

export function MapLabels({ board, now, only, onOnly }: { board: Board; now: number; only: StationId | null; onOnly(id: StationId): void }) {
  const recent = recentOf(board);
  const effort = coreEffort(board);
  const full = contextOf(board);
  const small = grown('--t-2xs', 2.3, 3.6);
  const title = coreTitle(board);
  return (
    <div className="absolute inset-0">
      <div className="absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center rounded-full" style={{ left: across(cx), top: down(cy), width: units(2 * core), height: units(2 * core) }} data-hover={full === null ? undefined : `The context is ${full}% full`}>
        {full !== null && (
          <span className="text-muted" style={small}>
            {`${full}%`}
          </span>
        )}
        <span data-testid="map-core-name" className="font-sans font-semibold whitespace-nowrap" style={{ ...grown('--t-sm', 3.4, 39 / title.length), color: css(switched(board, now) ? c.hot : c.bone) }}>
          {title}
        </span>
        {effort !== '' && (
          <span data-testid="map-core-effort" className="text-muted" style={small}>
            {effort}
          </span>
        )}
      </div>
      {stations.map((station, index) => (
        <Station key={station.id} index={index} entries={recent} board={board} now={now} only={only === station.id} onOnly={onOnly} />
      ))}
    </div>
  );
}

export function useOnly(board: Board): [StationId | null, (id: StationId) => void] {
  const [only, setOnly] = useState<StationId | null>(null);
  return [only !== null && (board.counts[only] ?? 0) > 0 ? only : null, (id) => setOnly((now) => (now === id ? null : id))];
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
